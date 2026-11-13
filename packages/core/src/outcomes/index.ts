import { createHmac } from 'node:crypto';
import { canonicalJSON, digest, parseJSON, sha256 } from '../contracts/json.ts';
import type { ArtifactReceipt, JsonValue, Outcome, OutcomeSpec } from '../contracts/types.ts';
import { validateRecord } from '../contracts/validate.ts';
import { isSemanticFailure } from '../evidence/index.ts';
import { parseOutcomeWitness } from './witness.ts';
export { parseOutcomeWitness } from './witness.ts';
export { parseOutcomePredicates } from './predicates.ts';
export type { OutcomePredicateConfig } from './predicates.ts';

export interface OutcomeWitness {
  receipt: ArtifactReceipt;
  /** These are the exact stored JSON bytes, not a separately supplied boolean. */
  bytes: string;
  host: string;
  event_id: string;
  event_time: string;
  predicate_id: string;
  predicate_version: number;
  eligible: boolean | null;
  eligibility_reason: string | null;
  final_host_visible: boolean;
  attribution:
    | {
        kind: 'observed';
        observation_id: string;
        basis: string;
        receipt_ref: string;
        condition_id: string | null;
        variant_id: string | null;
      }
    | { kind: 'inferred'; basis: string; evidence: 'referrer' | 'time_proximity' }
    | { kind: 'unknown'; basis: string | null };
}
export type OutcomePredicate = ((payload: JsonValue) => Outcome['result']) & {
  outcome_type?: Outcome['outcome_type'];
};
export interface OutcomeImportOptions {
  project_id: string;
  existing?: readonly Outcome[];
  specs: readonly OutcomeSpec[];
  witnesses?: readonly OutcomeWitness[];
  predicates?: Readonly<Record<string, OutcomePredicate>>;
  /** Attribution can refer only to observations already verified by the controller. */
  observation_ids?: readonly string[];
  receipt_ids?: readonly string[];
  expected_host?: string;
  at: string;
}
export interface OutcomeImportResult {
  history: Outcome[];
  active: Outcome[];
  duplicates: string[];
  digest: string;
}

export function projectActorKey(
  projectId: string,
  rawActorId: string,
  projectSecret: Uint8Array,
): string {
  if (!projectId || !rawActorId || projectSecret.byteLength < 32)
    throw new Error(
      'Actor pseudonyms need a project identity and a private project key of at least 32 bytes',
    );
  return `actor-${createHmac('sha256', projectSecret)
    .update(canonicalJSON({ project_id: projectId, actor_id: rawActorId }))
    .digest('hex')}`;
}

function comparable(outcome: Outcome): string {
  const { outcome_id: _id, event_id: _event, ...body } = outcome;
  return canonicalJSON(body);
}
function dedupeContent(outcome: Outcome): string {
  const {
    outcome_id: _id,
    event_id: _event,
    event_time: _time,
    evidence_refs: _refs,
    ...body
  } = outcome;
  return canonicalJSON(body);
}
function requireSemanticIdentity(record: Outcome): void {
  if (
    record.evidence_kind !== 'unobserved' &&
    (!record.event_id ||
      !record.dedupe_key ||
      !record.event_time ||
      !record.host ||
      !record.evidence_refs.length)
  )
    throw new Error(
      'Observed outcomes require event identity, deduplication, host, time, and receipts',
    );
  if (record.evidence_kind === 'unobserved' && record.result !== 'unknown')
    throw new Error('Unobserved is not a successful or failed witness');
  if ((record.supersedes_outcome_id === null) !== (record.correction_reason === null))
    throw new Error('Corrections need both a predecessor and a reason');
  if (record.correction_reason !== null && !record.correction_reason.trim())
    throw new Error('Correction reason must be meaningful');
  if (record.attribution === 'observed' && !record.attribution_basis)
    throw new Error('Observed attribution needs a basis');
}

/** Import normalized project-evidence records, never consumer observation records. No network or identity tracking. */
export function importOutcomes(
  records: readonly unknown[],
  options: OutcomeImportOptions,
): OutcomeImportResult {
  if (!Number.isFinite(Date.parse(options.at)))
    throw new Error('Outcome import needs an explicit valid time');
  const history: Outcome[] = [],
    duplicates: string[] = [];
  const byId = new Map<string, Outcome>(),
    byEvent = new Map<string, Outcome>(),
    byDedupe = new Map<string, Outcome>(),
    superseded = new Set<string>();
  function append(record: Outcome): void {
    requireSemanticIdentity(record);
    if (record.project_id !== options.project_id)
      throw new Error('Outcome belongs to another project');
    const known = byId.get(record.outcome_id);
    if (known) {
      if (canonicalJSON(known) !== canonicalJSON(record))
        throw new Error('Outcome ID conflicts with an immutable historical event');
      duplicates.push(record.outcome_id);
      return;
    }
    const sameEvent = record.event_id ? byEvent.get(record.event_id) : undefined;
    if (sameEvent) {
      if (comparable(sameEvent) !== comparable(record))
        throw new Error('Event ID conflicts with an immutable historical event');
      duplicates.push(record.outcome_id);
      return;
    }
    const sameDedupe = record.dedupe_key ? byDedupe.get(record.dedupe_key) : undefined;
    if (record.supersedes_outcome_id) {
      const previous = byId.get(record.supersedes_outcome_id);
      if (!previous || superseded.has(previous.outcome_id))
        throw new Error(
          'Correction must supersede the current retained event, not an unknown or superseded event',
        );
      if (
        !record.event_id ||
        record.event_id === previous.event_id ||
        !record.dedupe_key ||
        record.dedupe_key !== previous.dedupe_key ||
        record.actor_key !== previous.actor_key ||
        record.outcome_type !== previous.outcome_type ||
        record.recipe_id !== previous.recipe_id
      )
        throw new Error(
          'Correction must retain the original subject, class, and dedupe identity with a new event ID',
        );
      if (sameDedupe && sameDedupe.outcome_id !== previous.outcome_id)
        throw new Error('Correction conflicts with another dedupe chain');
      superseded.add(previous.outcome_id);
    } else if (sameDedupe) {
      if (dedupeContent(sameDedupe) !== dedupeContent(record))
        throw new Error('Conflicting dedupe event needs an explicit correction');
      duplicates.push(record.outcome_id);
      return;
    }
    history.push(record);
    byId.set(record.outcome_id, record);
    if (record.event_id) byEvent.set(record.event_id, record);
    if (record.dedupe_key) byDedupe.set(record.dedupe_key, record);
  }
  // History is already normalized. Re-evaluation requires an explicit correction, never silent mutation.
  for (const value of options.existing ?? [])
    append(structuredClone(validateRecord('outcome', value)));
  for (const value of records) {
    const record = structuredClone(validateRecord('outcome', value));
    if (record.project_id !== options.project_id)
      throw new Error('Outcome belongs to another project');
    const spec = options.specs.find(
      (s) =>
        s.outcome_type === record.outcome_type &&
        s.predicate_id === record.predicate_id &&
        s.predicate_version === record.predicate_version &&
        s.recipe_id === record.recipe_id &&
        s.witness === record.evidence_kind,
    );
    if (!spec)
      throw new Error('Outcome predicate/version/witness is not declared in the experiment');
    if (record.event_time !== null && Date.parse(record.event_time) > Date.parse(options.at))
      throw new Error('Outcome event is later than the import snapshot');
    if (record.evidence_kind === 'unobserved') {
      if (record.result !== 'unknown') throw new Error('Unobserved outcomes cannot claim success');
      record.attribution = 'unknown';
      record.attribution_basis = null;
      record.condition_id = null;
      record.variant_id = null;
      append(record);
      continue;
    }
    const matches = (options.witnesses ?? []).filter(
      (w) => w.event_id === record.event_id && record.evidence_refs.includes(w.receipt.artifact_id),
    );
    if (matches.length !== 1)
      throw new Error('Outcome requires exactly one captured event witness');
    const witness = matches[0]!;
    const receipt = validateRecord('artifact_receipt', witness.receipt);
    if (
      !['production_event', 'recipe_result', 'manual_capture'].includes(receipt.kind) ||
      sha256(witness.bytes) !== receipt.sha256 ||
      receipt.is_synthetic !== record.is_synthetic
    )
      throw new Error('Outcome witness bytes or provenance differ from the receipt');
    // The metadata must itself be inside the captured receipt, not an unbound side-channel.
    const payload = parseWitness(witness);
    if (
      witness.host !== record.host ||
      (options.expected_host && witness.host !== options.expected_host) ||
      witness.event_time !== record.event_time ||
      witness.predicate_id !== record.predicate_id ||
      witness.predicate_version !== record.predicate_version ||
      Date.parse(receipt.captured_at) > Date.parse(options.at) ||
      Date.parse(receipt.captured_at) < Date.parse(witness.event_time)
    )
      throw new Error('Outcome witness host, time, or predicate differs from the event');
    record.eligible = witness.eligible;
    record.eligibility_reason = witness.eligibility_reason;
    const predicateKey = `${record.predicate_id}@${record.predicate_version}`;
    const predicate =
      options.predicates && Object.hasOwn(options.predicates, predicateKey)
        ? options.predicates[predicateKey]
        : undefined;
    if (predicate?.outcome_type && predicate.outcome_type !== record.outcome_type)
      throw new Error('Predicate was declared for a different outcome class');
    let evaluated: Outcome['result'] = isSemanticFailure(payload)
      ? 'failed'
      : predicate
        ? predicate(payload)
        : 'unknown';
    if (!['succeeded', 'failed', 'unknown'].includes(evaluated))
      throw new Error('Outcome predicate returned an invalid result');
    if (witness.eligible !== true && evaluated === 'succeeded') evaluated = 'unknown';
    if (record.outcome_type === 'first_workflow_complete' && !witness.final_host_visible)
      evaluated = 'unknown';
    if (record.result !== evaluated)
      throw new Error(
        `Outcome assertion exceeds or differs from its witness: expected ${evaluated}`,
      );
    const attribution = witness.attribution;
    if (attribution.kind === 'observed') {
      if (
        !options.observation_ids?.includes(attribution.observation_id) ||
        !options.receipt_ids?.includes(attribution.receipt_ref) ||
        !record.evidence_refs.includes(attribution.receipt_ref) ||
        !attribution.basis.trim()
      )
        throw new Error(
          'Observed journey attribution requires a verified observation and explicit link receipt',
        );
      record.attribution = 'observed';
      record.attribution_basis = `${attribution.observation_id}: ${attribution.basis}`;
      record.condition_id = attribution.condition_id;
      record.variant_id = attribution.variant_id;
    } else {
      record.attribution = attribution.kind;
      record.attribution_basis = attribution.basis;
      record.condition_id = null;
      record.variant_id = null;
    }
    append(record);
  }
  const active = history.filter((record) => !superseded.has(record.outcome_id));
  return {
    history,
    active,
    duplicates,
    digest: digest({ history, active_outcome_ids: active.map((o) => o.outcome_id) }),
  };
}

function parseWitness(witness: OutcomeWitness): JsonValue {
  parseOutcomeWitness(witness.receipt, witness.bytes);
  const parsed = parseJSON(witness.bytes);
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    !Object.hasOwn(parsed, 'payload')
  )
    throw new Error('Outcome receipt must contain metadata and payload');
  const body = parsed as Record<string, JsonValue>;
  const { receipt: _receipt, bytes: _bytes, ...metadata } = witness;
  const { payload, ...storedMetadata } = body;
  if (canonicalJSON(metadata) !== canonicalJSON(storedMetadata))
    throw new Error('Outcome metadata is not bound by its receipt bytes');
  return payload!;
}

export interface AggregateOutcome {
  project_id: string;
  metric: string;
  count: number;
  period_start: string;
  period_end: string;
  receipt_ref: string;
  attribution: 'unknown';
}
export function importAggregate(value: AggregateOutcome, projectId: string): AggregateOutcome {
  if (
    Object.keys(value).sort().join() !==
      'attribution,count,metric,period_end,period_start,project_id,receipt_ref' ||
    value.project_id !== projectId ||
    value.attribution !== 'unknown' ||
    !Number.isSafeInteger(value.count) ||
    value.count < 0 ||
    !value.metric ||
    !value.receipt_ref ||
    !Number.isFinite(Date.parse(value.period_start)) ||
    !Number.isFinite(Date.parse(value.period_end)) ||
    Date.parse(value.period_start) >= Date.parse(value.period_end)
  )
    throw new Error('Invalid aggregate-only outcome evidence');
  return structuredClone(value);
}

export function summarizeOutcomes(records: readonly Outcome[]) {
  const superseded = new Set(
    records.flatMap((o) => (o.supersedes_outcome_id ? [o.supersedes_outcome_id] : [])),
  );
  const active = records.filter((o) => !superseded.has(o.outcome_id));
  return {
    succeeded: active.filter((o) => o.result === 'succeeded' && o.eligible === true).length,
    failed: active.filter((o) => o.result === 'failed').length,
    unknown: active.filter((o) => o.result === 'unknown').length,
    observed_attribution: active.filter((o) => o.attribution === 'observed').length,
    limitation:
      'Outcome classes are separate witnesses, not an inferred conversion funnel. A data read does not establish final workflow completion.',
  };
}
