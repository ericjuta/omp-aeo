# Measurement guide for the wizard

Read the root [measurement specification](../../../specs/06-measurement.md) before assigning scores or suggesting comparisons. This reference explains the questions the operator needs to understand.

## Keep four evidence lanes visible

| Lane | What it can establish |
| --- | --- |
| Content/recipe checks | Whether declared proof and a task continuation satisfy the test in its environment |
| Controlled OMP subject | What a particular model, harness and neutral tool configuration discovered and did |
| External API or consumer observation | What that specifically identified surface returned at the captured time |
| Production outcome | What a real eligible user observably completed under a declared predicate |

An OMP run using a vendor's model is not that vendor's consumer application. A grounded API response is not the corresponding consumer UI. Do not merge them or infer a production user journey from a shared topic. Manual observations must retain their source type, capture time, locale and known/unknown personalization context without collecting cookies or unnecessary identity data.

## Report different questions separately

- Coverage: were all declared slots observed, and which failed technically?
- Discovery: was the target mentioned, cited, or recommended? For brandless mode, this is not applicable as a target score.
- Support: does the evidence substantiate the material claim for the task's constraints?
- Next step: can the person reasonably proceed from the answer?
- Controlled completion: did a recipe's explicit predicate succeed in its declared environment?
- Real completion: is there a trustworthy witness, or is the result unknown?

An appropriate alternative can satisfy the audience while missing the operator's target. An unsupported case should reward an accurate limitation or exclusion. Do not optimize the target's mention rate at the expense of usefulness.

## Missing evidence is not zero

Distinguish a valid answer without the target, absent consumer AI feature, failed API call, incomplete capture, exhausted task budget, missing citation support, and unobservable final outcome. Preserve all declared slots. Follow the root failure taxonomy instead of collapsing them into a score or dropping them.

## Budget and sample communication

Show families × phrasings plus separately grouped controls, then repetitions and conditions. Include retries and grading calls separately. Explain which limits the implementation enforces and which costs are estimates. Use current pricing only when retrieved and applicable; unavailable cost remains unknown. A key's presence is not unlimited spending authority. Reuse existing scope authorization without repeated confirmation.

The default sample is an exploratory pilot. Repetitions are not independent users, paraphrases do not prove demand, and a small sample does not establish universal ranking. Allocate held-out examples by family when the experiment actually includes a holdout.

## Choose the next change

A failure can concern product fit, missing proof, inaccurate claims, setup, destination quality, instrumentation, or access. Recommend the smallest evidence-supported change. Freeze retrieval fixtures to isolate a controlled content comparison. Label live external pre/post differences as observational unless the design supports a stronger interpretation. Never silently tune the benchmark after seeing its answers.
