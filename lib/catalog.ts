import { env } from 'cloudflare:workers';
import seed from './seed.json';

export type Dataset = { products: any[]; analysis: any; clusters: any; tag_translations: Record<string,string>; metadata: any };
const BASE = seed as unknown as Dataset;
const KEY = 'atlas/catalog-v1.json';
let cached:Dataset|null=null;let cachedAt=0;
export function bucket(): R2Bucket | undefined { return (env as unknown as {BUCKET?:R2Bucket}).BUCKET; }
export async function readCatalog(force=false): Promise<Dataset> {
  if(!force&&cached&&Date.now()-cachedAt<30000)return cached;
  const b=bucket();
  if(b){const o=await b.get(KEY);if(o){cached=await o.json<Dataset>();cachedAt=Date.now();return cached;}}
  cached=BASE;cachedAt=Date.now();return BASE;
}
export async function writeCatalog(data:Dataset, expectedEtag?:string) {
  const b=bucket();if(!b)throw new Error('站点存储尚未就绪');
  if(!Array.isArray(data.products)||data.products.length>30000)throw new Error('产品数组格式错误');
  const ids=new Set<number>();
  for(const d of data.products){if(!Number.isInteger(d.appid)||ids.has(d.appid)||typeof d.name!=='string')throw new Error('产品ID缺失或重复');ids.add(d.appid);}
  // Accept research data only; API keys and execution profiles do not belong in the dataset.
  const clean:Dataset={products:data.products,analysis:data.analysis||{},clusters:data.clusters||{clusters:[]},tag_translations:data.tag_translations||{},metadata:{...data.metadata,updated_at:new Date().toISOString()}};
  const saved=await b.put(KEY,JSON.stringify(clean),{...(expectedEtag?{onlyIf:{etagMatches:expectedEtag}}:{}),httpMetadata:{contentType:'application/json'},customMetadata:{revision:clean.metadata.updated_at}});
  if(saved===null)throw new Error('REVISION_CONFLICT');
  cached=clean;cachedAt=Date.now();
  return clean;
}
export function json(data:unknown,status=200){return Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});}
