"""Load in OMP Python eval, then await run_intent_lab_judge(prepared_directory).

Uses the host's native judge role and credential resolver, not a provider client.
No call occurs at import/load time. See docs/judging.md for authorization and limits.
"""
import asyncio
import json
import os
from pathlib import Path
import subprocess
import time


async def run_intent_lab_judge(directory, *, repo=None):
    """Submit one prepared plan once; preserve results and finalize offline."""
    if not callable(globals().get("judge_batch")):
        raise RuntimeError("Load this helper inside OMP's Python eval; judge_batch is required")
    root = Path(repo or Path.cwd()).resolve()
    destination = Path(directory).resolve()

    def cli(action):
        result = subprocess.run(
            ["bun", "packages/cli/src/index.ts", "judge", action, "--input", str(destination)],
            cwd=root, capture_output=True, text=True, timeout=120, check=False,
        )
        if result.returncode:
            # CLI diagnostics may contain private paths; never copy them into host receipts.
            raise RuntimeError(f"Intent Lab judge {action} failed; inspect the directory locally")
        return json.loads(result.stdout)

    def exclusive_json(name, value):
        fd = os.open(destination / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            json.dump(value, output, ensure_ascii=False, allow_nan=False)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())

    plan = cli("inspect")
    states = plan["states"]
    if not isinstance(states, dict) or not states or len(states) > plan["max_judge_calls"]:
        raise ValueError("Invalid or empty judge state inventory")
    if len(states) > 32 or any(len(json.dumps(s, ensure_ascii=False, separators=(",", ":")).encode()) > 131072 for s in states.values()):
        raise ValueError("Judge input exceeds bounded context; no data sent")
    # This marker is intentionally never removed. A crash may have billed requests.
    exclusive_json("dispatch.json", {
        "plan_digest": plan["plan_digest"], "started_at": time.time(),
        "retries": 0, "concurrency": 1,
    })
    items = {}
    batch = None
    status = {}
    interrupted = None
    try:
        batch = judge_batch(
            states, plan["questions"], concurrency=1, retries=0, min_ok=1,
            intent="Intent Lab semantic grading",
        )
        exclusive_json("batch.json", {"batch_id": batch.id, "plan_digest": plan["plan_digest"]})
        deadline = time.monotonic() + 300
        while True:
            for key, item in await batch.drain(timeout=min(30, max(0.1, deadline - time.monotonic()))):
                if key not in states or key in items:
                    raise ValueError("Unexpected or duplicate host judge item")
                row = {"ok": bool(item.ok), "model": getattr(item, "model", None)}
                if item.ok:
                    row["answers"] = item.answers
                else:
                    row["error"] = "HOST_JUDGE_FAILED"
                items[key] = row
                # Durable partial progress survives a failed/aborted batch.
                with open(destination / "host-events.jsonl", "a", encoding="utf-8") as output:
                    os.chmod(destination / "host-events.jsonl", 0o600)
                    output.write(json.dumps({"key": key, "item": row}, allow_nan=False) + "\n")
                    output.flush()
                    os.fsync(output.fileno())
            raw = batch.status()
            status = {k: raw[k] for k in ("id", "done", "total", "failed", "cost", "model", "running") if k in raw}
            if len(items) == len(states) or not raw.get("running", False):
                break
            if time.monotonic() >= deadline:
                raise TimeoutError("Judge deadline exceeded")
    except BaseException as error:
        interrupted = error
    finally:
        if batch is not None:
            try:
                batch.cancel()
            except Exception:
                # Cancellation uncertainty must not erase already captured results.
                status["cancellation_unconfirmed"] = True
        for key in states:
            if key not in items:
                items[key] = {"ok": False, "error": "HOST_RESULT_UNAVAILABLE", "model": None}
        exclusive_json("host-results.json", {
            "version": "intent-lab.omp-judge-results.v1",
            "plan_digest": plan["plan_digest"], "items": items, "status": status,
        })
    # No network operation below. Failed items become inconclusive, never passing.
    result = cli("finish")
    if isinstance(interrupted, (KeyboardInterrupt, SystemExit, asyncio.CancelledError)):
        raise interrupted
    if interrupted is not None:
        raise RuntimeError("Judge batch interrupted; captured failures finalized offline, do not resubmit") from None
    return result
