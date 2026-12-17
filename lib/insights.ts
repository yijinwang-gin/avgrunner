// All figures and case choices are derived locally from the current catalogue.
import {buildFacetGroups,type FacetProduct} from './facets';
export const COMMON_PLAY_TAGS=['空间探索','调查搜证','信息检索','逻辑推理','解谜','社会博弈','职业操作','经营管理','资源管理','养成','卡牌','战斗','动作反应','节奏操作','物品制作','自由对话'];
const LABELS:Record<string,string>={
 '证据辩论':'逻辑推理','身份讨论／投票':'社会博弈','密室解谜':'解谜','语言破译':'解谜',
 '饮品影响叙事':'职业操作','文书裁决':'职业操作','植物鉴定':'职业操作',
 '资源／时间分配':'资源管理','人员派遣':'资源管理','训练竞赛':'养成','数值养成':'养成',
 '卡牌构筑':'卡牌','独立纸牌小游戏':'卡牌','卡牌挑战':'卡牌','占卜卡制作':'物品制作',
 'QTE':'动作反应','QTE操作':'动作反应','手机触发':'手机互动','妄想触发':'妄想选择','词语组合':'语句组合','自由语言':'自由对话',
};
export const mechanismLabel=(name:string)=>LABELS[name]||name;
export const matchesMechanism=(m:any,name:string)=>m.name===name||mechanismLabel(m.name)===name;
export const PRIMARY_NAMES=['基础类','替代类','复合类'] as const;
const PRIMARY_MAP:Record<string,string>={'基础玩法':'基础类','替代玩法':'替代类','复合玩法':'复合类','基础类':'基础类','替代类':'替代类','复合类':'复合类'};
export function primaryClass(p:any):string {
 const c=p.classification||{};
 if(!['model','inherited_manual','supplemental_manual'].includes(c.engine))return '待确认';
 return PRIMARY_MAP[c.primary]||'待确认';
}
export function primaryCounts(products:any[]) {
 const released=products.filter(isReleasedGame),counts:Record<string,number>={'基础类':0,'替代类':0,'复合类':0,'待确认':0};
 for(const p of released)counts[primaryClass(p)]++;
 return counts;
}
export const isReleasedGame=(p:any)=>!p.coming_soon&&p.release_status!=='未发售'&&(!p.type||p.type==='game')&&!p.is_demo;
export const mechanismsOf=(p:any):any[]=>Array.isArray(p.classification?.mechanisms)?p.classification.mechanisms:[];
export const BASIC_INTERACTION='基础阅读与选择';
export const labelsOf=(p:any)=>[...new Set<string>([...mechanismsOf(p).map(m=>mechanismLabel(m.name)),...(primaryClass(p)==='基础类'?[BASIC_INTERACTION]:[])])];
export const hasMechanism=(p:any,name:string)=>labelsOf(p).includes(name);
export const normalizeEvidence=(value:string)=>value.replace(/\s+/gu,' ').trim();
export const containsEvidence=(source:string,quote:string)=>!!normalizeEvidence(quote)&&normalizeEvidence(source).includes(normalizeEvidence(quote));
export function classificationSources(p:any):{label:string;url:string}[] {
 const saved=p.classification?.input_context?.sources;
 const sources=Array.isArray(saved)?saved:[{label:'Steam商店资料',url:p.store_url||p.details_source_url},{label:p.supplemental?.source_type||'补充资料',url:p.supplemental?.source_url}];
 const seen=new Set<string>();return sources.filter((s:any)=>s&&typeof s.url==='string'&&/^https?:\/\//i.test(s.url)&&!seen.has(s.url)&&!!seen.add(s.url)).map((s:any)=>({label:typeof s.label==='string'?s.label:'参考资料',url:s.url}));
}
export function classificationInput(p:any):string {
 const saved=p.classification?.input_context?.text;
 return typeof saved==='string'?saved:[p.short_description,p.about_the_game,p.supplemental?.text].filter(x=>typeof x==='string').join('\n');
}
// `supported` means a counted annotation with reference material, not verified truth.
export function evidenceFor(p:any,m:any):{supported:boolean;label:string;quote:string;explanation:string} {
 const c=p.classification||{},quote=typeof m.quote==='string'?m.quote.trim():'';
 const source=[p.short_description,p.about_the_game,p.supplemental?.text].filter(x=>typeof x==='string').join('\n');
 const explanation=m.operation||c.classification_reason||c.summary||'';
 if(c.engine==='model')return {supported:!!classificationInput(p).trim(),label:c.uncertain?'模型分类，低置信':c.quality_checks?.review_completed?(c.quality_checks.review_mode==='self_check'?'模型自检，未人工核验':'模型二次复核，未人工核验'):'模型分类，未人工核验',quote:'',explanation};
 const exists=containsEvidence(source,quote);
 if(exists&&c.engine==='supplemental_manual')return {supported:true,label:'补充资料初分',quote,explanation};
 if(exists&&c.engine==='inherited_manual'&&containsEvidence(String(c.manual_evidence||'').toLowerCase(),quote.toLowerCase()))return {supported:true,label:'人工初分依据',quote,explanation};
 return {supported:false,label:exists?'规则线索，待确认':'待标注玩法',quote:'',explanation};
}
export function hasSupportedMechanism(p:any,name?:string) {return ((!name||name===BASIC_INTERACTION)&&primaryClass(p)==='基础类')||mechanismsOf(p).some(m=>(!name||matchesMechanism(m,name))&&evidenceFor(p,m).supported);}
export function coverageOf(products:any[]) {
 const released=products.filter(isReleasedGame),supported=released.filter(p=>hasSupportedMechanism(p));
 return {released:released.length,supported:supported.length,pending:released.length-supported.length,model:released.filter(p=>p.classification?.engine==='model').length};
}
export type MechanismRow={name:string;products:any[];supported:number;candidates:number;themes:{name:string;count:number}[];settings:{name:string;count:number}[];years:{year:number;count:number}[]};
export function buildMechanisms(products:any[],includeCandidates=false):MechanismRow[] {
 const groups=new Map<string,any[]>();
 for(const p of products.filter(isReleasedGame)){
  for(const name of labelsOf(p).filter(n=>typeof n==='string'&&n)){
   if(!includeCandidates&&!hasSupportedMechanism(p,name))continue;
   if(!groups.has(name))groups.set(name,[]);groups.get(name)!.push(p);
  }
 }
 return [...groups].map(([name,members])=>{
  const years=new Map<number,number>();let supported=0;
  for(const p of members){
   if(hasSupportedMechanism(p,name))supported++;
   if(Number.isInteger(p.year))years.set(p.year,(years.get(p.year)||0)+1);
  }
  return {name,products:members,supported,candidates:members.length-supported,themes:buildFacetGroups(members,'themes',1).map(({name,count})=>({name,count})),settings:buildFacetGroups(members,'settings',1).map(({name,count})=>({name,count})),years:[...years].map(([year,count])=>({year,count})).sort((a,b)=>a.year-b.year)};
 }).sort((a,b)=>b.products.length-a.products.length||a.name.localeCompare(b.name,'zh'));
}
export type ProductMechanism={name:string;directions?:string[];prominence?:string;operation?:string};
export type ResearchProduct=FacetProduct&{
 appid:number;year?:number|null;coming_soon?:boolean;release_status?:string;type?:string;is_demo?:boolean;
 tags?:{name_en?:string;name?:string}[];
 classification?:{uncertain?:boolean;classification_reason?:string;summary?:string;engine?:string;mechanisms?:ProductMechanism[]};
};
export type TagCombination={tags?:string[];appids?:number[]};
export type ReviewScope='auto'|'english_language'|'store_page_all_reviews';
export const reviewScopeLabel=(scope:string)=>scope==='english_language'?'英语评价':scope==='store_page_all_reviews'?'全语言评价':'评价范围待确认';
export function comparableScope(products:any[],requested:ReviewScope):string {
 if(requested!=='auto')return requested;
 const n=(scope:string)=>products.filter(p=>{const r=positiveReviews(p);return r?.scope===scope&&r.count>0;}).length;
 return n('store_page_all_reviews')>=n('english_language')?'store_page_all_reviews':'english_language';
}
export const REPRESENTATIVE_LIMIT=5;
export type CaseItem={kind:string;product:any;reason:string;quote:string;explanation:string;basis:string;tags?:string[]};
export function representativeReason(p:ResearchProduct,mechanisms:ProductMechanism[]):string {
 const sentence=(value:unknown,limit=160)=>{
  if(typeof value!=='string')return '';
  const text=value.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
  if(!text)return '';
  const shortened=text.length>limit?text.slice(0,limit)+'…':text;
  return /[。！？.!?…]$/.test(shortened)?shortened:shortened+'。';
 };
 const summary=sentence(p.classification?.summary,120);
 const parts:string[]=summary?[summary]:[];
 const seen=new Set<string>();
 for(const m of mechanisms){
  const operation=sentence(m.operation);
  if(!operation)continue;
  const key=mechanismLabel(m.name)+'|'+operation;
  if(seen.has(key))continue;
  seen.add(key);
  const position=m.prominence==='核心'?'主要交互':m.prominence==='辅助'?'辅助交互':m.prominence==='未知'?'地位待判断的交互':'包含的交互';
  parts.push(`${position}是${m.name}：${operation}`);
  if(seen.size>=3)break;
 }
 if(!seen.size){
  const explanation=sentence(p.classification?.classification_reason);
  if(explanation&&explanation!==summary)parts.push(explanation);
  else if(!parts.length)parts.push('现有资料尚不足以说明该产品的具体玩法特征，请查看原始介绍。');
 }
 return parts.join('');
}
export function selectRepresentatives(products:ResearchProduct[],scope:ReviewScope='store_page_all_reviews',names?:string[],direction?:string) {
 const matches=(p:ResearchProduct,m:ProductMechanism)=>(!names||names.some(name=>matchesMechanism(m,name)))&&(!direction||mechanismInDirection(m,direction))&&evidenceFor(p,m).supported;
 const known=[...new Map(products.filter(p=>isReleasedGame(p)&&!p.classification?.uncertain&&(
  ((!names||names.includes(BASIC_INTERACTION))&&(!direction||direction==='阅读与选择')&&primaryClass(p)==='基础类')||mechanismsOf(p).some(m=>matches(p,m))
 )).map(p=>[p.appid,p])).values()];
 const resolvedScope=comparableScope(known,scope);
 const ranked=known.filter(p=>{const r=positiveReviews(p);return r?.scope===resolvedScope&&r.count>0;}).sort((a,b)=>comparePositive(a,b,resolvedScope));
 const cases:CaseItem[]=ranked.slice(0,REPRESENTATIVE_LIMIT).map((p,index)=>{
  const priority=(m:ProductMechanism)=>m.prominence==='核心'?0:m.prominence==='辅助'?1:2;
  const relevant=mechanismsOf(p).filter(m=>matches(p,m)).sort((a,b)=>priority(a)-priority(b));
  const m=relevant[0];
  const basis=m?evidenceFor(p,m):{quote:'',explanation:p.classification?.classification_reason||p.classification?.summary||'',label:p.classification?.engine==='model'?'模型分类，未人工核验':'人工初分，待复核'};
  const tags=[...new Set(relevant.map(mechanism=>mechanismLabel(mechanism.name)).filter(Boolean))];
  return {kind:`好评代表 ${index+1}`,product:p,reason:representativeReason(p,relevant),quote:basis.quote,explanation:basis.explanation,basis:basis.label,tags};
 });
 return {cases,scope:resolvedScope,comparableCount:ranked.length};
}
export function selectCases(row:MechanismRow,scope:ReviewScope='store_page_all_reviews',direction?:string) {
 return selectRepresentatives(row.products.filter(p=>hasSupportedMechanism(p,row.name)),scope,[row.name],direction);
}

// Display groups aggregate flat tags; they are not extra HY classifications.
export const PLAY_DIRECTIONS=[
 {name:'阅读与选择',tags:[BASIC_INTERACTION,'剧情选择','线性阅读','手机互动','妄想选择','语句组合','自由对话','信息提交'],description:'阅读推进、剧情选项及其交互变式'},
 {name:'探索与解谜',tags:['空间探索','调查搜证','信息检索','逻辑推理','解谜'],description:'寻找信息、搜证、推理与解谜'},
 {name:'模拟与经营',tags:['职业操作','经营管理','物品制作'],description:'职业操作、制作与经营事务'},
 {name:'养成与策略',tags:['养成','资源管理','卡牌','骰子检定','社会博弈'],description:'培养、资源配置、卡牌与策略决策'},
 {name:'战斗与操作',tags:['战斗','动作反应','节奏操作'],description:'战斗、QTE、节奏与即时操作'},
];
export const UNGROUPED_DIRECTION='待归类';
export function mechanismDirections(m:ProductMechanism):string[] {
 if(Array.isArray(m.directions))return [...new Set(m.directions.filter(name=>PLAY_DIRECTIONS.some(d=>d.name===name)))];
 return PLAY_DIRECTIONS.filter(d=>d.tags.includes(mechanismLabel(m.name))).map(d=>d.name);
}
export function mechanismInDirection(m:ProductMechanism,direction:string):boolean {
 const names=mechanismDirections(m);
 return direction===UNGROUPED_DIRECTION?!names.length:names.includes(direction);
}
export function productInDirection(p:ResearchProduct,direction:string,name?:string):boolean {
 if(direction==='阅读与选择'&&(!name||name===BASIC_INTERACTION)&&primaryClass(p)==='基础类')return true;
 const matches=mechanismsOf(p).some(m=>(!name||matchesMechanism(m,name))&&mechanismInDirection(m,direction));
 if(matches)return true;
 return direction===UNGROUPED_DIRECTION&&!name&&primaryClass(p)!=='基础类'&&!mechanismsOf(p).some(m=>mechanismDirections(m).length&&evidenceFor(p,m).supported);
}
export type DirectionGroup={name:string;description:string;tags:string[];rows:MechanismRow[];products:ResearchProduct[]};
export function buildDirections(products:ResearchProduct[],includeCandidates=false):DirectionGroup[] {
 const rows=buildMechanisms(products,includeCandidates);
 return [...PLAY_DIRECTIONS,{name:UNGROUPED_DIRECTION,tags:[],description:'未归组机制、无方向产品与待补玩法，均保留可见'}].map(group=>{
  const scopedRows=rows.map(row=>{
   const members=row.products.filter(p=>productInDirection(p,group.name,row.name));
   return members.length?buildMechanisms(members,includeCandidates).find(r=>r.name===row.name):undefined;
  }).filter((r):r is MechanismRow=>!!r);
  const members=new Map<number,ResearchProduct>();
  for(const row of scopedRows)for(const p of row.products)members.set(p.appid,p);
  if(group.name==='阅读与选择')for(const p of products.filter(isReleasedGame))if(primaryClass(p)==='基础类')members.set(p.appid,p);
  if(group.name===UNGROUPED_DIRECTION)for(const p of products.filter(isReleasedGame))if(productInDirection(p,group.name))members.set(p.appid,p);
  return {name:group.name,description:group.description,tags:scopedRows.map(r=>r.name),rows:scopedRows,products:[...members.values()]};
 });
}
export function directionCoverage(products:ResearchProduct[]) {
 const released=products.filter(isReleasedGame);
 const ungrouped=released.filter(p=>mechanismsOf(p).some(m=>!mechanismDirections(m).length));
 const noDirection=released.filter(p=>primaryClass(p)!=='基础类'&&!mechanismsOf(p).some(m=>mechanismDirections(m).length&&evidenceFor(p,m).supported));
 const unmappedCore=released.filter(p=>mechanismsOf(p).some(m=>m.prominence==='核心'&&!mechanismDirections(m).length));
 const auxiliaryOnly=released.filter(p=>primaryClass(p)!=='基础类'&&mechanismsOf(p).some(m=>mechanismDirections(m).length)&&!mechanismsOf(p).some(m=>m.prominence==='核心'&&mechanismDirections(m).length));
 const uncertain=released.filter(p=>p.classification?.uncertain);
 const issueProducts=[...new Map([...ungrouped,...noDirection,...uncertain].map(p=>[p.appid,p])).values()].sort((a,b)=>comparePositive(a,b));
 return {ungrouped,noDirection,unmappedCore,auxiliaryOnly,uncertain,issueProducts};
}
export type DirectionFilter={direction?:string;mechanism?:string;theme?:string;setting?:string;year?:string;onlySupported?:boolean;scope?:string};
export function directionCatalogHash(options:DirectionFilter):string {
 const query=new URLSearchParams();
 for(const key of ['direction','mechanism','theme','setting','year','scope'] as const)if(options[key])query.set(key,options[key]!);
 if(options.onlySupported)query.set('supported','1');
 return '#catalog?'+query.toString();
}
export function directionFilterFromHash(hash:string):DirectionFilter {
 if(hash.split('?')[0]!=='#catalog')return {};
 const q=new URLSearchParams(hash.split('?')[1]||'');
 return {direction:q.get('direction')||undefined,mechanism:q.get('mechanism')||undefined,theme:q.get('theme')||undefined,...(q.get('setting')?{setting:q.get('setting')!}:{}),year:q.get('year')||undefined,scope:q.get('scope')||undefined,onlySupported:q.get('supported')==='1'};
}
export function positiveReviews(p:any):{count:number;estimated:boolean;scope:string}|null {
 const r=p.review_summary||{};
 if(!['english_language','store_page_all_reviews'].includes(r.scope)||!Number.isInteger(r.total_reviews)||r.total_reviews<0)return null;
 if(Number.isInteger(r.total_positive)&&r.total_positive>=0&&r.total_positive<=r.total_reviews)return {count:r.total_positive,estimated:false,scope:r.scope};
 // Existing positive_pct came from the all-language store page, not English reviews.
 if(r.scope==='store_page_all_reviews'&&Number.isInteger(r.total_reviews)&&r.total_reviews>=0&&typeof p.positive_pct==='number'&&p.positive_pct>=0&&p.positive_pct<=100)return {count:Math.round(r.total_reviews*p.positive_pct/100),estimated:true,scope:r.scope};
 return null;
}
export function comparePositive(a:any,b:any,scope='store_page_all_reviews') {
 const x=positiveReviews(a),y=positiveReviews(b),xc=x?.scope===scope?x.count:null,yc=y?.scope===scope?y.count:null;
 if(xc===null&&yc===null)return a.appid-b.appid;
 if(xc===null)return 1;if(yc===null)return -1;
 return yc-xc||a.appid-b.appid;
}
export function positiveReviewText(p:ResearchProduct,scope?:string):string {
 const r=positiveReviews(p);
 return r&&(!scope||r.scope===scope)?`${r.estimated?'约':''}${r.count.toLocaleString()}条好评 · ${reviewScopeLabel(r.scope)}`:`${scope?reviewScopeLabel(scope):''}好评数待补`;
}
export function compareYear(a:ResearchProduct,b:ResearchProduct,newestFirst=true):number {
 const x=typeof a.year==='number'&&Number.isInteger(a.year)&&a.year>0?a.year:null,y=typeof b.year==='number'&&Number.isInteger(b.year)&&b.year>0?b.year:null;
 if(x===null&&y===null)return a.appid-b.appid;
 if(x===null)return 1;if(y===null)return -1;
 return (newestFirst?y-x:x-y)||a.appid-b.appid;
}
export function clusterProducts(products:ResearchProduct[],cluster?:TagCombination|null):ResearchProduct[] {
 if(!cluster)return [];
 const tags=new Set((cluster.tags||[]).filter(t=>typeof t==='string'&&t.trim()).map(t=>t.trim().toLowerCase()));
 const ids=new Set(cluster.appids||[]);
 return products.filter(isReleasedGame).filter(p=>{
  if(!tags.size)return ids.has(p.appid);
  const matched=new Set((p.tags||[]).map(t=>String(t.name_en||t.name||'').trim().toLowerCase()).filter(name=>tags.has(name)));
  return matched.size>=2;
 });
}
export const clusterCatalogHash=(id:string)=>'#catalog?'+new URLSearchParams({cluster:id}).toString();
export const clusterFromHash=(hash:string)=>hash.split('?')[0]==='#catalog'?new URLSearchParams(hash.split('?')[1]||'').get('cluster')||'':'';
export const PRIMARY_DEFINITIONS:Record<string,string>={
 '基础类':'已确认以阅读、点击推进和常规剧情选项为主要交互；仅简介未写其他玩法时仍待确认。',
 '替代类':'其他核心交互取代常规剧情选项，例如通过检索或职业操作推进。',
 '复合类':'常规剧情选项与另一种核心玩法并存；偶发小游戏不直接算复合。',
 '待确认':'资料不足以确认选项有无或玩法地位，保留待确认。',
};
