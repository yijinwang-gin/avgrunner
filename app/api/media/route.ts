import {bucket} from '../../../lib/catalog';
import {readProduct} from '../../../lib/catalog-index';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const q=new URL(request.url).searchParams;const id=Number(q.get('id'));const kind=q.get('kind')||'cover';const index=Math.max(0,Number(q.get('index'))||0);
 const d=await readProduct(id,true);if(!d)return new Response('not found',{status:404});
 const image=kind==='full'?d.images?.screenshots?.[index]?.full:kind==='thumb'?d.images?.screenshots?.[index]?.thumbnail:d.images?.cover;
 if(!image)return new Response('not found',{status:404});
 const url=new URL(image);if(url.protocol!=='https:'||!url.hostname.endsWith('.steamstatic.com'))return new Response('unsupported source',{status:400});
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(image)))).slice(0,10).map(b=>b.toString(16).padStart(2,'0')).join('');const key=`media/${id}/${hash}`;
 const b=bucket();const hit=b?await b.get(key):null;
 if(hit)return new Response(hit.body,{headers:{'Content-Type':hit.httpMetadata?.contentType||'image/jpeg','Cache-Control':'private,max-age=86400','X-Atlas-Media-Cache':'hit'}});
 try{let r:Response|null=null;for(const candidate of [image,image.replace(url.hostname,'shared.fastly.steamstatic.com')]){const attempt=await fetch(candidate,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36','Accept':'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.9','Referer':'https://store.steampowered.com/'},signal:AbortSignal.timeout(12000),redirect:'error'});if(attempt.ok&&attempt.headers.get('content-type')?.startsWith('image/')){r=attempt;break;}}if(!r)return new Response('Image source unavailable; cache pending',{status:502});if(Number(r.headers.get('content-length')||0)>10_000_000)return new Response('too large',{status:413});const bytes=await r.arrayBuffer();if(bytes.byteLength>10_000_000)return new Response('too large',{status:413});const type=r.headers.get('content-type')||'image/jpeg';if(b)await b.put(key,bytes,{httpMetadata:{contentType:type}});return new Response(bytes,{headers:{'Content-Type':type,'Cache-Control':'private,max-age=86400','X-Atlas-Media-Cache':'miss'}});}catch{return new Response('Image source unavailable; cache pending',{status:502});}
}
