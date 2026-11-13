import Ajv2020 from 'ajv/dist/2020.js';
import { canonicalJSON, digest, parseJSON, sha256 } from '../contracts/json.ts';
import type {
  ArtifactReceipt,
  Capability,
  Dimension,
  JsonValue,
  Judgement,
  Observation,
  Outcome,
  Recipe,
} from '../contracts/types.ts';
import { validateRecord } from '../contracts/validate.ts';
import {
  isSemanticFailure,
  normalizeURL,
  sourceText,
  type CapturedSource,
} from '../evidence/index.ts';
import { parseRecipeWitness } from './input.ts';
export { parseRecipeWitness, parseRecipePrerequisites } from './input.ts';

export interface PredicateContext {
  value: JsonValue | undefined;
  expected: JsonValue;
  sources: readonly CapturedSource[];
  outcomes: readonly Outcome[];
  at: string;
  host: string;
  evidence_refs: string[];
}
export type Predicate = (context: PredicateContext) => Dimension;
export type PredicateRegistry = ReadonlyMap<string, Predicate>;
const result = (
  verdict: Dimension['verdict'],
  reason: string,
  evidence_refs: string[] = [],
): Dimension => ({ verdict, reason, evidence_refs });
function object(value: unknown): value is Record<string, JsonValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function equals({ value, expected, evidence_refs }: PredicateContext): Dimension {
  if (value === undefined) return result('inconclusive', 'No structured result was captured');
  if (isSemanticFailure(value))
    return result('fail', 'The result contains success:false', evidence_refs);
  return result(
    canonicalJSON(value) === canonicalJSON(expected) ? 'pass' : 'fail',
    'Compare the exact structured output with the frozen expectation',
    evidence_refs,
  );
}
function sourceConditions(context: PredicateContext): Dimension {
  if (!Array.isArray(context.expected) || context.expected.length === 0)
    throw new Error('source-conditions expects a nonempty array');
  const refs: string[] = [];
  for (const expected of context.expected) {
    if (
      !object(expected) ||
      typeof expected.source_id !== 'string' ||
      typeof expected.excerpt !== 'string' ||
      !expected.excerpt.trim()
    )
      throw new Error('Invalid source condition');
    const sources = context.sources.filter((s) => s.receipt.source_id === expected.source_id);
    if (sources.length !== 1)
      return result('inconclusive', 'Required source identity is missing or ambiguous', refs);
    const source = sources[0]!,
      text = sourceText(source);
    refs.push(source.receipt.source_id);
    if (text === null) return result('inconclusive', 'Required source was not captured', refs);
    if (
      !source.receipt.captured_at ||
      Date.parse(source.receipt.captured_at) > Date.parse(context.at) ||
      (source.valid_until !== null && Date.parse(source.valid_until) <= Date.parse(context.at))
    )
      return result('inconclusive', 'Source proof is expired or comes from a later snapshot', refs);
    if (
      typeof expected.snapshot_sha256 === 'string' &&
      expected.snapshot_sha256 !== source.receipt.snapshot_sha256
    )
      return result('inconclusive', 'Source snapshot differs from the required snapshot', refs);
    if (!text.includes(expected.excerpt))
      return result('fail', 'Captured source does not contain the required evidence', refs);
  }
  return result(
    'pass',
    'Every required source condition is present in captured current evidence',
    refs,
  );
}
export const defaultPredicates: PredicateRegistry = new Map<string, Predicate>([
  [
    'rows-equal@1',
    (context) =>
      equals({
        ...context,
        value:
          object(context.value) &&
          Object.hasOwn(context.value, 'rows') &&
          !isSemanticFailure(context.value)
            ? context.value.rows
            : context.value,
      }),
  ],
  ['structured-equal@1', equals],
  [
    'fields-equal@1',
    (context) => {
      if (!object(context.expected)) throw new Error('fields-equal expects an object');
      if (context.value === undefined)
        return result('inconclusive', 'No structured result was captured');
      if (!object(context.value) || isSemanticFailure(context.value))
        return result('fail', 'Expected a successful structured object', context.evidence_refs);
      for (const [key, expected] of Object.entries(context.expected)) {
        if (
          !Object.hasOwn(context.value, key) ||
          canonicalJSON(context.value[key]) !== canonicalJSON(expected)
        )
          return result('fail', `Required field differs: ${key}`, context.evidence_refs);
      }
      return result('pass', 'All required fields match', context.evidence_refs);
    },
  ],
  ['source-conditions@1', sourceConditions],
  [
    'outcome-receipt@1',
    (context) => {
      if (
        !object(context.expected) ||
        typeof context.expected.outcome_type !== 'string' ||
        typeof context.expected.predicate_id !== 'string' ||
        typeof context.expected.predicate_version !== 'number'
      )
        throw new Error('Invalid outcome receipt predicate');
      const expected = context.expected;
      const superseded = new Set(
        context.outcomes.flatMap((o) => (o.supersedes_outcome_id ? [o.supersedes_outcome_id] : [])),
      );
      const matches = context.outcomes.filter(
        (o) =>
          !superseded.has(o.outcome_id) &&
          o.outcome_type === expected.outcome_type &&
          o.predicate_id === expected.predicate_id &&
          o.predicate_version === expected.predicate_version &&
          o.host === context.host &&
          o.eligible === true &&
          o.event_time !== null &&
          Date.parse(o.event_time) <= Date.parse(context.at),
      );
      if (!matches.length)
        return result('inconclusive', 'No eligible outcome witness matches predicate and host');
      const witnessed = matches.find(
        (o) =>
          o.result === 'succeeded' &&
          o.evidence_kind !== 'unobserved' &&
          o.evidence_refs.length > 0,
      );
      return witnessed
        ? result(
            'pass',
            'An explicit outcome witness satisfies the predicate',
            witnessed.evidence_refs,
          )
        : result(
            matches.some((o) => o.result === 'failed') ? 'fail' : 'inconclusive',
            'No successful outcome witness',
            matches.flatMap((o) => o.evidence_refs),
          );
    },
  ],
  [
    'service-route@1',
    (context) => {
      if (
        !object(context.expected) ||
        !Array.isArray(context.expected.areas) ||
        typeof context.expected.requested_area !== 'string' ||
        !Array.isArray(context.expected.source_conditions)
      )
        throw new Error('Invalid service-route expectation');
      const proof = sourceConditions({ ...context, expected: context.expected.source_conditions });
      if (proof.verdict !== 'pass') return proof;
      if (!context.expected.areas.includes(context.expected.requested_area))
        return result(
          'fail',
          'Requested area is outside the evidenced service area',
          proof.evidence_refs,
        );
      return reachableRoute(context, proof.evidence_refs);
    },
  ],
  [
    'portfolio-route@1',
    (context) => {
      if (!object(context.expected) || !Array.isArray(context.expected.source_conditions))
        throw new Error('Invalid portfolio-route expectation');
      const proof = sourceConditions({ ...context, expected: context.expected.source_conditions });
      return proof.verdict === 'pass' ? reachableRoute(context, proof.evidence_refs) : proof;
    },
  ],
]);
function reachableRoute(context: PredicateContext, refs: string[]): Dimension {
  if (!object(context.expected) || typeof context.expected.contact_url !== 'string')
    throw new Error('Route predicate needs a contact URL');
  if (context.value === undefined)
    return result('inconclusive', 'Contact route has no captured reachability witness', refs);
  if (!object(context.value) || isSemanticFailure(context.value))
    return result('fail', 'Contact route returned a semantic error', [
      ...refs,
      ...context.evidence_refs,
    ]);
  if (
    context.value.reachable !== true ||
    typeof context.value.url !== 'string' ||
    normalizeURL(context.value.url) !== normalizeURL(context.expected.contact_url)
  )
    return result(
      'fail',
      'Captured route does not match the required reachable contact destination',
      [...refs, ...context.evidence_refs],
    );
  if (!context.evidence_refs.length) return result('inconclusive', 'Reachability has no receipt');
  return result('pass', 'Evidenced route is reachable; no enquiry, booking, or hiring is claimed', [
    ...refs,
    ...context.evidence_refs,
  ]);
}

/** RFC-style quoted CSV fixture parser. It runs no user code and has no I/O capability. */
export function parseCSV(input: string): string[][] {
  if (input.length > 1_000_000) throw new Error('CSV fixture exceeds the byte budget');
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += c;
    } else if (c === '"') {
      if (field || closed) throw new Error('Unexpected CSV quote');
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
      closed = false;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      closed = false;
    } else {
      if (closed) throw new Error('Unexpected text after CSV quote');
      field += c;
    }
  }
  if (quoted) throw new Error('Unterminated CSV quote');
  if (field || row.length || closed) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export interface RecipeWitness {
  value: JsonValue;
  host: string;
  captured_at: string;
  valid_until: string | null;
  evidence_refs: string[];
  input_digest: string;
}
export interface RecipeResult {
  recipe_id: string;
  path: 'discovered' | 'direct_entry';
  eligible: boolean;
  route: string | null;
  readiness: Dimension;
  completion: Dimension;
  value: JsonValue | null;
  is_synthetic: boolean;
}
export interface RunRecipeInput {
  recipe: Recipe;
  path: 'discovered' | 'direct_entry';
  canonical_destination: string;
  /** Only a route actually present in the captured answer is eligible. */
  observation?: Observation;
  discovery_judgement?: Judgement;
  input?: JsonValue;
  sources?: readonly CapturedSource[];
  capabilities?: readonly Capability[];
  outcomes?: readonly Outcome[];
  satisfied_prerequisites?: readonly string[];
  witness?: RecipeWitness;
  artifacts?: readonly ArtifactReceipt[];
  /** Original stored JSON bytes. Required with a witness, so whitespace never changes its binding. */
  witness_bytes?: string;
  at: string;
  registry?: PredicateRegistry;
}

export async function runRecipe(input: RunRecipeInput): Promise<RecipeResult> {
  const recipe = validateRecord('recipe', input.recipe),
    at = Date.parse(input.at);
  if (!Number.isFinite(at)) throw new Error('Recipe evaluation needs an explicit valid timestamp');
  const inconclusive = result('inconclusive', 'No completion witness');
  const base: RecipeResult = {
    recipe_id: recipe.recipe_id,
    path: input.path,
    eligible: false,
    route: null,
    readiness: inconclusive,
    completion: inconclusive,
    value: null,
    is_synthetic:
      recipe.mode === 'fixture' ||
      input.sources?.some((source) => source.receipt.data_provenance === 'synthetic') === true ||
      input.observation?.is_synthetic === true,
  };
  if (recipe.mode === 'live_write' || recipe.requires_authorization)
    return {
      ...base,
      readiness: result(
        'not_applicable',
        'Live writes and authorization-requiring recipes are outside the default executor',
      ),
    };
  const route = normalizeURL(input.canonical_destination);
  if (input.path === 'discovered') {
    const observation = input.observation;
    if (
      !observation ||
      observation.status !== 'valid_answer' ||
      !observation.capture_complete ||
      !observation.answer ||
      observation.answer.sha256 !== sha256(observation.answer.text)
    )
      return {
        ...base,
        readiness: result('inconclusive', 'Discovery has no complete valid answer'),
      };
    const links = observation.answer.text.match(/https?:\/\/[^\s<>"\])]+/g) ?? [];
    const found = links.some((link) => {
      try {
        return normalizeURL(link) === route;
      } catch {
        return false;
      }
    });
    if (!found)
      return {
        ...base,
        readiness: result('fail', 'Discovery did not identify the required route', [
          observation.observation_id,
        ]),
      };
    const judgement = input.discovery_judgement;
    if (!judgement)
      return {
        ...base,
        readiness: result('inconclusive', 'Route presence alone does not establish suitability', [
          observation.observation_id,
        ]),
      };
    validateRecord('judgement', judgement);
    if (
      judgement.observation_id !== observation.observation_id ||
      judgement.input_digest !== digest(observation)
    )
      throw new Error('Discovery judgement does not bind this observation');
    if (
      judgement.dimensions.useful_next_step.verdict !== 'pass' ||
      !['pass', 'not_applicable'].includes(judgement.dimensions.entity_recommended.verdict)
    ) {
      const refused =
        judgement.dimensions.useful_next_step.verdict === 'fail' ||
        judgement.dimensions.entity_recommended.verdict === 'fail';
      return {
        ...base,
        readiness: result(
          refused ? 'fail' : 'inconclusive',
          'Captured route was not established as a suitable recommendation',
          [observation.observation_id],
        ),
      };
    }
  }
  base.eligible = true;
  base.route = route;
  if (recipe.prerequisites.some((p) => !input.satisfied_prerequisites?.includes(p)))
    return {
      ...base,
      readiness: result('inconclusive', 'A declared prerequisite is not established'),
    };
  for (const id of recipe.capability_refs) {
    const capability = input.capabilities?.find(
      (c) => c.capability_id === id && c.project_id === recipe.project_id,
    );
    if (
      !capability ||
      capability.host !== recipe.host ||
      capability.evidence_status !== 'evidenced' ||
      !capability.source_refs.length ||
      (capability.valid_from !== null && Date.parse(capability.valid_from) > at) ||
      (capability.valid_until !== null && Date.parse(capability.valid_until) <= at)
    )
      return {
        ...base,
        readiness: result(
          'inconclusive',
          'Capability is absent, expired, or belongs to a different host',
        ),
      };
    for (const ref of capability.source_refs) {
      const source = input.sources?.find((s) => s.receipt.source_id === ref);
      if (
        !source ||
        sourceText(source) === null ||
        source.receipt.captured_at === null ||
        Date.parse(source.receipt.captured_at) > at ||
        (source.valid_until !== null && Date.parse(source.valid_until) <= at)
      )
        return {
          ...base,
          readiness: result('inconclusive', 'Capability proof is unavailable or stale', [ref]),
        };
    }
  }
  const actualInput = input.input ?? recipe.success_predicate.input;
  const validator = new Ajv2020({ strict: true, allErrors: true }).compile(recipe.input_schema);
  if (!validator(actualInput)) throw new Error('Recipe input does not match its frozen schema');
  const predicate = (input.registry ?? defaultPredicates).get(
    `${recipe.success_predicate.predicate_id}@${recipe.success_predicate.version}`,
  );
  if (!predicate) throw new Error('Unknown versioned recipe predicate');
  let value: JsonValue | undefined;
  let refs: string[] = [];
  if (input.witness) {
    const witness = parseRecipeWitness(input.witness);
    if (
      witness.host !== recipe.host ||
      Date.parse(witness.captured_at) > at ||
      (witness.valid_until !== null && Date.parse(witness.valid_until) <= at) ||
      witness.input_digest !== digest(actualInput)
    )
      return {
        ...base,
        readiness: result(
          'inconclusive',
          'Witness host, snapshot, input, or expiry does not match',
        ),
      };
    if (
      !input.witness_bytes ||
      canonicalJSON(parseJSON(input.witness_bytes)) !== canonicalJSON(witness)
    )
      throw new Error('Recipe witness is not bound to its original bytes');
    const receipt = input.artifacts?.find(
      (a) =>
        witness.evidence_refs.includes(a.artifact_id) &&
        a.sha256 === sha256(input.witness_bytes!) &&
        a.kind === 'recipe_result',
    );
    if (
      !receipt ||
      receipt.captured_at !== witness.captured_at ||
      receipt.is_synthetic !== base.is_synthetic
    )
      throw new Error('Recipe witness needs a matching recipe_result receipt');
    value = witness.value;
    refs = witness.evidence_refs;
  } else if (recipe.mode === 'fixture' && recipe.success_predicate.predicate_id === 'rows-equal') {
    if (!recipe.allowed_tools.includes('fixture.parse_csv') || typeof actualInput !== 'string')
      throw new Error('CSV fixture requires its declared parser tool and string input');
    value = parseCSV(actualInput);
    refs = [recipe.recipe_id];
  }
  const readiness = predicate({
    value,
    expected: recipe.success_predicate.expected,
    sources: input.sources ?? [],
    outcomes: (input.outcomes ?? []).filter(
      (o) =>
        o.project_id === recipe.project_id &&
        (o.recipe_id === null || o.recipe_id === recipe.recipe_id),
    ),
    at: input.at,
    host: recipe.host,
    evidence_refs: refs,
  });
  const completion =
    recipe.mode === 'manual' && readiness.verdict === 'pass'
      ? result(
          'inconclusive',
          'Manual route is ready; the manual task was not observed',
          readiness.evidence_refs,
        )
      : readiness;
  return { ...base, value: value ?? null, readiness, completion };
}

export function summarizeRecipePaths(results: readonly RecipeResult[]) {
  return (['discovered', 'direct_entry'] as const).map((path) => {
    const rows = results.filter((r) => r.path === path),
      eligible = rows.filter((r) => r.eligible);
    return {
      path,
      planned: rows.length,
      eligible: eligible.length,
      completed: eligible.filter((r) => r.completion.verdict === 'pass').length,
      conditional_denominator: eligible.filter((r) =>
        ['pass', 'fail'].includes(r.completion.verdict),
      ).length,
      unknown: eligible.filter((r) => r.completion.verdict === 'inconclusive').length,
    };
  });
}
