"""Exercise real HTTP serialization against a local fixture, never the HY service."""
import json,os,pathlib,shutil,subprocess,sys,tempfile,threading,unittest
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from unittest.mock import patch
import model_jobs as jobs
from rules import validate

class OnlineWorkflowChecks(unittest.TestCase):
    def test_protected_fields_and_compatibility(self):
        d={'appid':1,'name':'Test','tags':[],'about_the_game':'Read the story.'}
        body=jobs.make_body([d],{'model':'test'})
        self.assertNotIn('response_format',body);self.assertNotIn('max_tokens',body)
        self.assertEqual(jobs.make_body([d],{'model':'test','max_output_tokens':8192})['max_tokens'],8192)
        self.assertEqual(jobs.estimate(body,{'model':'test'})['output_tokens_reserved'],32768)
        with self.assertRaises(ValueError):jobs.make_body([d],{'model':'test','body_options':{'max_tokens':100}})
    def test_model_classification_does_not_require_verbatim_choice_evidence(self):
        d={'appid':1,'name':'Test','tags':[],'about_the_game':'Solve puzzles.','_require_structure':True}
        p={'appid':1,'primary':'复合玩法','choice_status':'不明','structure_quote':'Solve puzzles.','mechanisms':[{'name':'解谜','role':'信息推进','quote':'Solve puzzles.'}],'themes':[],'settings':[],'uncertain':False,'summary':'解谜'}
        self.assertEqual(validate({'products':[p]},[d])[0]['primary'],'复合玩法')
    def test_smoke_retains_unknown_reservations_but_allows_one_distinct_probe(self):
        d={'appid':1,'name':'Test','tags':[],'about_the_game':'Read the story.','source_hash':'x'}
        job={'custom_id':'new','appids':[1],'body':jobs.make_body([d],{'model':'test'}),'estimate':{'input_tokens_reserved':50,'output_tokens_reserved':8192,'reserved_cost_cny':None}}
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)),patch.object(jobs.urllib.request,'urlopen',side_effect=TimeoutError()) as api:
            p=pathlib.Path(t)/'usage.jsonl';p.write_text(json.dumps({'job':'old','status':'reserved','reserved_tokens':50000})+'\n',encoding='utf-8')
            report=jobs._run_jobs([job],[d],{'model':'test','endpoint':'https://example.invalid'},'cheap',None,'test-key',10000)
            self.assertEqual(api.call_count,0)
            report=jobs._run_jobs([job],[d],{'model':'test','endpoint':'https://example.invalid'},'cheap',None,'test-key',10000,True)
            self.assertEqual(api.call_count,1);self.assertEqual(report['prior_unresolved_requests'],1)
            self.assertIn('old',p.read_text(encoding='utf-8'));self.assertIn('TimeoutError',report['stopped'])
    def test_real_local_http_through_export_keeps_history_and_images(self):
        source=pathlib.Path(__file__).parent;calls=[]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_POST(self):
                body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                calls.append(body)
                records=json.loads(body['messages'][1]['content'])
                products=[{'appid':d['appid'],'primary':'复合玩法','choice_status':'常规选项','structure_quote':'Make dialogue choices and solve puzzles.','other_core_status':'明确存在','other_core_quote':'Make dialogue choices and solve puzzles.','mechanisms':[{'name':'解谜','role':'信息推进','prominence':'核心','operation':'解开谜题推进','quote':'Make dialogue choices and solve puzzles.'}],'themes':['悬疑'],'settings':[],'uncertain':False,'summary':'剧情选择与解谜并行'} for d in records]
                for p in products:
                    p['interaction_facts']={key:{'status':status,'basis':'Local input explicitly describes dialogue choices and recurring puzzles.'} for key,status in [('in_scope','yes'),('regular_choices','yes'),('replacement_interaction','no'),('independent_gameplay','yes')]}
                    p['mechanisms'][0].update(structure_role='independent_loop',basis='Solve puzzles is explicit in the input.')
                    p['quality_review']={'decision':'confirmed','issues':[],'reason':'Checked choices and puzzles in this response.'}
                raw=json.dumps({'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':products})}}],'usage':{'prompt_tokens':123,'completion_tokens':234}}).encode()
                self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(raw)
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            with tempfile.TemporaryDirectory() as t:
                root=pathlib.Path(t)
                for p in source.glob('*.py'):shutil.copy2(p,root/p.name)
                for name in ['tags_zh_0.json','calibration_50.json','supplemental_sources.json']:shutil.copy2(source/name,root/name)
                def write(name,d):(root/name).write_text(json.dumps(d),encoding='utf-8')
                products=[{'appid':i,'name':'Test '+str(i),'short_description':'Make dialogue choices and solve puzzles.','about_the_game':'Make dialogue choices and solve puzzles.','tags':[{'tagid':3799,'name':'Visual Novel','rank':1}],'steam_release_date':'Jan 1, 2020','details_source_url':'https://example.invalid/source','images':{'cover':'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1/header.jpg','screenshots':[{'id':0,'thumbnail':'https://example.invalid/thumb','full':'https://example.invalid/full'}]}} for i in [1,2]]
                write('products.json',products);write('model_results.json',{'2':{'validation':'failed','error':'historical failure'}})
                profile={'model':'fixture','endpoint':f'http://127.0.0.1:{server.server_port}/chat/completions','key_env':'HY_API_KEY','input_per_million':None,'output_per_million':None}
                write('model_profiles.json',{'cheap':profile,'pricing_checked_on':None,'pricing_source':None})
                env={**os.environ,'HY_API_KEY':'local-fixture-only'}
                result=subprocess.run([sys.executable,str(root/'automate.py'),'--smoke-test','--max-total-tokens','100000','--no-sync'],env=env,capture_output=True,text=True,encoding='utf-8')
                self.assertEqual(result.returncode,0,result.stdout+result.stderr);self.assertEqual(len(calls),1)
                out=json.loads((root/'atlas_payload.json').read_text(encoding='utf-8'))
                self.assertEqual(out['metadata']['model_valid_products'],1);self.assertEqual(out['metadata']['model_failed_products'],1)
                self.assertEqual(out['products'][0]['classification']['primary'],'复合玩法');self.assertFalse(out['products'][0]['classification']['uncertain'])
                self.assertEqual(len(out['products'][0]['images']['screenshots']),1)
                self.assertEqual(out['metadata']['run_report']['actual_usage']['total_tokens'] if 'total_tokens' in out['metadata']['run_report']['actual_usage'] else sum(out['metadata']['run_report']['actual_usage'].values()),357)
                self.assertEqual(out['products'][0]['classification']['quality_checks']['review_mode'],'self_check')
                if os.environ.get('ATLAS_TEST_EXPORT'):pathlib.Path(os.environ['ATLAS_TEST_EXPORT']).write_text(json.dumps(out),encoding='utf-8')
        finally:server.shutdown();server.server_close();thread.join()

if __name__=='__main__':unittest.main()
