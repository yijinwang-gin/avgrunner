import json,pathlib,tempfile,unittest
import model_jobs as jobs
from configure_model import configure

class ConfigurationChecks(unittest.TestCase):
    def test_provider_default_has_no_wire_limit_and_keeps_budget_reservation(self):
        p={'model':'fixture','max_output_tokens':None,'output_tokens_reservation':65536}
        d={'appid':1,'name':'Test','about_the_game':'Read the story.','tags':[]}
        body=jobs.make_body([d],p)
        self.assertNotIn('max_tokens',body);self.assertNotIn('max_completion_tokens',body)
        self.assertEqual(jobs.estimate(body,p)['output_tokens_reserved'],65536)
        self.assertEqual(jobs.estimate(body,{'model':'fixture'})['output_tokens_reserved'],32768)
        with self.assertRaises(ValueError):jobs.estimate(body,{'model':'fixture','output_tokens_reservation':0})
    def test_configuration_preserves_private_settings_and_resets_no_think(self):
        with tempfile.TemporaryDirectory() as t:
            path=pathlib.Path(t)/'model_profiles.json'
            old={'cheap':{'model':'old','endpoint':'https://example.invalid/chat','key_env':'PRIVATE_KEY','body_options':{'reasoning_effort':'no_think','thinking':{'type':'disabled'},'enable_thinking':False,'temperature':0.2}},'review':{'model':'unchanged'}}
            path.write_text(json.dumps(old),encoding='utf-8')
            configure(path,'fixture-flash')
            saved=json.loads(path.read_text(encoding='utf-8'));p=saved['cheap']
            self.assertEqual(p['endpoint'],old['cheap']['endpoint']);self.assertEqual(p['key_env'],'PRIVATE_KEY')
            self.assertEqual(p['body_options'],{'temperature':0.2});self.assertIsNone(p['max_output_tokens'])
            self.assertEqual(p['timeout_seconds'],600);self.assertEqual(saved['review'],old['review'])
            self.assertEqual(len(list((path.parent/'backups').glob('*.json'))),1)

if __name__=='__main__':unittest.main()
