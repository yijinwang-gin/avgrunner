import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import ts from 'typescript';
function ownerRequest(url,options={}){return new Request(url,{...options,headers:{...options.headers,'oai-authenticated-user-id':'test-owner'}});}
const files=new Map();let puts=0,originCalls=0;let version=0,forceConflict=false;
const enc=new TextEncoder();
const BUCKET={
 async get(key){const o=files.get(key);return o?{body:o.bytes,httpMetadata:o.httpMetadata,customMetadata:o.customMetadata,json:async()=>JSON.parse(new TextDecoder().decode(o.bytes))}:null;},
 async put(key,value,opts={}){if(opts.onlyIf&&(forceConflict||opts.onlyIf.etagMatches!==files.get(key)?.etag)){forceConflict=false;return null;}puts++;const bytes=typeof value==='string'?enc.encode(value):new Uint8Array(value);files.set(key,{bytes,...opts,etag:'v'+(++version)});return {etag:'v'+version};},
 async head(key){const o=files.get(key);return o?{customMetadata:o.customMetadata,etag:o.etag}:null;}
};
const seed={products:[{appid:1,name:'Test game',tags:[],images:{cover:'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1/header.jpg',screenshots:[]}}],analysis:{},clusters:{clusters:[]},tag_translations:{},metadata:{}};
const context=vm.createContext({Response,Request,URL,URLSearchParams,AbortSignal,structuredClone,TextEncoder,TextDecoder,Uint8Array,crypto:webcrypto,console,fetch:async()=>{originCalls++;return new Response(new Uint8Array([255,216,255,217]),{headers:{'content-type':'image/jpeg'}});}});
const cf=new vm.SyntheticModule(['env'],function(){this.setExport('env',{BUCKET,ATLAS_OWNER_USER_ID:'test-owner'});},{context});
const modules=new Map();
function getModule(file){
 file=path.resolve(file);
 if(!modules.has(file))modules.set(file,(async()=>{
  const source=await fs.readFile(file,'utf8');
  if(file.endsWith('.json'))return new vm.SyntheticModule(['default'],function(){this.setExport('default',file.endsWith('seed.json')?seed:JSON.parse(source));},{context,identifier:file});
  const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  return new vm.SourceTextModule(code,{context,identifier:file});
 })());
 return modules.get(file);
}
async function load(file){
 const mod=await getModule(file);
 await mod.link((specifier,referencing)=>specifier==='cloudflare:workers'?cf:getModule(path.resolve(path.dirname(referencing.identifier),specifier+(specifier.endsWith('.json')?'':'.ts'))));
 return mod;
}
const catalog=await load('app/api/catalog/route.ts');await catalog.evaluate();
const anonymous=await catalog.namespace.POST(new Request('https://site/api/catalog',{method:'POST',body:JSON.stringify(seed)}));assert.equal(anonymous.status,403);assert.equal(puts,0,'Anonymous write must be denied before storage');
let res=await catalog.namespace.GET();assert.equal((await res.json()).products.length,1);
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(seed)}));assert.equal(res.status,200);const first=await res.json();assert.equal(first.products,1);
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,_expected_revision:'stale'})}));assert.equal(res.status,409);
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[seed.products[0],seed.products[0]]})}));assert.equal(res.status,400);
// An API response count is not evidence of valid classifications.
const beforeReject=puts;
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,metadata:{hy_calls:29}})}));assert.equal(res.status,400);assert.match((await res.json()).error,/有效模型分类为0/);assert.equal(puts,beforeReject);
const extraProduct={appid:2,name:'Online-only product',tags:[],images:{screenshots:[]}};
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[...seed.products,extraProduct]})}));assert.equal(res.status,200);
const modelProduct={...seed.products[0],classification:{engine:'model',primary:'替代玩法',status:'模型标注',prompt_version:'taxonomy-2026-12-09-v7-open-mechanisms',mechanisms:[{name:'地图标注推理',operation:'在地图标注线索并推断路线',directions:['探索与解谜'],role:'信息推进',prominence:'核心'}]}};
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[modelProduct],metadata:{hy_calls:1}})}));assert.equal(res.status,200);let imported=await res.json();assert.equal(imported.preserved_products,1);assert.equal(imported.classification_updated,1);assert.equal(imported.products,2);
const invalidV10={...modelProduct,classification:{...modelProduct.classification,primary:'待判断',prompt_version:'taxonomy-2026-12-10-v10-three-class'}};
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[invalidV10],metadata:{hy_calls:1}})}));assert.equal(res.status,400);assert.match((await res.json()).error,/不属于基础、替代、复合三类/);
res=await catalog.namespace.GET();let live=await res.json();assert.equal(live.products[0].classification.engine,'model');assert.equal(live.analysis.primary_counts['替代玩法'],1);assert.ok(live.products.some(p=>p.appid===2));assert.ok(files.has('atlas/catalog-previous.json'));
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(seed)}));assert.equal(res.status,200);assert.equal((await res.json()).preserved_classifications,1);
res=await catalog.namespace.GET();assert.equal((await res.json()).products[0].classification.engine,'model','Old rule snapshot must not downgrade model classification');
const staleModel={...modelProduct,classification:{engine:'model',primary:'基础玩法',prompt_version:'taxonomy-2026-12-08-v6',mechanisms:[]}};
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[staleModel]})}));assert.equal(res.status,200);assert.equal((await res.json()).preserved_classifications,1);
res=await catalog.namespace.GET();const kept=(await res.json()).products[0];assert.deepEqual(kept.classification.mechanisms[0].directions,['探索与解谜']);assert.equal(kept.classification.mechanisms[0].name,'地图标注推理');
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[{...seed.products[0],short_description:'Changed old source'}]})}));assert.equal(res.status,200);assert.equal((await res.json()).source_conflicts,1);
forceConflict=true;res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(seed)}));assert.equal(res.status,409,'Conditional R2 write must reject concurrent update');
const media=await load('app/api/media/route.ts');await media.evaluate();
res=await media.namespace.GET(ownerRequest('https://site/api/media?id=1'));assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'image/jpeg');assert.equal(originCalls,1);
res=await media.namespace.GET(ownerRequest('https://site/api/media?id=1'));assert.equal(res.status,200);assert.equal(originCalls,1,'Cached media must not refetch');
const evil=structuredClone(seed);evil.products[0].images.cover='https://example.invalid/private';await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(evil)}));res=await media.namespace.GET(ownerRequest('https://site/api/media?id=1'));assert.equal(res.status,400);assert.equal(originCalls,1,'Unapproved media host must not be fetched');
const refresh=await load('app/api/automation/refresh/route.ts');await refresh.evaluate();context.fetch=async()=>Response.json({results_html:'<a data-ds-appid="22">New game</a>'});const before=puts;res=await refresh.namespace.POST(ownerRequest('https://site/api/automation/refresh',{method:'POST',body:JSON.stringify({dry_run:true,limit:1})}));assert.equal(res.status,200);const dry=await res.json();assert.equal(dry.writes,0);assert.equal(dry.model_calls,0);assert.equal(puts,before,'Source dry-run must not write');
let nextID=22,failReviews=false;const reviewRequests=[];
context.fetch=async url=>{
 const u=String(url);
 if(u.includes('/search/results/'))return Response.json({results_html:`<a data-ds-appid="${nextID}">New game</a>`});
 if(u.includes('/tagdata/'))return Response.json([{tagid:3799,name:'视觉小说'}]);
 if(u.includes('/api/appdetails'))return Response.json({[nextID]:{success:true,data:{type:'game',name:'Fixture '+nextID,short_description:'Read.',about_the_game:'Read and choose.',release_date:{date:'Jan 1, 2020',coming_soon:false},is_free:false,screenshots:[]}}});
 if(u.includes('/IUserReviewsService/GetAppReviews/v1/')){reviewRequests.push(u);return failReviews?new Response('',{status:503}):Response.json({response:{query_summary:{total_reviews:100,total_positive:88,total_negative:12}}});}
 if(u.includes('/app/'))return new Response(`InitAppTagModal(${nextID}, [{"tagid":3799,"name":"Visual Novel"}], []);`);
 throw new Error('Unexpected fixture request: '+u);
};
res=await refresh.namespace.POST(new Request('https://site/api/automation/refresh',{method:'POST',body:'{}'}));assert.equal(res.status,403);
res=await refresh.namespace.POST(ownerRequest('https://site/api/automation/refresh',{method:'POST',body:'{"limit":1}'}));assert.equal(res.status,200);const collected=await res.json();assert.equal(collected.added,1);assert.equal(collected.readback_verified,true);assert.equal(collected.model_calls,0);
live=await (await catalog.namespace.GET()).json();const newGame=live.products.find(p=>p.appid===22);assert.equal(newGame.review_summary.total_positive,88);assert.equal(newGame.review_summary.scope,'store_page_all_reviews');assert.equal(newGame.positive_pct,88);assert.equal(newGame.year,2020);assert.deepEqual(JSON.parse(new URL(reviewRequests[0]).searchParams.get('input_json')).languages,['all']);
nextID=23;failReviews=true;res=await refresh.namespace.POST(ownerRequest('https://site/api/automation/refresh',{method:'POST',body:'{"limit":1}'}));assert.equal(res.status,200);const partial=await res.json();assert.equal(partial.added,1);assert.equal(partial.failures[0].stage,'reviews');live=await (await catalog.namespace.GET()).json();assert.equal(live.products.find(p=>p.appid===23).review_status,'fetch_failed');assert.equal(live.products.find(p=>p.appid===23).review_summary,undefined);
nextID=24;failReviews=false;forceConflict=true;res=await refresh.namespace.POST(ownerRequest('https://site/api/automation/refresh',{method:'POST',body:'{"limit":1}'}));assert.equal(res.status,409);live=await (await catalog.namespace.GET()).json();assert.equal(live.products.some(p=>p.appid===24),false,'Failed conditional refresh must not mutate the cached catalogue');
console.log('PASS: owner-only writes, import preservation, source conflicts, media cache, dry-run, real positive summary ingestion, partial review failures, and conditional refresh without shared-cache mutation.');

if(process.env.ATLAS_TEST_EXPORT){
 const exported=JSON.parse(await fs.readFile(process.env.ATLAS_TEST_EXPORT,'utf8'));
 // Replace the fixture store with the same unclassified source records; no new app IDs.
 const before={...exported,metadata:{},products:exported.products.map(p=>({...p,classification:{engine:'rules',primary:'待判断',mechanisms:[]}}))};
 files.clear();await BUCKET.put('atlas/catalog-v1.json',JSON.stringify(before),{customMetadata:{}});
 res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(exported)}));assert.equal(res.status,200);
 const receipt=await res.json();assert.equal(receipt.added,0);assert.equal(receipt.classification_updated,1);
 live=await (await catalog.namespace.GET()).json();assert.equal(live.products[0].classification.primary,'复合玩法');assert.equal(live.products[0].images.screenshots.length,1);
 console.log('PASS: Python real-local-HTTP export -> owner import -> same-ID update -> catalogue readback; no new products.');
}
