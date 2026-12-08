import copy,json,pathlib,tempfile,unittest
from unittest.mock import patch
import model_jobs as jobs

class BatchContinuationChecks(unittest.TestCase):
    def record(self,aid):return {'appid':aid,'name':'Test','tags':[],'about_the_game':'Present evidence.','source_hash':'x'}
    def result(self,aid,good=True):return {'appid':aid,'primary':'替代玩法','mechanisms':[{'name':'证据辩论','role':'信息推进','quote':'Present evidence.' if good else 'Invented quote.'}],'themes':[],'settings':[],'uncertain':False,'summary':'证据推进'}
    def run_fixture(self,groups,bad_ids):
        records=[self.record(aid) for group in groups for aid in group];responses=[];items=[]
        for i,group in enumerate(groups):
            response={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[self.result(aid,aid not in bad_ids) for aid in group]})}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
            items.append({'custom_id':str(i),'appids':group,'body':{},'estimate':{'input_tokens_reserved':20,'output_tokens_reserved':30,'reserved_cost_cny':None}})
            class Resp:
                def __init__(self,data):self.data=data
                def __enter__(self):return self
                def __exit__(self,*args):pass
                def read(self):return json.dumps(self.data).encode()
            responses.append(Resp(response))
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)),patch.object(jobs.urllib.request,'urlopen',side_effect=responses) as api:
            report=jobs._run_jobs(items,records,{'model':'test','endpoint':'https://example.invalid'},'cheap',None,'fixture-key',10000)
            saved=json.loads((pathlib.Path(t)/'model_results.json').read_text(encoding='utf-8'))
            return report,saved,api.call_count
    def test_partial_failure_does_not_block_later_products(self):
        report,saved,calls=self.run_fixture([[1,2,3],[4,5,6]],{3})
        self.assertEqual(calls,2);self.assertEqual(report['successful'],5);self.assertEqual(report['failed'],1)
        self.assertIsNone(report['stopped']);self.assertEqual(report['unprocessed'],0)
        self.assertEqual(report['status'],'completed_with_failures');self.assertEqual(saved['3']['validation'],'failed');self.assertEqual(saved['6']['validation'],'passed')
    def test_single_all_invalid_group_can_be_followed_by_success(self):
        report,_,calls=self.run_fixture([[1],[2]],{1})
        self.assertEqual(calls,2);self.assertIsNone(report['stopped']);self.assertEqual(report['successful'],1)
    def test_three_consecutive_all_invalid_groups_stop_systemic_failures(self):
        report,_,calls=self.run_fixture([[1],[2],[3],[4]],{1,2,3,4})
        self.assertEqual(calls,3);self.assertEqual(report['unprocessed'],1);self.assertIn('CONSECUTIVE_VALIDATION_STOP',report['stopped'])

if __name__=='__main__':unittest.main()
