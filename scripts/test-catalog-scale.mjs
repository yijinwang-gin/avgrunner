import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import ts from 'typescript';

const sql = new DatabaseSync(':memory:');
sql.exec(await fs.readFile('drizzle/0000_catalog.sql','utf8'));
const DB={
  prepare(query){
    const statement=sql.prepare(query);
    const invoke=(params=[])=>({
      bind:(...next)=>invoke(next),
      first:async()=>statement.get(...params)||null,
      all:async()=>({results:statement.all(...params),meta:{changes:0}}),
      run:async()=>({results:[],meta:{changes:Number(statement.run(...params).changes)}}),
      execute:()=>{
        if(/^\s*(SELECT|WITH)\b/i.test(query))return {results:statement.all(...params),meta:{changes:0}};
        return {results:[],meta:{changes:Number(statement.run(...params).changes)}};
      },
    });
    return invoke();
  },
  async batch(statements){
    sql.exec('BEGIN');
    try{const results=statements.map(statement=>statement.execute());sql.exec('COMMIT');return results;}
    catch(error){sql.exec('ROLLBACK');throw error;}
  },
};
const model={
  appid:99000001,name:'Former leader',year:2020,type:'game',short_description:'Investigate by placing waypoints.',
  themes:['悬疑'],settings:['近未来'],tags:[{name_en:'Visual Novel',name_zh:'视觉小说'},{name_en:'Mystery',name_zh:'悬疑'}],
  classification:{engine:'model',primary:'替代玩法',prompt_version:'taxonomy-v7-open',mechanisms:[{name:'地图标注推理',directions:['探索与解谜'],operation:'在地图标注线索并推断路线',prominence:'核心'}]},
  review_summary:{scope:'store_page_all_reviews',total_reviews:255,total_positive:250,total_negative:5,fetched_at_utc:'2026-12-01'},
  images:{
    cover:'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/99000001/header.jpg',
    screenshots:[{
      full:'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/99000001/screen.jpg',
      thumbnail:'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/99000001/thumb.jpg',
    }],
  },
};
const seed=JSON.parse(await fs.readFile('lib/seed.json','utf8'));
const legacy={
  ...seed,products:[...seed.products,model],
  metadata:{...seed.metadata,products:seed.products.length+1,updated_at:'2026-12-04T08:00:00.000Z'},
  clusters:{clusters:[{id:'steam-mystery',tags:['Visual Novel','Mystery'],appids:[]}]},
};
const encodedLegacy=JSON.stringify(legacy);
const cache=new Map();
let r2Reads=0,cdnReads=0,largestRequest=0;
const BUCKET={
  async head(key){return key==='atlas/catalog-v1.json'?{etag:'legacy',size:encodedLegacy.length}:null;},
  async get(key){
    if(key==='atlas/catalog-v1.json'){r2Reads++;return {json:async()=>structuredClone(legacy)};}
    return cache.get(key)||null;
  },
  async put(key,bytes,opts){cache.set(key,{body:bytes,httpMetadata:opts.httpMetadata});},
};
const context=vm.createContext({
  Response,Request,URL,URLSearchParams,AbortSignal,ReadableStream,TextEncoder,TextDecoder,TextDecoderStream,
  Uint8Array,structuredClone,crypto:webcrypto,console,
});
const env=new vm.SyntheticModule(['env'],function(){this.setExport('env',{DB,BUCKET,ATLAS_OWNER_USER_ID:'test-owner'});},{context});
const modules=new Map();
const linker=(specifier,referencing)=>{
  if(specifier==='cloudflare:workers')return env;
  const source=path.resolve(path.dirname(referencing.identifier),specifier+(specifier.endsWith('.json')?'':'.ts'));
  return getModule(source);
};
async function getModule(file){
  const absolute=path.resolve(file);
  if(!modules.has(absolute))modules.set(absolute,(async()=>{
    const source=await fs.readFile(absolute,'utf8');
    if(file.endsWith('.json'))return new vm.SyntheticModule(['default'],function(){this.setExport('default',JSON.parse(source));},{context,identifier:absolute});
    const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
    return new vm.SourceTextModule(code,{context,identifier:absolute});
  })());
  return modules.get(absolute);
}
async function load(file){const mod=await getModule(file);await mod.link(linker);await mod.evaluate();return mod.namespace;}
const catalog=await load('app/api/catalog/route.ts');
const bulk=await load('app/api/catalog/bulk/route.ts');
const upload=await load('lib/catalog-upload.ts');
const media=await load('app/api/media/route.ts');
const status=await load('app/api/status/route.ts');
const owner={'Content-Type':'application/json','oai-authenticated-user-id':'test-owner'};
const url='https://atlas.example';
const get=(query)=>catalog.GET(new Request(url+'/api/catalog?'+new URLSearchParams(query)));
async function read(query){const response=await get(query);assert.equal(response.status,200);return response.json();}
function post(params,headers=owner){
  return bulk.POST(new Request(url+'/api/catalog/bulk',{method:'POST',headers,body:JSON.stringify(params)}));
}
context.fetch=async(input,init)=>{
  if(String(input).startsWith('/api/catalog/bulk')){
    largestRequest=Math.max(largestRequest,Buffer.byteLength(init.body));
    return bulk.POST(new Request(url+input,{...init,headers:owner}));
  }
  cdnReads++;
  if(String(input).endsWith('/screen.jpg'))return new Response(null,{status:502});
  if(String(input).endsWith('/thumb.jpg')&&new URL(input).hostname==='shared.akamai.steamstatic.com')throw new TypeError('CDN unavailable');
  return new Response(new Uint8Array([255,216,255,217]),{headers:{'content-type':'image/jpeg'}});
};

const rawIds=[];
await upload.scanCatalogFile(new Blob(['[{"appid":1,"name":"转义 \\" 引号"},{"appid":2,"items":[{"value":"]"}]}]']),p=>rawIds.push(p.appid));
assert.deepEqual(rawIds,[1,2]);
assert.equal((await post({action:'begin',id:webcrypto.randomUUID()},{})).status,403);
assert.equal((await read({mode:'overview'})).products,legacy.products.length);
const prior=await read({mode:'insights',direction:'探索与解谜',mechanism:'地图标注推理'});
await upload.prepareCatalogStorage(()=>{});
const afterMigration=await read({mode:'overview'});
assert.equal(afterMigration.products,legacy.products.length);
assert.equal(afterMigration.indexed,true);
const insight=await read({mode:'insights',direction:'探索与解谜',mechanism:'地图标注推理'});
assert.deepEqual(insight.coverage,prior.coverage);
assert.deepEqual(insight.directions,prior.directions);
assert.equal(insight.selected.count,prior.selected.count);
assert.equal(insight.picks.cases[0].product.appid,model.appid);
assert.deepEqual(Array.from(insight.picks.cases[0].tags),['地图标注推理']);
assert.equal((await read({mode:'detail',appid:model.appid})).classification.prompt_version,model.classification.prompt_version);
for(let idx=0;idx<2;idx++){
  const response=await media.GET(new Request(url+'/api/media?id='+model.appid));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('X-Atlas-Media-Cache'),idx?'hit':'miss');
}
assert.equal(cdnReads,1);
const fallback=await media.GET(new Request(url+'/api/media?id='+model.appid+'&kind=full'));
assert.equal(fallback.status,302);
assert.equal(fallback.headers.get('Location'),model.images.screenshots[0].full);
assert.equal(fallback.headers.get('Cache-Control'),'no-store');
assert.equal(cdnReads,3);
const alternate=await media.GET(new Request(url+'/api/media?id='+model.appid+'&kind=thumb'));
assert.equal(alternate.status,200);
assert.equal(alternate.headers.get('X-Atlas-Media-Cache'),'miss');
assert.equal(cdnReads,5);

const incomplete=webcrypto.randomUUID();
assert.equal((await post({action:'begin',id:incomplete})).status,200);
const staged={appid:99000002,name:'Never visible',year:2026};
const part={action:'append',id:incomplete,part:0,products:[staged]};
assert.equal((await post(part)).status,200);
assert.equal((await post(part)).status,200,'lost acknowledgement can be retried');
assert.equal((await post({...part,part:1})).status,400,'duplicate AppID across batches');
assert.equal((await post({action:'finish',id:incomplete,count:2,parts:2})).status,409);
assert.equal((await get({mode:'detail',appid:staged.appid})).status,404);
await post({action:'cancel',id:incomplete});

const before=await read({mode:'page',sort:'recent'});
const stale=webcrypto.randomUUID();
assert.equal((await post({action:'begin',id:stale})).status,200);
assert.equal((await post({action:'append',id:stale,part:0,products:[staged]})).status,200);
const bulkRows=Array.from({length:13000},(_,i)=>({
  appid:99100000+i,name:'Scale fixture '+String(i).padStart(5,'0'),year:i===0?2026:2000,
  type:'game',short_description:i===0?'unique newest product':'fixture',
  about_the_game:'正文包含转义符号及跨块 UTF-8。'.repeat(47)+'"+"\\n"+"X'.repeat(700),
  tags:model.tags,images:{screenshots:[]},
  classification:{engine:'new-unclassified',primary:'待判断',mechanisms:[]},
  ...(i===0?{review_summary:{scope:'store_page_all_reviews',total_reviews:10000000,total_positive:9999999,total_negative:1}}:{}),
}));
const staleModel={...model,classification:{engine:'rules',primary:'基础玩法',mechanisms:[]},review_summary:null};
const file=new File([JSON.stringify({metadata:{source:'fixture'},products:[...bulkRows,staleModel]})],'fixture.json');
assert.ok(file.size>24_000_000);
const readsBefore=r2Reads;
const receipt=await upload.uploadCatalog(file,()=>{});
assert.equal(receipt.added,13000);assert.equal(receipt.preserved_classifications,1);
assert.equal(receipt.products,legacy.products.length+13000);
assert.ok(largestRequest<4_000_000);
assert.equal((await post({action:'finish',id:stale,count:1,parts:1})).status,409);
assert.equal((await get({mode:'page',cursor:before.nextCursor})).status,409);
const ranking=await read({mode:'page',sort:'positive'});
assert.equal(ranking.products.length,24);
assert.equal(ranking.products[0].appid,bulkRows[0].appid);
assert.ok(ranking.products.some(product=>product.appid<99000000),'new and old rows share one ranking');
assert.ok(!('about_the_game' in ranking.products[0]));
const second=await read({mode:'page',sort:'positive',cursor:ranking.nextCursor});
assert.equal(second.products.length,24);
assert.ok(second.products.every(p=>!ranking.products.some(q=>q.appid===p.appid)));
const exact=await read({mode:'page',q:'unique newest product',year:'2026',tag:'Mystery'});
assert.equal(exact.total,1);
assert.equal((await read({mode:'page',cluster:'steam-mystery'})).total>=13001,true);
const old=await read({mode:'detail',appid:model.appid});
assert.equal(old.classification.engine,'model');assert.equal(old.review_summary.total_positive,250);
assert.equal((await read({mode:'detail',appid:bulkRows[0].appid})).about_the_game,bulkRows[0].about_the_game);
assert.equal((await (await status.GET()).json()).products,receipt.products);
assert.equal(r2Reads,readsBefore,'indexed readers and writers never reopen the legacy catalog');
const downloaded=await (await get({mode:'export'})).json();
assert.equal(downloaded.products.length,receipt.products);
assert.equal(downloaded.analysis.n,receipt.products);
assert.equal(downloaded.analysis.model_valid_products,1);
console.log('PASS: '+legacy.products.length+' existing + 13,000 new; '+(file.size/1e6).toFixed(1)+' MB streamed; largest request '+(largestRequest/1024).toFixed(0)+' KB.');
console.log('PASS: owner writes, atomic import, retry, duplicate rejection, stale revision, global ordering, cursors, search, detail, image cache, insights and export.');
