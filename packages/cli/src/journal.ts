import { open, unlink, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalJSON, digest, parseJSON, sha256 } from '../../core/src/contracts/json.ts';
import { validateRecord } from '../../core/src/contracts/validate.ts';
import type {
  ArtifactReceipt,
  Observation,
  SlotDisposition,
  SourceReceipt,
} from '../../core/src/contracts/types.ts';
import { privateDirectory, readBytes, writeJSON } from './io.ts';

type Event =
  | { type: 'run_opened'; data: { run_id: string; experiment_id: string; manifest_digest: string } }
  | {
      type: 'attempt_started';
      data: { slot_id: string; attempt_id: string; attempt_index: number; started_at: string };
    }
  | { type: 'artifact_captured'; data: ArtifactReceipt }
  | { type: 'source_captured'; data: SourceReceipt }
  | { type: 'attempt_finished'; data: Observation }
  | { type: 'slot_closed'; data: SlotDisposition }
  | { type: 'run_closed'; data: { records_digest: string; manifest_digest: string } };
export type JournalRow = Event & { sequence: number; previous: string | null; hash: string };
export interface JournalView {
  rows: JournalRow[];
  observations: Observation[];
  dispositions: SlotDisposition[];
  starts: Extract<Event, { type: 'attempt_started' }>['data'][];
  closed: boolean;
  incompleteTail: { sha256: string; bytes: number } | null;
}
const MAX_LINE = 1024 * 1024;
const MAX_JOURNAL = 64 * 1024 * 1024;

function checkTransition(rows: JournalRow[], event: Event): void {
  const first = rows[0];
  if (!first) {
    if (event.type !== 'run_opened') throw new Error('Journal must begin with run_opened');
    return;
  }
  if (
    first.type !== 'run_opened' ||
    rows.at(-1)?.type === 'run_closed' ||
    event.type === 'run_opened'
  )
    throw new Error('Invalid journal lifecycle');
  if (event.type === 'attempt_started') {
    if (
      !event.data.attempt_id ||
      !Number.isInteger(event.data.attempt_index) ||
      event.data.attempt_index < 1 ||
      !Number.isFinite(Date.parse(event.data.started_at))
    )
      throw new Error('Invalid attempt start');
    if (
      rows.some(
        (r) =>
          (r.type === 'attempt_started' && r.data.attempt_id === event.data.attempt_id) ||
          (r.type === 'slot_closed' && r.data.slot_id === event.data.slot_id),
      )
    )
      throw new Error('Duplicate attempt or closed slot');
    const previous = rows.filter(
      (r) => r.type === 'attempt_started' && r.data.slot_id === event.data.slot_id,
    );
    if (event.data.attempt_index !== previous.length + 1) throw new Error('Attempt order mismatch');
    if (
      previous.some(
        (r) =>
          r.type === 'attempt_started' &&
          !rows.some(
            (x) => x.type === 'attempt_finished' && x.data.attempt_id === r.data.attempt_id,
          ),
      )
    )
      throw new Error('Prior attempt is uncertain; redispatch refused');
  }
  if (event.type === 'artifact_captured') {
    validateRecord('artifact_receipt', event.data);
    if (
      rows.some(
        (r) => r.type === 'artifact_captured' && r.data.artifact_id === event.data.artifact_id,
      )
    )
      throw new Error('Duplicate captured artifact');
  }
  if (event.type === 'source_captured') {
    validateRecord('source_receipt', event.data);
    if (rows.some((r) => r.type === 'source_captured' && r.data.source_id === event.data.source_id))
      throw new Error('Duplicate captured source');
  }
  if (event.type === 'attempt_finished') {
    validateRecord('observation', event.data);
    const start = rows.find(
      (r) => r.type === 'attempt_started' && r.data.attempt_id === event.data.attempt_id,
    );
    if (
      !start ||
      start.type !== 'attempt_started' ||
      start.data.slot_id !== event.data.slot_id ||
      start.data.attempt_index !== event.data.attempt_index ||
      start.data.started_at !== event.data.started_at
    )
      throw new Error('Attempt finish has no matching start');
    if (
      event.data.run_id !== first.data.run_id ||
      event.data.experiment_id !== first.data.experiment_id ||
      rows.some((r) => r.type === 'attempt_finished' && r.data.attempt_id === event.data.attempt_id)
    )
      throw new Error('Attempt identity mismatch or duplicate finish');
  }
  if (event.type === 'slot_closed') {
    validateRecord('slot_disposition', event.data);
    const starts = rows.filter(
      (r) => r.type === 'attempt_started' && r.data.slot_id === event.data.slot_id,
    );
    const attemptIds = starts.map((r) => (r.type === 'attempt_started' ? r.data.attempt_id : ''));
    if (
      event.data.run_id !== first.data.run_id ||
      event.data.experiment_id !== first.data.experiment_id ||
      canonicalJSON(event.data.attempt_ids) !== canonicalJSON(attemptIds) ||
      rows.some((r) => r.type === 'slot_closed' && r.data.slot_id === event.data.slot_id)
    )
      throw new Error('Slot closure identity mismatch');
    if (
      starts.some(
        (r) =>
          r.type === 'attempt_started' &&
          !rows.some(
            (x) => x.type === 'attempt_finished' && x.data.attempt_id === r.data.attempt_id,
          ),
      )
    )
      throw new Error('Unfinished attempt must be explicitly resolved');
  }
  if (
    event.type === 'run_closed' &&
    (event.data.records_digest !== digest(rows.map((r) => r.hash)) ||
      event.data.manifest_digest !== first.data.manifest_digest)
  )
    throw new Error('Journal close digest mismatch');
}
function decodeEvent(raw: unknown): JournalRow {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('Invalid journal event');
  const r = raw as Record<string, unknown>;
  if (
    Object.keys(r).sort().join(',') !== 'data,hash,previous,sequence,type' ||
    !Number.isInteger(r.sequence) ||
    typeof r.hash !== 'string' ||
    !(r.previous === null || typeof r.previous === 'string') ||
    ![
      'run_opened',
      'attempt_started',
      'artifact_captured',
      'source_captured',
      'attempt_finished',
      'slot_closed',
      'run_closed',
    ].includes(String(r.type)) ||
    !r.data ||
    typeof r.data !== 'object'
  )
    throw new Error('Invalid journal event shape');
  // Required event fields and semantics are checked by checkTransition before use.
  return r as JournalRow;
}
export async function readJournal(root: string, allowIncomplete = false): Promise<JournalView> {
  const bytes = await readBytes(join(root, 'journal.jsonl'), MAX_JOURNAL);
  const end = bytes.lastIndexOf(10) + 1;
  const tail =
    end < bytes.length ? { sha256: sha256(bytes.subarray(end)), bytes: bytes.length - end } : null;
  if (tail && !allowIncomplete)
    throw new Error('Interrupted journal tail; use explicit recover --action cancel');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end));
  const rows: JournalRow[] = [];
  for (const line of text.split('\n').filter(Boolean)) {
    if (Buffer.byteLength(line) > MAX_LINE) throw new Error('Journal line limit exceeded');
    const row = decodeEvent(parseJSON(line));
    const { hash, ...body } = row;
    if (
      row.sequence !== rows.length ||
      row.previous !== (rows.at(-1)?.hash ?? null) ||
      hash !== digest(body)
    )
      throw new Error('Journal chain integrity failure');
    checkTransition(rows, row);
    rows.push(row);
  }
  if (!rows.length) throw new Error('Journal has no run identity');
  return {
    rows,
    observations: rows.flatMap((r) => (r.type === 'attempt_finished' ? [r.data] : [])),
    dispositions: rows.flatMap((r) => (r.type === 'slot_closed' ? [r.data] : [])),
    starts: rows.flatMap((r) => (r.type === 'attempt_started' ? [r.data] : [])),
    closed: rows.at(-1)?.type === 'run_closed',
    incompleteTail: tail,
  };
}
export class Journal {
  private rows: JournalRow[] = [];
  private totalBytes = 0;
  private constructor(
    private root: string,
    private file: FileHandle,
  ) {}
  static async create(
    root: string,
    identity: Extract<Event, { type: 'run_opened' }>['data'],
  ): Promise<Journal> {
    await privateDirectory(root);
    await writeJSON(join(root, 'writer.lease.json'), {
      owner: randomUUID(),
      pid: process.pid,
      created_at: new Date().toISOString(),
      policy: 'exclusive-no-automatic-takeover',
    });
    try {
      const journal = new Journal(root, await open(join(root, 'journal.jsonl'), 'wx', 0o600));
      await journal.append({ type: 'run_opened', data: identity });
      return journal;
    } catch (error) {
      await unlink(join(root, 'writer.lease.json'));
      throw error;
    }
  }
  async append(event: Event): Promise<void> {
    checkTransition(this.rows, event);
    const body = { ...event, sequence: this.rows.length, previous: this.rows.at(-1)?.hash ?? null };
    const row = { ...body, hash: digest(body) };
    const line = canonicalJSON(row) + '\n';
    if (
      Buffer.byteLength(line) > MAX_LINE ||
      this.totalBytes + Buffer.byteLength(line) > MAX_JOURNAL
    )
      throw new Error('Journal capture bound exceeded');
    await this.file.writeFile(line);
    await this.file.sync();
    this.rows.push(row);
    this.totalBytes += Buffer.byteLength(line);
  }
  async finish(manifest: string): Promise<void> {
    await this.append({
      type: 'run_closed',
      data: { records_digest: digest(this.rows.map((r) => r.hash)), manifest_digest: manifest },
    });
  }
  async release(): Promise<void> {
    await this.file.close();
    await unlink(join(this.root, 'writer.lease.json'));
  }
}
