'use client';
import {useEffect,useState,type ComponentType} from 'react';
import {BookOpen} from 'lucide-react';
import {displayName,originalName} from '../lib/titles';
import {PLAY_DIRECTIONS,positiveReviewText,reviewScopeLabel,type ReviewScope,type DirectionFilter} from '../lib/insights';
import type {InsightSnapshot} from '../lib/catalog-insights';

type Props={
 revision:number;
 Image:ComponentType<any>;
 openProduct:(id:number)=>void;
 browseDirection:(options:DirectionFilter)=>void;
};

export default function Insights({revision,Image,openProduct,browseDirection}:Props){
 const [includeCandidates,setIncludeCandidates]=useState(false);
 const [scope,setScope]=useState<ReviewScope>('store_page_all_reviews');
 const [direction,setDirection]=useState(PLAY_DIRECTIONS[0].name);
 const [loaded,setLoaded]=useState<{key:string;snapshot:InsightSnapshot}|null>(null);
 const [error,setError]=useState('');
 const [retry,setRetry]=useState(0);
 const query=new URLSearchParams({mode:'insights',direction,scope,candidates:includeCandidates?'1':'0'}).toString();
 const key=JSON.stringify([query,revision,retry]);
 useEffect(()=>{
  const controller=new AbortController();
  setError('');
  fetch('/api/catalog?'+query,{signal:controller.signal}).then(async response=>{
   if(!response.ok)throw new Error('分类洞察读取失败。');
   return (await response.json()) as InsightSnapshot;
  }).then(snapshot=>{
   if(!controller.signal.aborted)setLoaded({key,snapshot});
  }).catch(error=>{
   if(!controller.signal.aborted)setError(error.message);
  });
  return ()=>controller.abort();
 },[query,key]);

 if(error)return <div className="empty-state"><h2>暂时无法读取资料</h2><p>{error}</p><button onClick={()=>setRetry(value=>value+1)}>重新读取</button></div>;
 if(!loaded)return <div className="loading-state"><div className="loading-shimmer"/><p>正在读取分类洞察…</p></div>;

 const {coverage,directions,picks}=loaded.snapshot;
 const isLoading=loaded.key!==key;
 const activeCount=directions.find(group=>group.name===direction)?.count??0;
 return <>
  <div className="page-heading"><div><h1>分类洞察</h1><p>按玩法方向浏览代表产品。</p></div></div>
  <div className="insights-coverage"><BookOpen size={21}/><div><strong>{coverage.released}款已发售样本 · {coverage.supported}款已有玩法标注</strong><p>一款产品可以计入多个方向。</p></div></div>
  <div className="insights-controls"><label>统计范围<select value={includeCandidates?'all':'supported'} onChange={event=>setIncludeCandidates(event.target.value==='all')}><option value="supported">模型或人工标注</option><option value="all">包含规则线索（待确认）</option></select></label></div>
  <div className="section-heading"><h2>五个玩法方向</h2></div>
  <div className="play-direction-grid">
   {PLAY_DIRECTIONS.map(group=><button key={group.name} className={direction===group.name?'active':''} aria-pressed={direction===group.name} onClick={()=>setDirection(group.name)}>
    <span>{group.name}</span><strong>{directions.find(item=>item.name===group.name)?.count??0}<small>款</small></strong><p>{group.description}</p>
   </button>)}
  </div>
  <section aria-busy={isLoading}>
   <div className="section-heading"><div><h2>{direction} · 好评代表</h2><p className="section-caption">{activeCount}款匹配产品，按同口径好评数选取前五。</p></div>
    <label className="case-scope">评价口径<select value={scope} onChange={event=>setScope(event.target.value as ReviewScope)}><option value="store_page_all_reviews">全语言评价（默认）</option><option value="english_language">英语评价（仅真实好评数）</option><option value="auto">自动选择可排名覆盖最多的口径</option></select></label>
    <button className="button secondary" disabled={isLoading} onClick={()=>browseDirection({direction,scope:picks.scope})}>查看全部产品</button>
   </div>
   {isLoading?<p className="insight-note" role="status">正在读取代表产品…</p>:<>
    <div className="representative-grid">{picks.cases.map(item=>{
     const product=item.product;
     return <article className="representative-card" key={product.appid}>
      <button className="representative-cover" onClick={()=>openProduct(product.appid)}><Image d={product} alt={displayName(product)}/></button>
      <div className="representative-body">
       <button className="case-title" onClick={()=>openProduct(product.appid)}>{displayName(product)}</button>
       {originalName(product)&&<p className="case-original">{originalName(product)}</p>}
       {!!item.tags?.length&&<div className="case-kinds" aria-label="玩法标签">{item.tags.map(tag=><span key={tag}>{tag}</span>)}</div>}
       <div className="case-facts"><span>{product.year||'年份待补'} · {product.is_free===true?'免费':product.is_free===false?'付费':'付费类型待补'}</span><strong>{positiveReviewText(product,picks.scope)}</strong>{product.review_summary&&<span>{product.review_summary.total_reviews.toLocaleString()}条{reviewScopeLabel(product.review_summary.scope)}</span>}</div>
       <dl className="case-reasons"><div><dt>入选原因</dt><dd>{item.reason}</dd></div></dl>
       {item.quote&&<blockquote>{item.quote}</blockquote>}
       <p className="case-basis">{item.basis}</p>
       <button className="text-button" onClick={()=>openProduct(product.appid)}>查看分类资料与图片</button>
      </div>
     </article>;
    })}</div>
    {!picks.cases.length&&<div className="pending-block">暂无同时具备玩法标注和该口径好评数的代表产品。</div>}
   </>}
  </section>
 </>;
}
