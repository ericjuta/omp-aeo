#!/usr/bin/env python3
"""Validate this specification pack and synthetic examples; does not run Intent Lab."""
from __future__ import annotations
import copy
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

try:
    from jsonschema import Draft202012Validator, FormatChecker
except ImportError:
    raise SystemExit('This handoff validator requires Python 3 and the jsonschema package. It does not install dependencies or run providers.')

ROOT=Path(__file__).resolve().parents[1]
EX=ROOT/'examples/maple-docs'
DIMENSIONS={'entity_mentioned','entity_cited','entity_recommended','claim_supported','useful_next_step','recipe_completed','user_task_satisfied'}
class IntegrityError(ValueError):pass

def require(ok,message):
    if not ok:raise IntegrityError(message)

def unique_pairs(pairs):
    result={}
    for k,v in pairs:
        require(k not in result,f'duplicate JSON key: {k}')
        result[k]=v
    return result

def parse(text):
    return json.loads(text,object_pairs_hook=unique_pairs,parse_constant=lambda x:(_ for _ in ()).throw(IntegrityError('non-finite JSON value')))

def load(path):return parse(path.read_text(encoding='utf-8'))
def lines(path):return [parse(x) for x in path.read_text(encoding='utf-8').splitlines() if x.strip()]
def digest(obj):return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()).hexdigest()
def rawhash(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def is_record(x):return isinstance(x,dict) and 'record_type' in x

def walk_records(value):
    if is_record(value):yield value
    elif isinstance(value,list):
        for x in value:
            if is_record(x):yield x

def validate_links():
    count=0
    for path in sorted(ROOT.rglob('*')):
        if not path.is_file() or not (path.suffix=='.md' or path.name.endswith('.md.template')):continue
        text=path.read_text()
        for target in re.findall(r'(?<!!)\[[^\]]+\]\(([^\s)]+)(?:\s+[^)]*)?\)',text):
            if re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:',target) or target.startswith('#'):continue
            clean=target.split('#',1)[0]
            require('<' not in clean and '>' not in clean,f'unresolved linked path: {path}: {target}')
            require((path.parent/clean).resolve().is_file(),f'broken local link: {path.relative_to(ROOT)} -> {target}')
            count+=1
    return count

def accounting(experiment,observations,dispositions,judgements,grade_set):
    slot_ids=[s['slot_id'] for s in experiment['slots']]
    require(len(set(slot_ids))==len(slot_ids),'duplicate_manifest_slot')
    dids=[d['slot_id'] for d in dispositions]
    require(len(set(dids))==len(dids),'duplicate_slot_disposition')
    require(set(dids)==set(slot_ids),'missing_slot_disposition' if set(slot_ids)-set(dids) else 'undeclared_slot_disposition')
    om={o['observation_id']:o for o in observations}
    require(len(om)==len(observations),'duplicate_observation')
    jm={j['judgement_id']:j for j in judgements}
    require(len(jm)==len(judgements),'duplicate_judgement')
    selected=[];seen_attempts=set()
    for d in dispositions:
        require(d['experiment_id']==experiment['experiment_id'],'wrong_disposition_experiment')
        if not d['attempt_ids']:
            require(d['selected_observation_id'] is None and d['status'] in ('skipped_budget','canceled'),'invented_undispatched_observation')
            continue
        require(len(set(d['attempt_ids']))==len(d['attempt_ids']),'duplicate_attempt_in_slot')
        require(not seen_attempts.intersection(d['attempt_ids']),'attempt_shared_across_slots')
        seen_attempts.update(d['attempt_ids'])
        selected_id=d['selected_observation_id'];require(selected_id in om,'missing_selected_observation')
        o=om[selected_id]
        require(o['slot_id']==d['slot_id'] and o['status']==d['status'],'disposition_observation_mismatch')
        require(o['attempt_id'] in d['attempt_ids'],'selected_attempt_not_declared')
        require(o['experiment_id']==experiment['experiment_id'],'wrong_observation_experiment')
        selected.append(o)
    require(set(grade_set['selected_judgements'])=={o['observation_id'] for o in selected},'missing_selected_judgement')
    require(grade_set['experiment_id']==experiment['experiment_id'],'wrong_grade_set_experiment')
    require(grade_set['rubric_digest']==experiment['grader']['rubric_digest'],'rubric_drift')
    used=[]
    for o in selected:
        jid=grade_set['selected_judgements'][o['observation_id']]
        require(jid in jm,'missing_judgement')
        j=jm[jid];require(j['observation_id']==o['observation_id'],'judgement_observation_mismatch')
        require(set(j['dimensions'])==DIMENSIONS,'missing_judgement_dimension')
        require(j['input_digest']==digest(o),'judgement_input_digest_mismatch')
        require(j['rubric_digest']==grade_set['rubric_digest'],'judgement_rubric_mismatch')
        used.append(j)
    status=Counter(d['status'] for d in dispositions)
    valid=[o for o in selected if o['status']=='valid_answer']
    jmbyobs={j['observation_id']:j for j in used}
    mentions=sum(jmbyobs[o['observation_id']]['dimensions']['entity_mentioned']['verdict']=='pass' for o in valid)
    healthy=[o for o in selected if o['status'] in ('valid_answer','task_budget_exhausted')]
    completed=sum(jmbyobs[o['observation_id']]['dimensions']['user_task_satisfied']['verdict']=='pass' for o in healthy)
    captured=sum(o['capture_complete'] and o['status'] in ('valid_answer','valid_no_feature','task_budget_exhausted') for o in selected)
    return {'planned_slots':len(slot_ids),'valid_answer':status['valid_answer'],'valid_no_feature':status['valid_no_feature'],'task_budget_exhausted':status['task_budget_exhausted'],'technical_failures':sum(status[s] for s in ('provider_error','capture_error','runner_error')),'undispatched_or_canceled':status['skipped_budget']+status['canceled'],'complete_capture_coverage':{'numerator':captured,'denominator':len(slot_ids)},'mention_among_valid_answers':{'numerator':mentions,'denominator':len(valid)},'mention_yield_planned':{'numerator':mentions,'denominator':len(slot_ids)},'user_task_completion_among_healthy':{'numerator':completed,'denominator':len(healthy)},'observed_inference_cost_usd':sum(o['usage']['observed_total_cost'] for o in selected),'real_workflow_completion':'unknown','all_results_synthetic':all(o['is_synthetic'] for o in selected)}

def expect_failure(label,fn,message):
    try:fn()
    except IntegrityError as exc:
        require(message in str(exc),f'{label}: wrong failure {exc}');return
    raise IntegrityError(label+': negative case incorrectly passed')

def main():
    schema=load(ROOT/'schemas/intent-lab.schema.json')
    Draft202012Validator.check_schema(schema)
    validator=Draft202012Validator(schema,format_checker=FormatChecker())
    count=0
    for path in sorted(EX.iterdir()):
        if path.suffix=='.json':values=[load(path)]
        elif path.suffix=='.jsonl':values=lines(path)
        else:continue
        for v in values:
            for record in walk_records(v):
                errors=list(validator.iter_errors(record))
                require(not errors,f'{path.name}: '+('; '.join(e.message for e in errors[:2])))
                count+=1
    exp=load(EX/'experiment.frozen.json')
    require(exp['manifest_digest']==digest({k:v for k,v in exp.items() if k not in ('experiment_id','manifest_digest','frozen_at')}),'experiment_digest_mismatch')
    require(exp['experiment_id']=='exp-'+exp['manifest_digest'],'experiment_id_mismatch')
    shifted=copy.deepcopy(exp);shifted['frozen_at']='2026-11-12T00:00:00Z'
    require(digest({k:v for k,v in shifted.items() if k not in ('experiment_id','manifest_digest','frozen_at')})==exp['manifest_digest'],'freeze_time_changes_identity')
    for rel,sha in exp['input_digests'].items():require(rawhash(EX/rel)==sha,'input_file_digest_mismatch: '+rel)
    for c in exp['conditions']:require(c['configuration_digest']==digest({k:v for k,v in c.items() if k!='configuration_digest'}),'condition_digest_mismatch')
    require(exp['grader']['configuration_digest']==digest({k:v for k,v in exp['grader'].items() if k!='configuration_digest'}),'grader_digest_mismatch')
    rubric=load(EX/'rubric.json');require(digest(rubric)==exp['grader']['rubric_digest'],'rubric_digest_mismatch')
    cases={c['case_id']:c for c in lines(EX/'intents.jsonl')};conditions={c['condition_id']:c for c in exp['conditions']}
    for s in exp['slots']:
        case=cases[s['case_id']];condition=conditions[s['condition_id']]
        require(case['variant_id']==s['variant_id'],'invalid_case_variant_pair')
        inp={k:s[k] for k in ('case_id','variant_id','condition_id','repetition')}
        require(s['slot_id']=='slot-'+digest({'schema_version':'intent-lab.v1','project_id':exp['project_id'],'case_digest':digest(case),'condition_digest':condition['configuration_digest'],**inp}),'slot_digest_mismatch')
    for s in lines(EX/'sources.jsonl'):
        if s['capture_status']=='available':require(rawhash(EX/s['snapshot_path'])==s['snapshot_sha256'],'source_digest_mismatch')
    artifacts={a['artifact_id']:a for a in lines(EX/'artifacts.jsonl')}
    for a in artifacts.values():require(rawhash(EX/a['path'])==a['sha256'],'artifact_digest_mismatch')
    obs=lines(EX/'observations.jsonl');dis=lines(EX/'dispositions.jsonl');jud=lines(EX/'judgements.jsonl');gs=load(EX/'grade-set.json')
    evidence_ids={o['observation_id'] for o in obs}|set(artifacts)|{s['source_id'] for s in lines(EX/'sources.jsonl')}
    for o in obs:
        require(set(o['receipt_refs'])<=evidence_ids,'missing_observation_evidence')
        if o['answer']:
            require(hashlib.sha256(o['answer']['text'].encode()).hexdigest()==o['answer']['sha256'],'answer_digest_mismatch')
            for c in o['answer']['citations']:
                require(c['source_id'] in evidence_ids and 0<=c['span_start']<c['span_end']<=len(o['answer']['text']),'bad_citation_span')
    for j in jud:
        for d in j['dimensions'].values():require(set(d['evidence_refs'])<=evidence_ids,'missing_judgement_evidence')
    result=accounting(exp,obs,dis,jud,gs)
    require(result==load(EX/'expected-metrics.json'),'expected_metrics_mismatch')
    require(load(EX/'recipe-result.json')['rows']==load(EX/'recipes.json')[0]['success_predicate']['expected'],'recipe_witness_mismatch')
    expect_failure('missing slot',lambda:accounting(exp,obs,dis[:-1],jud,gs),'missing_slot_disposition')
    expect_failure('duplicate slot',lambda:accounting(exp,obs,dis+[dis[0]],jud,gs),'duplicate_slot_disposition')
    expect_failure('missing selected observation',lambda:accounting(exp,obs[:-1],dis,jud,gs),'missing_selected_observation')
    expect_failure('missing judgement',lambda:accounting(exp,obs,dis,jud[:-1],gs),'missing_judgement')
    bad=copy.deepcopy(jud);del bad[0]['dimensions']['claim_supported']
    expect_failure('missing dimension',lambda:accounting(exp,obs,dis,bad,gs),'missing_judgement_dimension')
    require(list(validator.iter_errors(bad[0])),'schema_accepted_missing_dimension')
    badgs=copy.deepcopy(gs);badgs['rubric_digest']='0'*64
    expect_failure('rubric drift',lambda:accounting(exp,obs,dis,jud,badgs),'rubric_drift')
    # No-feature status must represent a complete capture with no answer.
    invalid=copy.deepcopy(obs[0]);invalid['status']='valid_no_feature';invalid['capture_complete']=False
    require(list(validator.iter_errors(invalid)),'schema_accepted_incomplete_no_feature')
    # An undispatched slot is valid without a fabricated attempt or observation.
    undispatched={'schema_version':'intent-lab.v1','record_type':'slot_disposition','experiment_id':exp['experiment_id'],'run_id':'run-unstarted','slot_id':exp['slots'][0]['slot_id'],'attempt_ids':[],'selected_observation_id':None,'status':'skipped_budget','closed_at':'2026-11-11T00:00:00Z','reason':'No dispatch occurred.'}
    require(not list(validator.iter_errors(undispatched)),'undispatched_slot_not_representable')
    links=validate_links()
    idx=load(ROOT/'wayfinder/index.json')
    for r in idx['records']:
        require((ROOT/'wayfinder'/r['path']).is_file(),'missing_wayfinder_record')
        require((ROOT/'wayfinder'/r['implementation_gate']).is_file(),'missing_wayfinder_gate')
    blueprint=(ROOT/'blueprints/aeo-wizard/SKILL.md.template').read_text()
    require(blueprint.startswith('---\nname: aeo-wizard\ndescription:'),'bad_skill_frontmatter')
    require('wizard-session.json' not in blueprint,'stale_checkpoint_name')
    summary={'status':'passed','typed_fixture_records':count,'local_markdown_links':links,'decision_records':sum(r['status']=='resolved_for_specification' for r in idx['records']),'open_implementation_questions':sum(r['status']=='open' for r in idx['records']),'execplans':len(list((ROOT/'execplans').glob('*.md'))),'negative_integrity_checks':8,'schema_record_types':len(schema['oneOf']),'fixture_metrics':result,'scope':'Specification and authored synthetic examples only; no CLI, OMP, provider or live recipe was executed.'}
    print(json.dumps(summary,indent=2))
    return summary

if __name__=='__main__':
    try:main()
    except (IntegrityError,OSError,ValueError) as exc:
        print('SPEC VALIDATION FAILED: '+str(exc),file=sys.stderr)
        raise SystemExit(1)
