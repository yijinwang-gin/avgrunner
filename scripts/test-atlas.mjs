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
const context=vm.createContext({Response,Request,URL,AbortSignal,TextEncoder,TextDecoder,Uint8Array,crypto:webcrypto,console,fetch:async()=>{originCalls++;return new Response(new Uint8Array([255,216,255,217]),{headers:{'content-type':'image/jpeg'}});}});
const cf=new vm.SyntheticModule(['env'],function(){this.setExport('env',{BUCKET,ATLAS_OWNER_USER_ID:'test-owner'});},{context});
const json=new vm.SyntheticModule(['default'],function(){this.setExport('default',seed);},{context});
const modules=new Map();
async function load(file){file=path.resolve(file);if(modules.has(file))return modules.get(file);const source=await fs.readFile(file,'utf8');const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;const mod=new vm.SourceTextModule(code,{context,identifier:file});modules.set(file,mod);await mod.link((specifier,referencing)=>specifier==='cloudflare:workers'?cf:specifier.endsWith('.json')?json:load(path.resolve(path.dirname(referencing.identifier),specifier+'.ts')));return mod;}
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
const modelProduct={...seed.products[0],classification:{engine:'model',primary:'替代玩法',status:'模型标注',mechanisms:[]}};
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[modelProduct],metadata:{hy_calls:1}})}));assert.equal(res.status,200);let imported=await res.json();assert.equal(imported.preserved_products,1);assert.equal(imported.classification_updated,1);assert.equal(imported.products,2);
res=await catalog.namespace.GET();let live=await res.json();assert.equal(live.products[0].classification.engine,'model');assert.equal(live.analysis.primary_counts['替代玩法'],1);assert.ok(live.products.some(p=>p.appid===2));assert.ok(files.has('atlas/catalog-previous.json'));
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(seed)}));assert.equal(res.status,200);assert.equal((await res.json()).preserved_classifications,1);
res=await catalog.namespace.GET();assert.equal((await res.json()).products[0].classification.engine,'model','Old rule snapshot must not downgrade model classification');
res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[{...seed.products[0],short_description:'Changed old source'}]})}));assert.equal(res.status,200);assert.equal((await res.json()).source_conflicts,1);
forceConflict=true;res=await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(seed)}));assert.equal(res.status,409,'Conditional R2 write must reject concurrent update');
const media=await load('app/api/media/route.ts');await media.evaluate();
res=await media.namespace.GET(ownerRequest('https://site/api/media?id=1'));assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'image/jpeg');assert.equal(originCalls,1);
res=await media.namespace.GET(ownerRequest('https://site/api/media?id=1'));assert.equal(res.status,200);assert.equal(originCalls,1,'Cached media must not refetch');
const evil=structuredClone(seed);evil.products[0].images.cover='https://example.invalid/private';await catalog.namespace.POST(ownerRequest('https://site/api/catalog',{method:'POST',body:JSON.stringify(evil)}));res=await media.namespace.GET(ownerRequest('https://site/api/media?id=1'));assert.equal(res.status,400);assert.equal(originCalls,1,'Unapproved media host must not be fetched');
const refresh=await load('app/api/automation/refresh/route.ts');await refresh.evaluate();context.fetch=async()=>Response.json({results_html:'<a data-ds-appid="22">New game</a>'});const before=puts;res=await refresh.namespace.POST(ownerRequest('https://site/api/automation/refresh',{method:'POST',body:JSON.stringify({dry_run:true,limit:1})}));assert.equal(res.status,200);const dry=await res.json();assert.equal(dry.writes,0);assert.equal(dry.model_calls,0);assert.equal(puts,before,'Source dry-run must not write');
console.log('PASS: owner-only writes, zero-valid rejection, merge preservation, no classification downgrade, source conflict, catalog write/readback, stale revision rejection, duplicate rejection, media cache, media host restriction, and source dry-run.');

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
