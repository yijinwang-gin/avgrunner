import {canWrite} from '../../../../lib/write-access';
import {readCatalog,writeCatalog,json} from '../../../../lib/catalog';
export const dynamic='force-dynamic';
const plain=(s:string)=>s.replace(/<br\s*\/?>|<\/p>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim();
const fetchJSON=async(url:string)=>{const r=await fetch(url,{signal:AbortSignal.timeout(18000)});if(!r.ok)throw new Error('Steam返回'+r.status);return r.json() as Promise<any>;};
export async function POST(request:Request){
 if(!canWrite(request))return json({error:'仅站点所有者可修改资料，请先登录后再试。'},403);
 try{
  const input:any=await request.json().catch(()=>({}));const limit=Math.max(1,Math.min(10,Number(input.limit)||5));
  const d=await readCatalog();const existing=new Set(d.products.map(p=>p.appid));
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
    added.push(p);for(const t of tags)d.tag_translations[t.name_en]=t.name_zh;
   }catch(e){failures.push({appid,error:e instanceof Error?e.message:'获取失败'});}
  }
  d.products.push(...added);d.metadata.last_refresh={at:new Date().toISOString(),discovered:ids.length,added:added.length,failures,model_calls:0};d.metadata.products=d.products.length;d.metadata.covers=d.products.filter(p=>p.images?.cover).length;d.metadata.screenshots=d.products.reduce((n,p)=>n+(p.images?.screenshots?.length||0),0);d.metadata.clusters_stale=added.length>0||!!d.metadata.clusters_stale;
  await writeCatalog(d);const check=await readCatalog();return json({ok:true,added:added.length,appids:added.map(p=>p.appid),total:check.products.length,failures,model_calls:0,readback_verified:added.every(p=>check.products.some(q=>q.appid===p.appid))});
 }catch(e){return json({ok:false,error:e instanceof Error?e.message:'更新失败'},502);}
}
