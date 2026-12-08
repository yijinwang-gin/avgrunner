"""Schema validation, program source association, and offline salvage of old quotes."""
import copy,json,pathlib,tempfile,unittest
from unittest.mock import patch
import model_jobs as jobs
from rules import validate,compact,PROMPT_VERSION
from response_tools import parse_response
from recover_cache import recover

class InterpretationChecks(unittest.TestCase):
    def setUp(self):
        self.d={'appid':1,'name':'Test','short_description':'','about_the_game':'Check documents and decide who may enter.','tags':[],'source_hash':'same','store_url':'https://example.invalid/store','supplemental':{'text':'Additional controls information.','source_url':'https://example.invalid/manual','source_type':'Manual'}}
        self.p={'appid':1,'primary':'替代玩法','classification_reason':'证件操作推进决策','mechanisms':[{'name':'文书裁决','role':'改变分支','prominence':'核心','operation':'检查证件决定放行'}],'themes':[],'settings':[],'uncertain':False,'summary':'证件审查'}
    def response(self,p=None):return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[p or self.p]})}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
    def test_no_quotes_required_and_sources_are_attached_by_program(self):
        valid,errors,_=parse_response(self.response(),[self.d],jobs.ALLOWED)
        self.assertFalse(errors);p=valid[1];self.assertEqual(p['primary'],'替代玩法')
        self.assertEqual(p['input_context']['text'],compact(self.d));self.assertEqual(len(p['input_context']['sources']),2)
        self.assertFalse(p['input_context']['classification_verified'])
    def test_old_paraphrased_quotes_are_not_misrepresented_as_verbatim(self):
        p=copy.deepcopy(self.p);p['structure_quote']='A paraphrase, not a source quote';p['other_core_quote']='another paraphrase';p['mechanisms'][0]['quote']='rephrased operation'
        valid,errors,_=parse_response(self.response(p),[self.d],jobs.ALLOWED)
        self.assertFalse(errors);self.assertNotIn('structure_quote',valid[1]);self.assertNotIn('quote',valid[1]['mechanisms'][0])
    def test_source_context_cannot_be_supplied_by_model(self):
        p=copy.deepcopy(self.p);p['input_context']={'text':'fabricated','sources':[{'url':'https://fabricated.invalid'}],'classification_verified':True}
        valid,_,_=parse_response(self.response(p),[self.d],jobs.ALLOWED)
        self.assertEqual(valid[1]['input_context']['text'],compact(self.d));self.assertFalse(valid[1]['input_context']['classification_verified'])
    def test_schema_ids_and_facets_still_checked(self):
        for change in [{'appid':True},{'primary':'invalid'},{'themes':'invalid'},{'uncertain':'false'}]:
            p={**self.p,**change}
            with self.assertRaises(ValueError):validate({'products':[p]},[self.d])
    def test_failed_quote_cache_recovers_offline_and_is_not_selected_for_paid_refresh(self):
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t);(root/'model_cache').mkdir()
            def write(name,obj):(root/name).write_text(json.dumps(obj),encoding='utf-8')
            write('products.json',[self.d]);write('calibration_50.json',[])
            write('model_results.json',{'1':{'validation':'failed','source_hash':'same','error':'Structure quote is not a supplied substring'}})
            submitted='The exact historical submitted text.'
            job={'custom_id':'old','appids':[1],'prompt_version':'taxonomy-2026-12-08-v5','sources':{'1':'same'},'body':{'model':'test','messages':[{}, {'content':json.dumps([{'appid':1,'name':'Test','text':submitted}])}]}}
            (root/'jobs_cheap.jsonl').write_text(json.dumps(job)+'\n',encoding='utf-8')
            p=copy.deepcopy(self.p);p['structure_quote']='not copied';write('model_cache/old.json',self.response(p))
            with patch('urllib.request.urlopen',side_effect=AssertionError('No paid or network call during recovery')):report=recover(root)
            self.assertEqual(report['valid_results_total'],1);self.assertEqual(report['api_calls_this_run'],0)
            saved=json.loads((root/'model_results.json').read_text(encoding='utf-8'))['1']
            self.assertEqual(saved['output']['input_context']['text'],submitted)
            self.assertEqual(saved['prompt_version'],'taxonomy-2026-12-08-v5');self.assertEqual(saved['validated_with_prompt'],PROMPT_VERSION)
            self.assertEqual(jobs.select_records('cheap',True,True,True),[])
    def test_existing_downgraded_result_revalidated_from_its_own_raw_response(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);(root/'model_cache').mkdir()
            def write(name,obj):(root/name).write_text(json.dumps(obj),encoding='utf-8')
            write('products.json',[self.d]);write('model_results.json',{'1':{'validation':'passed','source_hash':'same','job':'preferred','output':{**self.p,'primary':'待判断','uncertain':True}}})
            jobs_data=[]
            for key,primary in [('preferred','替代玩法'),('other','复合玩法')]:
                jobs_data.append({'custom_id':key,'appids':[1],'sources':{'1':'same'},'body':{'model':'test','messages':[{}, {'content':json.dumps([{'appid':1,'text':'Historical input'}])}]}})
                write('model_cache/'+key+'.json',self.response({**self.p,'primary':primary}))
            (root/'jobs_cheap.jsonl').write_text('\n'.join(json.dumps(j) for j in jobs_data),encoding='utf-8')
            recover(root);saved=json.loads((root/'model_results.json').read_text(encoding='utf-8'))['1']
            self.assertEqual(saved['output']['primary'],'替代玩法');self.assertEqual(saved['job'],'preferred')
    def test_explicit_refresh_skips_old_valid_when_revalidated_under_current_policy(self):
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t)
            def write(name,obj):(root/name).write_text(json.dumps(obj),encoding='utf-8')
            write('products.json',[self.d]);write('calibration_50.json',[])
            write('model_results.json',{'1':{'validation':'passed','source_hash':'same','prompt_version':'old'}})
            self.assertEqual(len(jobs.select_records('cheap',True,True,True)),1)
            write('model_results.json',{'1':{'validation':'passed','source_hash':'same','prompt_version':'old','validated_with_prompt':PROMPT_VERSION}})
            self.assertEqual(jobs.select_records('cheap',True,True,True),[])

if __name__=='__main__':unittest.main()
