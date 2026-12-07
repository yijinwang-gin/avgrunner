import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import ts from 'typescript';
const files=new Map();let puts=0,originCalls=0;
const enc=new TextEncoder();
const BUCKET={
 async get(key){const o=files.get(key);return o?{body:o.bytes,httpMetadata:o.httpMetadata,customMetadata:o.customMetadata,json:async()=>JSON.parse(new TextDecoder().decode(o.bytes))}:null;},
 async put(key,value,opts={}){puts++;const bytes=typeof value==='string'?enc.encode(value):new Uint8Array(value);files.set(key,{bytes,...opts});},
 async head(key){const o=files.get(key);return o?{customMetadata:o.customMetadata}:null;}
};
const seed={products:[{appid:1,name:'Test game',tags:[],images:{cover:'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1/header.jpg',screenshots:[]}}],analysis:{},clusters:{clusters:[]},tag_translations:{},metadata:{}};
const context=vm.createContext({Response,Request,URL,AbortSignal,TextEncoder,TextDecoder,Uint8Array,crypto:webcrypto,console,fetch:async()=>{originCalls++;return new Response(new Uint8Array([255,216,255,217]),{headers:{'content-type':'image/jpeg'}});}});
const cf=new vm.SyntheticModule(['env'],function(){this.setExport('env',{BUCKET});},{context});
const json=new vm.SyntheticModule(['default'],function(){this.setExport('default',seed);},{context});
const modules=new Map();
async function load(file){file=path.resolve(file);if(modules.has(file))return modules.get(file);const source=await fs.readFile(file,'utf8');const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;const mod=new vm.SourceTextModule(code,{context,identifier:file});modules.set(file,mod);await mod.link((specifier,referencing)=>specifier==='cloudflare:workers'?cf:specifier.endsWith('.json')?json:load(path.resolve(path.dirname(referencing.identifier),specifier+'.ts')));return mod;}
const catalog=await load('app/api/catalog/route.ts');await catalog.evaluate();
let res=await catalog.namespace.GET();assert.equal((await res.json()).products.length,1);
res=await catalog.namespace.POST(new Request('https://site/api/catalog',{method:'POST',body:JSON.stringify(seed)}));assert.equal(res.status,200);const first=await res.json();assert.equal(first.products,1);
res=await catalog.namespace.POST(new Request('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,_expected_revision:'stale'})}));assert.equal(res.status,409);
res=await catalog.namespace.POST(new Request('https://site/api/catalog',{method:'POST',body:JSON.stringify({...seed,products:[seed.products[0],seed.products[0]]})}));assert.equal(res.status,400);
const media=await load('app/api/media/route.ts');await media.evaluate();
res=await media.namespace.GET(new Request('https://site/api/media?id=1'));assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'image/jpeg');assert.equal(originCalls,1);
res=await media.namespace.GET(new Request('https://site/api/media?id=1'));assert.equal(res.status,200);assert.equal(originCalls,1,'Cached media must not refetch');
const evil=structuredClone(seed);evil.products[0].images.cover='https://example.invalid/private';await catalog.namespace.POST(new Request('https://site/api/catalog',{method:'POST',body:JSON.stringify(evil)}));res=await media.namespace.GET(new Request('https://site/api/media?id=1'));assert.equal(res.status,400);assert.equal(originCalls,1,'Unapproved media host must not be fetched');
const refresh=await load('app/api/automation/refresh/route.ts');await refresh.evaluate();context.fetch=async()=>Response.json({results_html:'<a data-ds-appid="22">New game</a>'});const before=puts;res=await refresh.namespace.POST(new Request('https://site/api/automation/refresh',{method:'POST',body:JSON.stringify({dry_run:true,limit:1})}));assert.equal(res.status,200);const dry=await res.json();assert.equal(dry.writes,0);assert.equal(dry.model_calls,0);assert.equal(puts,before,'Source dry-run must not write');
console.log('PASS: catalog write/readback, stale revision rejection, duplicate rejection, media cache, media host restriction, and source dry-run.');
