import copy,json,pathlib,tempfile,unittest
from unittest.mock import patch
import backfill_reviews as reviews
import model_jobs as jobs
from response_tools import parse_response

class ReviewChecks(unittest.TestCase):
    def raw(self,total=10,positive=8):return {'success':1,'query_summary':{'total_reviews':total,'total_positive':positive,'total_negative':total-positive}}
    def test_exact_counts_zero_and_invalid_values(self):
        p=reviews.parse_summary(self.raw(),reviews.review_url(1));self.assertTrue(reviews.exact_summary(p));self.assertEqual(p['positive_pct'],80)
        zero=reviews.parse_summary(self.raw(0,0),reviews.review_url(1));self.assertTrue(reviews.exact_summary(zero));self.assertIsNone(zero['positive_pct'])
        for raw in [[],{},self.raw(10,11),{'success':1,'query_summary':{'total_reviews':True,'total_positive':1,'total_negative':0}}]:
            with self.assertRaises(ValueError):reviews.parse_summary(raw,reviews.review_url(1))
    def test_new_service_url_and_response_without_success(self):
        import urllib.parse
        url=reviews.review_url(1);parsed=urllib.parse.urlsplit(url);params=json.loads(urllib.parse.parse_qs(parsed.query)['input_json'][0])
        self.assertEqual(parsed.hostname,'api.steampowered.com');self.assertEqual(params['languages'],['all']);self.assertEqual(params['purchase_type'],1);self.assertEqual(params['review_type'],0);self.assertEqual(params['cursor'],'*')
        raw={'response':{'query_summary':self.raw()['query_summary']},'fetched_at_utc':'2026-01-01T00:00:00Z'}
        result=reviews.parse_summary(raw,url);self.assertEqual(result['review_summary']['total_positive'],8);self.assertEqual(result['review_summary']['fetched_at_utc'],raw['fetched_at_utc'])
        with self.assertRaises(ValueError):reviews.parse_summary({'response':{}},url)
    def test_fetch_only_can_run_alongside_hy_and_resume_without_product_writes(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);self.fixture(root);before=(root/'products.json').read_bytes();(root/'model_run.lock').write_bytes(b'active HY')
            def fetch(aid,cache,refresh):
                raw={'response':{'query_summary':self.raw()['query_summary']}};reviews.dump(cache/f'{aid}.json',raw);return reviews.parse_summary(raw,reviews.review_url(aid)),True
            with patch.object(reviews,'fetch_summary',side_effect=fetch) as api:
                result=reviews.fetch_only(root,pause=0);again=reviews.fetch_only(root,pause=0)
            self.assertEqual(result['cached_products_total'],1);self.assertEqual(again['planned'],0);self.assertEqual(api.call_count,1);self.assertEqual(result['product_files_written'],0);self.assertEqual((root/'products.json').read_bytes(),before);self.assertEqual((root/'model_run.lock').read_bytes(),b'active HY')
    def test_apply_cache_only_preserves_timestamp_and_never_requests_network(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);self.fixture(root);cache=root/'review_cache';cache.mkdir();raw={'response':{'query_summary':self.raw()['query_summary']},'fetched_at_utc':'2026-01-01T00:00:00Z'};reviews.dump(cache/'1.json',raw)
            with patch.object(reviews.urllib.request,'urlopen',side_effect=AssertionError('No network')):
                result=reviews.backfill(root,execute=True,pause=0,cache_only=True)
            self.assertEqual(result['network_summaries'],0);self.assertEqual(result['cached_summaries'],1);self.assertEqual(reviews.read(root/'products.json')[0]['review_summary']['fetched_at_utc'],raw['fetched_at_utc'])
    def fixture(self,root):
        product={'appid':1,'name':'Test','source_hash':'same','short_description':'Read.','classification':{'engine':'model','primary':'基础玩法'},'images':{'cover':'x'},'review_summary':{'total_reviews':100,'scope':'english_language'}}
        (root/'products.json').write_text(json.dumps([product]),encoding='utf-8')
        (root/'atlas_payload.json').write_text(json.dumps({'products':[copy.deepcopy(product)],'metadata':{'model_valid_products':1}}),encoding='utf-8')
        (root/'model_results.json').write_text('unchanged model file',encoding='utf-8');return product
    def test_incremental_patch_preserves_all_non_review_data_and_skips_success(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);old=self.fixture(root);p=reviews.parse_summary(self.raw(),reviews.review_url(1))
            with patch.object(reviews,'fetch_summary',return_value=(p,True)) as api:
                report=reviews.backfill(root,execute=True,pause=0);self.assertEqual(api.call_count,1);self.assertEqual(report['exact_products_total'],1)
                second=reviews.backfill(root,execute=True,pause=0);self.assertEqual(second['planned'],0);self.assertEqual(api.call_count,1)
            result=reviews.read(root/'atlas_payload.json')['products'][0]
            for key in ('classification','source_hash','short_description','images'):self.assertEqual(result[key],old[key])
            self.assertEqual((root/'model_results.json').read_text(encoding='utf-8'),'unchanged model file');self.assertTrue(list((root/'backups').glob('*')))
    def test_failure_does_not_erase_old_summary_and_dry_run_is_read_only(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);old=self.fixture(root);before=(root/'products.json').read_bytes()
            with patch.object(reviews,'fetch_summary',side_effect=ValueError('STEAM_REDIRECT')) as api:
                report=reviews.backfill(root);self.assertEqual(api.call_count,0);self.assertEqual((root/'products.json').read_bytes(),before)
                report=reviews.backfill(root,execute=True,pause=0);self.assertEqual(report['failed'],1)
            saved=reviews.read(root/'products.json')[0];self.assertEqual(saved['review_summary'],old['review_summary']);self.assertEqual(saved['review_attempt']['status'],'failed')
    def test_active_hy_lock_prevents_any_write(self):
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t);self.fixture(root);(root/'model_run.lock').touch();before=(root/'products.json').read_bytes()
            with self.assertRaises(RuntimeError):reviews.backfill(root,execute=True)
            self.assertEqual((root/'products.json').read_bytes(),before)

class JsonRetryChecks(unittest.TestCase):
    def record(self,aid):return {'appid':aid,'name':'Test','tags':[],'about_the_game':'Read and choose.','source_hash':'x'}
    def response(self,aid):return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[{'appid':aid,'primary':'基础玩法','mechanisms':[],'themes':[],'settings':[],'uncertain':False,'summary':'阅读'}]})}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
    def test_orphan_duplicate_key_and_trailing_comma_are_audited_without_mutation(self):
        r=self.response(1);r['choices'][0]['message']['content']=r['choices'][0]['message']['content'].replace('"summary":','"summary","summary":').replace('"阅读"','"阅读",');original=copy.deepcopy(r)
        valid,errors,warning=parse_response(r,[self.record(1)],jobs.ALLOWED)
        self.assertEqual(set(valid),{1});self.assertFalse(errors);self.assertIn('JSON_SYNTAX_REPAIRED',warning);self.assertEqual(r,original)
    def test_no_repair_of_truncation_or_missing_values(self):
        for text in ['{"products":[','{"products":[{"appid":1,"primary":}]}']:
            r=self.response(1);r['choices'][0]['message']['content']=text
            with self.assertRaises(ValueError):parse_response(r,[self.record(1)],jobs.ALLOWED)
    def run_fixture(self,responses):
        records=[self.record(1),self.record(2)];profile={'model':'fixture','endpoint':'https://example.invalid'}
        items=[{'custom_id':str(d['appid']),'appids':[d['appid']],'body':jobs.make_body([d],profile),'sources':{str(d['appid']):'x'},'estimate':{'input_tokens_reserved':10000000,'output_tokens_reserved':32768,'reserved_cost_cny':None}} for d in records]
        class Resp:
            def __init__(self,r):self.r=r
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self):return json.dumps(self.r).encode()
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)),patch.object(jobs.urllib.request,'urlopen',side_effect=[Resp(r) for r in responses]) as api:
            report=jobs._run_jobs(items,records,profile,'cheap',None,'fixture-key')
            return report,jobs.model_results(),api.call_count,len(list((pathlib.Path(t)/'job_history').glob('*.jsonl')))
    def test_invalid_json_retry_can_succeed_without_failed_classification_or_token_cap(self):
        bad=self.response(1);bad['choices'][0]['message']['content']='{"products":['
        report,saved,calls,manifests=self.run_fixture([bad,self.response(1),self.response(2)])
        self.assertEqual(calls,3);self.assertEqual(report['successful'],2);self.assertEqual(report['failed'],0);self.assertIsNone(report['stopped']);self.assertEqual(manifests,1);self.assertEqual(saved['1']['job'],'1-retry1');self.assertGreater(report['reserved_tokens'],2000000)
    def test_exhausted_json_retry_continues_to_next_batch(self):
        bad=self.response(1);bad['choices'][0]['message']['content']='{"products":['
        report,saved,calls,manifests=self.run_fixture([bad,bad,bad,self.response(2)])
        self.assertEqual(calls,4);self.assertEqual(report['failed'],1);self.assertEqual(report['successful'],1);self.assertIsNone(report['stopped']);self.assertEqual(saved['2']['validation'],'passed');self.assertEqual(manifests,2)

if __name__=='__main__':unittest.main()
