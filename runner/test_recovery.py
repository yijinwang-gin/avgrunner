import copy,json,pathlib,tempfile,unittest,shutil,subprocess,sys
from unittest.mock import patch
import model_jobs as jobs
from recover_cache import recover
from response_tools import parse_response,usage_of
from rules import request_record

class RecoveryChecks(unittest.TestCase):
    def setUp(self):
        self.d={'appid':1,'name':'Test','short_description':'','about_the_game':'Present the right evidence.','tags':[],'source_hash':'source'}
        self.p={'appid':1,'primary':'替代玩法','mechanisms':[{'name':'证据辩论','role':'信息推进','quote':'Present the right evidence.'}],'themes':[],'settings':[],'uncertain':False,'summary':'证据推进'}
    def response(self,reason='stop',products=None):return {'choices':[{'finish_reason':reason,'message':{'content':json.dumps({'products':products or [self.p]})}}],'usage':{'prompt_tokens':20,'completion_tokens':30}}
    def test_aliases_and_missing_finish_need_complete_valid_json(self):
        for reason in ['stop','eos','end_turn',None]:
            valid,errors,warning=parse_response(self.response(reason),[self.d],jobs.ALLOWED)
            self.assertEqual(len(valid),1);self.assertFalse(errors);self.assertEqual(bool(warning),reason is None)
        bad=self.response(None);bad['choices'][0]['message']['content']='{"products":['
        with self.assertRaisesRegex(ValueError,'INVALID_JSON'):parse_response(bad,[self.d],jobs.ALLOWED)
    def test_explicit_truncation_and_unknown_reason_are_not_accepted(self):
        for reason in ['length','content_filter','unexpected-provider-code']:
            with self.assertRaises(ValueError):parse_response(self.response(reason),[self.d],jobs.ALLOWED)
    def test_nested_usage_and_content_blocks(self):
        r=self.response('eos');r['usage']={'input_tokens':5,'output_tokens':9};r['choices'][0]['message']['content']=[{'type':'text','text':r['choices'][0]['message']['content']}]
        self.assertEqual(usage_of({'data':r})['total_tokens'],14)
        self.assertEqual(len(parse_response({'data':r},[self.d],jobs.ALLOWED)[0]),1)
    def test_one_bad_product_does_not_discard_good_sibling(self):
        d2={**self.d,'appid':2};p2={**self.p,'appid':2,'mechanisms':[{'name':'证据辩论','role':'invalid role','quote':'invented'}]}
        valid,errors,_=parse_response(self.response(products=[self.p,p2]),[self.d,d2],jobs.ALLOWED)
        self.assertEqual(set(valid),{1});self.assertEqual(set(errors),{2})
    def test_offline_recovery_uses_original_manifest_and_never_calls_api(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);(root/'model_cache').mkdir()
            def write(name,value):(root/name).write_text(json.dumps(value),encoding='utf-8')
            write('products.json',[self.d]);write('model_results.json',{'1':{'validation':'failed','source_hash':'source'}})
            job={'custom_id':'old','appids':[1],'body':{'model':'test','messages':[{}, {'content':json.dumps([request_record(self.d)])}]}}
            (root/'jobs_cheap.jsonl').write_text(json.dumps(job)+'\n',encoding='utf-8');write('model_cache/old.json',self.response('eos'))
            (root/'usage.jsonl').write_text('existing usage',encoding='utf-8')
            with patch('urllib.request.urlopen',side_effect=AssertionError('Offline recovery must not call API')):
                report=recover(root)
            self.assertEqual(report['valid_results_total'],1);self.assertEqual(report['api_calls_this_run'],0)
            self.assertEqual((root/'usage.jsonl').read_text(encoding='utf-8'),'existing usage')
            self.assertTrue(list((root/'backups').glob('*.json')))
    def test_bad_response_retries_are_bounded_and_do_not_hide_failure(self):
        profile={'model':'test','endpoint':'https://example.invalid','input_per_million':None,'output_per_million':None}
        items=[{'custom_id':str(i),'appids':[1],'body':jobs.make_body([self.d],profile),'estimate':{'reserved_cost_cny':None,'input_tokens_reserved':10,'output_tokens_reserved':10}} for i in range(2)]
        raw=self.response('length')
        class Resp:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self):return json.dumps(raw).encode()
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)),patch.object(jobs.urllib.request,'urlopen',return_value=Resp()) as api:
            report=jobs._run_jobs(items,[self.d],profile,'cheap',None,'fake-private-key',1000)
            self.assertEqual(api.call_count,6);self.assertEqual(report['failed'],2);self.assertIsNone(report['stopped']);self.assertEqual(len(report['response_retries']),4)
            self.assertNotIn('fake-private-key',(pathlib.Path(t)/'run_report.json').read_text(encoding='utf-8'))
    def test_regex_does_not_decide_compound_class(self):
        from rules import extract
        result=extract({**self.d,'about_the_game':'Includes puzzles and minigames.'})
        self.assertEqual(result['primary'],'待判断');self.assertTrue(result['mechanisms'])
    def test_complete_offline_pipeline_exports_partial_results_truthfully(self):
        source=pathlib.Path(__file__).parent
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t)
            for p in source.glob('*.py'):shutil.copy2(p,root/p.name)
            for name in ['tags_zh_0.json','calibration_50.json','supplemental_sources.json']:shutil.copy2(source/name,root/name)
            products=[{**self.d,'steam_release_date':'Jan 1, 2020','details_source_url':'https://example.invalid/source','tags':[{'tagid':3799,'name':'Visual Novel','rank':1}],'images':{'cover':'https://example.invalid/image','screenshots':[]}}, {**self.d,'appid':2,'steam_release_date':'Jan 1, 2020','details_source_url':'https://example.invalid/source','tags':[{'tagid':3799,'name':'Visual Novel','rank':1}],'images':{'cover':'https://example.invalid/image','screenshots':[]}}]
            (root/'products.json').write_text(json.dumps(products),encoding='utf-8');(root/'model_cache').mkdir()
            lines=[]
            for i,d in enumerate(products):
                lines.append({'custom_id':str(i),'appids':[d['appid']],'body':{'model':'test','messages':[{}, {'content':json.dumps([request_record(d)])}]}})
                (root/'model_cache'/f'{i}.json').write_text(json.dumps(self.response('eos' if i==0 else 'length')),encoding='utf-8')
            (root/'jobs_cheap.jsonl').write_text('\n'.join(json.dumps(j) for j in lines),encoding='utf-8')
            result=subprocess.run([sys.executable,str(root/'automate.py'),'--recover-only','--no-sync'],capture_output=True,text=True,encoding='utf-8')
            self.assertEqual(result.returncode,2,result.stderr)
            output=json.loads((root/'atlas_payload.json').read_text(encoding='utf-8-sig'))
            self.assertEqual(output['metadata']['model_valid_products'],1);self.assertEqual(output['metadata']['model_failed_products'],1)
            self.assertTrue(output['metadata']['classification_export_ready']);self.assertEqual(output['metadata']['recovery_report']['api_calls_this_run'],0)
            self.assertEqual(output['products'][0]['images']['cover'],'https://example.invalid/image')
            self.assertEqual(output['products'][1]['classification_attempt']['status'],'failed')

if __name__=='__main__':unittest.main()
