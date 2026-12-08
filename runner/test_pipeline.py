import ast,copy,json,pathlib,tempfile,unittest
from unittest.mock import patch
import model_jobs as jobs
from rules import validate,extract,compact

class PipelineChecks(unittest.TestCase):
    def setUp(self):
        self.d={'appid':1,'name':'Demo','short_description':'Use evidence to change the story.','about_the_game':'Present the right evidence.','tags':[],'source_hash':'x'}
        self.o={'products':[{'appid':1,'primary':'替代玩法','mechanisms':[{'name':'证据辩论','role':'信息推进','quote':'Present the right evidence.'}],'themes':[],'settings':[],'uncertain':False,'summary':'证据推进'}]}
    def test_text_files_have_explicit_unicode_encoding(self):
        for source in pathlib.Path(__file__).parent.glob('*.py'):
            for node in ast.walk(ast.parse(source.read_bytes())):
                if not isinstance(node,ast.Call) or not isinstance(node.func,ast.Attribute):continue
                method=node.func.attr
                text_open=method=='open' and node.args and isinstance(node.args[0],ast.Constant) and node.args[0].value in ('r','w','a')
                if method in ('read_text','write_text') or text_open:
                    encoding=next((k.value for k in node.keywords if k.arg=='encoding'),None)
                    self.assertIsNotNone(encoding, f'{source.name}:{node.lineno} needs explicit encoding')
                    self.assertIn(encoding.value, ('utf-8','utf-8-sig'))
    def test_quotes_optional_but_ids_and_schema_required(self):
        validate(self.o,[self.d]);bad=copy.deepcopy(self.o);bad['products'][0]['mechanisms'][0]['quote']='Rephrased feature'
        validate(bad,[self.d]);self.assertNotIn('quote',bad['products'][0]['mechanisms'][0])
        bad['products'][0]['primary']='unknown category'
        with self.assertRaises(ValueError):validate(bad,[self.d])
        with self.assertRaises(ValueError):validate({'products':[]},[self.d])
    def test_negative_management_and_theme_distinction(self):
        d={**self.d,'short_description':'AI story in a tavern.','about_the_game':'This is not a management game! No tavern management, no economy.'}
        r=extract(d);self.assertNotIn('经营管理',[m['name'] for m in r['mechanisms']]);self.assertNotIn('AI NPC',[m['name'] for m in r['mechanisms']])
    def test_compaction_keeps_late_mechanics(self):
        d={**self.d,'about_the_game':'Long plot. '*2500+'\nGAMEPLAY: Each cycle roll dice and assign them to actions.'}
        self.assertIn('roll dice',compact(d));self.assertLessEqual(len(compact(d)),6500)
    def test_cumulative_token_cap_and_cached_resume(self):
        p={'model':'test','endpoint':'https://example.invalid/chat','input_per_million':None,'output_per_million':None}
        d2={**self.d,'appid':2};items=[]
        for i,d in enumerate([self.d,d2]):items.append({'custom_id':str(i),'appids':[d['appid']],'body':jobs.make_body([d],p),'estimate':{'reserved_cost_cny':None,'input_tokens_reserved':100,'output_tokens_reserved':100}})
        response={'choices':[{'finish_reason':'stop','message':{'content':json.dumps(self.o)}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
        class Resp:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self):return json.dumps(response).encode()
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)),patch.object(jobs.urllib.request,'urlopen',return_value=Resp()) as call:
            jobs._run_jobs(items,[self.d,d2],p,'cheap',None,'private-placeholder',max_total_tokens=250)
            self.assertEqual(call.call_count,1)
            jobs._run_jobs(items,[self.d,d2],p,'cheap',None,'private-placeholder',max_total_tokens=250)
            self.assertEqual(call.call_count,1)
            saved=json.loads((pathlib.Path(t)/'model_results.json').read_text(encoding='utf-8-sig'));self.assertIn('1',saved);self.assertNotIn('2',saved)
    def test_unpriced_internal_profile_has_no_money_estimate(self):
        p={'model':'internal','input_per_million':None,'output_per_million':None};e=jobs.estimate(jobs.make_body([self.d],p),p)
        self.assertIsNone(e['illustrative_cost_cny']);self.assertGreater(e['input_tokens_reserved'],e['input_tokens_heuristic'])

if __name__=='__main__':unittest.main()
