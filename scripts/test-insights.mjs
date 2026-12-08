import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=await fs.readFile('lib/insights.ts','utf8');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const api=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const m=(name='证据辩论',extra={})=>({name,role:'信息推进',quote:'Present evidence.',...extra});
const game=(id,extra={})=>({appid:id,name:'Game '+id,type:'game',coming_soon:false,year:2025,is_free:false,short_description:'Present evidence. Allocate time.',about_the_game:'Present evidence. Allocate time.',themes:[{name:'悬疑'}],settings:[],review_summary:{scope:'english_language',total_reviews:100},positive_pct:90,classification:{engine:'model',primary:'替代玩法',mechanisms:[m()]},...extra});
const tests=[];
const test=(name,fn)=>{fn();tests.push(name);};
test('scope excludes upcoming, demo and DLC',()=>{
 assert.equal(api.coverageOf([game(1),game(2,{coming_soon:true}),game(3,{type:'demo'}),game(4,{type:'dlc'}),game(5,{is_demo:true})]).released,1);
});
test('regex and inherited category alone do not verify mechanisms',()=>{
 const rule=game(1,{classification:{engine:'rules',mechanisms:[m()]}});
 const manual=game(2,{classification:{engine:'inherited_manual',manual_evidence:'Different sentence.',mechanisms:[m()]}});
 assert.equal(api.buildMechanisms([rule,manual]).length,0);
 assert.equal(api.buildMechanisms([rule,manual],true)[0].candidates,2);
 manual.classification.manual_evidence='Present evidence.';
 assert.equal(api.buildMechanisms([manual])[0].supported,1);
});
test('model interpretation counts as unverified annotation rather than a verified quotation',()=>{
 const invented=game(1,{classification:{engine:'model',mechanisms:[m('证据辩论',{quote:'Imaginary feature.'})]}});
 assert.equal(api.hasSupportedMechanism(invented),true);assert.equal(api.evidenceFor(invented,invented.classification.mechanisms[0]).quote,'');assert.match(api.evidenceFor(invented,invented.classification.mechanisms[0]).label,/未人工核验/);
});
test('duplicate mechanisms and themes count a product once',()=>{
 const p=game(1,{themes:[{name:'悬疑'}],settings:[{name:'悬疑'}],classification:{engine:'model',mechanisms:[m('证据辩论',{quote:'missing'}),m(),m()]}});
 const rows=api.buildMechanisms([p]);assert.equal(rows[0].products.length,1);assert.equal(rows[0].themes[0].count,1);assert.equal(rows[0].years[0].count,1);
 p.classification.mechanisms.push(m('信息检索'));
 assert.equal(api.buildMechanisms([p]).find(r=>r.name==='逻辑推理').products.length,1);
});
test('market selection does not mix languages, free games or unconfirmed rules',()=>{
 const items=[game(1,{review_summary:{scope:'english_language',total_reviews:200}}),game(2,{review_summary:{scope:'english_language',total_reviews:100}}),game(3,{review_summary:{scope:'store_page_all_reviews',total_reviews:50000}}),game(4,{is_free:true,review_summary:{scope:'english_language',total_reviews:999999}}),game(5,{review_summary:{scope:'english_language',total_reviews:888888},classification:{engine:'rules',mechanisms:[m()]}})];
 const row=api.buildMechanisms(items,true)[0],auto=api.selectCases(row,'auto',2026);
 assert.equal(auto.scope,'english_language');assert.equal(auto.cases.find(c=>c.kind==='市场关注').product.appid,1);
 assert.equal(api.selectCases(row,'store_page_all_reviews',2026).cases.find(c=>c.kind==='市场关注').product.appid,3);
});
test('mechanism example uses role and prominence, not popularity',()=>{
 const popular=game(1,{review_summary:{scope:'english_language',total_reviews:100000}});
 const core=game(9,{review_summary:{scope:'english_language',total_reviews:60},classification:{engine:'model',mechanisms:[m('证据辩论',{prominence:'核心'})]}});
 const picks=api.selectCases(api.buildMechanisms([popular,core])[0],'english_language',2026);
 assert.equal(picks.cases.find(c=>c.kind==='机制示例').product.appid,9);
});
test('recent combinations require a recent date and two supported mechanisms',()=>{
 const old=game(1,{year:2015,classification:{engine:'model',mechanisms:[m(),m('资源／时间分配',{quote:'Allocate time.'})]}});
 const recent=game(2,{year:2025,classification:{engine:'model',mechanisms:[m(),m('资源／时间分配',{quote:'Allocate time.'})]}});
 const single=game(3,{year:2026});
 const picks=api.selectCases(api.buildMechanisms([old,recent,single]).find(r=>r.name==='逻辑推理'),'auto',2026);
 assert.equal(picks.cases.find(c=>c.kind==='近期组合').product.appid,2);
 assert.equal(api.selectCases(api.buildMechanisms([old])[0],'auto',2026).missing.includes('近期组合'),true);
});
test('data import immediately changes derived counts without a model call',()=>{
 const p=game(1,{classification:{engine:'rules',mechanisms:[m()]}});assert.equal(api.coverageOf([p]).supported,0);
 p.classification.engine='model';assert.equal(api.coverageOf([p]).supported,1);assert.equal(api.buildMechanisms([p])[0].products.length,1);
});
test('flat labels merge synonyms without creating hierarchy',()=>{
 const p=game(1,{classification:{engine:'model',mechanisms:[m('证据辩论'),m('逻辑推理')]}});
 const rows=api.buildMechanisms([p]);assert.equal(rows.length,1);assert.equal(rows[0].name,'逻辑推理');assert.equal(rows[0].products.length,1);
 assert.equal(api.hasSupportedMechanism(p,'逻辑推理'),true);assert.equal(api.mechanismLabel('训练竞赛'),'养成');assert.equal(api.mechanismLabel('饮品影响叙事'),'职业操作');
});
test('three-class chart excludes rule guesses and uncertain assignments',()=>{
 const valid=game(1),rule=game(2,{classification:{engine:'rules',primary:'复合玩法',mechanisms:[m()]}}),uncertain=game(3,{classification:{engine:'model',primary:'复合玩法',uncertain:true,mechanisms:[m()]}});
 const result=api.primaryCounts([valid,rule,uncertain]);assert.equal(result['替代类'],1);assert.equal(result['复合类'],0);assert.equal(result['待确认'],2);
});
test('five display directions deduplicate products and retain pure reading',()=>{
 const basic=game(1,{classification:{engine:'model',primary:'基础玩法',other_core_status:'明确没有',mechanisms:[]}});
 const puzzle=game(2,{classification:{engine:'model',primary:'复合玩法',mechanisms:[m('解谜'),m('空间探索'),m('手机触发')]}});
 const groups=api.buildDirections([basic,puzzle]);assert.equal(groups.length,5);
 assert.equal(groups.find(g=>g.name==='阅读与选择').products.length,2);
 assert.equal(groups.find(g=>g.name==='探索与解谜').products.length,1);
 assert.equal(groups.find(g=>g.name==='养成与策略').products.length,0);
});
test('positive ranking uses positive counts with compatible scope and missing last',()=>{
 const exact=game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:200,total_positive:80}});
 const estimated=game(2,{review_summary:{scope:'store_page_all_reviews',total_reviews:100},positive_pct:90});
 const english=game(3,{review_summary:{scope:'english_language',total_reviews:99999}});
 assert.equal(api.positiveReviews(english),null);assert.equal(api.positiveReviews(estimated).estimated,true);
 assert.deepEqual([english,exact,estimated].sort((a,b)=>api.comparePositive(a,b)).map(p=>p.appid),[2,1,3]);
 assert.equal(api.positiveReviews(exact).estimated,false);
});
test('model without quotations is counted and program-linked input is available',()=>{
 const p=game(1,{classification:{engine:'model',primary:'基础玩法',classification_reason:'阅读与选择为主',input_context:{text:'Actual submitted text',sources:[{label:'Store',url:'https://example.invalid/game'}]},mechanisms:[{name:'剧情选择',operation:'选择对话',role:'改变分支'}]}});
 assert.equal(api.primaryClass(p),'基础类');assert.equal(api.hasSupportedMechanism(p),true);
 assert.equal(api.classificationInput(p),'Actual submitted text');assert.equal(api.classificationSources(p)[0].url,'https://example.invalid/game');
 const picks=api.selectCases(api.buildMechanisms([p])[0],'auto',2026);assert.equal(picks.cases[0].quote,'');assert.equal(picks.cases[0].explanation,'选择对话');
});
test('model without any reference text is still distinguishable from linked annotations',()=>{
 const p=game(1,{short_description:'',about_the_game:'',classification:{engine:'model',mechanisms:[{name:'解谜',operation:'拼图'}]}});
 assert.equal(api.hasSupportedMechanism(p),false);
});
console.log('PASS '+tests.length+' insight checks: '+tests.join('; '));
