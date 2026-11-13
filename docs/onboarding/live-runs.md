# Before a live run

[Documentation home](../README.md)

Live execution is optional and can incur charges. This page is a readiness checklist, not authorization to spend. The [OMP guide](../omp.md) and [collector reference](../collectors.md) define the exact configuration contracts.

## Choose the right route

- Stay with synthetic fixtures to learn the workflow or test code.
- Use manual imports when your evidence comes from a consumer application.
- Use controlled OMP when you want an isolated agent with declared model and retrieval settings.
- Treat provider API observations as their own surface.

For the supported OMP runtime, you need Linux x64, a local Docker daemon, the pinned executable/image, and a passing qualification receipt generated on your setup. Preparing the runtime downloads software. The qualification uses a local fake provider, not paid inference. A global OMP install or another person's passing log is not sufficient.

## Admission checklist

- [ ] The project declares the exact surface, adapter, model, provider, and retrieval configuration.
- [ ] Runtime qualification and pricing evidence resolve to the required receipts and hashes.
- [ ] Credentials are supplied through the named environment variables, never committed or saved in project JSON.
- [ ] Authorization binds the condition, allowed destinations, read-only privilege, expiry, and spending scope.
- [ ] Attempts, concurrency, wall time, provider requests, search requests, and judge calls have explicit limits.
- [ ] Retry policy is intentional. Do not silently redispatch an uncertain billed request.
- [ ] Preview matches the intended sample and budget. The final inputs are frozen before dispatch.
- [ ] You know where private evidence will be stored and how you will reconcile provider charges.

The cold subject must not receive your wizard answers, project files, expected answer, home directory, or credentials. The controller owns authorized network access. Isolation keeps the experiment from teaching the subject the desired result.

## Understand cost scope

**`all_services` is the default.** Unknown live exposure stops further dispatch. Having credit at a provider does not turn unknown usage into zero cost.

**`inference_only` is a narrower opt-in for live OMP with keyless Exa and no judge calls.** Authorization must declare the same scope. Each attempt permanently reserves its full inference allowance, including failed attempts. Search has a separate request cap. Unknown request counts still stop dispatch.

Keyless Exa does not require an API key for the current public MCP route. It is rate-limited. Intent Lab records its billing as unknown, not free. An inference-only cap is therefore not a guarantee of total all-services spending.

## After dispatch

1. Retain the run even when its result is negative or incomplete.
2. Verify the sealed report with offline replay.
3. Reconcile model charges using provider billing evidence, including failed attempts.
4. Preserve unknown search billing and missing evidence in the report.

If reporting fails after dispatch, do not rerun the model to repair it. Follow [recovery guidance](troubleshooting.md). Prior live exercises needed offline evidence corrections, and one subject ended with a provider transport error. Two successful answers and uninterrupted live-to-report execution are not established by those exercises. See the [implementation log](../implementation.md).

A reviewed export is still unpublished. Publishing data, installing global skills, or performing production actions requires separate authorization.
