import {bucket} from '../../../lib/catalog';
import {readProduct} from '../../../lib/catalog-index';

export const dynamic='force-dynamic';

const MAX_BYTES=10_000_000;

export async function GET(request:Request) {
  const query=new URL(request.url).searchParams;
  const id=Number(query.get('id'));
  const kind=query.get('kind')||'cover';
  const index=Math.max(0,Number(query.get('index'))||0);
  const product=await readProduct(id,true);
  const screenshot=product?.images?.screenshots?.[index];
  const image=kind==='full'?screenshot?.full:kind==='thumb'?screenshot?.thumbnail:product?.images?.cover;
  if(!image)return new Response('not found',{status:404});
  if(!URL.canParse(image))return new Response('unsupported source',{status:400});
  const original=new URL(image);
  if(original.protocol!=='https:'||!original.hostname.endsWith('.steamstatic.com')||original.username||original.password||original.port)
    return new Response('unsupported source',{status:400});

  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(image));
  const hash=Array.from(new Uint8Array(digest).slice(0,10),byte=>byte.toString(16).padStart(2,'0')).join('');
  const key=`media/${id}/${hash}`;
  const storage=bucket();
  const cached=await storage?.get(key).catch(()=>null);
  if(cached)return new Response(cached.body,{headers:{
    'Content-Type':cached.httpMetadata?.contentType||'image/jpeg',
    'Cache-Control':'private,max-age=86400',
    'X-Atlas-Media-Cache':'hit',
  }});

  const alternate=new URL(original.href);
  alternate.hostname='shared.fastly.steamstatic.com';
  for(const candidate of new Set([original.href,alternate.href])){
    try{
      const response=await fetch(candidate,{
        headers:{
          'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          'Accept':'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.9',
          'Referer':'https://store.steampowered.com/',
        },
        signal:AbortSignal.timeout(2500),
        redirect:'error',
      });
      const type=response.headers.get('content-type');
      if(!response.ok||!type?.startsWith('image/')||Number(response.headers.get('content-length'))>MAX_BYTES){
        await response.body?.cancel();
        continue;
      }
      const bytes=await response.arrayBuffer();
      if(!bytes.byteLength||bytes.byteLength>MAX_BYTES)continue;
      await storage?.put(key,bytes,{httpMetadata:{contentType:type}}).catch(()=>{});
      return new Response(bytes,{headers:{
        'Content-Type':type,
        'Cache-Control':'private,max-age=86400',
        'X-Atlas-Media-Cache':'miss',
      }});
    }catch{
      // A CDN failure must still allow the alternate host and browser fallback.
    }
  }

  // An accessible Steam asset can still fail when fetched from the Worker.
  return new Response(null,{status:302,headers:{Location:original.href,'Cache-Control':'no-store'}});
}
