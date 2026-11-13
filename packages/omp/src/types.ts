import type {
  ArtifactReceipt,
  Condition,
  Experiment,
  IntentCase,
  JsonValue,
  Observation,
  Slot,
} from '../../core/src/contracts/types.ts';

export interface ModelPrices {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}
export interface RuntimePin {
  release: '18.18.9';
  sourceCommit: '50da2d357039404a81d7c64622740ce13e4c54b4';
  executablePath: '/opt/omp';
  executableSha256: string;
  imageDigest: string;
  dependencyLockSha256: string;
  qualificationPath?: string;
  qualificationSha256?: string;
  provider?: {
    endpoint: string;
    credentialEnv: string;
    credentialRef: string;
    maxRequests: number;
    pricing?: ModelPrices;
    pricingSourceRef?: string;
  };
}
export interface ProviderConfig {
  /** Exact HTTPS OpenAI chat-completions endpoint, never an arbitrary proxy. */
  endpoint: string;
  credential: string;
  credentialRef: string;
  maxRequests: number;
}
export interface HostToolResult {
  content: string;
  isError?: boolean;
  metadata?: Record<string, JsonValue>;
  observedCost?: number;
}
export interface SearchArguments {
  query: string;
  count?: number;
  offset?: number;
}
export interface HostTools {
  search_web(args: SearchArguments, signal: AbortSignal): Promise<HostToolResult>;
  fetch_url(args: { url: string }, signal: AbortSignal): Promise<HostToolResult>;
}
export interface CapturedArtifact {
  id: string;
  kind: ArtifactReceipt['kind'];
  bytes: Uint8Array;
  mediaType: string;
  capturedAt: string;
  isSynthetic: boolean;
}
export interface ToolReceipt {
  sequence: number;
  requestId: string;
  toolCallId: string;
  tool: string;
  arguments: unknown;
  startedAt: string;
  finishedAt: string | null;
  status: 'running' | 'success' | 'error' | 'canceled' | 'budget_exhausted';
  returnedBytes: number;
  sha256: string | null;
  executed: boolean;
  delivered: boolean;
  truncated: boolean;
  adapter: 'intent-lab/omp-host-v1';
  result: HostToolResult | null;
}
export interface StartupAttestation {
  release: string;
  executableSha256: string;
  imageDigest: string;
  protocolVersion: 2;
  capabilities: Record<string, unknown>;
  launchHash: string;
  configHash: string;
  promptHash: string;
  toolSchemaHash: string;
  state: Record<string, unknown>;
  environmentNames: string[];
  credentialReferences: string[];
  isolation: 'docker-network-none-unix-inference-bridge';
  qualified: boolean;
}
export interface ExecuteInput {
  experiment: Experiment;
  condition: Condition;
  intent: IntentCase;
  slot: Slot;
  runId: string;
  attemptId: string;
  attemptIndex: number;
  startedAt?: string;
  runtime: RuntimePin;
  tools: HostTools;
  provider?: ProviderConfig;
  signal?: AbortSignal;
  developerOverride?: boolean;
}
export interface ExecuteResult {
  observation: Observation;
  artifacts: CapturedArtifact[];
  attestation: StartupAttestation | null;
  toolReceipts: ToolReceipt[];
}
export interface QualificationReceipt {
  schema: 'intent-lab.omp-qualification.v1';
  qualified: boolean;
  release: string;
  sourceCommit: string;
  executableSha256: string;
  imageDigest: string;
  architecture: string;
  runtimeVersion: string;
  dependencyLockSha256: string;
  launchHash: string | null;
  configHash: string;
  promptHash: string;
  toolSchemaHash: string;
  protocolCapabilities: Record<string, unknown> | null;
  qualifiedAt: string;
  paidCalls: 0;
  tests: { id: string; passed: boolean; evidence: string[]; detail: string }[];
  artifacts: { path: string; sha256: string }[];
}
