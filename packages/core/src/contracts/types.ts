/* Generated from schemas/intent-lab.schema.json. Run bun run generate:types. */

/**
 * Spec handoff. Cross-record semantics in specs/02-contracts.md are additionally required. Not all internal journal or provider events are modelled here.
 */
export type IntentLabV1DraftInterchangeRecords =
  | Project
  | IntentCase
  | SourceReceipt
  | Capability
  | Recipe
  | Experiment
  | Observation
  | Judgement
  | Outcome
  | WizardState
  | SlotDisposition
  | ArtifactReceipt
  | GradeSet;
export type Id = string;
export type JsonValue =
  | (string | number | boolean | null)
  | JsonValue[]
  | {
      [k: string]: JsonValue;
    };
export type Timestamp = string;
export type Sha256 = string;

export interface Project {
  schema_version: 'intent-lab.v1';
  record_type: 'project';
  project_id: Id;
  name: string;
  goal_mode: 'publisher' | 'personal_research' | 'benchmark';
  project_type:
    'developer_tool' | 'local_service' | 'portfolio' | 'product' | 'docs' | 'research' | 'other';
  entity: Entity | null;
  operator_objective: string;
  audience_job: string;
  audience: string;
  locale: string;
  geography: string | null;
  desired_outcome: string;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  assumptions: Assumption[];
  data_provenance: 'synthetic' | 'operator_supplied' | 'mixed';
  /**
   * @minItems 0
   * @maxItems 10000
   */
  destinations: {
    role: 'home' | 'docs' | 'contact' | 'signup' | 'proof' | 'other';
    url: string;
    source_ref: Id | null;
  }[];
  privacy: {
    retain_raw_operator_transcript: boolean;
    export_policy: 'review_required';
  };
  /**
   * @minItems 0
   * @maxItems 10000
   */
  adapter_refs: string[];
  operator_role: string | null;
}
export interface Entity {
  entity_id: Id;
  name: string;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  aliases: string[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  domains: string[];
}
export interface Assumption {
  field: string;
  value: JsonValue;
  basis: 'operator_declared' | 'inferred' | 'unknown';
  /**
   * @minItems 0
   * @maxItems 10000
   */
  evidence_refs: Id[];
}
export interface IntentCase {
  schema_version: 'intent-lab.v1';
  record_type: 'intent_case';
  case_id: Id;
  family_id: Id;
  variant_id: Id;
  project_id: Id;
  prompt: string;
  cohort: 'task_first' | 'brand_calibration' | 'unsupported_control';
  partition: 'exploratory' | 'development' | 'holdout' | 'control';
  provenance: Provenance;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  constraints: string[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  capability_refs: Id[];
  expected_fit: 'supported' | 'unsupported' | 'conditional' | 'unknown';
}
export interface Provenance {
  kind: 'observed_consented' | 'paraphrase' | 'synthetic_hypothesis';
  /**
   * @minItems 0
   * @maxItems 10000
   */
  evidence_refs: Id[];
  demand_status: 'observed' | 'unknown';
}
export interface SourceReceipt {
  schema_version: 'intent-lab.v1';
  record_type: 'source_receipt';
  source_id: Id;
  kind:
    | 'fixture_snapshot'
    | 'public_document'
    | 'private_document'
    | 'consented_research'
    | 'operator_pointer';
  original_url: string | null;
  captured_at: Timestamp | null;
  capture_status: 'available' | 'denied' | 'unavailable' | 'not_captured';
  snapshot_path: string | null;
  snapshot_sha256: Sha256 | null;
  public_export_eligible: boolean;
  data_provenance: 'synthetic' | 'observed' | 'operator_supplied';
}
export interface Capability {
  schema_version: 'intent-lab.v1';
  record_type: 'capability';
  capability_id: Id;
  project_id: Id;
  entity_id: Id | null;
  claim: string;
  host: string;
  mode: 'read_only' | 'write' | 'manual' | 'none';
  evidence_status: 'declared' | 'evidenced' | 'unknown' | 'contradicted';
  evidence_scope: 'fixture' | 'public' | 'private';
  /**
   * @minItems 0
   * @maxItems 10000
   */
  source_refs: Id[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  limitations: string[];
  valid_from: Timestamp | null;
  valid_until: Timestamp | null;
}
export interface Recipe {
  schema_version: 'intent-lab.v1';
  record_type: 'recipe';
  recipe_id: Id;
  project_id: Id;
  name: string;
  mode: 'fixture' | 'read_only' | 'manual' | 'live_write';
  host: string;
  requires_authorization: boolean;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  capability_refs: Id[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  allowed_tools: string[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  prerequisites: string[];
  /**
   * @minItems 1
   * @maxItems 10000
   */
  steps: [string, ...string[]];
  success_predicate: {
    predicate_id: Id;
    version: number;
    input: JsonValue;
    expected: JsonValue;
  };
  completion_evidence_kind:
    | 'fixture_result'
    | 'server_predicate'
    | 'instrumented_host'
    | 'participant_report'
    | 'unobserved';
  input_schema: {
    [k: string]: JsonValue;
  };
}
export interface Experiment {
  schema_version: 'intent-lab.v1';
  record_type: 'experiment';
  experiment_id: Id | null;
  project_id: Id;
  state: 'draft' | 'frozen';
  frozen_at: Timestamp | null;
  input_digests: {
    [k: string]: Sha256;
  };
  /**
   * @minItems 0
   * @maxItems 10000
   */
  conditions: Condition[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  slots: Slot[];
  budget: Budget;
  retry_policy: {
    max_attempts_per_slot: number;
    selection: 'single_attempt' | 'first_technically_valid';
  };
  parent_experiment_id: Id | null;
  manifest_digest: Sha256 | null;
  data_provenance: 'synthetic' | 'operator_supplied' | 'mixed';
  grader: GraderConfig;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  outcome_specs: OutcomeSpec[];
}
export interface Condition {
  condition_id: Id;
  lane: 'content_recipe' | 'controlled_discovery' | 'external_observation';
  mode: 'fixture' | 'live' | 'manual';
  surface: string;
  adapter: string;
  adapter_version: string;
  provider: string | null;
  model: string | null;
  locale: string;
  retrieval_mode: 'fixture' | 'live_web' | 'direct_entry' | 'provider_grounding' | 'manual_capture';
  configuration_digest: Sha256;
  qualification: 'fixture_only' | 'source_verified' | 'runtime_qualified' | 'unqualified';
  settings: {
    [k: string]: JsonValue;
  };
  credential_refs: {
    [k: string]: string;
  };
}
export interface Slot {
  slot_id: Id;
  case_id: Id;
  variant_id: Id;
  condition_id: Id;
  repetition: number;
}
export interface Budget {
  currency: 'USD';
  /**
   * Omitted means all_services. inference_only reserves full attempt caps and separately bounds keyless search requests; aggregate cost remains unknown.
   */
  cost_scope?: 'all_services' | 'inference_only';
  max_total_cost: number | null;
  cost_limit_kind: 'fixture_zero' | 'provider_cap' | 'controller_dispatch_cap' | 'unknown';
  max_total_attempts: number;
  max_concurrency: number;
  max_wall_time_ms: number;
  max_tool_calls_per_attempt: number;
  max_input_tokens_per_attempt: number | null;
  max_output_tokens_per_attempt: number | null;
  authorization_ref: Id | null;
  max_provider_requests_total: number;
  max_search_requests: number;
  max_judge_calls: number;
  /**
   * @maxItems 100
   */
  pricing_source_refs: Id[];
}
export interface GraderConfig {
  mode: 'deterministic' | 'model' | 'human' | 'fixture_annotation';
  rubric_id: Id;
  rubric_digest: Sha256;
  /**
   * @minItems 7
   * @maxItems 7
   */
  dimensions: [
    (
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    ),
    (
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    ),
    (
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    ),
    (
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    ),
    (
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    ),
    (
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    ),
    (
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    ),
    ...(
      | 'entity_mentioned'
      | 'entity_cited'
      | 'entity_recommended'
      | 'claim_supported'
      | 'useful_next_step'
      | 'recipe_completed'
      | 'user_task_satisfied'
    )[]
  ];
  provider: string | null;
  model: string | null;
  configuration_digest: Sha256;
}
export interface OutcomeSpec {
  outcome_type:
    | 'first_valid_read'
    | 'qualified_enquiry'
    | 'signup_verified'
    | 'recipe_completed'
    | 'first_workflow_complete';
  predicate_id: Id;
  predicate_version: number;
  recipe_id: Id | null;
  witness:
    | 'fixture_result'
    | 'server_predicate'
    | 'instrumented_host'
    | 'participant_report'
    | 'unobserved'
    | 'operator_report';
}
export interface Observation {
  schema_version: 'intent-lab.v1';
  record_type: 'observation';
  observation_id: Id;
  experiment_id: Id;
  run_id: Id;
  slot_id: Id;
  attempt_id: Id;
  attempt_index: number;
  surface: string;
  status:
    | 'valid_answer'
    | 'valid_no_feature'
    | 'task_budget_exhausted'
    | 'provider_error'
    | 'capture_error'
    | 'runner_error'
    | 'canceled';
  started_at: Timestamp;
  finished_at: Timestamp;
  capture_complete: boolean;
  answer: Answer | null;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  receipt_refs: Id[];
  usage: Usage;
  error: {
    class: string;
    code: string;
    message: string;
  } | null;
  is_synthetic: boolean;
}
export interface Answer {
  text: string;
  sha256: Sha256;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  citations: Citation[];
}
export interface Citation {
  source_id: Id;
  url: string;
  span_start: number;
  span_end: number;
  offset_unit: 'unicode_codepoint' | 'utf8_byte' | 'utf16_codeunit';
}
export interface Usage {
  input_tokens: number | null;
  output_tokens: number | null;
  provider_requests: number | null;
  search_requests: number | null;
  observed_total_cost: number | null;
  estimated_total_cost: number | null;
  currency: 'USD';
  pricing_source_ref: Id | null;
}
export interface Judgement {
  schema_version: 'intent-lab.v1';
  record_type: 'judgement';
  judgement_id: Id;
  observation_id: Id;
  rubric_id: Id;
  rubric_digest: Sha256;
  input_digest: Sha256;
  kind: 'deterministic' | 'human' | 'model' | 'fixture_annotation';
  judge: {
    provider: string;
    model: string;
    configuration_digest: Sha256;
  } | null;
  calibration_version: string | null;
  dimensions: {
    entity_mentioned: Dimension;
    entity_cited: Dimension;
    entity_recommended: Dimension;
    claim_supported: Dimension;
    useful_next_step: Dimension;
    recipe_completed: Dimension;
    user_task_satisfied: Dimension;
  };
  is_synthetic: boolean;
  usage: Usage;
}
export interface Dimension {
  verdict: 'pass' | 'fail' | 'inconclusive' | 'not_applicable';
  reason: string;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  evidence_refs: Id[];
}
export interface Outcome {
  schema_version: 'intent-lab.v1';
  record_type: 'outcome';
  outcome_id: Id;
  project_id: Id;
  intent_family_id: Id | null;
  recipe_id: Id | null;
  event_id: Id | null;
  dedupe_key: Id | null;
  actor_key: Id | null;
  event_time: Timestamp | null;
  outcome_type:
    | 'first_valid_read'
    | 'qualified_enquiry'
    | 'signup_verified'
    | 'recipe_completed'
    | 'first_workflow_complete';
  predicate_id: Id;
  predicate_version: number;
  result: 'succeeded' | 'failed' | 'unknown';
  evidence_kind:
    | 'fixture_result'
    | 'server_predicate'
    | 'instrumented_host'
    | 'participant_report'
    | 'unobserved'
    | 'operator_report';
  /**
   * @minItems 0
   * @maxItems 10000
   */
  evidence_refs: Id[];
  attribution: 'observed' | 'inferred' | 'unknown';
  attribution_basis: string | null;
  is_synthetic: boolean;
  host: string | null;
  eligible: boolean | null;
  eligibility_reason: string | null;
  condition_id: Id | null;
  variant_id: Id | null;
  supersedes_outcome_id: Id | null;
  correction_reason: string | null;
}
export interface WizardState {
  schema_version: 'intent-lab.v1';
  record_type: 'wizard_state';
  project_id: Id;
  stage:
    'scope' | 'audience' | 'evidence' | 'outcome' | 'protocol' | 'review' | 'handoff' | 'paused';
  /**
   * @minItems 0
   * @maxItems 10000
   */
  confirmed_fields: string[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  assumptions: Assumption[];
  /**
   * @minItems 0
   * @maxItems 10000
   */
  unknowns: string[];
  next_question: string | null;
  updated_at: Timestamp;
  confirmed_values: {
    [k: string]: JsonValue;
  };
  /**
   * @minItems 0
   * @maxItems 10000
   */
  answered_question_ids: Id[];
}
export interface SlotDisposition {
  schema_version: 'intent-lab.v1';
  record_type: 'slot_disposition';
  experiment_id: Id;
  run_id: Id;
  slot_id: Id;
  /**
   * @minItems 0
   * @maxItems 10000
   */
  attempt_ids: Id[];
  selected_observation_id: Id | null;
  status:
    | 'valid_answer'
    | 'valid_no_feature'
    | 'task_budget_exhausted'
    | 'provider_error'
    | 'capture_error'
    | 'runner_error'
    | 'skipped_budget'
    | 'canceled';
  closed_at: Timestamp;
  reason: string;
}
export interface ArtifactReceipt {
  schema_version: 'intent-lab.v1';
  record_type: 'artifact_receipt';
  artifact_id: Id;
  kind:
    | 'raw_rpc'
    | 'startup_inventory'
    | 'tool_result'
    | 'answer_capture'
    | 'usage_receipt'
    | 'manual_capture'
    | 'production_event'
    | 'recipe_result'
    | 'authorization'
    | 'qualification';
  path: string;
  sha256: Sha256;
  media_type: string;
  captured_at: Timestamp;
  confidentiality: 'private' | 'public_fixture' | 'approved_export';
  is_synthetic: boolean;
}
export interface GradeSet {
  schema_version: 'intent-lab.v1';
  record_type: 'grade_set';
  grade_set_id: Id;
  experiment_id: Id;
  run_id: Id;
  rubric_id: Id;
  rubric_digest: Sha256;
  selected_judgements: {
    [k: string]: Id;
  };
  state: 'partial' | 'complete';
  created_at: Timestamp;
  parent_grade_set_id: Id | null;
}
