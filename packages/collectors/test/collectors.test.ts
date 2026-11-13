import { describe, expect, test } from 'bun:test';
import { canonicalJSON, sha256 } from '../../core/src/contracts/json.ts';
import type { Condition } from '../../core/src/contracts/types.ts';
import type { CollectionContext } from '../src/types.ts';
import { importManualCapture, manualDisplay } from '../src/manual.ts';
import {
  collectGemini,
  geminiPreflight,
  GEMINI_API_REVISION,
  replayGemini,
} from '../src/gemini/index.ts';
import {
  braveParameters,
  createBraveSearchProvider,
  createFixtureSearchProvider,
} from '../src/search.ts';
import { artifact, citationSpans } from '../src/common.ts';
import grounded from '../fixtures/gemini-2026-05-20.json';
import faults from '../fixtures/gemini-faults.json';
import noFeature from '../fixtures/manual-no-feature.json';
import brave from '../fixtures/brave-2023-01-01.json';

const encode = (value: unknown) => new TextEncoder().encode(canonicalJSON(value));
const condition: Condition = {
  condition_id: 'gemini-fixture',
  lane: 'external_observation',
  mode: 'fixture',
  surface: 'gemini_api',
  adapter: 'gemini_interactions',
  adapter_version: '1.0.0',
  provider: 'google',
  model: 'gemini-3.8-flash',
  locale: 'en-US',
  retrieval_mode: 'provider_grounding',
  configuration_digest: '0'.repeat(64),
  qualification: 'fixture_only',
  settings: { api_revision: GEMINI_API_REVISION, max_output_tokens: 256 },
  credential_refs: {},
};
const context: CollectionContext = {
  condition,
  experiment_id: 'experiment-fixture',
  run_id: 'run-fixture',
  slot_id: 'slot-fixture',
  attempt_id: 'attempt-fixture',
  attempt_index: 1,
  started_at: '2026-11-12T00:00:00Z',
};
const manualContext: CollectionContext = {
  ...context,
  condition: {
    ...condition,
    surface: 'google_ai_mode',
    adapter: 'manual_capture',
    provider: null,
    model: null,
    retrieval_mode: 'manual_capture',
    settings: {},
  },
};
const finishedAt = '2026-11-12T00:00:01Z';

function replay(body: unknown, httpStatus = 200, apiRevision = GEMINI_API_REVISION, ctx = context) {
  return replayGemini({ context: ctx, raw: encode(body), httpStatus, apiRevision, finishedAt });
}
function manual(body: unknown, ctx = manualContext) {
  return importManualCapture({ raw: encode(body), context: ctx, importedAt: finishedAt });
}

describe('manual captures', () => {
  test('complete no-feature is valid and does not invent model, usage or authentication', () => {
    const result = manual(noFeature);
    expect(result.observation.status).toBe('valid_no_feature');
    expect(result.observation.capture_complete).toBe(true);
    expect(result.observation.answer).toBeNull();
    expect(result.observation.usage.provider_requests).toBeNull();
    expect(result.observation.usage.observed_total_cost).toBeNull();
    expect(result.limitations).toContain('model_unknown');
  });
  test('missing timestamp/locale and partial screenshots cannot become no-feature measurements', () => {
    for (const patch of [
      { captured_at: null },
      { locale: null },
      { capture_complete: false },
      { artifact_refs: ['missing-screenshot'] },
    ]) {
      const result = manual({ ...noFeature, ...patch });
      expect(result.observation.status).toBe('capture_error');
      expect(result.observation.capture_complete).toBe(false);
    }
  });
  test('capture time and original query are retained privately', () => {
    const capture = {
      ...noFeature,
      feature_present: true,
      answer: '<script>do not execute</script> 😀東京',
      citations: [],
    };
    const ctx = {
      ...manualContext,
      condition: { ...manualContext.condition, mode: 'manual' as const },
    };
    const result = manual(capture, ctx);
    expect(result.observation.status).toBe('valid_answer');
    expect(result.observation.is_synthetic).toBe(false);
    expect(result.artifacts.every((a) => a.receipt.confidentiality === 'private')).toBe(true);
    expect(new TextDecoder().decode(result.artifacts[0].bytes)).toBe(canonicalJSON(capture));
    const display = manualDisplay(result);
    expect(display.text).toContain('&lt;script&gt;');
    expect(display.mapping.answer_sha256).toBe(sha256(capture.answer));
    expect(result.observation.answer?.text).toBe(capture.answer);
  });
  test('UTF16, codepoint and byte spans must end on a character boundary', () => {
    const spans = citationSpans('😀東京');
    expect(spans(2, 4, 'utf16_codeunit')).toEqual({ start: 2, end: 4 });
    expect(spans(1, 3, 'unicode_codepoint')).toEqual({ start: 1, end: 3 });
    expect(spans(4, 10, 'utf8_byte')).toEqual({ start: 4, end: 10 });
    expect(() => spans(1, 4, 'utf16_codeunit')).toThrow();
    expect(() => spans(4, 9, 'utf8_byte')).toThrow();
    const result = manual({
      ...noFeature,
      feature_present: true,
      answer: '😀東京',
      citations: [
        {
          url: 'https://example.com/',
          span_start: 1,
          span_end: 3,
          offset_unit: 'unicode_codepoint',
        },
      ],
    });
    expect(result.observation.answer?.citations[0].offset_unit).toBe('unicode_codepoint');
    expect(result.sources[0].capture_status).toBe('not_captured');
  });
  test('same source digest returns previous binding, while distinct times remain separate', () => {
    const first = manual(noFeature);
    const same = importManualCapture({
      raw: encode(noFeature),
      context: manualContext,
      importedAt: '2026-11-13T00:00:00Z',
      existing: new Map([[first.source_digest, first]]),
    });
    expect(same).toBe(first);
    expect(manual({ ...noFeature, captured_at: '2026-11-13T00:00:00Z' }).source_digest).not.toBe(
      first.source_digest,
    );
    expect(() =>
      importManualCapture({
        raw: encode(noFeature),
        context: { ...manualContext, slot_id: 'another-slot' },
        importedAt: finishedAt,
        existing: new Map([[first.source_digest, first]]),
      }),
    ).toThrow('manual_capture_already_bound');
  });
  test('known locale mismatch, impossible dates and unsafe attachments fail visibly', () => {
    expect(manual({ ...noFeature, locale: 'fr-FR' }).observation.error?.code).toBe(
      'capture_locale_condition_mismatch',
    );
    expect(
      manual({ ...noFeature, captured_at: '2026-02-30T00:00:00Z' }).observation.error?.code,
    ).toBe('invalid_timestamp');
    const attachment = artifact(
      'manual_capture',
      new Uint8Array([1, 2, 3]),
      finishedAt,
      true,
      'image/png',
    );
    const valid = importManualCapture({
      raw: encode({ ...noFeature, artifact_refs: [attachment.receipt.artifact_id] }),
      context: manualContext,
      importedAt: finishedAt,
      attachments: [attachment],
    });
    expect(valid.observation.status).toBe('valid_no_feature');
    const unsafe = { ...attachment, receipt: { ...attachment.receipt, path: '../outside.png' } };
    const denied = importManualCapture({
      raw: encode({ ...noFeature, artifact_refs: [unsafe.receipt.artifact_id] }),
      context: manualContext,
      importedAt: finishedAt,
      attachments: [unsafe],
    });
    expect(denied.observation.error?.code).toBe('unsafe_attachment_path');
    expect(denied.artifacts.length).toBe(1);
  });
  test('surface spoofing, inconsistent no-feature and malformed raw input retain failures', () => {
    expect(manual({ ...noFeature, surface: 'gemini_api' }).observation.status).toBe(
      'capture_error',
    );
    expect(manual({ ...noFeature, surface: 'gemini_consumer' }).observation.status).toBe(
      'capture_error',
    );
    expect(manual({ ...noFeature, answer: 'Contradicts no-feature' }).observation.status).toBe(
      'capture_error',
    );
    const raw = new TextEncoder().encode('{not json');
    const malformed = importManualCapture({ raw, context: manualContext, importedAt: finishedAt });
    expect(malformed.observation.status).toBe('capture_error');
    expect(malformed.artifacts[0].bytes).toEqual(raw);
    expect(manual({ ...noFeature, supersedes_digest: 'a'.repeat(64) }).observation.status).toBe(
      'capture_error',
    );
  });
});

describe('pinned Gemini Interactions', () => {
  test('byte offsets reconcile emoji, accents, non-Latin characters and multiple text blocks', () => {
    const result = replay(grounded);
    expect(result.observation.status).toBe('valid_answer');
    const answer = result.observation.answer!;
    expect(answer.text).toBe('😀 café 東京\nRead source.');
    const first = answer.citations[0],
      second = answer.citations[1];
    expect(
      Buffer.from(answer.text).subarray(first.span_start, first.span_end).toString('utf8'),
    ).toBe('café 東京');
    expect(second.span_start).toBe(18);
    expect(
      Buffer.from(answer.text).subarray(second.span_start, second.span_end).toString('utf8'),
    ).toBe('Read source');
    expect(first.offset_unit).toBe('utf8_byte');
    expect(first.url).toContain('grounding-api-redirect');
    expect(result.sources.every((source) => source.capture_status === 'not_captured')).toBe(true);
    expect(result.observation.usage.search_requests).toBeNull();
    expect(result.observation.usage.observed_total_cost).toBeNull();
    expect(result.observation.usage.input_tokens).toBe(20);
    expect(result.observation.is_synthetic).toBe(true);
    expect(new TextDecoder().decode(result.artifacts[0].bytes)).toContain('preserve_me');
    expect(new TextDecoder().decode(result.artifacts[1].bytes)).toContain(
      'Google suggestions fixture',
    );
  });
  for (const fixture of faults)
    test(fixture.name, () => {
      const result = replay(fixture.body, fixture.http_status);
      expect(String(result.observation.status)).toBe(fixture.expected_status);
      expect(result.artifacts[0].receipt.sha256).toBe(sha256(encode(fixture.body)));
      if (fixture.http_status !== 200) expect(result.observation.answer).toBeNull();
    });
  test('unknown revision, unknown steps and malformed offsets fail without losing raw bytes', () => {
    expect(replay(grounded, 200, '2027-01-01').observation.status).toBe('capture_error');
    const unknown: Record<string, unknown> = structuredClone(grounded);
    unknown.steps = [{ type: 'new_unknown_output', content: 'cannot guess required semantics' }];
    expect(replay(unknown).observation.status).toBe('capture_error');
    const invalid = structuredClone(grounded);
    invalid.steps[3].content![0].annotations![0].start_index = 1;
    expect(replay(invalid).observation.error?.code).toBe('invalid_citation_span');
    expect(replay(invalid).artifacts[0].bytes).toEqual(encode(invalid));
  });
  test('API observations cannot be relabeled consumer, and replay cannot populate live', () => {
    const consumer = { ...context, condition: { ...condition, surface: 'gemini_consumer' } };
    expect(replay(grounded, 200, GEMINI_API_REVISION, consumer).observation.status).toBe(
      'capture_error',
    );
    expect(() =>
      replay(grounded, 200, GEMINI_API_REVISION, {
        ...context,
        condition: { ...condition, mode: 'live' },
      }),
    ).toThrow();
    expect(geminiPreflight({ ...condition, model: 'gemini-flash-latest' }).ready).toBe(false);
  });
  test('live preflight failures need no network or paid call', async () => {
    let reservations = 0;
    const result = await collectGemini({
      context: { ...context, condition: { ...condition, mode: 'live' } },
      prompt: 'never sent',
      credential: '',
      authorizationRef: 'authorized-fixture-test',
      maxOutputTokens: 256,
      allowUnknownSearchCost: true,
      limits: {
        maxRequests: 1,
        maxResponseBytes: 1024,
        timeoutMs: 100,
        reserve: () => {
          reservations++;
          return true;
        },
      },
    });
    expect(result.observation.status).toBe('capture_error');
    expect(result.observation.usage.provider_requests).toBe(0);
    expect(reservations).toBe(0);
  });
});

describe('neutral Brave provider', () => {
  test('closed parameters disable reranking and site operators; runtime extras fail', () => {
    const parameters = braveParameters(
      { query: 'site:example.com query', count: 10, offset: 1 },
      { country: 'US', searchLanguage: 'en', safeSearch: 'strict' },
    );
    expect(parameters.q).toBe('site:example.com query');
    expect(parameters.operators).toBe('false');
    expect(parameters.goggles).toBeUndefined();
    expect(parameters.goggles_id).toBeUndefined();
    expect(parameters.country).toBe('US');
    expect(() =>
      braveParameters(
        { query: 'test', ...{ goggles: 'boost target' } },
        { country: 'US', searchLanguage: 'en', safeSearch: 'strict' },
      ),
    ).toThrow('unknown_field');
    expect(() =>
      braveParameters(
        { query: 'test', offset: 10 },
        { country: 'US', searchLanguage: 'en', safeSearch: 'strict' },
      ),
    ).toThrow();
    expect(() =>
      createBraveSearchProvider({
        credential: '',
        country: 'US',
        searchLanguage: 'en',
        safeSearch: 'strict',
        maxRequests: 1,
        maxResponseBytes: 1024,
        timeoutMs: 100,
        reserve: () => true,
      }),
    ).toThrow();
  });
  test('fixture provider retains rank, raw unknown fields, and untrusted URLs without fetching', async () => {
    const provider = createFixtureSearchProvider([
      { query: 'synthetic café search', raw: encode(brave) },
    ]);
    const result = await provider.search({ query: 'synthetic café search', count: 3, offset: 1 });
    expect(result.provider).toBe('fixture');
    expect(result.is_synthetic).toBe(true);
    expect(result.results.map((item) => item.rank)).toEqual([4, 5, 6]);
    expect(result.results[1].url).toBe('https://example.com/target');
    expect(result.results[2].url).toContain('169.254.169.254');
    expect(new TextDecoder().decode(result.artifacts[0].bytes)).toContain('unknown_future_field');
    expect(result.usage.provider_requests).toBe(0);
  });
});
