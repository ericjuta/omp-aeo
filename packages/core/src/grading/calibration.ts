import { canonicalJSON, digest, parseJSON, sha256 } from '../contracts/json.ts';
import type { ArtifactReceipt, Dimension, Judgement } from '../contracts/types.ts';
import { validateRecord } from '../contracts/validate.ts';
import { dimensions, type DimensionName } from './index.ts';

export interface CalibrationExample {
  example_id: string;
  domain: 'developer_docs' | 'local_service' | 'portfolio';
  scenario: string;
  prompt: string;
  answer: string;
  source_text: string | null;
  proof_status: 'current' | 'expired' | 'denied' | 'missing';
  proposed_labels: Record<DimensionName, Dimension['verdict']>;
  rationale: string;
}
export interface CalibrationCorpus {
  version: string;
  status: 'proposed';
  provenance: 'authored_synthetic';
  human_review: null;
  examples: CalibrationExample[];
}
export interface HumanCalibrationReview {
  version: string;
  corpus_digest: string;
  reviewer: string;
  reviewed_at: string;
  /** Reference to an actual retained human review receipt, not model agreement. */
  receipt_ref: string;
  labels: Record<string, Record<DimensionName, Dimension['verdict']>>;
}
export type CalibrationPredictions = Record<string, Record<DimensionName, Dimension['verdict']>>;
export interface CalibrationDimension {
  dimension: DimensionName;
  total: number;
  scored: number;
  disagreements: number;
  inconclusive: number;
  disagreement_rate: number | null;
  inconclusive_rate: number | null;
}
function validateCorpus(corpus: CalibrationCorpus): void {
  const ids = new Set(corpus.examples.map((e) => e.example_id));
  if (
    corpus.status !== 'proposed' ||
    corpus.human_review !== null ||
    corpus.provenance !== 'authored_synthetic' ||
    corpus.examples.length < 24 ||
    ids.size !== corpus.examples.length
  )
    throw new Error('Calibration requires at least 24 distinct proposed synthetic examples');
  if (
    ['developer_docs', 'local_service', 'portfolio'].some(
      (domain) => !corpus.examples.some((e) => e.domain === domain),
    )
  )
    throw new Error('Calibration requires all three domains');
}
function validateLabels(corpus: CalibrationCorpus, labels: CalibrationPredictions): void {
  if (
    Object.keys(labels).length !== corpus.examples.length ||
    Object.keys(labels).some((id) => !corpus.examples.some((e) => e.example_id === id))
  )
    throw new Error('Calibration labels must cover the exact corpus');
  for (const example of corpus.examples) {
    const row = labels[example.example_id];
    if (
      !row ||
      Object.keys(row).length !== 7 ||
      dimensions.some(
        (key) => !['pass', 'fail', 'inconclusive', 'not_applicable'].includes(row[key]),
      )
    )
      throw new Error('Calibration labels require all seven four-state dimensions');
  }
}
export function compareCalibration(
  corpus: CalibrationCorpus,
  predictions: CalibrationPredictions,
  human?: HumanCalibrationReview,
): {
  basis: 'proposed_not_human' | 'human_review';
  corpus_digest: string;
  dimensions: CalibrationDimension[];
} {
  validateCorpus(corpus);
  validateLabels(corpus, predictions);
  if (
    human &&
    (human.corpus_digest !== digest(corpus) ||
      !human.reviewer.trim() ||
      !human.receipt_ref.trim() ||
      !Number.isFinite(Date.parse(human.reviewed_at)))
  )
    throw new Error('Human calibration receipt does not bind this corpus');
  const expected =
    human?.labels ??
    Object.fromEntries(corpus.examples.map((e) => [e.example_id, e.proposed_labels]));
  validateLabels(corpus, expected);
  return {
    basis: human ? 'human_review' : 'proposed_not_human',
    corpus_digest: digest(corpus),
    dimensions: dimensions.map((key) => {
      let scored = 0,
        disagreements = 0,
        inconclusive = 0;
      for (const example of corpus.examples) {
        const prediction = predictions[example.example_id]![key];
        if (prediction === 'inconclusive') inconclusive++;
        if (expected[example.example_id]![key] !== 'not_applicable') {
          scored++;
          if (prediction !== expected[example.example_id]![key]) disagreements++;
        }
      }
      return {
        dimension: key,
        total: corpus.examples.length,
        scored,
        disagreements,
        inconclusive,
        disagreement_rate: scored ? disagreements / scored : null,
        inconclusive_rate: corpus.examples.length ? inconclusive / corpus.examples.length : null,
      };
    }),
  };
}
export interface CalibrationPredictionReceipt {
  artifact: ArtifactReceipt;
  bytes: string;
  judge: NonNullable<Judgement['judge']>;
  rubric_digest: string;
}
/** This is a pilot policy gate, not a claim of universal judge accuracy. */
export function qualifyCalibration(
  corpus: CalibrationCorpus,
  predictions: CalibrationPredictions,
  human: HumanCalibrationReview | undefined,
  policy: {
    max_disagreement_rate: number;
    max_inconclusive_rate: number;
    prediction_receipt?: CalibrationPredictionReceipt;
  },
) {
  if (
    [policy.max_disagreement_rate, policy.max_inconclusive_rate].some(
      (n) => !Number.isFinite(n) || n < 0 || n > 1,
    )
  )
    throw new Error('Calibration thresholds must be finite fractions');
  const comparison = compareCalibration(corpus, predictions, human);
  const evidence = policy.prediction_receipt;
  if (evidence) {
    const artifact = validateRecord('artifact_receipt', evidence.artifact);
    const expected = {
      version: 'intent-lab-calibration-predictions-v1',
      corpus_digest: digest(corpus),
      judge: evidence.judge,
      rubric_digest: evidence.rubric_digest,
      predictions,
    };
    if (
      artifact.kind !== 'qualification' ||
      artifact.sha256 !== sha256(evidence.bytes) ||
      canonicalJSON(parseJSON(evidence.bytes)) !== canonicalJSON(expected)
    )
      throw new Error('Calibration prediction receipt is not bound to these labels and judge');
  }
  return {
    ...comparison,
    qualified:
      Boolean(human && evidence) &&
      comparison.dimensions.every(
        (row) =>
          row.disagreement_rate !== null &&
          row.disagreement_rate <= policy.max_disagreement_rate &&
          row.inconclusive_rate !== null &&
          row.inconclusive_rate <= policy.max_inconclusive_rate,
      ),
    judge: evidence?.judge ?? null,
    rubric_digest: evidence?.rubric_digest ?? null,
    limitation: !human
      ? 'Proposed labels are not human calibration. Public semantic claims remain blocked.'
      : !evidence
        ? 'Human labels alone do not establish measured judge agreement; a bound prediction receipt is required.'
        : 'Human-reviewed pilot corpus and receipt-bound judge only; not universal judge accuracy.',
  };
}
