import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import ts from 'typescript';
const compile=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const moduleURL=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
const taxonomy=JSON.parse(await fs.readFile('lib/facet-taxonomy.json','utf8'));
const facetsSource=(await fs.readFile('lib/facets.ts','utf8')).replace("import taxonomy from './facet-taxonomy.json';",'const taxonomy='+JSON.stringify(taxonomy)+';');
const facetsURL=moduleURL(compile(facetsSource));const facetApi=await import(facetsURL);
const source=await fs.readFile('lib/insights.ts','utf8');
const code=compile(source).replace("from './facets'",'from '+JSON.stringify(facetsURL));
const api=await import(moduleURL(code));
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
test('self-check and independent review labels stay distinct',()=>{
 const p=game(1);p.classification.quality_checks={review_completed:true,review_mode:'self_check'};
 assert.match(api.evidenceFor(p,p.classification.mechanisms[0]).label,/模型自检/);
 p.classification.quality_checks.review_mode='independent';
 assert.match(api.evidenceFor(p,p.classification.mechanisms[0]).label,/二次复核/);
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
 assert.deepEqual(picks.cases.map(c=>c.product.appid),[2,3,4,1]);assert.equal(picks.comparableCount,4);assert.equal(api.positiveReviews(picks.cases[1].product).estimated,true);assert.doesNotMatch(picks.cases[1].reason,/好评数|降序|总评价|估算/);
});
test('direction and mechanism representatives display five when enough products qualify',()=>{
 const items=Array.from({length:7},(_,index)=>game(index+1,{review_summary:{scope:'store_page_all_reviews',total_reviews:1000,total_positive:(index+1)*100}}));
 const row=api.buildMechanisms(items)[0];
 assert.equal(api.REPRESENTATIVE_LIMIT,5);
 for(const picks of [api.selectCases(row),api.selectRepresentatives(items,'store_page_all_reviews',[row.name])]){
  assert.deepEqual(picks.cases.map(c=>c.product.appid),[7,6,5,4,3]);assert.equal(picks.comparableCount,7);
 }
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
test('three-class chart excludes rule guesses but retains uncertain model assignments',()=>{
 const valid=game(1),rule=game(2,{classification:{engine:'rules',primary:'复合玩法',mechanisms:[m()]}}),uncertain=game(3,{classification:{engine:'model',primary:'复合玩法',uncertain:true,mechanisms:[m()]}});
 const result=api.primaryCounts([valid,rule,uncertain]);assert.equal(result['替代类'],1);assert.equal(result['复合类'],1);assert.equal(result['待确认'],1);
});
test('five display directions deduplicate products and retain pure reading',()=>{
 const basic=game(1,{classification:{engine:'model',primary:'基础玩法',other_core_status:'明确没有',mechanisms:[]}});
 const puzzle=game(2,{classification:{engine:'model',primary:'复合玩法',mechanisms:[m('解谜'),m('空间探索'),m('手机触发')]}});
 const groups=api.buildDirections([basic,puzzle]);assert.equal(groups.filter(g=>g.name!==api.UNGROUPED_DIRECTION).length,5);assert.equal(groups.find(g=>g.name===api.UNGROUPED_DIRECTION).products.length,0);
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
test('new mechanisms create direction rows without changing legacy mapping',()=>{
 const fresh=game(1,{classification:{engine:'model',mechanisms:[m('地图标注推理',{directions:['探索与解谜'],prominence:'核心'})]}}),old=game(2);
 const groups=api.buildDirections([fresh,old]),explore=groups.find(g=>g.name==='探索与解谜');
 assert.equal(explore.rows.find(r=>r.name==='地图标注推理').products[0].appid,1);assert.equal(explore.rows.find(r=>r.name==='逻辑推理').products[0].appid,2);
});
test('unknown mechanisms and products without any direction remain visible',()=>{
 const unknown=game(1,{classification:{engine:'model',mechanisms:[m('绘画交互',{directions:[],prominence:'核心'})]}}),empty=game(2,{classification:{engine:'new-unclassified',mechanisms:[]}}),mixed=game(3,{classification:{engine:'model',mechanisms:[m('空间探索'),m('其他机制')]}});
 const groups=api.buildDirections([unknown,empty,mixed]),pending=groups.find(g=>g.name===api.UNGROUPED_DIRECTION),coverage=api.directionCoverage([unknown,empty,mixed]);
 assert.deepEqual(pending.products.map(p=>p.appid).sort(),[1,2,3]);assert.equal(pending.rows.some(r=>r.name==='绘画交互'),true);assert.equal(pending.rows.some(r=>r.name==='其他机制'),true);assert.equal(coverage.noDirection.length,2);assert.equal(coverage.unmappedCore.length,1);assert.equal(api.productInDirection(empty,api.UNGROUPED_DIRECTION),true);
});
test('rules-only direction clues remain discoverable when candidate charts are hidden',()=>{
 const p=game(1,{classification:{engine:'rules',mechanisms:[m('空间探索')]}});
 assert.equal(api.buildDirections([p]).find(g=>g.name===api.UNGROUPED_DIRECTION).products[0].appid,1);assert.equal(api.directionCoverage([p]).noDirection.length,1);
});
test('direction suggestions do not leak between different games with the same mechanism name',()=>{
 const a=game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:100,total_positive:90},classification:{engine:'model',mechanisms:[m('自由绘图',{directions:['探索与解谜']})]}}),b=game(2,{review_summary:{scope:'store_page_all_reviews',total_reviews:200,total_positive:190},classification:{engine:'model',mechanisms:[m('自由绘图',{directions:['模拟与经营']})]}});
 const row=api.buildDirections([a,b]).find(g=>g.name==='探索与解谜').rows[0];assert.deepEqual(row.products.map(p=>p.appid),[1]);assert.deepEqual(api.selectCases(row,'store_page_all_reviews','探索与解谜').cases.map(c=>c.product.appid),[1]);assert.equal(api.productInDirection(b,'探索与解谜','自由绘图'),false);
});
test('explicit empty directions are not overridden by the legacy mapping',()=>{
 assert.deepEqual(api.mechanismDirections(m('战斗',{directions:[]})),[]);assert.deepEqual(api.mechanismDirections(m('战斗')),['战斗与操作']);assert.deepEqual(api.mechanismDirections(m('新机制',{directions:['探索与解谜','探索与解谜','战斗与操作']})),['探索与解谜','战斗与操作']);
});
test('direction links preserve the full group and optional subclass, not just five representatives',()=>{
 const input={direction:'探索与解谜',mechanism:'绘画/解谜',scope:'store_page_all_reviews',onlySupported:true,theme:'奇幻',year:'2025'};const hash=api.directionCatalogHash(input);assert.deepEqual(api.directionFilterFromHash(hash),input);assert.deepEqual(api.directionFilterFromHash('#insights'),{});
 const items=Array.from({length:9},(_,i)=>game(i+1,{review_summary:{scope:'store_page_all_reviews',total_reviews:1000,total_positive:900-i},classification:{engine:'model',mechanisms:[m('地图标注推理',{directions:['探索与解谜']})]}}));
 assert.equal(items.filter(p=>api.productInDirection(p,'探索与解谜')).length,9);assert.equal(api.selectRepresentatives(items,'store_page_all_reviews',undefined,'探索与解谜').cases.length,5);
});
test('case reasons describe product content and relevant operations instead of ranking data',()=>{
 const p=game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:2000,total_positive:1800},classification:{engine:'model',summary:'在深夜咖啡馆倾听顾客故事',mechanisms:[m('饮品影响叙事',{prominence:'核心',operation:'选择原料调配饮品，改变顾客故事走向'}),m('空间探索',{prominence:'核心',operation:'寻找密室出口'})]}});
 const item=api.selectCases(api.buildMechanisms([p]).find(r=>r.name==='职业操作'),'store_page_all_reviews','模拟与经营').cases[0];
 assert.match(item.reason,/深夜咖啡馆/);assert.match(item.reason,/选择原料调配饮品/);assert.doesNotMatch(item.reason,/1800|1,800|好评数|总评价|降序|密室出口/);assert.match(item.basis,/未人工核验/);assert.equal(api.positiveReviews(item.product).count,1800);
});
test('whole-direction descriptions prioritize core operations and preserve auxiliary status',()=>{
 const p=game(1,{review_summary:{scope:'store_page_all_reviews',total_reviews:100,total_positive:90},classification:{engine:'model',summary:'调查场景寻找真相',mechanisms:[m('信息检索',{prominence:'辅助',operation:'查阅补充词条'}),m('空间探索',{prominence:'核心',operation:'搜索场景中的线索'})]}});
 const item=api.selectRepresentatives([p],'store_page_all_reviews',undefined,'探索与解谜').cases[0];
 assert.ok(item.reason.indexOf('搜索场景中的线索')<item.reason.indexOf('查阅补充词条'));assert.match(item.reason,/辅助交互是信息检索/);
});
test('auxiliary mechanisms are not promoted to core by descriptive reasons',()=>{
 const p=game(1,{classification:{engine:'model',primary:'基础玩法',summary:'阅读校园故事',mechanisms:[m('信息检索',{prominence:'辅助',operation:'查阅文化词条'})]}});
 const reason=api.representativeReason(p,p.classification.mechanisms);assert.match(reason,/辅助交互/);assert.doesNotMatch(reason,/主要交互|独特|创新/);
});
test('basic reading reasons fall back to saved content without manufacturing operations',()=>{
 const p=game(1,{classification:{engine:'model',primary:'基础玩法',summary:'阅读家庭与校园故事',classification_reason:'通过普通剧情选项影响关系与结局',mechanisms:[]}});
 const reason=api.representativeReason(p,[]);assert.match(reason,/家庭与校园/);assert.match(reason,/影响关系与结局/);assert.doesNotMatch(reason,/好评|排名/);
});
test('missing descriptive material produces an explicit limitation rather than invented gameplay',()=>{
 const p=game(1,{classification:{engine:'model',mechanisms:[{name:'绘画解谜',role:'信息推进'}]}});
 assert.match(api.representativeReason(p,p.classification.mechanisms),/资料尚不足/);assert.doesNotMatch(api.representativeReason(p,p.classification.mechanisms),/画笔|解谜能力|改变结局/);
});
test('representative facets split composite names and keep story and world dimensions separate',()=>{
 const p=game(1,{themes:[{name:'校园恋爱'},{name:'科幻悬疑'}],settings:[]});
 assert.deepEqual(facetApi.semanticFacets(p,'themes'),['恋爱','悬疑']);assert.deepEqual(facetApi.semanticFacets(p,'settings'),['校园','科幻']);assert.equal(facetApi.hasFacet(p,'校园','settings'),true);assert.equal(facetApi.hasFacet(p,'科幻','themes'),false);
});
test('facet alias grouping counts products rather than duplicate labels and does not rewrite sources',()=>{
 const ps=[game(1,{themes:[{name:'恋爱'},{name:'爱情'},{name:'校园恋爱'}]}),game(2,{themes:[{name:'浪漫'}]}),game(3,{themes:[{name:'romance'}]})];const before=JSON.stringify(ps);
 const group=facetApi.buildFacetGroups(ps,'themes').find(g=>g.name==='恋爱');assert.equal(group.count,3);assert.equal(group.aliases.length,5);assert.equal(JSON.stringify(ps),before);
});
test('facet selectors are bounded and singleton details are retained only in raw text',()=>{
 const ps=Array.from({length:4},(_,i)=>game(i+1,{themes:taxonomy.themes.map(g=>({name:g.terms[0]})),settings:taxonomy.settings.map(g=>({name:g.terms[0]}))}));ps[0].themes.push({name:'某作品专有地点与事件'});
 const a=facetApi.buildFacetGroups(ps,'themes'),b=facetApi.buildFacetGroups(ps,'settings');assert.ok(a.length<=14);assert.ok(b.length<=14);assert.ok(facetApi.representativeFacets(ps[0],'themes',a).length<=3);assert.ok(facetApi.representativeFacets(ps[0],'settings',b).length<=3);assert.ok(facetApi.rawFacetNames(ps[0]).includes('某作品专有地点与事件'));assert.ok(!a.some(g=>g.name==='某作品专有地点与事件'));
});
test('facet filters and direction links carry theme and setting independently',()=>{
 const filter={direction:'阅读与选择',theme:'恋爱',setting:'校园',scope:'store_page_all_reviews',onlySupported:true};const restored=api.directionFilterFromHash(api.directionCatalogHash(filter));assert.equal(restored.theme,'恋爱');assert.equal(restored.setting,'校园');assert.equal(restored.direction,filter.direction);
 const p=game(1,{themes:[{name:'校园恋爱'}]});assert.equal(facetApi.hasFacet(p,restored.theme,'themes'),true);assert.equal(facetApi.hasFacet(p,restored.setting,'settings'),true);
});
console.log('PASS '+tests.length+' insight checks: '+tests.join('; '));
