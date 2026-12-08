import json,pathlib,tempfile,unittest
from unittest.mock import patch
import model_jobs as jobs
from recover_cache import recover
from rules import request_record

class ManifestRecoveryChecks(unittest.TestCase):
    def fixture(self,root):
        d={'appid':1,'name':'Test','short_description':'Read the story.','about_the_game':'','tags':[],'source_hash':'same'}
        job={'custom_id':'good','appids':[1],'sources':{'1':'same'},'body':{'model':'fixture','messages':[{}, {'content':json.dumps([request_record(d)])}]}}
        result={'appid':1,'primary':'基础玩法','mechanisms':[],'themes':[],'settings':[],'uncertain':False,'summary':'阅读故事'}
        (root/'products.json').write_text(json.dumps([d]),encoding='utf-8');(root/'model_cache').mkdir()
        (root/'model_cache/good.json').write_text(json.dumps({'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[result]})}}]}),encoding='utf-8')
        return d,job
    def test_broken_middle_tail_and_encoding_do_not_hide_good_jobs(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);_,job=self.fixture(root)
            path=root/'jobs_cheap.jsonl'
            original=b'{"custom_id":"truncated\n'+json.dumps(job).encode()+b'\n\xff\n{"unfinished":"text'
            path.write_bytes(original)
            with patch('urllib.request.urlopen',side_effect=AssertionError('Recovery must remain offline')):report=recover(root)
            self.assertEqual(report['valid_results_total'],1);self.assertEqual(report['invalid_manifest_lines'],3)
            self.assertEqual([e['line'] for e in report['manifest_errors']],[1,3,4]);self.assertEqual(path.read_bytes(),original)
            self.assertEqual(report['api_calls_this_run'],0);self.assertEqual(report['status'],'recovered_with_manifest_errors')
    def test_invalid_job_shape_does_not_suppress_later_valid_copy(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);_,job=self.fixture(root)
            (root/'jobs_cheap.jsonl').write_text('\n'.join([json.dumps({'custom_id':'good','appids':[1]}),'[]',json.dumps(job)]),encoding='utf-8')
            report=recover(root);self.assertEqual(report['invalid_manifest_lines'],2);self.assertEqual(report['valid_results_total'],1)
    def test_all_bad_lines_still_produce_actionable_report(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);self.fixture(root)
            (root/'jobs_cheap.jsonl').write_text('{"unfinished":"',encoding='utf-8')
            report=recover(root);self.assertEqual(report['valid_results_total'],0);self.assertEqual(report['invalid_manifest_lines'],1)
            self.assertTrue((root/'recovery_report.json').exists());self.assertEqual(report['manifest_errors'][0]['file'],'jobs_cheap.jsonl')
    def test_new_request_manifest_is_atomic_and_preserves_old_file(self):
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t);d,_=self.fixture(root)
            (root/'calibration_50.json').write_text('[]',encoding='utf-8')
            (root/'model_profiles.json').write_text(json.dumps({'cheap':{'model':'fixture','input_per_million':None,'output_per_million':None},'pricing_checked_on':None,'pricing_source':None}),encoding='utf-8')
            (root/'jobs_cheap.jsonl').write_bytes(b'{"broken_old":"')
            jobs.prepare('cheap')
            self.assertEqual(len((root/'jobs_cheap.jsonl').read_text(encoding='utf-8').splitlines()),1)
            old=list((root/'job_history').glob('*.jsonl'));self.assertEqual(len(old),1);self.assertEqual(old[0].read_bytes(),b'{"broken_old":"')
            self.assertFalse((root/'jobs_cheap.jsonl.tmp').exists())

if __name__=='__main__':unittest.main()
