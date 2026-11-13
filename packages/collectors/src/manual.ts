import { parseJSON, sha256 } from '../../core/src/contracts/json.ts';
import { validateRecord } from '../../core/src/contracts/validate.ts';
import type { Citation, SourceReceipt } from '../../core/src/contracts/types.ts';
import type {
  CapturedArtifact,
  CollectionContext,
  CollectionResult,
  CollectorCapabilities,
} from './types.ts';
import {
  array,
  artifact,
  CaptureFailure,
  citationSpans,
  citationURL,
  errorCode,
  errorFields,
  exactKeys,
  jsonArtifact,
  object,
  observation,
  sourceFor,
  string,
  timestamp,
  unknownUsage,
} from './common.ts';

export const MANUAL_SURFACES = [
  'gemini_consumer',
  'google_ai_mode',
  'google_ai_overview',
  'chatgpt_consumer',
  'claude_consumer',
  'perplexity_consumer',
  'microsoft_copilot_consumer',
] as const;
export type ManualSurface = (typeof MANUAL_SURFACES)[number];
export interface ManualCapture {
  schema_version: 'intent-lab.manual.v1';
  surface: ManualSurface;
  query: string;
  answer: string | null;
  citations: {
    url: string;
    span_start: number;
    span_end: number;
    offset_unit: Citation['offset_unit'];
  }[];
  captured_at: string | null;
  locale: string | null;
  authenticated: boolean | null;
  personalization: string | null;
  model: string | null;
  feature_present: boolean;
  capture_complete: boolean;
  artifact_refs: string[];
  supersedes_digest?: string;
  correction_reason?: string;
}
export interface ManualImportInput {
  raw: Uint8Array;
  context: CollectionContext;
  importedAt: string;
  attachments?: CapturedArtifact[];
  existing?: ReadonlyMap<string, CollectionResult>;
}
export function manualCapabilities(surface: ManualSurface): CollectorCapabilities {
  if (!MANUAL_SURFACES.includes(surface)) throw new CaptureFailure('unsupported_manual_surface');
  return {
    adapter: 'manual_capture',
    version: '1.0.0',
    surface,
    api_revision: null,
    modes: ['manual', 'fixture'],
    locale_controls: [],
    observable_fields: ['operator_capture'],
    credential_refs: [],
    retries: 0,
    provider_search_count: 'unknown',
    cost_observability: 'unknown',
    qualification: 'source_verified',
    evidence_completeness: 'operator_declared',
    capture_limits: { max_response_bytes: 4_194_304, max_citations: 10_000 },
    qualification_receipt: null,
  };
}
export function importManualCapture(input: ManualImportInput): CollectionResult {
  const { context, raw } = input;
  const source_digest = sha256(raw);
  const previous = input.existing?.get(source_digest);
  if (previous) {
    if (
      previous.observation.run_id !== context.run_id ||
      previous.observation.slot_id !== context.slot_id ||
      previous.observation.experiment_id !== context.experiment_id
    )
      throw new CaptureFailure('manual_capture_already_bound');
    return previous;
  }
  const finishedAt = timestamp(input.importedAt);
  const synthetic = context.condition.mode === 'fixture';
  const artifacts = [artifact('manual_capture', raw, finishedAt, synthetic)];
  const limitations: string[] = [];
  const sources: SourceReceipt[] = [];
  try {
    if (
      !['manual', 'fixture'].includes(context.condition.mode) ||
      context.condition.lane !== 'external_observation' ||
      context.condition.retrieval_mode !== 'manual_capture' ||
      context.condition.adapter !== 'manual_capture' ||
      context.condition.adapter_version !== '1.0.0'
    )
      throw new CaptureFailure('manual_condition_mismatch');
    if (raw.byteLength > 4_194_304) throw new CaptureFailure('manual_capture_too_large');
    const capture = object(parseJSON(raw));
    exactKeys(capture, [
      'schema_version',
      'surface',
      'query',
      'answer',
      'citations',
      'captured_at',
      'locale',
      'authenticated',
      'personalization',
      'model',
      'feature_present',
      'capture_complete',
      'artifact_refs',
      'supersedes_digest',
      'correction_reason',
    ]);
    if (capture.schema_version !== 'intent-lab.manual.v1')
      throw new CaptureFailure('manual_revision_mismatch');
    if (
      !MANUAL_SURFACES.some((surface) => surface === capture.surface) ||
      capture.surface !== context.condition.surface
    )
      throw new CaptureFailure('manual_surface_mismatch');
    if (!string(capture.query, 16_384).trim()) throw new CaptureFailure('missing_original_query');
    if (
      typeof capture.feature_present !== 'boolean' ||
      typeof capture.capture_complete !== 'boolean'
    )
      throw new CaptureFailure('missing_capture_state');
    if (capture.captured_at == null) limitations.push('capture_timestamp_unknown');
    else timestamp(capture.captured_at);
    if (capture.locale == null) limitations.push('capture_locale_unknown');
    else if (!string(capture.locale, 128).trim() || capture.locale !== context.condition.locale)
      throw new CaptureFailure('capture_locale_condition_mismatch');
    if (capture.authenticated == null) limitations.push('authentication_context_unknown');
    else if (typeof capture.authenticated !== 'boolean')
      throw new CaptureFailure('invalid_authentication_context');
    if (capture.personalization == null) limitations.push('personalization_context_unknown');
    else string(capture.personalization, 4096);
    if (capture.model == null) limitations.push('model_unknown');
    else {
      string(capture.model, 256);
      if (context.condition.model !== null && capture.model !== context.condition.model)
        throw new CaptureFailure('capture_model_condition_mismatch');
    }
    if ((capture.supersedes_digest == null) !== (capture.correction_reason == null))
      throw new CaptureFailure('correction_requires_lineage_and_reason');
    if (capture.supersedes_digest != null) {
      if (
        !/^[a-f0-9]{64}$/.test(string(capture.supersedes_digest, 64)) ||
        !string(capture.correction_reason, 4096).trim()
      )
        throw new CaptureFailure('invalid_correction');
    }
    const answer = capture.answer === null ? null : string(capture.answer);
    const citations: Citation[] = [];
    const spans = citationSpans(answer ?? '');
    const sourceIds = new Set<string>();
    for (const item of array(capture.citations)) {
      const cite = object(item);
      exactKeys(cite, ['url', 'span_start', 'span_end', 'offset_unit']);
      if (
        !['unicode_codepoint', 'utf8_byte', 'utf16_codeunit'].includes(
          string(cite.offset_unit, 32),
        ) ||
        answer === null
      )
        throw new CaptureFailure('invalid_manual_citation');
      const unit = cite.offset_unit as Citation['offset_unit'];
      const span = spans(cite.span_start, cite.span_end, unit);
      const url = citationURL(cite.url);
      const source = sourceFor(url, synthetic, true);
      if (!sourceIds.has(source.source_id)) {
        sourceIds.add(source.source_id);
        sources.push(source);
      }
      citations.push({
        source_id: source.source_id,
        url,
        span_start: span.start,
        span_end: span.end,
        offset_unit: unit,
      });
    }
    const references = array(capture.artifact_refs, 100).map((value) => string(value, 256));
    let attachmentBytes = 0;
    for (const attachment of input.attachments ?? []) {
      const receipt = validateRecord('artifact_receipt', attachment.receipt);
      attachmentBytes += attachment.bytes.byteLength;
      if (attachmentBytes > 16_777_216) throw new CaptureFailure('attachment_byte_limit');
      if (
        !/^[a-zA-Z0-9_./-]+$/.test(receipt.path) ||
        receipt.path.startsWith('/') ||
        receipt.path.split('/').some((part) => !part || part === '.' || part === '..')
      )
        throw new CaptureFailure('unsafe_attachment_path');
      if (!references.includes(receipt.artifact_id))
        throw new CaptureFailure('unreferenced_attachment');
      if (
        sha256(attachment.bytes) !== receipt.sha256 ||
        receipt.is_synthetic !== synthetic ||
        receipt.confidentiality !== (synthetic ? 'public_fixture' : 'private')
      )
        throw new CaptureFailure('attachment_identity_mismatch');
      if (artifacts.some((item) => item.receipt.artifact_id === receipt.artifact_id))
        throw new CaptureFailure('duplicate_attachment');
      artifacts.push({ receipt, bytes: attachment.bytes });
    }
    if (references.some((ref) => !artifacts.some((a) => a.receipt.artifact_id === ref)))
      limitations.push('attachment_missing');
    if (!capture.capture_complete) limitations.push('operator_reports_partial_capture');
    if (capture.feature_present && !answer?.trim()) limitations.push('answer_text_missing');
    if (!capture.feature_present && (answer !== null || citations.length))
      throw new CaptureFailure('no_feature_contains_answer');
    const complete = !limitations.some((code) =>
      [
        'capture_timestamp_unknown',
        'capture_locale_unknown',
        'attachment_missing',
        'operator_reports_partial_capture',
        'answer_text_missing',
      ].includes(code),
    );
    artifacts.push(
      jsonArtifact(
        'manual_capture',
        {
          source_digest,
          parser: 'manual_capture@1.0.0',
          imported_at: finishedAt,
          limitations,
          captured_at: capture.captured_at ?? null,
          locale: capture.locale ?? null,
          model: capture.model ?? null,
          authenticated: capture.authenticated ?? null,
          personalization: capture.personalization ?? null,
          supersedes_digest: capture.supersedes_digest ?? null,
          correction_reason: capture.correction_reason ?? null,
        },
        finishedAt,
        synthetic,
      ),
    );
    return {
      source_digest,
      artifacts,
      sources,
      limitations,
      observation: observation(
        context,
        {
          status: complete
            ? capture.feature_present
              ? 'valid_answer'
              : 'valid_no_feature'
            : 'capture_error',
          capture_complete: complete,
          answer: answer === null ? null : { text: answer, sha256: sha256(answer), citations },
          usage: unknownUsage(),
          error: complete ? null : errorFields('partial_manual_capture'),
        },
        artifacts,
        finishedAt,
        `manual:${source_digest}`,
      ),
    };
  } catch (error) {
    const code = errorCode(error);
    return {
      source_digest,
      artifacts,
      sources: [],
      limitations: [...limitations, code],
      observation: observation(
        context,
        {
          status: 'capture_error',
          capture_complete: false,
          answer: null,
          usage: unknownUsage(),
          error: errorFields(code),
        },
        artifacts,
        finishedAt,
        `manual:${source_digest}`,
      ),
    };
  }
}
/** Display-only transformation; citation offsets continue to address the private original, not this text. */
export function manualDisplay(result: CollectionResult): {
  text: string;
  mapping: {
    source_digest: string;
    answer_sha256: string | null;
    display_sha256: string;
    transform: 'html-escape-v1';
  };
} {
  const text = (result.observation.answer?.text ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );
  return {
    text,
    mapping: {
      source_digest: result.source_digest,
      answer_sha256: result.observation.answer?.sha256 ?? null,
      display_sha256: sha256(text),
      transform: 'html-escape-v1',
    },
  };
}
