import {canWrite} from '../../../../lib/write-access';
import {bucket,json} from '../../../../lib/catalog';
import {readProduct} from '../../../../lib/catalog-index';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 if(!canWrite(request))return json({error:'仅站点所有者可修改资料，请先登录后再试。'},403);
 try{
  const b=bucket();if(!b)return json({error:'storage unavailable'},503);
  const raw=await request.text();if(raw.length>18_000_000)return json({error:'batch too large'},413);const input=JSON.parse(raw);if(!Array.isArray(input.assets)||input.assets.length>16)return json({error:'invalid assets'},400);
  const saved=[];const prepared:any[]=[];
  for(const a of input.assets){const d=await readProduct(a.appid,true);if(!d)throw new Error('unknown product');const index=Number(a.index)||0;const url=a.kind==='full'?d.images?.screenshots?.[index]?.full:a.kind==='thumb'?d.images?.screenshots?.[index]?.thumbnail:d.images?.cover;if(!url)throw new Error('unknown asset');const type=a.content_type;if(!['image/jpeg','image/png','image/webp','image/avif'].includes(type))throw new Error('invalid image type');if(typeof a.base64!=='string'||a.base64.length>5_000_000)throw new Error('invalid image payload');const bytes=Uint8Array.from(atob(a.base64),c=>c.charCodeAt(0));if(bytes.length<16||bytes.length>3_700_000)throw new Error('invalid image size');const jpeg=bytes[0]===255&&bytes[1]===216;const png=bytes[0]===137&&bytes[1]===80;const webp=String.fromCharCode(...bytes.slice(0,4))==='RIFF';const avif=String.fromCharCode(...bytes.slice(4,8))==='ftyp';if(!(type==='image/jpeg'&&jpeg||type==='image/png'&&png||type==='image/webp'&&webp||type==='image/avif'&&avif))throw new Error('image signature mismatch');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url)))).slice(0,10).map(x=>x.toString(16).padStart(2,'0')).join('');prepared.push({key:`media/${a.appid}/${hash}`,bytes,type});saved.push({appid:a.appid,kind:a.kind,index});}
  await Promise.all(prepared.map(a=>b.put(a.key,a.bytes,{httpMetadata:{contentType:a.type}})));
  return json({ok:true,saved:saved.length,assets:saved});
 }catch{return json({error:'invalid image batch'},400);}
}
