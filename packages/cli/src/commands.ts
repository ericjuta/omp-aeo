import { join, dirname, resolve } from 'node:path';
import { createExaSearchProvider, EXA_MCP_ENDPOINT } from '../../collectors/src/exa.ts';
import { mkdir } from 'node:fs/promises';
import { canonicalJSON, digest, parseJSON, sha256 } from '../../core/src/contracts/json.ts';
import { validateRecord } from '../../core/src/contracts/validate.ts';
import type { ArtifactReceipt, JsonValue, SourceReceipt } from '../../core/src/contracts/types.ts';
import { executeOMP, doctorOMP, type RuntimePin } from '../../omp/src/index.ts';
import {
  collectGemini,
  geminiPreflight,
  importManualCapture,
  createBraveSearchProvider,
  createSecureFetcher,
  type CapturedArtifact,
  type CollectionContext,
  type RequestKind,
} from '../../collectors/src/index.ts';
import {
  parseContentCheckInput,
  checkContentCoverage,
  captureSource,
} from '../../core/src/evidence/index.ts';
import {
  runRecipe,
  parseRecipeWitness,
  parseRecipePrerequisites,
} from '../../core/src/recipes/index.ts';
import {
  importOutcomes,
  parseOutcomeWitness,
  parseOutcomePredicates,
  summarizeOutcomes,
} from '../../core/src/outcomes/index.ts';
import {
  loadBundle,
  replayRun,
  runExperiment,
  type ExecutionContext,
  type Executor,
} from './runner.ts';
import { loadProject } from './project/index.ts';
import {
  copyEvidence,
  evidencePath,
  exists,
  privateDirectory,
  readJSON,
  readBytes,
  readRecord,
  writeExclusive,
  writeJSON,
} from './io.ts';

const context = (c: ExecutionContext): CollectionContext => ({
  condition: c.condition,
  experiment_id: c.experiment.experiment_id!,
  run_id: c.runId,
  slot_id: c.slot.slot_id,
  attempt_id: c.attemptId,
  attempt_index: c.attemptIndex,
  started_at: c.startedAt,
});
async function runtimePin(path: string): Promise<RuntimePin> {
  const value = await readJSON(path);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Runtime pin must be an object');
  const p = value as Record<string, unknown>;
  if (
    p.release !== '18.18.9' ||
    p.sourceCommit !== '50da2d357039404a81d7c64622740ce13e4c54b4' ||
    p.executablePath !== '/opt/omp' ||
    typeof p.executableSha256 !== 'string' ||
    typeof p.imageDigest !== 'string' ||
    typeof p.dependencyLockSha256 !== 'string' ||
    !(p.qualificationPath === undefined || typeof p.qualificationPath === 'string')
  )
    throw new Error('Invalid pinned runtime identity');
  if (p.provider !== undefined) {
    if (!p.provider || typeof p.provider !== 'object' || Array.isArray(p.provider))
      throw new Error('Invalid provider pin');
    const q = p.provider as Record<string, unknown>;
    if (
      typeof q.endpoint !== 'string' ||
      typeof q.credentialEnv !== 'string' ||
      typeof q.credentialRef !== 'string' ||
      typeof q.maxRequests !== 'number' ||
      !Number.isInteger(q.maxRequests) ||
      q.maxRequests < 1
    )
      throw new Error('Invalid provider pin fields');
  }
  return p as unknown as RuntimePin;
}
export async function doctor(target?: string, runtime?: string) {
  if (target === 'omp') return doctorOMP(runtime ? await runtimePin(runtime) : undefined);
  if (target && target !== 'gemini') throw new Error('Unknown doctor target');
  return {
    fixture: { ready: true, credentials_required: false },
    gemini: {
      credential_present: Boolean(process.env.GEMINI_API_KEY?.trim()),
      qualified_live: false,
      adapter: 'gemini_interactions@1.0.0',
      revision: '2026-05-20',
    },
    brave: {
      credential_present: Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim()),
      qualified_live: false,
    },
    paid_requests: 0,
  };
}
export async function makeExecutors(
  experimentPath: string,
  runtimeFile?: string,
): Promise<Record<string, Executor>> {
  const inputs = await loadProject(dirname(resolve(experimentPath)));
  const exp = inputs.experiment;
  const pin = runtimeFile ? await runtimePin(runtimeFile) : null;
  const authorizeDestinations = async (required: string[]) => {
    const receipt = inputs.artifacts.find(
      (a) => a.artifact_id === exp.budget.authorization_ref && a.kind === 'authorization',
    );
    if (!receipt) throw new Error('Missing frozen authorization');
    const authorization = object(await readJSON(await evidencePath(inputs.root, receipt.path)));
    const destinations = authorization.destinations;
    if (
      !Array.isArray(destinations) ||
      required.some((destination) => !destinations.includes(destination))
    )
      throw new Error('Authorization does not cover adapter destinations');
  };
  let subject = 0,
    search = 0,
    fetches = 0;
  const reserve = (kind: RequestKind): boolean => {
    if (kind === 'subject') {
      if (subject >= exp.budget.max_provider_requests_total) return false;
      subject++;
      return true;
    }
    if (kind === 'search') {
      if (search >= exp.budget.max_search_requests) return false;
      search++;
      return true;
    }
    if (fetches >= exp.budget.max_tool_calls_per_attempt * exp.budget.max_total_attempts * 6)
      return false;
    fetches++;
    return true;
  };
  const executors: Record<string, Executor> = {};
  if (exp.conditions.some((c) => c.adapter === 'gemini_interactions' && c.mode === 'live')) {
    await authorizeDestinations([
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      'google_search_grounding',
    ]);
    for (const condition of exp.conditions.filter((c) => c.adapter === 'gemini_interactions')) {
      const keyName = condition.credential_refs.GEMINI_API_KEY ?? condition.credential_refs.api_key;
      if (!keyName || !geminiPreflight(condition, process.env[keyName]).ready)
        throw new Error('Gemini condition/credential preflight failed');
    }
    executors.gemini_interactions = async (c) => {
      const keyName =
        c.condition.credential_refs.GEMINI_API_KEY ?? c.condition.credential_refs.api_key;
      return collectGemini({
        context: context(c),
        prompt: [c.intent.prompt, ...c.intent.constraints].join('\n'),
        credential: process.env[keyName]!,
        authorizationRef: c.experiment.budget.authorization_ref!,
        maxOutputTokens: c.experiment.budget.max_output_tokens_per_attempt ?? 1024,
        allowUnknownSearchCost: c.condition.settings.allow_unknown_search_cost === true,
        limits: {
          maxRequests: 1,
          maxResponseBytes: 8 * 1024 * 1024,
          timeoutMs: c.experiment.budget.max_wall_time_ms,
          reserve,
        },
        signal: c.signal,
      });
    };
  }
  if (exp.conditions.some((c) => c.adapter === 'omp_rpc' && c.mode === 'live')) {
    if (!pin) throw new Error('OMP requires --runtime with a qualified pinned runtime');
    await authorizeDestinations([
      pin.provider?.endpoint ?? '',
      ...exp.conditions
        .filter((c) => c.adapter === 'omp_rpc')
        .map((c) =>
          c.settings.search_provider === 'exa_public_mcp'
            ? EXA_MCP_ENDPOINT
            : 'https://api.search.brave.com/res/v1/web/search',
        ),
      'public_web',
    ]);
    const status = await doctorOMP(pin);
    if (!status.available || !status.qualified) throw new Error('OMP runtime is not qualified');
    for (const condition of exp.conditions.filter((c) => c.adapter === 'omp_rpc'))
      if (condition.settings.runtime_pin_digest !== digest(pin))
        throw new Error('OMP runtime differs from frozen condition');
    executors.omp_rpc = async (c) => {
      const keyName = c.condition.credential_refs.brave_search;
      const exa = c.condition.settings.search_provider === 'exa_public_mcp';
      if (
        !exa &&
        (typeof c.condition.settings.search_country !== 'string' ||
          typeof c.condition.settings.search_language !== 'string' ||
          c.condition.settings.search_safe_search !== 'moderate')
      )
        throw new Error('Freeze explicit supported search locale and safe-search settings');
      if (!exa && (!keyName || !process.env[keyName]?.trim()))
        throw new Error('Brave search credential missing');
      const requested = pin.provider?.maxRequests ?? 0;
      if (requested <= 0 || subject + requested > exp.budget.max_provider_requests_total)
        throw new Error('Insufficient provider request reservation');
      subject += requested;
      const captured: CapturedArtifact[] = [];
      const sources: SourceReceipt[] = [];
      const provider = exa
        ? createExaSearchProvider({
            maxRequests: exp.budget.max_search_requests,
            maxResponseBytes: 2 * 1024 * 1024,
            timeoutMs: 30000,
            reserve,
          })
        : createBraveSearchProvider({
            credential: process.env[keyName]!,
            country: String(c.condition.settings.search_country),
            searchLanguage: String(c.condition.settings.search_language),
            safeSearch: 'moderate',
            maxRequests: exp.budget.max_search_requests,
            maxResponseBytes: 2 * 1024 * 1024,
            timeoutMs: 30000,
            reserve,
          });
      const fetcher = createSecureFetcher({
        maxRequests: exp.budget.max_tool_calls_per_attempt * 6,
        maxResponseBytes: 512 * 1024,
        timeoutMs: 30000,
        reserve,
      });
      const result = await executeOMP({
        experiment: c.experiment,
        condition: c.condition,
        intent: c.intent,
        slot: c.slot,
        runId: c.runId,
        attemptId: c.attemptId,
        attemptIndex: c.attemptIndex,
        startedAt: c.startedAt,
        runtime: pin,
        signal: c.signal,
        tools: {
          search_web: async (args, signal) => {
            const result = await provider.search(args, signal);
            captured.push(...result.artifacts);
            for (const hit of result.results)
              if (!sources.some((s) => s.original_url === hit.url))
                sources.push({
                  schema_version: 'intent-lab.v1',
                  record_type: 'source_receipt',
                  source_id: `source-${digest({ url: hit.url, at: result.captured_at })}`,
                  kind: 'public_document',
                  original_url: hit.url,
                  captured_at: result.captured_at,
                  capture_status: 'not_captured',
                  snapshot_path: null,
                  snapshot_sha256: null,
                  public_export_eligible: false,
                  data_provenance: 'observed',
                });
            return {
              content: canonicalJSON({
                status: result.status,
                results: result.results,
                error: result.error,
              }),
              isError: result.status !== 'ok',
            };
          },
          fetch_url: async (args, signal) => {
            const result = await fetcher.fetch(args, signal);
            captured.push(...result.artifacts);
            const content = result.artifacts.find(
              (a) => a.receipt.sha256 === result.content_sha256,
            );
            const source: SourceReceipt = {
              schema_version: 'intent-lab.v1',
              record_type: 'source_receipt',
              source_id: `source-${digest({ url: args.url, at: result.captured_at })}`,
              kind: 'public_document',
              original_url: args.url,
              captured_at: result.captured_at,
              capture_status:
                result.status === 'ok'
                  ? 'available'
                  : result.status === 'denied'
                    ? 'denied'
                    : 'unavailable',
              snapshot_path: result.status === 'ok' && content ? content.receipt.path : null,
              snapshot_sha256: result.status === 'ok' && content ? content.receipt.sha256 : null,
              public_export_eligible: false,
              data_provenance: 'observed',
            };
            sources.push(source);
            return {
              content: canonicalJSON({
                source_id: source.source_id,
                original_url: result.original_url,
                final_url: result.final_url,
                status: result.status,
                text: result.text,
                truncated: result.truncated,
              }),
              isError: result.status !== 'ok',
            };
          },
        },
      });
      const artifacts: CapturedArtifact[] = result.artifacts.map((a) => ({
        receipt: {
          schema_version: 'intent-lab.v1',
          record_type: 'artifact_receipt',
          artifact_id: a.id,
          kind: a.kind,
          path: `artifacts/${a.id}.bin`,
          sha256: sha256(a.bytes),
          media_type: a.mediaType,
          captured_at: a.capturedAt,
          confidentiality: 'private',
          is_synthetic: a.isSynthetic,
        },
        bytes: a.bytes,
      }));
      const answer = result.observation.answer;
      const citationSources = [
        ...new Map(
          [
            ...sources.filter((s) => s.capture_status !== 'available'),
            ...sources.filter((s) => s.capture_status === 'available'),
          ].map((s) => [s.original_url, s]),
        ).values(),
      ];
      const citations = answer
        ? citationSources.flatMap((source) => {
            if (!source.original_url) return [];
            const match = [...answer.text.matchAll(/https?:\/\/[^\s<>"\])]+/gu)].find(
              (match) => match[0] === source.original_url,
            );
            return !match
              ? []
              : [
                  {
                    source_id: source.source_id,
                    url: source.original_url,
                    span_start: match.index,
                    span_end: match.index + source.original_url.length,
                    offset_unit: 'utf16_codeunit' as const,
                  },
                ];
          })
        : [];
      const observation = {
        ...result.observation,
        answer: answer ? { ...answer, citations } : null,
        receipt_refs: [
          ...new Set([
            ...result.observation.receipt_refs,
            ...captured.map((a) => a.receipt.artifact_id),
            ...sources.map((s) => s.source_id),
          ]),
        ],
      };
      return { observation, artifacts: [...artifacts, ...captured], sources };
    };
  }
  return executors;
}
export async function importCaptures(
  input: string,
  surface: string,
  experiment: string,
  output?: string,
) {
  const original = await readBytes(input);
  const value = parseJSON(original);
  const rows = Array.isArray(value) ? value : [value];
  const inputs = await loadProject(dirname(resolve(experiment)));
  const sourceDigest = sha256(original);
  const identity = digest({
    source_digest: sourceDigest,
    experiment_id: inputs.experiment.experiment_id,
    surface,
  });
  const destination = output ?? join('.intent-lab', 'imports', `import-${identity}`);
  if (await exists(destination)) {
    const imported = object(await readJSON(join(destination, 'manual-import.json')));
    if (imported.identity !== identity)
      throw new Error('Import destination belongs to different capture');
    const report = await replayRun(destination);
    const bundle = await loadBundle(destination);
    if (
      bundle.experiment.experiment_id !== inputs.experiment.experiment_id ||
      !bundle.artifacts.some((a) => a.kind === 'manual_capture' && a.sha256 === sourceDigest)
    )
      throw new Error('Capture is not bound to existing sealed run');
    return { run: resolve(destination), report, reused: true };
  }
  if (
    rows.length !== inputs.experiment.slots.length ||
    inputs.experiment.conditions.some(
      (c) => c.surface !== surface || c.mode !== 'manual' || c.adapter !== 'manual_capture',
    )
  )
    throw new Error('Manual import must exactly cover a frozen manual surface');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const slot = inputs.experiment.slots[i];
    const intent = inputs.cases.find(
      (c) => c.case_id === slot.case_id && c.variant_id === slot.variant_id,
    );
    if (!row || typeof row !== 'object' || !('query' in row) || row.query !== intent?.prompt)
      throw new Error('Capture query differs from frozen case');
  }
  const executor: Executor = async (c) => {
    const index = c.experiment.slots.findIndex((s) => s.slot_id === c.slot.slot_id);
    const importedAt = new Date().toISOString();
    const result = importManualCapture({
      raw: Array.isArray(value) ? new TextEncoder().encode(canonicalJSON(rows[index])) : original,
      context: context(c),
      importedAt,
    });
    if (index === 0 && Array.isArray(value)) {
      const receipt: ArtifactReceipt = {
        schema_version: 'intent-lab.v1',
        record_type: 'artifact_receipt',
        artifact_id: `import-${sourceDigest}`,
        kind: 'manual_capture',
        path: `artifacts/import-${sourceDigest}.json`,
        sha256: sourceDigest,
        media_type: 'application/json',
        captured_at: importedAt,
        confidentiality: 'private',
        is_synthetic: false,
      };
      result.artifacts.push({ receipt, bytes: original });
      result.observation.receipt_refs.push(receipt.artifact_id);
    }
    return result;
  };
  const result = await runExperiment(experiment, {
    output: destination,
    executors: { manual_capture: executor },
  });
  await writeJSON(join(destination, 'manual-import.json'), {
    identity,
    source_digest: sourceDigest,
    transform: Array.isArray(value)
      ? 'canonical-array-records-with-original-file'
      : 'original-bytes',
  });
  return result;
}
export async function checkContent(manifestPath: string, resultPath: string) {
  const input = parseContentCheckInput({
    ...object(await readJSON(manifestPath)),
    results: await readJSON(resultPath),
  });
  return checkContentCoverage(input.manifest, input.results, input.rubric);
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected object');
  return value as Record<string, unknown>;
}
export async function evaluateRecipe(
  projectPath: string,
  recipeId: string,
  path: string,
  observationPath?: string,
  prerequisitesPath?: string,
  witnessPath?: string,
  judgementPath?: string,
) {
  if (path !== 'direct_entry' && path !== 'discovered')
    throw new Error('Recipe path must be direct_entry or discovered');
  const inputs = await loadProject(projectPath);
  const recipe = inputs.recipes.find((r) => r.recipe_id === recipeId);
  if (!recipe) throw new Error('Unknown recipe');
  const destination =
    inputs.project.destinations.find((d) => d.role === 'docs' || d.role === 'contact') ??
    inputs.project.destinations[0];
  if (!destination) throw new Error('Recipe has no declared canonical destination');
  const sources = await Promise.all(
    inputs.sources.map(async (receipt) =>
      captureSource({
        receipt,
        bytes: receipt.snapshot_path
          ? await readBytes(await evidencePath(inputs.root, receipt.snapshot_path))
          : null,
      }),
    ),
  );
  const witnessBytes = witnessPath
    ? new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(witnessPath))
    : undefined;
  return runRecipe({
    recipe,
    path,
    canonical_destination: destination.url,
    observation: observationPath ? await readRecord('observation', observationPath) : undefined,
    sources,
    capabilities: inputs.capabilities,
    satisfied_prerequisites: prerequisitesPath
      ? parseRecipePrerequisites(await readJSON(prerequisitesPath))
      : [],
    witness: witnessBytes ? parseRecipeWitness(parseJSON(witnessBytes)) : undefined,
    witness_bytes: witnessBytes,
    artifacts: inputs.artifacts,
    discovery_judgement: judgementPath ? await readRecord('judgement', judgementPath) : undefined,
    at: new Date().toISOString(),
  });
}
export async function importOutcomeFile(
  input: string,
  projectPath: string,
  output: string,
  predicatesPath?: string,
  existingPath?: string,
  runPath?: string,
) {
  const inputs = await loadProject(projectPath);
  const raw = await readBytes(input);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  const rows = text
    .split('\n')
    .filter((l) => l.trim())
    .map(parseJSON);
  const predicates = predicatesPath ? parseOutcomePredicates(await readJSON(predicatesPath)) : {};
  const previous = existingPath
    ? object(await readJSON(join(existingPath, 'outcomes.json')))
    : null;
  const existing =
    previous && Array.isArray(previous.history)
      ? previous.history.map((row) => validateRecord('outcome', row))
      : [];
  if (previous && !Array.isArray(previous.history))
    throw new Error('Invalid previous outcome history');
  if (runPath) await replayRun(runPath);
  const linkedRun = runPath ? await loadBundle(runPath) : null;
  if (linkedRun && linkedRun.project.project_id !== inputs.project.project_id)
    throw new Error('Outcome attribution run belongs to a different project');
  const linkedRunDigest = runPath ? sha256(await readBytes(join(runPath, 'run-seal.json'))) : null;
  const normalized = rows.map((row) => validateRecord('outcome', row));
  const witnessRefs = new Set([...normalized, ...existing].flatMap((row) => row.evidence_refs));
  const capturedArtifacts = inputs.artifacts.filter((a) => witnessRefs.has(a.artifact_id));
  const witnesses = await Promise.all(
    capturedArtifacts
      .filter(
        (a) =>
          a.kind === 'production_event' ||
          a.kind === 'recipe_result' ||
          a.kind === 'manual_capture',
      )
      .map(async (a) =>
        parseOutcomeWitness(
          a,
          new TextDecoder('utf-8', { fatal: true }).decode(
            await readBytes(await evidencePath(inputs.root, a.path)),
          ),
        ),
      ),
  );
  const importedAt = new Date().toISOString();
  const imported = importOutcomes(rows, {
    project_id: inputs.project.project_id,
    existing,
    specs: inputs.experiment.outcome_specs,
    witnesses,
    predicates,
    observation_ids: linkedRun?.observations.map((o) => o.observation_id),
    receipt_ids: [
      ...inputs.sources.map((s) => s.source_id),
      ...capturedArtifacts.map((a) => a.artifact_id),
      ...(linkedRun?.artifacts.map((a) => a.artifact_id) ?? []),
      ...(linkedRun?.sources.map((s) => s.source_id) ?? []),
    ],
    at: importedAt,
  });
  const identity = digest({
    source: sha256(raw),
    project: digest(inputs.project),
    experiment: digest(inputs.experiment),
    artifacts: digest(capturedArtifacts),
    sources: digest(inputs.sources),
    linked_run: linkedRunDigest,
    predicates: predicatesPath ? sha256(await readBytes(predicatesPath)) : null,
    previous: previous ? digest(previous) : null,
  });
  const destination = resolve(output);
  if (await exists(destination)) {
    const old = object(await readJSON(join(destination, 'import-receipt.json')));
    if (
      old.identity !== identity ||
      old.output_digest !== digest(await readJSON(join(destination, 'outcomes.json')))
    )
      throw new Error('Existing outcome import identity mismatch');
    await outcomeReport(destination);
    if (digest(imported) !== old.output_digest)
      throw new Error('Reimport differs from captured outcome history');
    return { path: destination, ...imported, reused: true };
  }
  await privateDirectory(dirname(destination));
  await mkdir(destination, { recursive: false, mode: 0o700 });
  await writeExclusive(join(destination, 'input.jsonl'), raw);
  await writeJSON(join(destination, 'outcomes.json'), imported);
  await writeJSON(join(destination, 'project.snapshot.json'), inputs.project);
  await writeJSON(join(destination, 'experiment.snapshot.json'), inputs.experiment);
  await writeJSON(join(destination, 'artifact-index.json'), capturedArtifacts);
  await writeJSON(join(destination, 'source-index.json'), inputs.sources);
  await copyEvidence(inputs.root, destination, [
    ...capturedArtifacts.map((a) => a.path),
    ...inputs.sources.flatMap((s) => (s.snapshot_path ? [s.snapshot_path] : [])),
  ]);
  if (runPath) {
    const sealed = object(await readJSON(join(runPath, 'run-seal.json')));
    const linkedRoot = join(destination, 'linked-run');
    await mkdir(linkedRoot, { mode: 0o700 });
    await copyEvidence(runPath, linkedRoot, [
      'run-seal.json',
      ...Object.keys(object(sealed.files)),
    ]);
    await replayRun(linkedRoot);
  }
  if (predicatesPath)
    await writeExclusive(join(destination, 'predicates.json'), await readBytes(predicatesPath));
  if (previous) await writeJSON(join(destination, 'previous-outcomes.json'), previous);
  await writeJSON(join(destination, 'import-receipt.json'), {
    identity,
    imported_at: importedAt,
    source_digest: sha256(raw),
    project_digest: digest(inputs.project),
    experiment_digest: digest(inputs.experiment),
    predicate_digest: predicatesPath ? sha256(await readBytes(predicatesPath)) : null,
    output_digest: digest(imported),
    previous_import_digest: previous ? digest(previous) : null,
    artifact_index_digest: digest(capturedArtifacts),
    source_index_digest: digest(inputs.sources),
    linked_run_digest: linkedRunDigest,
    semantics: 'Production outcomes are separate evidence; no inferred conversion funnel.',
  });
  return { path: destination, ...imported };
}

export async function outcomeReport(root: string): Promise<string> {
  const receipt = object(await readJSON(join(root, 'import-receipt.json')));
  const project = await readRecord('project', join(root, 'project.snapshot.json'));
  const experiment = await readRecord('experiment', join(root, 'experiment.snapshot.json'));
  const output = object(await readJSON(join(root, 'outcomes.json')));
  const raw = await readBytes(join(root, 'input.jsonl'));
  if (
    receipt.project_digest !== digest(project) ||
    receipt.experiment_digest !== digest(experiment) ||
    receipt.output_digest !== digest(output) ||
    receipt.source_digest !== sha256(raw) ||
    typeof receipt.imported_at !== 'string'
  )
    throw new Error('Outcome import identity changed');
  const artifactIndex = await readJSON(join(root, 'artifact-index.json'));
  if (!Array.isArray(artifactIndex) || digest(artifactIndex) !== receipt.artifact_index_digest)
    throw new Error('Outcome artifact index changed');
  const artifacts = artifactIndex.map((a) => validateRecord('artifact_receipt', a));
  const witnesses = [];
  for (const artifact of artifacts) {
    const bytes = await readBytes(await evidencePath(root, artifact.path));
    if (sha256(bytes) !== artifact.sha256) throw new Error('Outcome artifact bytes changed');
    if (['production_event', 'recipe_result', 'manual_capture'].includes(artifact.kind))
      witnesses.push(
        parseOutcomeWitness(artifact, new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
      );
  }
  let linkedRun = null;
  if (receipt.linked_run_digest !== null) {
    const linkedRoot = join(root, 'linked-run');
    if (sha256(await readBytes(join(linkedRoot, 'run-seal.json'))) !== receipt.linked_run_digest)
      throw new Error('Outcome linked run changed');
    await replayRun(linkedRoot);
    linkedRun = await loadBundle(linkedRoot);
    if (linkedRun.project.project_id !== project.project_id)
      throw new Error('Outcome linked project changed');
  }
  const predicateBytes =
    receipt.predicate_digest === null ? null : await readBytes(join(root, 'predicates.json'));
  if (predicateBytes && sha256(predicateBytes) !== receipt.predicate_digest)
    throw new Error('Outcome predicate bytes changed');
  const previous =
    receipt.previous_import_digest === null
      ? null
      : object(await readJSON(join(root, 'previous-outcomes.json')));
  if (previous && digest(previous) !== receipt.previous_import_digest)
    throw new Error('Outcome correction lineage changed');
  const existing =
    previous && Array.isArray(previous.history)
      ? previous.history.map((row) => validateRecord('outcome', row))
      : [];
  const records = new TextDecoder('utf-8', { fatal: true })
    .decode(raw)
    .split('\n')
    .filter((line) => line.trim())
    .map(parseJSON);
  const sourceIndex = await readJSON(join(root, 'source-index.json'));
  if (!Array.isArray(sourceIndex) || digest(sourceIndex) !== receipt.source_index_digest)
    throw new Error('Outcome source index changed');
  if (
    receipt.identity !==
    digest({
      source: sha256(raw),
      project: digest(project),
      experiment: digest(experiment),
      artifacts: digest(artifactIndex),
      sources: digest(sourceIndex),
      linked_run: receipt.linked_run_digest,
      predicates: receipt.predicate_digest,
      previous: receipt.previous_import_digest,
    })
  )
    throw new Error('Outcome snapshot identity changed');
  const sources = sourceIndex.map((source) => validateRecord('source_receipt', source));
  for (const source of sources)
    if (
      source.snapshot_path &&
      sha256(await readBytes(await evidencePath(root, source.snapshot_path))) !==
        source.snapshot_sha256
    )
      throw new Error('Outcome source snapshot changed');
  const recomputed = importOutcomes(records, {
    project_id: project.project_id,
    existing,
    specs: experiment.outcome_specs,
    witnesses,
    predicates: predicateBytes ? parseOutcomePredicates(parseJSON(predicateBytes)) : {},
    observation_ids: linkedRun?.observations.map((o) => o.observation_id),
    receipt_ids: [
      ...artifacts.map((a) => a.artifact_id),
      ...sources.map((s) => s.source_id),
      ...(linkedRun?.artifacts.map((a) => a.artifact_id) ?? []),
      ...(linkedRun?.sources.map((s) => s.source_id) ?? []),
    ],
    at: receipt.imported_at,
  });
  if (digest(recomputed) !== receipt.output_digest)
    throw new Error('Outcome replay differs from captured import');
  return `## Independent outcome evidence\n\nSource digest: ${receipt.source_digest}\n\n${canonicalJSON(summarizeOutcomes(recomputed.active))}\n\nThese events are not a measured conversion funnel from the answer experiment. Attribution remains observed, inferred, or unknown as recorded.\n`;
}
