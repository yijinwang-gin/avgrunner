import {canWrite} from '../../../lib/write-access';
import {readCatalog,writeCatalog,bucket,json} from '../../../lib/catalog';
import {mergeImport} from '../../../lib/import-catalog';
export const dynamic='force-dynamic';
export async function GET(){return json(await readCatalog(true));}
export async function POST(request:Request){
 if(!canWrite(request))return json({error:'仅站点所有者可修改资料，请先登录后再试。'},403);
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
