import {catalogOverview,catalogPage,catalogState,database,readProduct} from '../../../lib/catalog-index';
import {catalogInsights} from '../../../lib/catalog-insights';
import {exportCatalog} from '../../../lib/catalog-export';
import {canWrite} from '../../../lib/write-access';
import {readCatalog,writeCatalog,bucket,json} from '../../../lib/catalog';
import {mergeImport} from '../../../lib/import-catalog';
export const dynamic='force-dynamic';
export async function GET(request?:Request){
 const query=new URL(request?.url||'https://atlas.invalid/api/catalog').searchParams;
 try{
  const mode=query.get('mode');
  if(mode==='detail'){
   const product=await readProduct(Number(query.get('appid')));
   return product?json(product):json({error:'未找到该产品。'},404);
  }
  if(mode==='overview')return json(await catalogOverview(query.get('publishedOnly')!=='0'));
  if(mode==='insights')return json(await catalogInsights(query));
  if(mode==='export')return exportCatalog();
  if(mode==='page'||await catalogState())return json(await catalogPage(query));
  return json(await readCatalog(true));
 }catch(error){
  if(error instanceof Error&&error.message==='REVISION_CONFLICT')return json({error:'在线目录已更新，请重新读取。'},409);
  console.error('Catalog read failed',error);
  return json({error:'资料读取失败。'},500);
 }
}
export async function POST(request:Request){
 if(!canWrite(request))return json({error:'仅站点所有者可修改资料，请先登录后再试。'},403);
 if(database())return json({error:'请通过网站导入入口分批上传。'},409);
 if(Number(request.headers.get('content-length')||0)>24_000_000)return json({error:'文件超过24MB'},413);
 try{
  const text=await request.text();if(text.length>24_000_000)return json({error:'文件超过24MB'},413);
  const input=JSON.parse(text),current=await readCatalog(true),b=bucket();
  const head=await b?.head('atlas/catalog-v1.json');
  if(head&&head.customMetadata?.revision!==current.metadata?.updated_at)return json({error:'在线资料刚刚发生变化，请重新导入。'},409);
  if(Object.prototype.hasOwnProperty.call(input,'_expected_revision')&&input._expected_revision!==(head?.customMetadata?.revision||null))return json({error:'在线资料已更新，请重新拉取再同步。'},409);
  const {data,summary}=mergeImport(current,input);
  if(b)await b.put('atlas/catalog-previous.json',JSON.stringify(current),{httpMetadata:{contentType:'application/json'}});
  const d=await writeCatalog(data,head?.etag);
  return json({ok:true,products:d.products.length,updated_at:d.metadata.updated_at,...summary});
 }catch(e){const message=e instanceof Error?e.message:'导入失败';return json({error:message==='REVISION_CONFLICT'?'在线资料刚刚发生变化，请重新导入。':message},message==='REVISION_CONFLICT'?409:400);}
}
