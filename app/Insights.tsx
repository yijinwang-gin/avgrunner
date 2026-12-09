'use client';
import {useMemo,useState,type ComponentType} from 'react';
import {ChevronDown,BookOpen} from 'lucide-react';
import {displayName,originalName} from '../lib/titles';
import {coverageOf,buildDirections,selectCases,selectRepresentatives,positiveReviewText,reviewScopeLabel,clusterProducts,clusterCatalogHash,type ReviewScope} from '../lib/insights';

type Props={products:any[];clusters:any;metadata:any;tr:(s:string)=>string;Image:ComponentType<any>;openProduct:(id:number)=>void;browse:(name:string,options?:{theme?:string;year?:string;onlySupported?:boolean;scope?:string})=>void;openCluster:(c:any)=>void;browsePrimary:(name:string)=>void};
export default function Insights({products,clusters,metadata,tr,Image,openProduct,browse,openCluster,browsePrimary}:Props){
 const [includeCandidates,setIncludeCandidates]=useState(false),[selectedName,setSelectedName]=useState(''),[scope,setScope]=useState<ReviewScope>('store_page_all_reviews');
 const coverage=useMemo(()=>coverageOf(products),[products]);
 const [direction,setDirection]=useState('阅读与选择');
 const directions=useMemo(()=>buildDirections(products,includeCandidates),[products,includeCandidates]);
 const activeDirection=directions.find(d=>d.name===direction)||directions[0];
 const visible=activeDirection.rows;
 const selected=visible.find(r=>r.name===selectedName);
 const picks=selected?selectCases(selected,scope):selectRepresentatives(activeDirection.products,scope,activeDirection.tags);
 const combinations=useMemo(()=>(clusters?.clusters||[]).map((c:any)=>({...c,products:clusterProducts(products,c)})),[products,clusters]);
 const go=(options:{theme?:string;year?:string}={})=>selected&&browse(selected.name,{...options,onlySupported:!includeCandidates,scope:picks.scope});
 const max=Math.max(1,...visible.map(r=>r.products.length));
 return <>
  <div className="page-heading"><div><div className="eyebrow">MECHANISMS & PRODUCT SUPPLY</div><h1>分类洞察</h1><p>看玩家具体做什么、与哪些题材结合，再选择值得拆解的作品。</p></div></div>
  <div className="insights-coverage"><BookOpen size={21}/><div><strong>{coverage.released}款已发售样本 · {coverage.supported}款已有玩法标注</strong><p>默认展示模型分类及人工初分；模型参考资料可查，但分类未经人工核验。每作可含多种机制，数量不能相加为市场总量。</p></div></div>
  {coverage.model===0&&<p className="insight-note">当前线上还没有有效模型标注；已有依据来自人工初分与补充资料。规则线索可切换查看。</p>}
  <div className="insights-controls"><label>统计范围<select value={includeCandidates?'all':'supported'} onChange={e=>setIncludeCandidates(e.target.value==='all')}><option value="supported">模型或人工标注</option><option value="all">包含规则线索（待确认）</option></select></label><span>{includeCandidates?'已包含关键词规则命中的线索，不能视为完成分类。':'默认不将关键词规则线索计入玩法标注分布。'}</span></div>
  <div className="section-heading"><h2>五个玩法方向</h2><span>从具体标签聚合，一款可以跨方向</span></div>
  <div className="play-direction-grid">{directions.map(group=><button key={group.name} className={direction===group.name?'active':''} onClick={()=>{setDirection(group.name);setSelectedName('');}}><span>{group.name}</span><strong>{group.products.length}<small>款</small></strong><p>{group.description}</p></button>)}</div>
  <p className="insight-note">各方向内按产品去重，跨方向不可相加；“阅读与选择”也包含已归为基础类的纯阅读作品，不要求额外玩法标签。未标注的产品不强行分组。手机互动、妄想选择不会自动算社会博弈。</p>
  {direction==='阅读与选择'&&<p className="insight-note"><button className="text-button" onClick={()=>browsePrimary('基础类')}>浏览基础阅读作品</button> · 下方另列已标注的选择变式。三大类说明和筛选统一放在产品目录。</p>}
  <div className="mechanism-families"><button className={!selected?'active':''} onClick={()=>setSelectedName('')}>整个方向<span>{activeDirection.products.length}款</span></button>{visible.map(row=><button key={row.name} className={selected?.name===row.name?'active':''} onClick={()=>setSelectedName(row.name)}>{row.name}<span>{row.products.length}款</span></button>)}</div>
  {selected&&<>
   <div className="mechanism-workspace">
    <section className="mechanism-distribution"><div className="section-title"><h2>具体机制分布</h2><span>点击查看案例</span></div><div className="mechanism-rows">{visible.map(row=><button key={row.name} className={selected.name===row.name?'active':''} onClick={()=>setSelectedName(row.name)}><span className="mechanism-row-title">{row.name}<b>{row.products.length}款</b></span><span className="mechanism-bar"><i style={{width:row.products.length/max*100+'%'}}/></span><small>{includeCandidates?`已标注${row.supported} · 线索${row.candidates}`:'模型或人工标注'}</small></button>)}</div></section>
    <section className="mechanism-focus"><div className="focus-heading"><div><span className="eyebrow">具体玩法标签</span><h2>{selected.name}</h2><p>{selected.products.length}款匹配作品{includeCandidates?`，其中${selected.candidates}款为待确认线索`:''}</p></div><button className="button secondary" onClick={()=>go()}>浏览这类产品</button></div>
     <div className="mechanism-crosses"><section><h3>常见题材与设定</h3><div className="theme-combinations">{selected.themes.slice(0,8).map(t=><button key={t.name} onClick={()=>go({theme:t.name})}>{t.name}<span>{t.count}款</span></button>)}{!selected.themes.length&&<p className="insight-muted">题材资料待补齐。</p>}</div><p className="insight-muted">来自标签或正文标注，一作可命中多个题材。</p></section><section><h3>Steam发售年份</h3><div className="year-distribution">{selected.years.map(y=><button key={y.year} title={`${y.year}年：${y.count}款`} onClick={()=>go({year:String(y.year)})}><b>{y.count}</b><i style={{height:Math.max(7,y.count/Math.max(...selected.years.map(x=>x.count))*55)+'px'}}/><span>{y.year}</span></button>)}</div><p className="insight-muted">这是库内发售年份分布，不等于品类增长或原作问世年份。</p></section></div>
    </section>
   </div>
  </>}
  <div className="section-heading"><div><h2>{selected?.name||activeDirection.name} · 好评代表</h2><p className="section-caption">当前组内按同口径好评数选取前三款，不再混用总评价量、机制得分和近期组合。</p></div><label className="case-scope">评价口径<select value={scope} onChange={e=>setScope(e.target.value as ReviewScope)}><option value="store_page_all_reviews">全语言评价（默认）</option><option value="english_language">英语评价（仅真实好评数）</option><option value="auto">自动选择可排名覆盖最多的口径</option></select></label></div>
  <p className="insight-note case-method-inline">仅从已有模型或人工玩法标注、已发售且非待复核的产品中选取；免费与付费均可入选。默认按全语言好评数降序，估算值标“约”，缺失数据不入选。代表表示库内获得较多好评的案例，不等于历史经典、销量或创新结论。</p>
  <div className="representative-grid">{picks.cases.map(item=>{const p=item.product;return <article className="representative-card" key={p.appid}><button className="representative-cover" onClick={()=>openProduct(p.appid)}><Image d={p} alt={displayName(p)}/></button><div className="representative-body"><div className="case-kinds"><span>{item.kind}</span></div><button className="case-title" onClick={()=>openProduct(p.appid)}>{displayName(p)}</button>{originalName(p)&&<p className="case-original">{originalName(p)}</p>}<div className="case-facts"><span>{p.year||'年份待补'} · {p.is_free===true?'免费':p.is_free===false?'付费':'付费类型待补'}</span><strong>{positiveReviewText(p,picks.scope)}</strong>{p.review_summary&&<span>{p.review_summary.total_reviews.toLocaleString()}条{reviewScopeLabel(p.review_summary.scope)}</span>}</div><dl className="case-reasons"><div><dt>入选原因</dt><dd>{item.reason}</dd></div></dl>{item.quote?<blockquote>{item.quote}</blockquote>:<p className="case-interpretation">{item.explanation}</p>}<p className="case-basis">{item.basis}</p><button className="text-button" onClick={()=>openProduct(p.appid)}>查看分类资料与图片</button></div></article>;})}</div>
  {!picks.cases.length&&<div className="pending-block">暂无同时具备有效玩法标注与该口径好评数的产品。规则线索和待复核项不作为正式代表；补齐评价、完成标注并导入后会自动更新。</div>}
  {picks.comparableCount<3&&<p className="insight-note">当前{reviewScopeLabel(picks.scope)}下可排名产品仅{picks.comparableCount}款，不补造前三名。</p>}
  <details className="method-note tag-combinations" open><summary>辅助探索：常见标签组合 <ChevronDown size={16}/></summary><p>Steam标签共现用于探索玩法、题材或表现形式组合，与HY核心交互分类独立。按当前产品标签重算匹配作品：至少命中组内两个标签，可跨组。点击组合进入对应产品目录，再点击作品查看详情。</p>{metadata?.clusters_stale&&<p>组合定义来自上次聚类分析；产品成员和数量已按当前标签重算，新入库的匹配产品也会出现。</p>}<div className="tag-combination-grid">{combinations.map((c:any)=><a key={c.id} href={clusterCatalogHash(String(c.id))} onClick={e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){e.preventDefault();openCluster(c);}}}><small>{c.dimension}</small><strong>{c.label_zh||(c.tags||[]).map(tr).join(' / ')}</strong><span>浏览{c.products.length}款作品 →</span></a>)}</div>{!combinations.length&&<p>标签组合尚未生成；产品目录仍可按单个Steam标签筛选。</p>}</details>
  <details className="method-note"><summary>统计范围与选取标准 <ChevronDown size={16}/></summary><p>统计仅包含已发售游戏本体，排除已识别的Demo。当前库由跨时间抽取和补充案例组成，未覆盖历史全量，因此只能描述库内供给，不能推算市场份额。</p><p>模型分类由HY理解资料后生成，不要求逐字引用。参考文本和链接由程序自动关联，表示资料可查，不代表每条分类已核实；分类仍需抽查。人工大类初分不会自动让其中所有规则机制获得确认；同一产品、同一机制只计一次。</p><p>代表默认按全语言好评数选前三，不设付费或总评价门槛；自动口径按具有可排名好评数的有效标注覆盖数选择，并列优先全语言。真实好评数优先使用；仅旧全语言摘要缺数时按总评价×好评率估算。英语评价不套用全语言好评率，不跨口径混排；好评数并列按AppID稳定排序。规则线索、待复核和缺失好评数的产品不作为代表。</p><p>三大类说明核心交互结构，在产品目录筛选。这里的五方向只是已标注具体玩法的固定汇总，同一产品可以跨方向；题材与设定另标，本页计算不调用模型。未映射的小众标签仍保留在产品详情。</p></details>
 </>;
}
