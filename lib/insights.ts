// All figures and case choices are derived locally from the current catalogue.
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
 if(!['model','inherited_manual','supplemental_manual'].includes(c.engine)||c.uncertain)return '待确认';
 return PRIMARY_MAP[c.primary]||'待确认';
}
export function primaryCounts(products:any[]) {
 const released=products.filter(isReleasedGame),counts:Record<string,number>={'基础类':0,'替代类':0,'复合类':0,'待确认':0};
 for(const p of released)counts[primaryClass(p)]++;
 return counts;
}
export const isReleasedGame=(p:any)=>!p.coming_soon&&p.release_status!=='未发售'&&(!p.type||p.type==='game')&&!p.is_demo;
export const mechanismsOf=(p:any):any[]=>Array.isArray(p.classification?.mechanisms)?p.classification.mechanisms:[];
export const labelsOf=(p:any)=>[...new Set(mechanismsOf(p).map(m=>mechanismLabel(m.name)))];
export function evidenceFor(p:any,m:any):{supported:boolean;label:string;quote:string} {
 const c=p.classification||{},quote=typeof m.quote==='string'?m.quote.trim():'';
 const source=[p.short_description,p.about_the_game,p.supplemental?.text].filter(x=>typeof x==='string').join('\n');
 const exists=!!quote&&source.includes(quote);
 if(exists&&c.engine==='model')return {supported:true,label:c.uncertain?'模型标注，待复核':'模型标注，未人工审查',quote};
 if(exists&&c.engine==='supplemental_manual')return {supported:true,label:'补充来源初分',quote};
 if(exists&&c.engine==='inherited_manual'&&String(c.manual_evidence||'').toLowerCase().includes(quote.toLowerCase()))return {supported:true,label:'人工初分依据',quote};
 return {supported:false,label:exists?'规则线索，待确认':'机制依据待补',quote};
}
export function hasSupportedMechanism(p:any,name?:string) {return mechanismsOf(p).some(m=>(!name||matchesMechanism(m,name))&&evidenceFor(p,m).supported);}
export function coverageOf(products:any[]) {
 const released=products.filter(isReleasedGame),supported=released.filter(p=>hasSupportedMechanism(p));
 return {released:released.length,supported:supported.length,pending:released.length-supported.length,model:released.filter(p=>p.classification?.engine==='model').length};
}
export type MechanismRow={name:string;products:any[];supported:number;candidates:number;themes:{name:string;count:number}[];years:{year:number;count:number}[]};
export function buildMechanisms(products:any[],includeCandidates=false):MechanismRow[] {
 const groups=new Map<string,any[]>();
 for(const p of products.filter(isReleasedGame)){
  for(const name of new Set<string>(mechanismsOf(p).map(m=>mechanismLabel(m.name)).filter(n=>typeof n==='string'&&n))){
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
  return {name,products:members,supported,candidates:members.length-supported,themes:[...themes].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh')),years:[...years].map(([year,count])=>({year,count})).sort((a,b)=>a.year-b.year)};
 }).sort((a,b)=>b.products.length-a.products.length||a.name.localeCompare(b.name,'zh'));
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
 const mechanism=(p:any)=>mechanismsOf(p).find(m=>matchesMechanism(m,row.name)&&evidenceFor(p,m).supported);
 const typicalScore=(p:any)=>{const m=mechanism(p);return (m.prominence==='核心'?4:m.prominence==='辅助'?2:0)+(m.role&&m.role!=='待判断'?1:0);};
 const typical=[...known].sort((a,b)=>typicalScore(b)-typicalScore(a)||a.appid-b.appid);
 const countKnown=(p:any)=>new Set(mechanismsOf(p).filter(m=>evidenceFor(p,m).supported).map(m=>mechanismLabel(m.name))).size;
 const recent=known.filter(p=>p.year>=referenceYear-2&&p.year<=referenceYear&&countKnown(p)>=2).sort((a,b)=>b.year-a.year||countKnown(b)-countKnown(a)||a.appid-b.appid);
 const cases:CaseItem[]=[];
 const add=(kind:string,p:any,reason:string)=>{if(!p)return;const m=mechanism(p),basis=evidenceFor(p,m);cases.push({kind,product:p,reason,quote:basis.quote,basis:basis.label});};
 add('市场关注',market[0],`在有机制依据的付费已发售样本中，按${reviewScopeLabel(resolvedScope)}数量降序选取，至少${MARKET_MIN_REVIEWS}条。${market.length<3?'本组可比作品不足3款，仅作观察案例。':''}`);
 add('机制示例',typical[0],'有连续原文依据；优先明确标为核心、其次辅助，再比较叙事作用是否明确，不按评价热度选取。');
 add('近期组合',recent[0],`${referenceYear-2}—${referenceYear}年发售，至少两种有依据机制；按年份、机制种数选取。表示玩法组合，不认定创新。`);
 return {cases,scope:resolvedScope,comparableCount:market.length,missing:['市场关注','机制示例','近期组合'].filter(kind=>!cases.some(c=>c.kind===kind))};
}
