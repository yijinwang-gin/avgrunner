import copy,json,pathlib,tempfile,unittest
from unittest.mock import patch
import model_jobs as jobs
from rules import validate,contains_evidence,compact,PROMPT_VERSION

class EvidenceScopeChecks(unittest.TestCase):
    def setUp(self):
        self.d={'appid':1,'name':'Test','short_description':'','about_the_game':'Your choices affect the story.\n\n Press buttons to survive.','tags':[],'_require_structure':True,'_require_core_scope':True}
        self.p={'appid':1,'primary':'基础玩法','choice_status':'常规选项','structure_quote':'Your choices affect the story.','other_core_status':'明确没有','other_core_quote':'Your choices affect the story.','mechanisms':[],'themes':[],'settings':[],'uncertain':False,'summary':'选择推进'}
    def test_whitespace_only_normalization(self):
        self.assertTrue(contains_evidence(self.d['about_the_game'],'Your choices affect the story.\nPress buttons to survive.'))
        self.assertFalse(contains_evidence(self.d['about_the_game'],'Your choices affect the story Press buttons to survive.'))
    def test_choices_alone_do_not_confirm_base(self):
        out=validate({'products':[copy.deepcopy(self.p)]},[self.d])[0]
        self.assertEqual(out['primary'],'待判断');self.assertTrue(out['uncertain'])
    def test_explicit_reading_base_and_conflicting_tags(self):
        d={**self.d,'about_the_game':'A kinetic novel. Your choices affect the story.'};p={**self.p,'other_core_quote':'A kinetic novel.'}
        self.assertEqual(validate({'products':[copy.deepcopy(p)]},[d])[0]['primary'],'基础玩法')
        d['tags']=[{'name':'Quick-Time Events'}]
        self.assertEqual(validate({'products':[copy.deepcopy(p)]},[d])[0]['primary'],'待判断')
    def test_compound_uses_confirmed_operations(self):
        p={**self.p,'primary':'复合玩法','other_core_status':'明确存在','other_core_quote':'Press buttons to survive.','mechanisms':[{'name':'动作反应','quote':'Press buttons to survive.','role':'信息推进','prominence':'核心'}]}
        self.assertEqual(validate({'products':[p]},[self.d])[0]['primary'],'复合玩法')
    def test_nonadjacent_excerpt_join_rejected(self):
        d={**self.d,'about_the_game':'Your choices affect the story. More text here. Press buttons to survive.','_validation_text':'Your choices affect the story. Press buttons to survive.','_original_text':'Your choices affect the story. More text here. Press buttons to survive.'}
        p={**self.p,'structure_quote':d['_validation_text']}
        with self.assertRaisesRegex(ValueError,'non-adjacent'):validate({'products':[p]},[d])
    def test_short_description_retains_source_whitespace(self):
        self.assertEqual(compact(self.d),self.d['about_the_game'])
    def test_explicit_refresh_includes_old_valid_and_manual_but_skips_current(self):
        with tempfile.TemporaryDirectory() as t,patch.object(jobs,'ROOT',pathlib.Path(t)):
            root=pathlib.Path(t)
            def write(name,obj):(root/name).write_text(json.dumps(obj),encoding='utf-8')
            write('products.json',[{**self.d,'source_hash':'x'}]);write('calibration_50.json',[{'appid':1}])
            write('model_results.json',{'1':{'validation':'passed','source_hash':'x','prompt_version':'old'}})
            self.assertEqual(jobs.select_records('cheap'),[])
            self.assertEqual(len(jobs.select_records('cheap',True,True,True)),1)
            write('model_results.json',{'1':{'validation':'passed','source_hash':'x','prompt_version':PROMPT_VERSION}})
            self.assertEqual(jobs.select_records('cheap',True,True,True),[])

if __name__=='__main__':unittest.main()
