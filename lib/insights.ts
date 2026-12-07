// All figures and case choices are derived locally from the current catalogue.
export const FAMILIES=['决策与检定','信息与推理','探索与解谜','经营与资源','战斗与操作','创作与配置','待归并'] as const;
const FAMILY_MAP:Record<string,string>={
 '手机触发':'决策与检定','妄想触发':'决策与检定','骰子检定':'决策与检定',
 '文书裁决':'信息与推理','信息检索':'信息与推理','信息提交':'信息与推理','证据辩论':'信息与推理','身份讨论／投票':'信息与推理','语言破译':'信息与推理','植物鉴定':'信息与推理','词语组合':'信息与推理',
 '空间探索':'探索与解谜','解谜':'探索与解谜',
 '经营管理':'经营与资源','资源／时间分配':'经营与资源','人员派遣':'经营与资源','训练竞赛':'经营与资源',
 '战斗':'战斗与操作','卡牌构筑':'战斗与操作','独立纸牌小游戏':'战斗与操作','小游戏':'战斗与操作','QTE':'战斗与操作',
 '饮品影响叙事':'创作与配置','占卜卡制作':'创作与配置',
};
export const familyOf=(name:string)=>FAMILY_MAP[name]||'待归并';
export const isReleasedGame=(p:any)=>!p.coming_soon&&p.release_status!=='未发售'&&(!p.type||p.type==='game')&&!p.is_demo;
export const mechanismsOf=(p:any):any[]=>Array.isArray(p.classification?.mechanisms)?p.classification.mechanisms:[];
export const familiesOf=(p:any)=>[...new Set(mechanismsOf(p).map(m=>familyOf(m.name)))];
export function evidenceFor(p:any,m:any):{supported:boolean;label:string;quote:string} {
 const c=p.classification||{},quote=typeof m.quote==='string'?m.quote.trim():'';
 const source=[p.short_description,p.about_the_game,p.supplemental?.text].filter(x=>typeof x==='string').join('\n');
 const exists=!!quote&&source.includes(quote);
 if(exists&&c.engine==='model')return {supported:true,label:c.uncertain?'模型标注，待复核':'模型标注，未人工审查',quote};
 if(exists&&c.engine==='supplemental_manual')return {supported:true,label:'补充来源初分',quote};
 if(exists&&c.engine==='inherited_manual'&&String(c.manual_evidence||'').toLowerCase().includes(quote.toLowerCase()))return {supported:true,label:'人工初分依据',quote};
 return {supported:false,label:exists?'规则线索，待确认':'机制依据待补',quote};
}
export function hasSupportedMechanism(p:any,name?:string) {return mechanismsOf(p).some(m=>(!name||m.name===name)&&evidenceFor(p,m).supported);}
export function coverageOf(products:any[]) {
 const released=products.filter(isReleasedGame),supported=released.filter(p=>hasSupportedMechanism(p));
 return {released:released.length,supported:supported.length,pending:released.length-supported.length,model:released.filter(p=>p.classification?.engine==='model').length};
}
export type MechanismRow={name:string;family:string;products:any[];supported:number;candidates:number;themes:{name:string;count:number}[];years:{year:number;count:number}[]};
export function buildMechanisms(products:any[],includeCandidates=false):MechanismRow[] {
 const groups=new Map<string,any[]>();
 for(const p of products.filter(isReleasedGame)){
  for(const name of new Set<string>(mechanismsOf(p).map(m=>m.name).filter(n=>typeof n==='string'&&n))){
   if(!includeCandidates&&!hasSupportedMechanism(p,name))continue;
   if(!groups.has(name))groups.set(name,[]);groups.get(name)!.push(p);
  }
 }
 return [...groups].map(([name,members])=>{
  const themes=new Map<string,number>(),years=new Map<number,number>();let supported=0;
  for(const p of members){
   if(hasSupportedMechanism(p,name))supported++;
   for(const t of new Set<string>([...(p.themes||[]),...(p.settings||[])].map((x:any)=>x.name).filter(Boolean)))themes.set(t,(themes.get(t)||0)+1);
   if(Number.isInteger(p.year))years.set(p.year,(years.get(p.year)||0)+1);
  }
  return {name,family:familyOf(name),products:members,supported,candidates:members.length-supported,themes:[...themes].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh')),years:[...years].map(([year,count])=>({year,count})).sort((a,b)=>a.year-b.year)};
 }).sort((a,b)=>b.products.length-a.products.length||a.name.localeCompare(b.name,'zh'));
}
export function familyCounts(rows:MechanismRow[]) {
 const sets=new Map<string,Set<number>>();
 for(const row of rows){if(!sets.has(row.family))sets.set(row.family,new Set());for(const p of row.products)sets.get(row.family)!.add(p.appid);}
 return FAMILIES.map(name=>({name,count:sets.get(name)?.size||0}));
}
export const MARKET_MIN_REVIEWS=50;
export type ReviewScope='auto'|'english_language'|'store_page_all_reviews';
export const reviewScopeLabel=(scope:string)=>scope==='english_language'?'英语评价':scope==='store_page_all_reviews'?'商店总评':'评价范围待确认';
export function comparableScope(products:any[],requested:ReviewScope):string {
 if(requested!=='auto')return requested;
 const eligible=products.filter(p=>p.is_free===false&&Number(p.review_summary?.total_reviews)>=MARKET_MIN_REVIEWS);
 const n=(scope:string)=>eligible.filter(p=>p.review_summary?.scope===scope).length;
 return n('store_page_all_reviews')>=n('english_language')?'store_page_all_reviews':'english_language';
}
export type CaseItem={kind:string;product:any;reason:string;quote:string;basis:string};
export function selectCases(row:MechanismRow,scope:ReviewScope='auto',referenceYear=Number(new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai',year:'numeric'}))) {
 const members=row.products.filter(isReleasedGame),known=members.filter(p=>hasSupportedMechanism(p,row.name)),resolvedScope=comparableScope(known,scope);
 const market=known.filter(p=>p.is_free===false&&p.review_summary?.scope===resolvedScope&&p.review_summary.total_reviews>=MARKET_MIN_REVIEWS).sort((a,b)=>b.review_summary.total_reviews-a.review_summary.total_reviews||(b.positive_pct??-1)-(a.positive_pct??-1)||a.appid-b.appid);
 const mechanism=(p:any)=>mechanismsOf(p).find(m=>m.name===row.name&&evidenceFor(p,m).supported);
 const typicalScore=(p:any)=>{const m=mechanism(p);return (m.prominence==='核心'?4:m.prominence==='辅助'?2:0)+(m.role&&m.role!=='待判断'?1:0);};
 const typical=[...known].sort((a,b)=>typicalScore(b)-typicalScore(a)||a.appid-b.appid);
 const countKnown=(p:any)=>new Set(mechanismsOf(p).filter(m=>evidenceFor(p,m).supported).map(m=>m.name)).size;
 const recent=known.filter(p=>p.year>=referenceYear-2&&p.year<=referenceYear&&countKnown(p)>=2).sort((a,b)=>b.year-a.year||countKnown(b)-countKnown(a)||a.appid-b.appid);
 const cases:CaseItem[]=[];
 const add=(kind:string,p:any,reason:string)=>{if(!p)return;const m=mechanism(p),basis=evidenceFor(p,m);cases.push({kind,product:p,reason,quote:basis.quote,basis:basis.label});};
 add('市场关注',market[0],`在有机制依据的付费已发售样本中，按${reviewScopeLabel(resolvedScope)}数量降序选取，至少${MARKET_MIN_REVIEWS}条。${market.length<3?'本组可比作品不足3款，仅作观察案例。':''}`);
 add('机制示例',typical[0],'有连续原文依据；优先明确标为核心、其次辅助，再比较叙事作用是否明确，不按评价热度选取。');
 add('近期组合',recent[0],`${referenceYear-2}—${referenceYear}年发售，至少两种有依据机制；按年份、机制种数选取。表示玩法组合，不认定创新。`);
 return {cases,scope:resolvedScope,comparableCount:market.length,missing:['市场关注','机制示例','近期组合'].filter(kind=>!cases.some(c=>c.kind===kind))};
}
