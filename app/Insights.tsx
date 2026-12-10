'use client';
import {useEffect,useState,type ComponentType} from 'react';
import {ChevronDown,BookOpen} from 'lucide-react';
import {displayName,originalName} from '../lib/titles';
import {REPRESENTATIVE_LIMIT,UNGROUPED_DIRECTION,positiveReviewText,reviewScopeLabel,type ReviewScope,type DirectionFilter} from '../lib/insights';
import type {InsightSnapshot} from '../lib/catalog-insights';

type Props={revision:number;Image:ComponentType<any>;openProduct:(id:number)=>void;browse:(name:string,options?:DirectionFilter)=>void;browseDirection:(options:DirectionFilter)=>void;browsePrimary:(name:string)=>void};
export default function Insights({revision,Image,openProduct,browse,browseDirection,browsePrimary}:Props){
 const [includeCandidates,setIncludeCandidates]=useState(false),[selectedName,setSelectedName]=useState(''),[scope,setScope]=useState<ReviewScope>('store_page_all_reviews');
 const [direction,setDirection]=useState('阅读与选择');
 const [snapshot,setSnapshot]=useState<InsightSnapshot|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  const query=new URLSearchParams({mode:'insights',direction,mechanism:selectedName,scope,candidates:includeCandidates?'1':'0'});
  setError('');
  fetch('/api/catalog?'+query,{signal:controller.signal}).then(async r=>{
   if(!r.ok)throw new Error('分类洞察读取失败。');
   return (await r.json()) as InsightSnapshot;
  }).then(setSnapshot).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
  return ()=>controller.abort();
 },[direction,selectedName,scope,includeCandidates,revision,retry]);
 if(error)return <div className="empty-state"><h2>暂时无法读取资料</h2><p>{error}</p><button onClick={()=>setRetry(value=>value+1)}>重新读取</button></div>;
 if(!snapshot)return <div className="loading-state"><div className="loading-shimmer"/><p>正在读取分类洞察…</p></div>;
 const {coverage,directions,rows:visible,selected,picks,issues:coverageIssues}=snapshot;
 const activeDirection=directions.find(d=>d.name===direction)||directions[0];
 const go=(options:{theme?:string;setting?:string;year?:string}={})=>selected&&browse(selected.name,{...options,direction,onlySupported:!includeCandidates,scope:picks.scope});
 const browseAll=()=>browseDirection({direction,mechanism:selected?.name,scope:picks.scope});
 const max=Math.max(1,...visible.map(r=>r.count));
 return <>
  <div className="page-heading"><div><div className="eyebrow">MECHANISMS & PRODUCT SUPPLY</div><h1>分类洞察</h1><p>看玩家具体做什么、与哪些题材结合，再选择值得拆解的作品。</p></div></div>
  <div className="insights-coverage"><BookOpen size={21}/><div><strong>{coverage.released}款已发售样本 · {coverage.supported}款已有玩法标注</strong><p>默认展示模型分类及人工初分；模型参考资料可查，但分类未经人工核验。每作可含多种机制，数量不能相加为市场总量。</p></div></div>
  {coverage.model===0&&<p className="insight-note">当前线上还没有有效模型标注；已有依据来自人工初分与补充资料。规则线索可切换查看。</p>}
  <div className="insights-controls"><label>统计范围<select value={includeCandidates?'all':'supported'} onChange={e=>setIncludeCandidates(e.target.value==='all')}><option value="supported">模型或人工标注</option><option value="all">包含规则线索（待确认）</option></select></label><span>{includeCandidates?'已包含关键词规则命中的线索，不能视为完成分类。':'默认不将关键词规则线索计入玩法标注分布。'}</span></div>
  <div className="section-heading"><h2>五个玩法方向</h2><span>从具体标签聚合，一款可以跨方向</span></div>
  <div className="play-direction-grid">{directions.map(group=><button key={group.name} className={direction===group.name?'active':''} onClick={()=>{setDirection(group.name);setSelectedName('');}}><span>{group.name}</span><strong>{group.count}<small>款</small></strong><p>{group.description}</p></button>)}</div>
  <p className="insight-note">五方向保留，子类从当前机制动态生成。新标注使用HY方向建议；旧标注沿用已有映射。没有归属的机制与产品进入“待归类”，不会隐藏；“其他机制”的原操作说明仍可在详情查看。</p>
  <div className="section-heading"><div><h2>{selected?.name||activeDirection.name}</h2><p className="section-caption">{selected?.count??activeDirection.count}款匹配产品，核心与辅助均保留；好评代表只是其中前五。</p></div><button className="button secondary" onClick={browseAll}>查看全部产品</button></div>
  {direction===UNGROUPED_DIRECTION&&!visible.length&&<p className="pending-block">这些产品暂无可归组机制，仍可通过“查看全部产品”浏览，不为凑标签强行分类。</p>}
  {direction==='阅读与选择'&&<p className="insight-note"><button className="text-button" onClick={()=>browsePrimary('基础类')}>浏览基础阅读作品</button> · 下方另列已标注的选择变式。三大类说明和筛选统一放在产品目录。</p>}
  <div className="mechanism-families"><button className={!selected?'active':''} onClick={()=>setSelectedName('')}>整个方向<span>{activeDirection.count}款</span></button>{visible.map(row=><button key={row.name} className={selected?.name===row.name?'active':''} onClick={()=>setSelectedName(row.name)}>{row.name}<span>{row.count}款</span></button>)}</div>
  {selected&&<>
   <div className="mechanism-workspace">
    <section className="mechanism-distribution"><div className="section-title"><h2>具体机制分布</h2><span>点击查看案例</span></div><div className="mechanism-rows">{visible.map(row=><button key={row.name} className={selected.name===row.name?'active':''} onClick={()=>setSelectedName(row.name)}><span className="mechanism-row-title">{row.name}<b>{row.count}款</b></span><span className="mechanism-bar"><i style={{width:row.count/max*100+'%'}}/></span><small>{includeCandidates?`已标注${row.supported} · 线索${row.candidates}`:'模型或人工标注'}</small></button>)}</div></section>
    <section className="mechanism-focus"><div className="focus-heading"><div><span className="eyebrow">具体玩法标签</span><h2>{selected.name}</h2><p>{selected.count}款匹配作品{includeCandidates?`，其中${selected.candidates}款为待确认线索`:''}</p></div><button className="button secondary" onClick={()=>go()}>浏览这类产品</button></div>
     <div className="mechanism-crosses"><section><h3>代表题材</h3><div className="theme-combinations">{selected.themes.slice(0,6).map(t=><button key={t.name} onClick={()=>go({theme:t.name})}>{t.name}<span>{t.count}款</span></button>)}</div><h3>代表设定</h3><div className="theme-combinations">{selected.settings.slice(0,6).map(t=><button key={t.name} onClick={()=>go({setting:t.name})}>{t.name}<span>{t.count}款</span></button>)}</div>{!selected.themes.length&&!selected.settings.length&&<p className="insight-muted">暂无达到代表频次的题材或设定。</p>}<p className="insight-muted">同义与复合原标签归并为独立概念，题材与世界设定分别统计，不拼接成新标签。</p></section><section><h3>Steam发售年份</h3><div className="year-distribution">{selected.years.map(y=><button key={y.year} title={`${y.year}年：${y.count}款`} onClick={()=>go({year:String(y.year)})}><b>{y.count}</b><i style={{height:Math.max(7,y.count/Math.max(...selected.years.map(x=>x.count))*55)+'px'}}/><span>{y.year}</span></button>)}</div><p className="insight-muted">这是库内发售年份分布，不等于品类增长或原作问世年份。</p></section></div>
    </section>
   </div>
  </>}
  <div className="section-heading"><div><h2>{selected?.name||activeDirection.name} · 好评代表</h2><p className="section-caption">当前组内按同口径好评数选取前五款，不再混用总评价量、机制得分和近期组合。</p></div><label className="case-scope">评价口径<select value={scope} onChange={e=>setScope(e.target.value as ReviewScope)}><option value="store_page_all_reviews">全语言评价（默认）</option><option value="english_language">英语评价（仅真实好评数）</option><option value="auto">自动选择可排名覆盖最多的口径</option></select></label></div>
  <p className="insight-note case-method-inline">仅从已有模型或人工玩法标注、已发售且非低置信的产品中选取；免费与付费均可入选。默认按全语言好评数降序，估算值标“约”，缺失数据不入选。入选原因说明作品内容与该组相关的操作特征，来自现有标注，不是新的玩法核验；好评数仅用于排序，不等于历史经典、销量或创新结论。</p>
  <div className="representative-grid">{picks.cases.map(item=>{const p=item.product;return <article className="representative-card" key={p.appid}><button className="representative-cover" onClick={()=>openProduct(p.appid)}><Image d={p} alt={displayName(p)}/></button><div className="representative-body"><div className="case-kinds"><span>{item.kind}</span></div><button className="case-title" onClick={()=>openProduct(p.appid)}>{displayName(p)}</button>{originalName(p)&&<p className="case-original">{originalName(p)}</p>}<div className="case-facts"><span>{p.year||'年份待补'} · {p.is_free===true?'免费':p.is_free===false?'付费':'付费类型待补'}</span><strong>{positiveReviewText(p,picks.scope)}</strong>{p.review_summary&&<span>{p.review_summary.total_reviews.toLocaleString()}条{reviewScopeLabel(p.review_summary.scope)}</span>}</div><dl className="case-reasons"><div><dt>入选原因</dt><dd>{item.reason}</dd></div></dl>{item.quote&&<blockquote>{item.quote}</blockquote>}<p className="case-basis">{item.basis} · 理由依据现有玩法与内容标注</p><button className="text-button" onClick={()=>openProduct(p.appid)}>查看分类资料与图片</button></div></article>;})}</div>
  {!picks.cases.length&&<div className="pending-block">暂无同时具备有效玩法标注与该口径好评数的产品。规则线索和低置信项不作为正式代表；补齐评价、完成标注并导入后会自动更新。</div>}
  <p className="insight-note">当前{reviewScopeLabel(picks.scope)}下共{picks.comparableCount}款可排名，展示{picks.cases.length}款。{picks.comparableCount<REPRESENTATIVE_LIMIT?'符合条件的产品不足五款，展示全部，不补造代表。':''}</p>
  <details className="method-note" open><summary>分类覆盖检查：未归类也要看得见 <ChevronDown size={16}/></summary><p>含未归组机制{coverageIssues.ungrouped}款 · 完全无方向{coverageIssues.noDirection}款 · 核心机制未归组{coverageIssues.unmappedCore}款 · 仅靠辅助或未知机制归组{coverageIssues.auxiliaryOnly}款 · 模型低置信{coverageIssues.uncertain}款。项目可重叠，数量不能相加；含未归组机制不等于整款没有方向。</p><button className="text-button" onClick={()=>browseDirection({direction:UNGROUPED_DIRECTION,scope:'store_page_all_reviews'})}>查看全部待归类产品</button><h3>需要关注的好评靠前产品</h3>{coverageIssues.issueProducts.slice(0,10).map(p=><p key={p.appid}><button className="text-button" onClick={()=>openProduct(p.appid)}>{displayName(p)}</button> · {positiveReviewText(p)}</p>)}{!coverageIssues.issueProducts.length&&<p>目前没有发现未归组或低置信产品。方向覆盖不代表分类已经语义验收。</p>}</details>
  <details className="method-note"><summary>统计范围与选取标准 <ChevronDown size={16}/></summary><p>统计仅包含已发售游戏本体，排除已识别的Demo。当前库由跨时间抽取和补充案例组成，未覆盖历史全量，因此只能描述库内供给，不能推算市场份额。</p><p>模型分类由HY理解资料后生成，不要求逐字引用。参考文本和链接由程序自动关联，表示资料可查，不代表每条分类已核实；分类仍需抽查。人工大类初分不会自动让其中所有规则机制获得确认；同一产品、同一机制只计一次。</p><p>代表默认按全语言好评数选前五，不设付费或总评价门槛；自动口径按具有可排名好评数的有效标注覆盖数选择，并列优先全语言。真实好评数优先使用；仅旧全语言摘要缺数时按总评价×好评率估算。英语评价不套用全语言好评率，不跨口径混排；好评数并列按AppID稳定排序。规则线索、低置信和缺失好评数的产品不作为代表。</p><p>三大类说明核心交互结构，在产品目录筛选。五方向是稳定的浏览栏目，具体机制不是封闭名单。新标注按HY的方向建议汇总，旧标注用既有映射兼容；显式空方向或未映射机制进入待归类。辅助机制也会计入分布，不等于核心玩法典型；本页计算不调用模型。</p></details>
 </>;
}
