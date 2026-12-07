import {readCatalog,writeCatalog,bucket,json} from '../../../lib/catalog';
export const dynamic='force-dynamic';
export async function GET(){return json(await readCatalog(true));}
export async function POST(request:Request){
  // This Site is owner-private. Sites dispatch authenticates both the owner and
  // supported service requests before this shared writer is reached.
  if(Number(request.headers.get('content-length')||0)>24_000_000)return json({error:'文件超过24MB'},413);
  try{const text=await request.text();if(text.length>24_000_000)return json({error:'文件超过24MB'},413);const input=JSON.parse(text);if(Object.prototype.hasOwnProperty.call(input,'_expected_revision')){const head=await bucket()?.head('atlas/catalog-v1.json');const revision=head?.customMetadata?.revision||null;if(input._expected_revision!==revision)return json({error:'在线资料已更新，请重新拉取再同步。'},409);}const d=await writeCatalog(input);return json({ok:true,products:d.products.length,updated_at:d.metadata.updated_at});}
  catch{return json({error:'导入失败，请使用产品库导出的atlas_payload.json文件'},400);}
}
