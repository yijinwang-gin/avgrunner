import copy,json,unittest
import model_jobs as jobs
from response_tools import parse_response
from rules import validate,DIRECTIONS

class OpenMechanismChecks(unittest.TestCase):
    def setUp(self):
        self.record={'appid':1,'name':'Fixture','short_description':'Mark clues on a map to deduce routes.','about_the_game':'','tags':[],'source_hash':'fixture'}
        self.product={'appid':1,'primary':'复合玩法','mechanisms':[{'name':'地图标注推理','directions':['探索与解谜','养成与策略'],'role':'信息推进','prominence':'核心','operation':'在地图标注线索，推断路线'}],'themes':[],'settings':[],'uncertain':False,'summary':'地图推理'}
    def response(self,product):
        return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'products':[product]})}}],'usage':{'prompt_tokens':10,'completion_tokens':20}}
    def test_new_name_outside_reference_is_valid_and_keeps_directions(self):
        self.assertNotIn('地图标注推理',jobs.ALLOWED)
        valid,errors,_=parse_response(self.response(self.product),[self.record],jobs.ALLOWED)
        self.assertFalse(errors);self.assertEqual(valid[1]['mechanisms'][0]['directions'],['探索与解谜','养成与策略'])
        self.assertEqual(valid[1]['input_context']['source_hash'],'fixture')
    def test_more_than_six_supported_mechanisms_are_not_rejected(self):
        self.product['mechanisms']=[{**self.product['mechanisms'][0],'name':'机制'+str(n)} for n in range(9)]
        result=validate({'products':[self.product]},[self.record]);self.assertEqual(len(result[0]['mechanisms']),9)
    def test_legacy_missing_directions_stays_valid(self):
        self.product['mechanisms']=[{'name':'证据辩论','role':'信息推进'}]
        valid,errors,_=parse_response(self.response(self.product),[self.record],jobs.ALLOWED)
        self.assertFalse(errors);self.assertNotIn('directions',valid[1]['mechanisms'][0])
    def test_explicit_ungrouped_and_duplicate_directions(self):
        self.product['mechanisms'][0]['directions']=[]
        result=validate({'products':[self.product]},[self.record]);self.assertEqual(result[0]['mechanisms'][0]['directions'],[])
        self.product['mechanisms'][0]['directions']=[DIRECTIONS[0],DIRECTIONS[0]]
        result=validate({'products':[self.product]},[self.record]);self.assertEqual(result[0]['mechanisms'][0]['directions'],[DIRECTIONS[0]])
    def test_invalid_directions_names_and_empty_operations_rejected(self):
        for field,value in [('directions',['not a direction']),('directions','探索与解谜'),('name','   '),('name','x'*81),('operation','')]:
            product=copy.deepcopy(self.product);product['mechanisms'][0][field]=value
            with self.assertRaises(ValueError):validate({'products':[product]},[self.record])
    def test_prompt_allows_new_names_without_requesting_original_quotes(self):
        text=jobs.make_body([self.record],{'model':'fixture'})['messages'][0]['content']
        self.assertIn('允许新机制名',text);self.assertNotIn('机制名称必须从以下词表选取',text);self.assertIn('directions',text)

if __name__=='__main__':unittest.main()
