'use client';
import {useMemo,useState,type ComponentType} from 'react';
import {ChevronDown,BookOpen} from 'lucide-react';
import {displayName,originalName} from '../lib/titles';
import {MARKET_MIN_REVIEWS,buildMechanisms,coverageOf,primaryCounts,PRIMARY_NAMES,selectCases,reviewScopeLabel,type ReviewScope,type CaseItem} from '../lib/insights';

type Props={products:any[];clusters:any;metadata:any;tr:(s:string)=>string;Image:ComponentType<any>;openProduct:(id:number)=>void;browse:(name:string,options?:{theme?:string;year?:string;onlySupported?:boolean})=>void;openCluster:(c:any)=>void;browsePrimary:(name:string)=>void};
export default function Insights({products,clusters,metadata,tr,Image,openProduct,browse,openCluster,browsePrimary}:Props){
 const [includeCandidates,setIncludeCandidates]=useState(false),[selectedName,setSelectedName]=useState(''),[scope,setScope]=useState<ReviewScope>('auto');
 const coverage=useMemo(()=>coverageOf(products),[products]);
 const rows=useMemo(()=>buildMechanisms(products,includeCandidates),[products,includeCandidates]);
 const structures=useMemo(()=>primaryCounts(products),[products]);
 const visible=rows;
 const selected=visible.find(r=>r.name===selectedName)||visible[0];
 const picks=selected?selectCases(selected,scope):null;
 const grouped=new Map<number,{product:any;items:CaseItem[]}>();
 for(const item of picks?.cases||[]){if(!grouped.has(item.product.appid))grouped.set(item.product.appid,{product:item.product,items:[]});grouped.get(item.product.appid)!.items.push(item);}
 const go=(options:{theme?:string;year?:string}={})=>selected&&browse(selected.name,{...options,onlySupported:!includeCandidates});
 const max=Math.max(1,...visible.map(r=>r.products.length));
 return <>
  <div className="page-heading"><div><div className="eyebrow">MECHANISMS & PRODUCT SUPPLY</div><h1>分类洞察</h1><p>看玩家具体做什么、与哪些题材结合，再选择值得拆解的作品。</p></div></div>
  <div className="insights-coverage"><BookOpen size={21}/><div><strong>{coverage.released}款已发售样本 · {coverage.supported}款已有机制依据</strong><p>默认展示模型标注或能对应原文的人工初分。每作可含多种机制，数量不能相加为市场总量。</p></div></div>
  {coverage.model===0&&<p className="insight-note">当前线上还没有有效模型标注；已有依据来自人工初分与补充资料。规则线索可切换查看。</p>}
  <div className="insights-controls"><label>统计范围<select value={includeCandidates?'all':'supported'} onChange={e=>setIncludeCandidates(e.target.value==='all')}><option value="supported">有依据的标注</option><option value="all">包含规则线索（待确认）</option></select></label><span>{includeCandidates?'已包含关键词规则命中的线索，不能视为完成分类。':'未将未确认的关键词规则线索计入机制分布。'}</span></div>
  <div className="section-heading"><h2>按核心交互分类</h2><span>一款一种；信息不足保留待确认</span></div>
  <div className="primary-class-grid">{PRIMARY_NAMES.map(name=><button key={name} onClick={()=>browsePrimary(name)}><span>{name}</span><strong>{structures[name]}<small>款</small></strong><p>{name==='基础类'?'阅读推进和常规剧情选择为主':name==='替代类'?'其他核心交互取代常规剧情选择':'常规剧情选择与其他核心玩法并存'}</p></button>)}</div>
  <p className="insight-note">另有<button className="text-button" onClick={()=>browsePrimary('待确认')}>{structures['待确认']}款待确认</button>。旧规则初分不计入三类已归类数量；现有模型或人工初分仍可逐作复核。</p>
  <div className="section-heading"><h2>按具体玩法统计</h2><span>一款可有多个，如推理、解谜、养成</span></div>
  {!selected?<div className="empty-state"><BookOpen size={28}/><h2>这个范围还没有可统计的机制</h2><p>完成本地标注并导入后，这里会自动更新。也可以切换查看待确认的规则线索。</p></div>:<>
   <div className="mechanism-workspace">
    <section className="mechanism-distribution"><div className="section-title"><h2>具体机制分布</h2><span>点击查看案例</span></div><div className="mechanism-rows">{visible.map(row=><button key={row.name} className={selected.name===row.name?'active':''} onClick={()=>setSelectedName(row.name)}><span className="mechanism-row-title">{row.name}<b>{row.products.length}款</b></span><span className="mechanism-bar"><i style={{width:row.products.length/max*100+'%'}}/></span><small>{includeCandidates?`有依据${row.supported} · 线索${row.candidates}`:'有原文依据'}</small></button>)}</div></section>
    <section className="mechanism-focus"><div className="focus-heading"><div><span className="eyebrow">具体玩法标签</span><h2>{selected.name}</h2><p>{selected.products.length}款匹配作品{includeCandidates?`，其中${selected.candidates}款为待确认线索`:''}</p></div><button className="button secondary" onClick={()=>go()}>浏览这类产品</button></div>
     <div className="mechanism-crosses"><section><h3>常见题材与设定</h3><div className="theme-combinations">{selected.themes.slice(0,8).map(t=><button key={t.name} onClick={()=>go({theme:t.name})}>{t.name}<span>{t.count}款</span></button>)}{!selected.themes.length&&<p className="insight-muted">题材资料待补齐。</p>}</div><p className="insight-muted">来自标签或正文标注，一作可命中多个题材。</p></section><section><h3>Steam发售年份</h3><div className="year-distribution">{selected.years.map(y=><button key={y.year} title={`${y.year}年：${y.count}款`} onClick={()=>go({year:String(y.year)})}><b>{y.count}</b><i style={{height:Math.max(7,y.count/Math.max(...selected.years.map(x=>x.count))*55)+'px'}}/><span>{y.year}</span></button>)}</div><p className="insight-muted">这是库内发售年份分布，不等于品类增长或原作问世年份。</p></section></div>
    </section>
   </div>
   <div className="section-heading"><div><h2>{selected.name} · 案例选择</h2><p className="section-caption">按三种研究用途选取；同一作品满足多项时合并展示。</p></div><label className="case-scope">评价口径<select value={scope} onChange={e=>setScope(e.target.value as ReviewScope)}><option value="auto">自动选择覆盖最多的同口径</option><option value="english_language">仅英语评价</option><option value="store_page_all_reviews">仅商店总评</option></select></label></div>
   <p className="insight-note case-method-inline">市场关注：付费、已发售、有机制依据、至少{MARKET_MIN_REVIEWS}条同口径评价，按评价量排序。机制示例：按原文依据与玩法地位选取。近期组合：近三年发售且含至少两种有依据机制。评价量用于观察关注度，不等于销量或质量。</p>
   <div className="representative-grid">{[...grouped.values()].map(({product:p,items})=><article className="representative-card" key={p.appid}><button className="representative-cover" onClick={()=>openProduct(p.appid)}><Image d={p}/></button><div className="representative-body"><div className="case-kinds">{items.map(item=><span key={item.kind}>{item.kind}</span>)}</div><button className="case-title" onClick={()=>openProduct(p.appid)}>{displayName(p)}</button>{originalName(p)&&<p className="case-original">{originalName(p)}</p>}<div className="case-facts"><span>{p.year||'年份待补'} · {p.is_free===true?'免费':p.is_free===false?'付费':'付费类型待补'}</span>{p.review_summary&&<span>{p.review_summary.total_reviews.toLocaleString()}条{reviewScopeLabel(p.review_summary.scope)}</span>}{p.positive_pct!=null&&<span>{p.positive_pct}%好评</span>}</div><dl className="case-reasons">{items.map(item=><div key={item.kind}><dt>{item.kind}入选原因</dt><dd>{item.reason}</dd></div>)}</dl><blockquote>{items[0].quote}</blockquote><p className="case-basis">{items[0].basis}</p><button className="text-button" onClick={()=>openProduct(p.appid)}>查看玩法依据与图片</button></div></article>)}</div>
   {!grouped.size&&<div className="pending-block">这类目前只有待确认线索，暂不选代表产品。完成有效标注后会自动选取。</div>}
   {picks&&picks.missing.length>0&&<p className="insight-note">暂未选出：{picks.missing.join('、')}。当前可比评价口径为{reviewScopeLabel(picks.scope)}；样本或机制依据不足时留空，不补造标杆。</p>}
  </>}
  <details className="method-note tag-combinations"><summary>辅助探索：常见标签组合 <ChevronDown size={16}/></summary><p>这是Steam标签的共现分组，用于发现常见的玩法、题材或表现形式组合，与上方基于介绍的机制分类不同。作品至少命中一组中的两个标签，可跨组。</p>{metadata?.clusters_stale&&<p>以下为上次标签分析快照；上方机制统计与案例根据当前产品数据实时计算。</p>}<div className="tag-combination-grid">{(clusters?.clusters||[]).map((c:any)=><button key={c.id} onClick={()=>openCluster(c)}><small>{c.dimension}</small><strong>{c.label_zh||c.tags.map(tr).join(' / ')}</strong><span>浏览{c.appids.filter((id:number)=>products.some(p=>p.appid===id&&!p.coming_soon)).length}款作品</span></button>)}</div></details>
  <details className="method-note"><summary>统计范围与选取标准 <ChevronDown size={16}/></summary><p>统计仅包含已发售游戏本体，排除已识别的Demo。当前库由跨时间抽取和补充案例组成，未覆盖历史全量，因此只能描述库内供给，不能推算市场份额。</p><p>“有依据”表示模型结果或人工初分中的机制能对应已保存的连续原文，不代表已实测游戏。人工大类初分不会自动让其中所有规则机制获得确认；同一产品、同一机制只计一次。</p><p>自动评价口径按符合门槛的作品覆盖数量选择；覆盖数相同时优先商店总评。英语评价与商店总评不混合排名，免费作品不参加付费市场关注案例排序。评价量相同则比较好评率，其余并列按AppID稳定排序；近期组合不代表首次创新。</p><p>三大类说明核心交互结构，具体玩法以平级标签多选；不再设决策与检定、创作与配置等上位分组。题材与设定另标，本页计算不调用模型。</p></details>
 </>;
}
