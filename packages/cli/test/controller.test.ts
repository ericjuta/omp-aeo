import { test, expect } from "bun:test";
import { mkdtemp, readFile, writeFile, unlink } from "node:fs/promises";
import { removeTemporary } from "../../../test/temporary.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  initProject,
  freezeProject,
  loadProject,
} from "../src/project/index.ts";
import {
  runExperiment,
  replayRun,
  recoverRun,
  loadBundle,
} from "../src/runner.ts";
import { Journal, readJournal } from "../src/journal.ts";
import { compareRuns, previewExport, exportRun } from "../src/release.ts";
import { writeJSON } from "../src/io.ts";
import { readJSON } from "../src/io.ts";
import {
  importCaptures,
  importOutcomeFile,
  outcomeReport,
} from "../src/commands.ts";
import { digest, sha256 } from "../../core/src/contracts/json.ts";
import { validateRecord } from "../../core/src/contracts/validate.ts";
import { graderDigest } from "../../core/src/integrity.ts";

test("persisted execution replays exactly and source tampering cannot become a complete report", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-controller-"));
  try {
    const project = join(root, "project");
    await initProject("maple-docs", project);
    const frozen = await freezeProject(project);
    const result = await runExperiment(frozen, { output: join(root, "run") });
    expect((await replayRun(result.run)).report_digest).toBe(
      result.report.report_digest,
    );
    expect(result.report.overall.capture_coverage.value).toBe(0.75);
    const inputs = await loadProject(result.run);
    const source = inputs.sources.find((s) => s.snapshot_path)!;
    await writeFile(join(result.run, source.snapshot_path!), "tampered source");
    await expect(replayRun(result.run)).rejects.toThrow();
  } finally {
    await removeTemporary(root);
  }
});
test("HTML evidence verifies and a closed unsealed run recovers without redispatch", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-html-recovery-"));
  try {
    const project = join(root, "project");
    await initProject("maple-docs", project);
    const body = "<html><body>Public source evidence</body></html>";
    await writeFile(join(project, "page.html"), body);
    const receipt = {
      schema_version: "intent-lab.v1",
      record_type: "artifact_receipt",
      artifact_id: "html-page",
      kind: "tool_result",
      path: "page.html",
      sha256: sha256(body),
      media_type: "text/html; charset=utf-8",
      captured_at: "2026-11-11T00:00:00Z",
      confidentiality: "private",
      is_synthetic: true,
    };
    const receipts = await readFile(join(project, "artifacts.jsonl"), "utf8");
    await writeFile(
      join(project, "artifacts.jsonl"),
      receipts + JSON.stringify(receipt) + "\n",
    );
    const frozen = await freezeProject(project);
    const complete = await runExperiment(frozen, { output: join(root, "run") });
    const before = await readFile(join(complete.run, "journal.jsonl"), "utf8");
    await unlink(join(complete.run, "run-seal.json"));
    const recovered = await recoverRun(complete.run, join(root, "recovered"));
    expect(await readFile(join(complete.run, "journal.jsonl"), "utf8")).toBe(
      before,
    );
    expect((await readJournal(recovered.run)).observations).toEqual(
      (await readJournal(complete.run)).observations,
    );
    expect((await replayRun(recovered.run)).report_digest).toBe(
      recovered.report.report_digest,
    );
    await writeFile(join(recovered.run, "page.html"), "<html>tampered</html>");
    await expect(replayRun(recovered.run)).rejects.toThrow();
  } finally {
    await removeTemporary(root);
  }
});
test("crashed dispatch is preserved as uncertain, recovery cancels without replaying it", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-recovery-"));
  try {
    const project = join(root, "project");
    await initProject("maple-docs", project);
    const frozen = await freezeProject(project);
    const complete = await runExperiment(frozen, { output: join(root, "run") });
    const journal = await readJournal(complete.run);
    const firstStart = journal.rows.findIndex(
      (r) => r.type === "attempt_started",
    );
    const original =
      journal.rows
        .slice(0, firstStart + 1)
        .map((r) => JSON.stringify(r))
        .join("\n") + '\n{"partial":';
    await writeFile(join(complete.run, "journal.jsonl"), original);
    const recovered = await recoverRun(complete.run, join(root, "recovered"));
    const restored = await readJournal(recovered.run);
    expect(restored.starts).toHaveLength(1);
    expect(restored.observations[0].error?.code).toBe("DISPATCH_UNCERTAIN");
    expect(restored.dispositions.every((d) => d.status === "canceled")).toBe(
      true,
    );
    expect(
      restored.dispositions.filter((d) => d.attempt_ids.length === 0),
    ).toHaveLength(3);
    expect(await readFile(join(complete.run, "journal.jsonl"), "utf8")).toBe(
      original,
    );
    expect(recovered.report.overall.capture_coverage.value).toBe(0);
  } finally {
    await removeTemporary(root);
  }
});
test("manual captures retain their actual surface and repeated original bytes import idempotently", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-manual-"));
  try {
    const project = join(root, "project");
    await initProject("maple-docs", project);
    const draft = validateRecord(
      "experiment",
      await readJSON(join(project, "experiment.draft.json")),
    );
    const rubric = {
      rubric_id: "manual-deterministic-v1",
      version: 1,
      policy: "deterministic-only",
    };
    draft.conditions[0] = {
      ...draft.conditions[0],
      mode: "manual",
      surface: "gemini_consumer",
      adapter: "manual_capture",
      adapter_version: "1.0.0",
      provider: null,
      model: null,
      lane: "external_observation",
      retrieval_mode: "manual_capture",
      qualification: "source_verified",
      settings: {},
      credential_refs: {},
    };
    draft.budget.cost_limit_kind = "unknown";
    draft.grader = {
      ...draft.grader,
      mode: "deterministic",
      rubric_id: rubric.rubric_id,
      rubric_digest: digest(rubric),
    };
    draft.grader.configuration_digest = graderDigest(draft.grader);
    await writeFile(
      join(project, "experiment.draft.json"),
      JSON.stringify(draft),
    );
    await writeFile(join(project, "rubric.json"), JSON.stringify(rubric));
    const frozen = await freezeProject(project);
    const inputs = await loadProject(frozen);
    const captures = inputs.experiment.slots.map((slot, index) => ({
      schema_version: "intent-lab.manual.v1",
      surface: "gemini_consumer",
      query: inputs.cases.find((c) => c.case_id === slot.case_id)!.prompt,
      answer:
        index === 1
          ? null
          : "Synthetic manual-capture test: a suitable alternative.",
      citations: [],
      captured_at: "2026-11-11T00:00:00Z",
      locale: "en-GB",
      authenticated: null,
      personalization: null,
      model: null,
      feature_present: index !== 1,
      capture_complete: index !== 2,
      artifact_refs: [],
    }));
    await writeJSON(join(root, "capture.json"), captures);
    const first = await importCaptures(
      join(root, "capture.json"),
      "gemini_consumer",
      frozen,
      join(root, "import"),
    );
    const repeated = await importCaptures(
      join(root, "capture.json"),
      "gemini_consumer",
      frozen,
      join(root, "import"),
    );
    expect(first.report.report_digest).toBe(repeated.report.report_digest);
    expect(first.report.overall.counts.no_feature).toBe(1);
    expect(first.report.overall.counts.technical_failures).toBe(1);
    await expect(
      importCaptures(
        join(root, "capture.json"),
        "controlled_omp",
        frozen,
        join(root, "wrong"),
      ),
    ).rejects.toThrow("surface");
  } finally {
    await removeTemporary(root);
  }
});

test("unknown production completion remains unknown in an independently replayable outcome import", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-outcomes-"));
  try {
    const project = join(root, "project");
    await initProject("maple-docs", project);
    const result = await importOutcomeFile(
      join(project, "fixture-outcomes.jsonl"),
      project,
      join(root, "outcomes"),
    );
    expect(result.active[0].result).toBe("unknown");
    await removeTemporary(project);
    const rendered = await outcomeReport(join(root, "outcomes"));
    expect(rendered).toContain("unknown");
    expect(rendered).toContain("not a measured conversion funnel");
    await writeFile(join(root, "outcomes", "input.jsonl"), "{}\n");
    await expect(outcomeReport(join(root, "outcomes"))).rejects.toThrow(
      "identity changed",
    );
  } finally {
    await removeTemporary(root);
  }
});

test("observed outcomes retain a verified linked run and all supporting artifacts after source deletion", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-linked-outcome-"));
  try {
    const project = join(root, "project");
    await initProject("maple-docs", project);
    const frozen = await freezeProject(project);
    const run = await runExperiment(frozen, { output: join(root, "run") });
    const bundle = await loadBundle(run.run);
    const inputs = await loadProject(project);
    const observation = bundle.observations.find(
      (o) => o.status === "valid_answer",
    )!;
    const sourceId = bundle.sources[0].source_id;
    const template = JSON.parse(
      await readFile(join(project, "fixture-outcomes.jsonl"), "utf8"),
    );
    const eventTime = "2026-11-11T00:00:00Z";
    const event = JSON.stringify({
      host: "fixture.invalid",
      event_id: "event-1",
      event_time: eventTime,
      predicate_id: template.predicate_id,
      predicate_version: template.predicate_version,
      eligible: true,
      eligibility_reason: null,
      final_host_visible: false,
      attribution: {
        kind: "observed",
        observation_id: observation.observation_id,
        basis: "explicit synthetic journey receipt",
        receipt_ref: sourceId,
        condition_id: inputs.experiment.conditions[0].condition_id,
        variant_id: inputs.cases[0].variant_id,
      },
      payload: { stage: "unknown" },
    });
    const extra = '{"support":"retained evidence"}';
    const receipts = [
      {
        ...inputs.artifacts[0],
        artifact_id: "outcome-event",
        kind: "production_event",
        path: "event.json",
        sha256: sha256(event),
        captured_at: eventTime,
      },
      {
        ...inputs.artifacts[0],
        artifact_id: "outcome-support",
        kind: "answer_capture",
        path: "extra.json",
        sha256: sha256(extra),
        captured_at: eventTime,
      },
    ];
    await writeFile(join(project, "event.json"), event);
    await writeFile(join(project, "extra.json"), extra);
    await writeFile(
      join(project, "artifacts.jsonl"),
      [...inputs.artifacts, ...receipts]
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n",
    );
    inputs.experiment.outcome_specs.find(
      (s) => s.predicate_id === template.predicate_id,
    )!.witness = "fixture_result";
    await writeFile(
      join(project, "experiment.draft.json"),
      JSON.stringify(inputs.experiment),
    );
    await writeFile(
      join(root, "event.jsonl"),
      JSON.stringify({
        ...template,
        evidence_kind: "fixture_result",
        event_id: "event-1",
        event_time: eventTime,
        host: "fixture.invalid",
        dedupe_key: "event-1",
        evidence_refs: ["outcome-event", "outcome-support", sourceId],
      }) + "\n",
    );
    await expect(
      importOutcomeFile(
        join(root, "event.jsonl"),
        project,
        join(root, "missing-link"),
      ),
    ).rejects.toThrow("verified observation");
    const imported = await importOutcomeFile(
      join(root, "event.jsonl"),
      project,
      join(root, "outcomes"),
      undefined,
      undefined,
      run.run,
    );
    expect(imported.active[0].attribution).toBe("observed");
    expect(imported.active[0].result).toBe("unknown");
    await removeTemporary(project);
    await removeTemporary(run.run);
    expect(await outcomeReport(join(root, "outcomes"))).toContain("observed");
    await writeFile(join(root, "outcomes", "extra.json"), "{}");
    await expect(outcomeReport(join(root, "outcomes"))).rejects.toThrow(
      "artifact bytes changed",
    );
  } finally {
    await removeTemporary(root);
  }
});

test("a second writer cannot share a journal and an unfinished attempt cannot be retried", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-lease-"));
  const identity = {
    run_id: "run-test",
    experiment_id: "exp-test",
    manifest_digest: "a".repeat(64),
  };
  try {
    const writer = await Journal.create(root, identity);
    try {
      await expect(Journal.create(root, identity)).rejects.toThrow();
      await writer.append({
        type: "attempt_started",
        data: {
          slot_id: "s",
          attempt_id: "a1",
          attempt_index: 1,
          started_at: "2026-11-12T00:00:00Z",
        },
      });
      await expect(
        writer.append({
          type: "attempt_started",
          data: {
            slot_id: "s",
            attempt_id: "a2",
            attempt_index: 2,
            started_at: "2026-11-12T00:00:01Z",
          },
        }),
      ).rejects.toThrow("uncertain");
    } finally {
      await writer.release();
    }
  } finally {
    await removeTemporary(root);
  }
});
test("exports require matching review and exclude original prompts, locations and raw evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "intent-export-"));
  try {
    const project = join(root, "project");
    await initProject("maple-docs", project);
    const frozen = await freezeProject(project);
    const result = await runExperiment(frozen, { output: join(root, "run") });
    const preview = await previewExport(result.run);
    const serialized = JSON.stringify(preview.candidate);
    expect(serialized).not.toContain("Maple");
    expect(serialized).not.toContain(root);
    expect(serialized).not.toContain("quoted");
    await writeJSON(join(root, "review.json"), preview.review);
    const output = await exportRun(
      result.run,
      join(root, "review.json"),
      join(root, "export"),
    );
    expect(output.published).toBe(false);
    await writeJSON(join(root, "stale.json"), {
      ...preview.review,
      candidate_digest: "0".repeat(64),
    });
    await expect(
      exportRun(
        result.run,
        join(root, "stale.json"),
        join(root, "stale-export"),
      ),
    ).rejects.toThrow("stale");
    const comparison = await compareRuns(result.run, result.run);
    expect(comparison.causal_claim).toBe(false);
    expect(comparison.surfaces_pooled).toBe(false);
  } finally {
    await removeTemporary(root);
  }
});
