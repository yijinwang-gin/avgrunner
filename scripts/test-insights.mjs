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
test('representatives rank positive counts, not total reviews, dates or prominence',()=>{
 const items=[game(1,{year:2026,review_summary:{scope:'store_page_all_reviews',total_reviews:2000,total_positive:100},classification:{engine:'model',mechanisms:[m('证据辩论',{prominence:'核心'})]}}),game(2,{year:2010,review_summary:{scope:'store_page_all_reviews',total_reviews:800,total_positive:750}}),game(3,{review_summary:{scope:'store_page_all_reviews',total_reviews:600},positive_pct:90}),game(4,{review_summary:{scope:'store_page_all_reviews',total_reviews:500,total_positive:450}})];
 const picks=api.selectCases(api.buildMechanisms(items)[0]);
 assert.deepEqual(picks.cases.map(c=>c.product.appid),[2,3,4]);assert.equal(picks.comparableCount,4);assert.match(picks.cases[1].reason,/估算/);
});
test('free products qualify but rules and uncertain classifications do not',()=>{
 const reviews={scope:'store_page_all_reviews',total_reviews:1000,total_positive:900};
 const free=game(1,{is_free:true,review_summary:reviews}),rule=game(2,{review_summary:reviews,classification:{engine:'rules',mechanisms:[m()]}}),uncertain=game(3,{review_summary:reviews,classification:{engine:'model',uncertain:true,mechanisms:[m()]}});
 assert.deepEqual(api.selectCases(api.buildMechanisms([free,rule,uncertain],true)[0]).cases.map(c=>c.product.appid),[1]);
});
test('auto scope counts rankable positives and never estimates English positives',()=>{
 const english=game(1,{review_summary:{scope:'english_language',total_reviews:100000}}),all=game(2,{review_summary:{scope:'store_page_all_reviews',total_reviews:100,total_positive:80}});
 const row=api.buildMechanisms([english,all])[0];assert.equal(api.selectCases(row,'auto').scope,'store_page_all_reviews');assert.equal(api.selectCases(row,'english_language').cases.length,0);
 english.review_summary.total_positive=90000;assert.equal(api.selectCases(row,'english_language').cases[0].product.appid,1);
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
 p.review_summary={scope:'store_page_all_reviews',total_reviews:100,total_positive:90};
 const picks=api.selectCases(api.buildMechanisms([p]).find(r=>r.name==='剧情选择'));assert.equal(picks.cases[0].quote,'');assert.equal(picks.cases[0].explanation,'选择对话');
});
test('model without any reference text is still distinguishable from linked annotations',()=>{
 const p=game(1,{short_description:'',about_the_game:'',classification:{engine:'model',mechanisms:[{name:'解谜',operation:'拼图'}]}});
 assert.equal(api.hasSupportedMechanism(p),false);
});
test('pure reading has an expandable row, coverage and ranked representatives',()=>{
 const basic=game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:100,total_positive:90},classification:{engine:'model',primary:'基础玩法',mechanisms:[]}});
 const direction=api.buildDirections([basic])[0];assert.equal(direction.rows[0].name,api.BASIC_INTERACTION);assert.equal(api.hasMechanism(basic,api.BASIC_INTERACTION),true);assert.equal(api.coverageOf([basic]).supported,1);
 assert.equal(api.selectRepresentatives(direction.products,undefined,direction.tags).cases[0].product.appid,1);
});
test('direction representatives deduplicate cross-mechanism products',()=>{
 const p=game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:100,total_positive:90},classification:{engine:'model',mechanisms:[m('空间探索'),m('解谜')]}});
 const direction=api.buildDirections([p]).find(d=>d.name==='探索与解谜');assert.equal(direction.rows.length,2);assert.equal(api.selectRepresentatives(direction.products,undefined,direction.tags).cases.length,1);
});
test('unrelated supported annotations cannot endorse a direction rule clue',()=>{
 const p=game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:100,total_positive:90},classification:{engine:'inherited_manual',manual_evidence:'Present evidence.',mechanisms:[m('逻辑推理'),m('战斗',{quote:'Missing quote.'})]}});
 const direction=api.buildDirections([p],true).find(d=>d.name==='战斗与操作');assert.equal(direction.products.length,1);assert.equal(api.selectRepresentatives(direction.products,undefined,direction.tags).cases.length,0);
});
test('year ordering puts unknown dates last in both directions and breaks ties by ID',()=>{
 const items=[game(9,{year:null}),game(2,{year:2025}),game(1,{year:2025}),game(3,{year:2010})];
 assert.deepEqual([...items].sort(api.compareYear).map(p=>p.appid),[1,2,3,9]);assert.deepEqual([...items].sort((a,b)=>api.compareYear(a,b,false)).map(p=>p.appid),[3,1,2,9]);
});
test('tag combination counts current two-tag matches rather than stale IDs',()=>{
 const cluster={id:'cluster-1',tags:['Card Game','Card Battler'],appids:[9]};
 const both=[{name_en:'Card Game'},{name:'Card Battler'}],one=[{name:'Card Game'},{name:'Card Game'}];
 const ps=[game(1,{tags:both}),game(2,{tags:both,coming_soon:true}),game(3,{tags:one}),game(4,{tags:both,is_demo:true}),game(9,{tags:[]})];
 assert.deepEqual(api.clusterProducts(ps,cluster).map(p=>p.appid),[1]);assert.equal(api.clusterProducts(ps,null).length,0);assert.equal(api.clusterProducts(ps,{appids:[1]}).length,1);
});
test('tag combination routes survive sharing, refresh and encoded IDs',()=>{
 const id='标签 / group&1',hash=api.clusterCatalogHash(id);assert.equal(api.clusterFromHash(hash),id);assert.equal(api.clusterFromHash('#insights?cluster=old'),'');assert.equal(api.clusterFromHash('#catalog'),'');
});
test('invalid review scopes and counts never become ranking data',()=>{
 assert.equal(api.positiveReviews(game(1,{review_summary:{scope:'unknown',total_reviews:100,total_positive:90}})),null);
 assert.equal(api.positiveReviews(game(1,{review_summary:{scope:'english_language',total_reviews:100,total_positive:101}})),null);
 assert.match(api.positiveReviewText(game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:100},positive_pct:90})),/^约90条好评/);
});
const reviewSource=await fs.readFile('lib/steam-reviews.ts','utf8');
const reviewCode=ts.transpileModule(reviewSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const reviews=await import('data:text/javascript;base64,'+Buffer.from(reviewCode).toString('base64'));
test('Steam summaries preserve actual positives, scope and source without needing review text',()=>{
 const url=reviews.reviewSummaryURL(1),result=reviews.parseReviewSummary({response:{query_summary:{total_reviews:10,total_positive:8,total_negative:2}}},url);
 const parsed=new URL(url),input=JSON.parse(parsed.searchParams.get('input_json'));assert.equal(parsed.hostname,'api.steampowered.com');assert.deepEqual(input.languages,['all']);assert.equal(input.purchase_type,1);assert.equal(input.review_type,0);assert.equal(input.cursor,'*');assert.equal(result.review_summary.total_positive,8);assert.equal(result.positive_pct,80);assert.equal(result.review_summary.source_url,url);
 const zero=reviews.parseReviewSummary({success:1,query_summary:{total_reviews:0,total_positive:0,total_negative:0}},url);assert.equal(zero.review_status,'no_user_reviews');assert.equal(zero.positive_pct,null);
 assert.throws(()=>reviews.parseReviewSummary({success:1,query_summary:{total_reviews:10,total_positive:9,total_negative:9}},url));
});
console.log('PASS '+tests.length+' insight checks: '+tests.join('; '));
