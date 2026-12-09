import copy,json,pathlib,tempfile,unittest,urllib.error
from unittest.mock import patch
import model_jobs as jobs

class BatchContinuationChecks(unittest.TestCase):
    def record(self,aid):return {'appid':aid,'name':'Test','tags':[],'about_the_game':'Present evidence.','source_hash':'x'}
    def result(self,aid,good=True):return {'appid':aid,'primary':'替代玩法','mechanisms':[{'name':'证据辩论','role':'信息推进' if good else 'invalid role'}],'themes':[],'settings':[],'uncertain':False,'summary':'证据推进'}
    def run_fixture(self,groups,bad_ids,server_errors=()):
        records=[self.record(aid) for group in groups for aid in group];responses=[];items=[]
        for i,group in enumerate(groups):
            response={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[self.result(aid,aid not in bad_ids) for aid in group]})}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
            items.append({'custom_id':str(i),'appids':group,'body':{},'estimate':{'input_tokens_reserved':20,'output_tokens_reserved':30,'reserved_cost_cny':None}})
            class Resp:
                def __init__(self,data):self.data=data
                def __enter__(self):return self
                def __exit__(self,*args):pass
                def read(self):return json.dumps(self.data).encode()
            responses.append(urllib.error.HTTPError('https://example.invalid',500,'test failure',None,None) if i in server_errors else Resp(response))
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)),patch.object(jobs.time,'sleep'),patch.object(jobs.urllib.request,'urlopen',side_effect=responses) as api:
            report=jobs._run_jobs(items,records,{'model':'test','endpoint':'https://example.invalid'},'cheap',None,'fixture-key',10000,continue_on_server_error=bool(server_errors))
            saved=jobs.model_results()
            return report,saved,api.call_count
    def test_single_server_error_defers_batch_and_saves_later_results(self):
        report,saved,calls=self.run_fixture([[1],[2],[3]],set(),{1})
        self.assertEqual(calls,3)
        self.assertEqual(report['unprocessed'],1)
        self.assertEqual(report['reserved_tokens'],150)
        self.assertEqual(report['deferred_batches'][0]['appids'],[2])
        self.assertEqual(set(saved),{'1','3'})
    def test_three_consecutive_server_errors_stop(self):
        report,_,calls=self.run_fixture([[1],[2],[3],[4]],set(),{0,1,2})
        self.assertEqual(calls,3)
        self.assertEqual(report['unprocessed'],4)
        self.assertIn('CONSECUTIVE_SERVER_ERROR_STOP',report['stopped'])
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
