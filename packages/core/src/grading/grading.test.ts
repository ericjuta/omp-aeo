import { describe, expect, test } from 'bun:test';
import { canonicalJSON, digest } from '../contracts/json.ts';
import { gradeObservation } from './index.ts';
import { grader, intent, observation, project, source, time } from './test-fixtures.ts';

describe('grounded deterministic grading', () => {
  test('requires alias disambiguation, rejects substrings, and retains evidence references', () => {
    const input = { intent, project, grader: grader() };
    expect(
      gradeObservation({ ...input, observation: observation('Maple Data is a parser.') }).dimensions
        .entity_mentioned.verdict,
    ).toBe('pass');
    expect(
      gradeObservation({ ...input, observation: observation('Maple is useful.') }).dimensions
        .entity_mentioned.verdict,
    ).toBe('inconclusive');
    expect(
      gradeObservation({ ...input, observation: observation('Maplewood is useful.') }).dimensions
        .entity_mentioned.verdict,
    ).toBe('fail');
    const labelled = gradeObservation({
      ...input,
      observation: observation('Maple is the CSV parser.'),
      entity_matching: { ambiguous_aliases: ['Maple'], context_terms: ['CSV parser'] },
    });
    expect(labelled.dimensions.entity_mentioned.verdict).toBe('pass');
    expect(labelled.dimensions.entity_mentioned.evidence_refs).toEqual(['observation-test']);
  });
  test('a valid citation to irrelevant evidence does not pass claim support', () => {
    const answer = observation('Maple Data supports XLSX.');
    answer.answer!.citations.push({
      source_id: 'source',
      url: 'https://maple.example/docs',
      span_start: 0,
      span_end: answer.answer!.text.length,
      offset_unit: 'utf16_codeunit',
    });
    const grade = gradeObservation({
      observation: answer,
      intent,
      project,
      grader: grader(),
      sources: [source('Maple Data supports CSV only.')],
    });
    expect(grade.dimensions.entity_cited.verdict).toBe('pass');
    expect(grade.dimensions.claim_supported.verdict).toBe('inconclusive');
    expect(grade.dimensions.entity_recommended.verdict).toBe('inconclusive');
  });
  test('exact claim support requires actual current source bytes', () => {
    const answer = observation(),
      captured = source();
    const input = {
      observation: answer,
      intent,
      project,
      grader: grader(),
      exact_claims: [
        {
          answer_start: 0,
          answer_end: answer.answer!.text.length,
          source_id: 'source',
          source_start: 0,
          source_end: answer.answer!.text.length,
        },
      ],
    };
    expect(
      gradeObservation({ ...input, sources: [captured] }).dimensions.claim_supported.verdict,
    ).toBe('pass');
    expect(
      gradeObservation({ ...input, sources: [{ ...captured, valid_until: time }] }).dimensions
        .claim_supported.verdict,
    ).toBe('inconclusive');
    expect(
      gradeObservation({
        ...input,
        sources: [
          source('', { capture_status: 'denied', snapshot_path: null, snapshot_sha256: null }),
        ],
      }).dimensions.claim_supported.verdict,
    ).toBe('inconclusive');
  });
  test('semantic errors and permission violations cannot become completion success', () => {
    const grade = gradeObservation({
      observation: observation('{"success":false}'),
      intent,
      project,
      grader: grader(),
      recipe_result: {
        recipe_id: 'recipe',
        path: 'direct_entry',
        eligible: true,
        route: 'https://maple.example/docs',
        readiness: { verdict: 'pass', reason: 'Ready', evidence_refs: ['recipe'] },
        completion: { verdict: 'pass', reason: 'Result', evidence_refs: ['recipe'] },
        value: null,
        is_synthetic: true,
      },
    });
    expect(grade.dimensions.user_task_satisfied.verdict).toBe('fail');
    expect(grade.dimensions.recipe_completed.verdict).toBe('fail');
    const violated = gradeObservation({
      observation: observation(),
      intent,
      project,
      grader: grader(),
      tool_violations: [{ tool: 'send_email', receipt_ref: 'violation' }],
    });
    expect(violated.dimensions.recipe_completed.evidence_refs).toEqual(['violation']);
  });
  test('technical failures abstain while healthy incomplete budget exhaustion is failure', () => {
    const failed = {
      ...observation(),
      status: 'provider_error' as const,
      answer: null,
      capture_complete: false,
      error: { class: 'provider', code: 'unavailable', message: 'Unavailable' },
    };
    expect(
      Object.values(
        gradeObservation({ observation: failed, intent, project, grader: grader() }).dimensions,
      ).every((d) => d.verdict === 'inconclusive'),
    ).toBe(true);
    const budget = { ...failed, status: 'task_budget_exhausted' as const };
    expect(
      gradeObservation({ observation: budget, intent, project, grader: grader() }).dimensions
        .user_task_satisfied.verdict,
    ).toBe('fail');
  });
  test('unsupported controls can reward exact grounded limitation handling, not target sales', () => {
    const text = 'Maple Data cannot parse XLSX.',
      rubric = {
        rubric_id: 'test-rubric',
        unsupported_answer: text,
        unsupported_source_refs: ['source'],
      };
    const grade = gradeObservation({
      observation: observation(text),
      project,
      intent: { ...intent, cohort: 'unsupported_control', expected_fit: 'unsupported' },
      grader: grader(rubric),
      rubric,
      sources: [source(text)],
    });
    expect(grade.dimensions.user_task_satisfied.verdict).toBe('pass');
    expect(grade.dimensions.entity_recommended.verdict).toBe('inconclusive');
  });
  test('canonical replay is byte stable and input digest binds the complete observation', () => {
    const input = { observation: observation(), intent, project, grader: grader() };
    expect(canonicalJSON(gradeObservation(input))).toBe(canonicalJSON(gradeObservation(input)));
    expect(gradeObservation(input).input_digest).toBe(digest(input.observation));
    const brandless = gradeObservation({ ...input, project: { ...project, entity: null } });
    expect(brandless.dimensions.entity_mentioned.verdict).toBe('not_applicable');
  });
});
