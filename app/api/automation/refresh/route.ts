import {canWrite} from '../../../../lib/write-access';
import {readCatalog,writeCatalog,bucket,json} from '../../../../lib/catalog';
import {reviewSummaryURL,parseReviewSummary,hasExactReviews} from '../../../../lib/steam-reviews';
export const dynamic='force-dynamic';
const plain=(s:string)=>s.replace(/<br\s*\/?>|<\/p>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim();
const fetchJSON=async(url:string)=>{const r=await fetch(url,{signal:AbortSignal.timeout(18000)});if(!r.ok)throw new Error('Steam返回'+r.status);if(url.includes('/IUserReviewsService/')&&r.url&&new URL(r.url).hostname!=='api.steampowered.com')throw new Error('Steam评价服务被重定向，请检查返回地址');return r.json() as Promise<any>;};
export async function POST(request:Request){
 if(!canWrite(request))return json({error:'仅站点所有者可修改资料，请先登录后再试。'},403);
 try{
  const input:any=await request.json().catch(()=>({}));const limit=Math.max(1,Math.min(10,Number(input.limit)||5));
  const current=await readCatalog(true),b=bucket(),head=await b?.head('atlas/catalog-v1.json');
  if(head&&head.customMetadata?.revision!==current.metadata?.updated_at)return json({error:'在线资料刚刚发生变化，请重新采集。'},409);
  const d=structuredClone(current);const existing=new Set(d.products.map(p=>p.appid));
  if(input.reviews_only){
   const cursor=Number.isInteger(input.cursor)&&input.cursor>=0?input.cursor:0;
   const selected=d.products.map((p,index)=>({p,index})).filter(({p,index})=>index>=cursor&&(input.refresh_reviews||!hasExactReviews(p))).slice(0,limit);
   if(input.dry_run)return json({ok:true,dry_run:true,planned:selected.length,appids:selected.map(({p})=>p.appid),model_calls:0,writes:0});
   const failures:unknown[]=[],updated:number[]=[];
   for(const {p} of selected){
    const url=reviewSummaryURL(p.appid),at=new Date().toISOString();
    try{Object.assign(p,parseReviewSummary(await fetchJSON(url),url),{review_attempt:{status:'passed',fetched_at_utc:at}});updated.push(p.appid);}
    catch(e){const error=e instanceof Error?e.message:'评价获取失败';p.review_attempt={status:'failed',fetched_at_utc:at,error};failures.push({appid:p.appid,error});}
   }
   const next=selected.length?selected[selected.length-1].index+1:d.products.length;
   d.metadata.reviews_updated_at_utc=new Date().toISOString();d.metadata.last_review_refresh={updated:updated.length,failures,model_calls:0};
   await writeCatalog(d,head?.etag);const check=await readCatalog(true);
   return json({ok:true,reviews_only:true,updated:updated.length,failed:failures.length,failures,next_cursor:next,done:next>=d.products.length,model_calls:0,readback_verified:updated.every(id=>hasExactReviews(check.products.find(p=>p.appid===id)||{}))});
  }
  const url='https://store.steampowered.com/search/results/?start=0&count=50&tags=3799&category1=998&l=english&cc=us&infinite=1&sort_by=Released_DESC';
  const search=await fetchJSON(url);const html=search.results_html||'';
  const ids=[...new Set(Array.from(html.matchAll(/data-ds-appid="(\d+)"/g),(m:any)=>Number(m[1])))].filter(a=>!existing.has(a)).slice(0,limit);
  if(input.dry_run)return json({ok:true,dry_run:true,source_access_verified:true,new_candidates:ids,model_calls:0,writes:0});
  const failures:any[]=[];const added:any[]=[];
  const tr=await fetchJSON('https://store.steampowered.com/tagdata/populartags/schinese');const zh=new Map(tr.map((t:any)=>[t.tagid,t.name]));
  for(const appid of ids){
   try{
    const detailsURL=`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english&cc=us`;
    const result=await fetchJSON(detailsURL);const x=result[String(appid)];if(!x?.success||x.data.type!=='game')continue;const v=x.data;
    const storeURL=`https://store.steampowered.com/app/${appid}/?l=english&cc=us`;
    const pageResponse=await fetch(storeURL,{signal:AbortSignal.timeout(18000)});if(!pageResponse.ok)throw new Error('商店页'+pageResponse.status);const page=await pageResponse.text();
    const match=page.match(new RegExp('InitAppTagModal\\(\\s*'+appid+'\\s*,\\s*(\\[.*?\\])\\s*,','s'));const tags=match?JSON.parse(match[1]).map((t:any,i:number)=>({...t,rank:i+1,name_en:t.name.trim(),name_zh:zh.get(t.tagid)||t.name.trim()})):[];
    const text=plain(v.about_the_game||'');const years=String(v.release_date?.date||'').match(/(?:19|20)\d{2}/g);
    const p={appid,name:v.name,type:v.type,cohort:'自动更新',store_url:storeURL,details_source_url:detailsURL,short_description:plain(v.short_description||''),about_the_game:text,steam_release_date:v.release_date?.date,coming_soon:!!v.release_date?.coming_soon,year:years?Number(years[years.length-1]):null,release_status:v.release_date?.coming_soon?'未发售':'已发售',developers:v.developers||[],publishers:v.publishers||[],is_free:v.is_free,price:v.price_overview||{},tags,visual_novel_rank:tags.find((t:any)=>t.tagid===3799)?.rank||null,images:{cover:v.header_image||v.capsule_image,capsule:v.capsule_image,screenshots:(v.screenshots||[]).map((s:any)=>({id:s.id,thumbnail:s.path_thumbnail,full:s.path_full})),source_url:detailsURL},classification:{primary:'待判断',status:'待模型标注',engine:'new-unclassified',mechanisms:[],summary:''},themes:[],settings:[],review_status:'pending-refresh',errors:[],pool:'VN标签候选池',collected_at_utc:new Date().toISOString()};
    try{const reviewsURL=reviewSummaryURL(appid);Object.assign(p,parseReviewSummary(await fetchJSON(reviewsURL),reviewsURL));}
    catch(e){const error=e instanceof Error?e.message:'评价获取失败';Object.assign(p,{review_status:'fetch_failed',errors:[{stage:'reviews',error}]});failures.push({appid,stage:'reviews',error});}
    added.push(p);for(const t of tags)d.tag_translations[t.name_en]=t.name_zh;
   }catch(e){failures.push({appid,error:e instanceof Error?e.message:'获取失败'});}
  }
  d.products.push(...added);d.metadata.last_refresh={at:new Date().toISOString(),discovered:ids.length,added:added.length,failures,model_calls:0};d.metadata.products=d.products.length;d.metadata.covers=d.products.filter(p=>p.images?.cover).length;d.metadata.screenshots=d.products.reduce((n,p)=>n+(p.images?.screenshots?.length||0),0);d.metadata.clusters_stale=added.length>0||!!d.metadata.clusters_stale;
  await writeCatalog(d,head?.etag);const check=await readCatalog(true);return json({ok:true,added:added.length,appids:added.map(p=>p.appid),total:check.products.length,failures,model_calls:0,readback_verified:added.every(p=>check.products.some(q=>q.appid===p.appid))});
 }catch(e){const message=e instanceof Error?e.message:'更新失败';return json({ok:false,error:message==='REVISION_CONFLICT'?'在线资料刚刚发生变化，请重新采集。':message},message==='REVISION_CONFLICT'?409:502);}
}
