import type { IntentCase, Judgement } from '../contracts/types.ts';
import type { DimensionName } from './index.ts';

export interface Diagnosis {
  family_id: string;
  rank: number;
  failure: DimensionName;
  case_ids: string[];
  evidence_refs: string[];
  basis: 'observed_failure';
  likely_owner: 'content' | 'product_or_recipe' | 'evidence_capture';
  proposal: string;
  proposal_status: 'analyst_hypothesis';
  next_experiment: string;
}
/** Rank observed failures. Proposed causes remain hypotheses, not established causal explanations. */
export function diagnoseJudgements(
  rows: readonly { intent: IntentCase; judgement: Judgement }[],
): Diagnosis[] {
  const families = new Map<
    string,
    { cases: Set<string>; counts: Map<DimensionName, number>; refs: Set<string> }
  >();
  for (const { intent, judgement } of rows) {
    let family = families.get(intent.family_id);
    if (!family) {
      family = { cases: new Set(), counts: new Map(), refs: new Set() };
      families.set(intent.family_id, family);
    }
    family.cases.add(intent.case_id);
    for (const [key, label] of Object.entries(judgement.dimensions)) {
      if (label.verdict !== 'fail' || !label.evidence_refs.length) continue;
      const name = key as DimensionName;
      family.counts.set(name, (family.counts.get(name) ?? 0) + 1);
      label.evidence_refs.forEach((ref) => family!.refs.add(ref));
    }
  }
  const results: (Diagnosis & { count: number })[] = [];
  for (const [family_id, family] of families) {
    const first = [...family.counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'),
    )[0];
    if (!first) continue;
    const [failure, count] = first;
    const recipe = failure === 'recipe_completed' || failure === 'user_task_satisfied';
    const support = failure === 'claim_supported';
    results.push({
      family_id,
      rank: 0,
      failure,
      count,
      case_ids: [...family.cases].sort(),
      evidence_refs: [...family.refs].sort(),
      basis: 'observed_failure',
      likely_owner: recipe ? 'product_or_recipe' : support ? 'evidence_capture' : 'content',
      proposal: recipe
        ? 'Inspect the recorded recipe failure and compare it with a separate direct-entry control.'
        : support
          ? 'Capture current claim evidence and correct claims that the captured source does not support.'
          : 'Check whether the public page identifies the relevant task and exposes a supported next step.',
      proposal_status: 'analyst_hypothesis',
      next_experiment: recipe
        ? 'Keep host and task fixed. Run discovery-conditioned and direct-entry recipes separately.'
        : 'Freeze the same source set and case family. Change only the proposed content treatment and compare coverage before quality.',
    });
  }
  return results
    .sort((a, b) => b.count - a.count || a.family_id.localeCompare(b.family_id, 'en'))
    .map(({ count: _count, ...row }, index) => ({ ...row, rank: index + 1 }));
}
