# Intent Lab documentation

Intent Lab helps you design and inspect **answer-engine optimization (AEO)** experiments: whether an AI answer discovers a target, mentions it, and supports its claims with evidence. It also keeps evidence of real-world task completion separate from answer quality.

You start with an audience task, such as “find documentation for keyboard-accessible web components.” You define what evidence would count, freeze the experiment, run it, and inspect a reproducible report. The default uses authored synthetic answers. It makes no model calls and does not measure a real website.

The repository is named `omp-aeo`. The application and CLI are called **Intent Lab**. OMP means [Oh My Pi](https://github.com/can1357/oh-my-pi), an optional coding-agent runtime used as an isolated test subject. You do not need OMP, Docker, API keys, or the original planning documents for the first demo.

## Start here

1. [Run the keyless quickstart](onboarding/quickstart.md).
2. [Understand the concepts and report](onboarding/concepts.md).
3. [Create your own project](onboarding/your-first-project.md).
4. [Check live-run safety](onboarding/live-runs.md) before connecting a provider.

If something fails, use [troubleshooting](onboarding/troubleshooting.md). To change the software, read [contributing](onboarding/contributing.md).

## What this is not

- Not a hosted dashboard or an automatic website optimizer.
- Not a promise that a brand will appear in ChatGPT, Gemini, or another consumer application.
- Not proof of conversions, causal improvement, or semantic grading accuracy.
- Not a published registry package. Use a source checkout.

The software is early-stage. Read the [implementation evidence](implementation.md) for tested behavior and known gaps. Documentation written for external readers does not mean that repository publication or a public release is complete.

## Detailed guides

| Guide | Use it for |
| --- | --- |
| [Wizard](wizard.md) | Interview inputs, resume, expert configuration, synthetic compilation |
| [Operations](operations.md) | Run, replay, recovery, imports, comparisons, reviewed exports |
| [OMP](omp.md) | Pinned Linux runtime, Docker isolation, qualification, provider configuration |
| [Collectors](collectors.md) | Manual captures, Gemini API, Brave, Exa, secure fetching |
| [Evidence and outcomes](evidence.md) | Grading, calibration, citations, recipes, outcome witnesses |
| [OMP judge role](judging.md) | Authorized semantic judging, successor reports and offline replay |
| [Provenance](provenance.md) | Source attribution and extraction boundaries |
| [Onboarding and release checklist](onboarding/checklist.md) | Documentation coverage and remaining public-release work |

The [imported specification](references/intent-lab-spec/HANDOFF.md) is historical design provenance, not the beginner setup guide. Its plan checkboxes are not current implementation status.
