import copy,json,pathlib,tempfile,unittest
from unittest.mock import patch
import model_jobs as jobs
from interaction_quality import derive_primary,FACT_KEYS
from response_tools import parse_response
from recover_cache import recover

class InteractionQualityChecks(unittest.TestCase):
    def record(self):return {'appid':1,'name':'Fixture','short_description':'Reply to a phone instead of dialogue choices to branch the story.','about_the_game':'','tags':[],'source_hash':'same'}
    def facts(self,regular='no',replacement='yes',independent='no'):
        return {k:{'status':v,'basis':'Explicit input or missing evidence.'} for k,v in zip(FACT_KEYS,('yes',regular,replacement,independent))}
    def product(self,review=False):
        p={'appid':1,'primary':'替代玩法','classification_reason':'手机回复替代普通剧情选项','interaction_facts':self.facts(),'mechanisms':[{'name':'手机互动','directions':['阅读与选择'],'operation':'回复电话影响剧情分支','structure_role':'replaces_choices','basis':'Input explicitly says phone replies replace choices.','role':'改变分支','prominence':'核心'}],'themes':['悬疑'],'settings':['现代都市'],'summary':'手机回复影响剧情','uncertain':False}
        if review:p['quality_review']={'decision':'confirmed','issues':[],'reason':'Rechecked original input, not just the draft.'}
        return p
    def response(self,product):return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[product]})}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
    def test_fact_structure_decision_not_mechanism_count(self):
        self.assertEqual(derive_primary(self.facts()),'替代玩法')
        self.assertEqual(derive_primary(self.facts('yes','no','yes')),'复合玩法')
        self.assertEqual(derive_primary(self.facts('yes','no','no')),'基础玩法')
        self.assertEqual(derive_primary(self.facts('no','no','no')),'基础玩法')
        self.assertEqual(derive_primary(self.facts('unknown','unknown','unknown')),'待判断')
    def test_fact_classification_contradiction_is_uncertain_not_silent_success(self):
        p=self.product();p['primary']='基础玩法';r={**self.record(),'_require_interaction_facts':True}
        valid,errors,_=parse_response(self.response(p),[r]);self.assertFalse(errors)
        self.assertEqual(valid[1]['primary'],'待判断');self.assertTrue(valid[1]['uncertain']);self.assertEqual(valid[1]['quality_checks']['fact_derived_primary'],'替代玩法')
    def test_auxiliary_or_unknown_input_cannot_become_verified_core(self):
        p=self.product(True);p['mechanisms'][0]['structure_role']='support';r={**self.record(),'_require_interaction_facts':True,'_require_quality_review':True}
        valid,errors,_=parse_response(self.response(p),[r]);self.assertFalse(errors);self.assertTrue(valid[1]['uncertain']);self.assertIn('SUPPORT_CORE_CONFLICT',valid[1]['quality_checks']['consistency_issues']);self.assertFalse(valid[1]['quality_checks']['human_verified'])
    def test_required_facts_review_and_facet_limit_are_enforced(self):
        r={**self.record(),'_require_interaction_facts':True,'_require_quality_review':True}
        for kind in ('facts','review','facets'):
            p=self.product(True)
            if kind=='facts':p.pop('interaction_facts')
            elif kind=='review':p.pop('quality_review')
            else:p['themes']=['恋爱','悬疑','恐怖','成长']
            valid,errors,_=parse_response(self.response(p),[r]);self.assertFalse(valid);self.assertIn(1,errors)
    def test_draft_then_review_have_separate_manifests_usage_and_only_final_results(self):
        r=self.record();profile={'model':'fixture','endpoint':'https://example.invalid'};job={'custom_id':'draft1','workflow_stage':'draft','prompt_version':jobs.PROMPT_VERSION,'appids':[1],'sources':{'1':'same'},'input_sources':{},'body':jobs.make_body([r],profile),'estimate':jobs.estimate(jobs.make_body([r],profile),profile)}
        class Resp:
            def __init__(self,p):self.p=p
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self):return json.dumps(self.p).encode()
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            seen=[]
            def respond(req,**kwargs):
                body=json.loads(req.data);seen.append(body)
                if len(seen)==1:return Resp(self.response(self.product()))
                self.assertFalse((pathlib.Path(t)/'model_results.json').exists())
                supplied=json.loads(body['messages'][1]['content']);self.assertEqual(supplied[0]['text'],jobs.request_record(r)['text']);self.assertIn('draft',supplied[0]);self.assertIn('独立复核',body['messages'][0]['content'])
                return Resp(self.response(self.product(True)))
            with patch.object(jobs.urllib.request,'urlopen',side_effect=respond):report=jobs._run_jobs([job],[r],profile,'cheap',None,'fixture-key')
            output=jobs.model_results()['1'];self.assertEqual(report['successful'],1);self.assertEqual(report['draft_batches'],1);self.assertEqual(report['review_batches'],1);self.assertEqual(report['api_calls_this_run'],2);self.assertEqual(output['workflow_stage'],'review');self.assertEqual(output['draft_job'],'draft1');self.assertTrue(output['output']['quality_checks']['review_completed'])
            lines=[json.loads(s) for s in (pathlib.Path(t)/'usage.jsonl').read_text(encoding='utf-8').splitlines()];self.assertEqual(sum(x['status']=='received' for x in lines),2)
    def test_review_timeout_never_publishes_draft_and_recovery_skips_draft_cache(self):
        r=self.record();profile={'model':'fixture','endpoint':'https://example.invalid'};body=jobs.make_body([r],profile);job={'custom_id':'draft1','workflow_stage':'draft','appids':[1],'body':body,'estimate':jobs.estimate(body,profile),'sources':{'1':'same'}}
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t);(root/'model_cache').mkdir();(root/'model_cache/draft1.json').write_text(json.dumps(self.response(self.product())),encoding='utf-8')
            (root/'products.json').write_text(json.dumps([r]),encoding='utf-8');(root/'jobs_cheap.jsonl').write_text(json.dumps(job)+'\n',encoding='utf-8')
            with patch.object(jobs.urllib.request,'urlopen',side_effect=TimeoutError('fixture')):report=jobs._run_jobs([job],[r],profile,'cheap',None,'fixture-key')
            self.assertEqual(report['successful'],0);self.assertFalse(jobs.model_results());self.assertIn('REQUEST_STOP',report['stopped'])
            recovered=recover(root);self.assertEqual(recovered['draft_cache_batches'],1);self.assertEqual(recovered['valid_results_total'],0)
    def test_review_remaining_issues_cannot_become_confident_classification(self):
        p=self.product(True);p['quality_review'].update(decision='insufficient',issues=['Branching behavior unclear in source']);r={**self.record(),'_require_interaction_facts':True,'_require_quality_review':True}
        valid,errors,_=parse_response(self.response(p),[r]);self.assertFalse(errors);self.assertTrue(valid[1]['uncertain']);self.assertEqual(valid[1]['primary'],'待判断')

    def test_composite_facets_are_separated_not_concatenated(self):
        p=self.product(True);p['themes']=['校园恋爱','科幻悬疑'];p['settings']=[]
        r={**self.record(),'_require_interaction_facts':True,'_require_quality_review':True}
        valid,errors,_=parse_response(self.response(p),[r]);self.assertFalse(errors)
        self.assertEqual(valid[1]['themes'],['恋爱','悬疑']);self.assertEqual(valid[1]['settings'],['校园','科幻'])
    def test_targeted_audit_selects_only_explicit_ids_without_touching_valid_others(self):
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t);records=[self.record(),{**self.record(),'appid':2}]
            (root/'products.json').write_text(json.dumps(records),encoding='utf-8');(root/'calibration_50.json').write_text('[]',encoding='utf-8')
            (root/'model_results.json').write_text(json.dumps({str(r['appid']):{'validation':'passed','source_hash':'same','prompt_version':jobs.PROMPT_VERSION} for r in records}),encoding='utf-8')
            self.assertFalse(jobs.select_records('cheap'));self.assertEqual([r['appid'] for r in jobs.select_records('cheap',review_appids=[2])],[2])
            with self.assertRaises(ValueError):jobs.select_records('cheap',review_appids=[99])
    def test_failed_audit_keeps_old_result_but_marks_review_failure(self):
        r=self.record();profile={'model':'fixture','endpoint':'https://example.invalid'};body=jobs.make_body([r],profile);job={'custom_id':'review1','workflow_stage':'review','appids':[1],'body':body,'estimate':jobs.estimate(body,profile)}
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t);(root/'model_cache').mkdir();(root/'model_cache/review1.json').write_text(json.dumps(self.response(self.product(False))),encoding='utf-8')
            old={'validation':'passed','output':self.product(),'source_hash':'same','needs_review':False};(root/'model_results.json').write_text(json.dumps({'1':old}),encoding='utf-8')
            with patch.object(jobs.urllib.request,'urlopen',side_effect=AssertionError('No API call')):report=jobs._run_jobs([job],[r],profile,'cheap',None,'fixture-key')
            self.assertEqual(report['failed'],1);kept=jobs.model_results()['1'];self.assertEqual(kept['validation'],'passed');self.assertEqual(kept['output'],old['output']);self.assertTrue(kept['needs_review']);self.assertEqual(kept['review_attempt']['status'],'failed')

    def decisive_record(self):
        return {**self.record(),'_require_interaction_facts':True,'_require_quality_review':True,'_decisive_classification':True,'_quality_review_mode':'self_check'}
    def final_job(self,r,profile,key='final1'):
        body=jobs.make_body([r],profile)
        return {'custom_id':key,'workflow_stage':'final','classification_policy':'semantic','prompt_version':jobs.PROMPT_VERSION,'appids':[r['appid']],'body':body,'estimate':jobs.estimate(body,profile),'sources':{str(r['appid']):r['source_hash']}}
    def test_semantic_basic_does_not_require_proof_other_gameplay_absent(self):
        for role in ('reading','regular_choice'):
            p=self.product(True);p.update(primary='基础玩法',classification_reason='阅读和常规选择推进故事',interaction_facts=self.facts('unknown','unknown','unknown'))
            p['mechanisms'][0].update(name='阅读推进' if role=='reading' else '剧情选择',structure_role=role)
            valid,errors,_=parse_response(self.response(p),[self.decisive_record()])
            self.assertFalse(errors);self.assertEqual(valid[1]['primary'],'基础玩法');self.assertFalse(valid[1]['uncertain'])
    def test_semantic_replacement_accepts_unknown_nonessential_facts(self):
        p=self.product(True);p['interaction_facts']=self.facts('unknown','yes','unknown')
        valid,errors,_=parse_response(self.response(p),[self.decisive_record()])
        self.assertFalse(errors);self.assertEqual(valid[1]['primary'],'替代玩法');self.assertFalse(valid[1]['uncertain'])
    def test_unknown_without_main_operation_is_not_defaulted_to_basic(self):
        p=self.product(True);p.update(primary='基础玩法',interaction_facts=self.facts('unknown','unknown','unknown'),mechanisms=[])
        valid,errors,_=parse_response(self.response(p),[self.decisive_record()])
        self.assertFalse(errors);self.assertEqual(valid[1]['primary'],'待判断')
    def test_core_reading_remains_legal_and_legacy_support_is_corrected(self):
        p=self.product(True);p['mechanisms'].append({'name':'线性阅读','operation':'阅读故事','role':'信息推进','prominence':'核心','structure_role':'support','basis':'Input describes visual novel reading.'})
        valid,errors,_=parse_response(self.response(p),[self.decisive_record()])
        self.assertFalse(errors);self.assertFalse(valid[1]['uncertain']);self.assertEqual(valid[1]['mechanisms'][1]['structure_role'],'reading');self.assertEqual(valid[1]['mechanisms'][1]['prominence'],'核心')
    def test_single_final_self_check_cache_and_offline_recovery(self):
        r=self.record();profile={'model':'fixture','endpoint':'https://example.invalid'};job=self.final_job(r,profile)
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t);(root/'model_cache').mkdir();(root/'model_cache/final1.json').write_text(json.dumps(self.response(self.product(True))),encoding='utf-8')
            (root/'products.json').write_text(json.dumps([r]),encoding='utf-8');(root/'jobs_cheap.jsonl').write_text(json.dumps(job)+'\n',encoding='utf-8')
            with patch.object(jobs.urllib.request,'urlopen',side_effect=AssertionError('No API call')):report=jobs._run_jobs([job],[r],profile,'cheap',None,'fixture-key')
            self.assertEqual(report['successful'],1);self.assertEqual(report['self_check_batches'],1);self.assertEqual(report['review_batches'],0)
            out=jobs.model_results()['1'];self.assertEqual(out['workflow_stage'],'final');self.assertEqual(out['output']['quality_checks']['review_mode'],'self_check')
            (root/'model_results.json').unlink();recovered=recover(root);self.assertEqual(recovered['valid_results_total'],1);self.assertFalse(jobs.model_results()['1']['needs_review'])
    def test_final_without_self_check_cannot_be_recovered(self):
        r=self.record();profile={'model':'fixture'};job=self.final_job(r,profile)
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);(root/'model_cache').mkdir();(root/'model_cache/final1.json').write_text(json.dumps(self.response(self.product(False))),encoding='utf-8')
            (root/'products.json').write_text(json.dumps([r]),encoding='utf-8');(root/'jobs_cheap.jsonl').write_text(json.dumps(job)+'\n',encoding='utf-8')
            report=recover(root);self.assertEqual(report['valid_results_total'],0);self.assertEqual(report['failed'],1)
    def test_only_conflicting_final_products_receive_independent_review(self):
        r=self.record();other={**r,'appid':2};profile={'model':'fixture','endpoint':'https://example.invalid'};job=self.final_job(r,profile);job['appids']=[1,2];job['body']=jobs.make_body([r,other],profile)
        bad=self.product(True);bad['primary']='基础玩法';good=self.product(True);good['appid']=2
        response={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[bad,good]})}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t);(root/'model_cache').mkdir();(root/'model_cache/final1.json').write_text(json.dumps(response),encoding='utf-8')
            def respond(req,**kwargs):
                supplied=json.loads(json.loads(req.data)['messages'][1]['content']);self.assertEqual([x['appid'] for x in supplied],[1])
                self.assertNotIn('1',jobs.model_results());self.assertIn('2',jobs.model_results())
                class Resp:
                    def __enter__(self):return self
                    def __exit__(self,*args):pass
                    def read(inner):return json.dumps(self.response(self.product(True))).encode()
                return Resp()
            with patch.object(jobs.urllib.request,'urlopen',side_effect=respond) as api:report=jobs._run_jobs([job],[r,other],profile,'cheap',None,'fixture-key')
            self.assertEqual(api.call_count,1);self.assertEqual(report['successful'],2);self.assertEqual(report['review_batches'],1);self.assertEqual(jobs.model_results()['1']['workflow_stage'],'review');self.assertEqual(jobs.model_results()['2']['workflow_stage'],'final')
            (root/'products.json').write_text(json.dumps([r,other]),encoding='utf-8');(root/'jobs_cheap.jsonl').write_text(json.dumps(job)+'\n',encoding='utf-8');(root/'model_results.json').unlink()
            recovered=recover(root);self.assertEqual(recovered['successful'],2);self.assertEqual(jobs.model_results()['1']['workflow_stage'],'review');self.assertEqual(jobs.model_results()['1']['output']['primary'],'替代玩法')
            review_manifest=next((root/'job_history').glob('*quality_review.jsonl'));review_job=json.loads(review_manifest.read_text(encoding='utf-8'));cache=root/'model_cache'/(review_job['custom_id']+'.json');raw=cache.read_bytes();cache.unlink();(root/'model_results.json').unlink()
            recover(root);self.assertEqual(jobs.model_results()['1']['workflow_stage'],'final')
            cache.write_bytes(raw);recover(root);self.assertEqual(jobs.model_results()['1']['workflow_stage'],'review');self.assertEqual(jobs.model_results()['1']['output']['primary'],'替代玩法')
    def test_positive_conflict_still_reviews_when_other_facts_unknown(self):
        p=self.product(True);p.update(primary='基础玩法',interaction_facts=self.facts('unknown','yes','unknown'))
        valid,errors,_=parse_response(self.response(p),[self.decisive_record()])
        self.assertFalse(errors);self.assertTrue(any(x.startswith('STRUCTURE_FACT_CONFLICT') for x in valid[1]['quality_checks']['consistency_issues']))
    def test_open_choice_name_cannot_conflict_with_negative_choice_fact(self):
        p=self.product(True);p.update(primary='基础玩法',interaction_facts=self.facts('no','unknown','unknown'));p['mechanisms'][0].update(name='分支选择',structure_role='regular_choice')
        valid,errors,_=parse_response(self.response(p),[self.decisive_record()])
        self.assertFalse(errors);self.assertEqual(valid[1]['primary'],'待判断');self.assertTrue(any(x.startswith('CHOICE_MECHANISM_CONFLICT') for x in valid[1]['quality_checks']['consistency_issues']))
    def test_final_timeout_cannot_publish_new_result(self):
        r=self.record();profile={'model':'fixture','endpoint':'https://example.invalid'};job=self.final_job(r,profile)
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            with patch.object(jobs.urllib.request,'urlopen',side_effect=TimeoutError()):report=jobs._run_jobs([job],[r],profile,'cheap',None,'fixture-key')
            self.assertFalse(jobs.model_results());self.assertIn('REQUEST_STOP',report['stopped'])

if __name__=='__main__':unittest.main()
