import {bucket,readCatalog,type Dataset} from './catalog';
import {BATCH_SIZE, LIVE_ROWS, RECORD_BYTES, REQUEST_BYTES, catalogState, headerOf, type CatalogHeader} from './catalog-index';
import {mergeImport,validateImport} from './import-catalog';
import {projectProduct} from './catalog-projection';

const encoder=new TextEncoder();
const EMPTY={products:[],analysis:{},clusters:{clusters:[]},tag_translations:{},metadata:{}};
const KEY='atlas/catalog-v1.json';
const MAX_PRODUCTS=30_000;
type ImportRow={id:string;base:string;published:string|null};
type Receipt={added:number;classification_updated:number;preserved_classifications:number;source_conflicts:number;model_valid_in_file:number;model_failed_in_file:number;received:number};
const keys=['added','classification_updated','preserved_classifications','source_conflicts','model_valid_in_file','model_failed_in_file','received'] as const;
export class CatalogWriteError extends Error {
  constructor(message:string,readonly status=400){super(message);}
}
const conflict=()=>new CatalogWriteError('在线资料已更新，请重新导入。',409);
const size=(text:string)=>encoder.encode(text).byteLength;
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id);

export async function limitedJson(request:Request) {
  if(Number(request.headers.get('content-length'))>REQUEST_BYTES)throw new CatalogWriteError('本批文件过大。',413);
  const reader=request.body?.getReader();
  if(!reader)throw new CatalogWriteError('缺少请求正文。');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let text='',bytes=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>REQUEST_BYTES){await reader.cancel();throw new CatalogWriteError('本批文件过大。',413);}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{reader.releaseLock();}
}

async function start(db:D1Database,id:string,base:string) {
  await db.prepare('INSERT OR IGNORE INTO atlas_import (id,base,created) VALUES (?,?,?)')
    .bind(id,base,new Date().toISOString()).run();
  const job=await readJob(db,id);
  if(job.base!==base)throw conflict();
  return job;
}
async function readJob(db:D1Database,id:string) {
  const job=await db.prepare('SELECT id,base,published FROM atlas_import WHERE id=?').bind(id).first<ImportRow>();
  if(!job)throw new CatalogWriteError('导入会话已失效。',404);
  return job;
}

async function append(db:D1Database,job:ImportRow,part:number,products:any[],legacy=false):Promise<Receipt> {
  if(!Number.isSafeInteger(part)||part<0||part>=MAX_PRODUCTS||!Array.isArray(products)||products.length>BATCH_SIZE)
    throw new CatalogWriteError('导入批次格式错误。');
  validateImport({...EMPTY,products});
  const raw=JSON.stringify(products);
  const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
  const existing=()=>db.prepare('SELECT signature,summary FROM atlas_receipt WHERE batch=? AND part=?').bind(job.id,part)
    .first<{signature:string;summary:string}>();
  const check=(receipt:{signature:string;summary:string})=>{
    if(receipt.signature!==signature)throw new CatalogWriteError('同一批次编号的内容不同。',409);
    return JSON.parse(receipt.summary) as Receipt;
  };
  const recorded=await existing();
  if(recorded)return check(recorded);
  if(job.published)throw conflict();
  const ids=JSON.stringify(products.map(p=>p.appid));
  if(products.some(p=>!Number.isSafeInteger(p.appid)||p.appid<=0||size(JSON.stringify(p))>RECORD_BYTES))
    throw new CatalogWriteError('产品 AppID 无效，或单款产品资料过大。');
  const rows=legacy?[]:(await db.prepare(`SELECT r.appid,r.detail FROM ${LIVE_ROWS} WHERE c.appid IN (SELECT value FROM json_each(?))`)
    .bind(ids).all<{appid:number;detail:string}>()).results;
  const {data,summary}=mergeImport({...EMPTY,products:rows.map(row=>JSON.parse(row.detail))},{...EMPTY,products});
  const receipt:Receipt={...summary,received:products.length};
  const previous=new Map(rows.map(row=>[row.appid,row.detail]));
  const ops=[
    db.prepare(`INSERT INTO atlas_receipt(batch,part,signature,summary)
      VALUES (?,?,(SELECT ? FROM atlas_import WHERE id=? AND published IS NULL),?)`)
      .bind(job.id,part,signature,job.id,JSON.stringify(receipt)),
    db.prepare('INSERT INTO atlas_seen(batch,appid) SELECT ?,value FROM json_each(?)').bind(job.id,ids),
  ];
  for(const p of legacy?products:data.products){
    const detail=JSON.stringify(p);
    if(detail===previous.get(p.appid))continue;
    const idx=projectProduct(p);
    const card=JSON.stringify(idx.card), filters=JSON.stringify(idx.filters);
    if(size(detail+card+filters+idx.search)>1_500_000)throw new CatalogWriteError(`AppID ${p.appid} 的资料或索引过大。`,413);
    ops.push(db.prepare(`INSERT INTO atlas_record(batch,appid,detail,card,name_sort,search,year,released,class,model,failed,cover,screenshots,all_positive,en_positive,exact_reviews,filters)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(job.id,p.appid,detail,card,idx.name.normalize('NFKD').toLocaleLowerCase(),idx.search,
      idx.year,idx.released,idx.primary,idx.model,idx.failed,idx.cover,idx.screenshots,idx.allPositive,idx.englishPositive,idx.exactReviews,filters));
  }
  try{await db.batch(ops);}
  catch(error){
    const retry=await existing();
    if(retry)return check(retry);
    if((await readJob(db,job.id)).published)throw conflict();
    if(String(error).includes('UNIQUE constraint failed: atlas_seen'))throw new CatalogWriteError('导入文件内有重复 AppID。');
    throw error;
  }
  return receipt;
}

async function finish(db:D1Database,job:ImportRow,count:number,parts:number,input:Partial<CatalogHeader>,legacy=false,maintenance=false) {
  if(!Number.isSafeInteger(count)||count<=0||count>MAX_PRODUCTS||!Number.isSafeInteger(parts)||parts<=0||parts>MAX_PRODUCTS)
    throw new CatalogWriteError('导入数量无效。');
  const state=await catalogState(db);
  if(state?.revision===job.id&&job.published)return {ok:true,products:state.header.metadata.products,...state.header.metadata.last_import,revision:job.id};
  if((legacy?null:job.base)!==(state?.revision??null)||job.published)throw conflict();
  const stats=await db.prepare(`SELECT COUNT(*) AS parts, MAX(part) AS last_part, ${keys.map(k=>`COALESCE(SUM(json_extract(summary,'$.${k}')),0) AS ${k}`).join(',')}
    FROM atlas_receipt WHERE batch=?`).bind(job.id).first<Receipt&{parts:number;last_part:number}>();
  if(!stats||stats.received!==count||stats.parts!==parts||stats.last_part!==parts-1)throw new CatalogWriteError('导入批次不齐，目录尚未切换。',409);
  const meta=input.metadata||{};
  if(!legacy&&!maintenance&&(meta.classification_export_ready===false||(Number(meta.hy_calls)>0&&!stats.model_valid_in_file)))
    throw new CatalogWriteError('文件有效模型分类为 0 款，请先检查 HY 离线恢复报告。');
  const now=legacy?meta.updated_at||new Date().toISOString():new Date().toISOString();
  const old=state?.header||headerOf(EMPTY);
  const total=Number(old.metadata.products||0)+stats.added;
  const summary={...Object.fromEntries(keys.filter(k=>k!=='received').map(key=>[key,stats[key]])),preserved_products:total-count};
  const header:CatalogHeader={
    analysis:input.analysis||old.analysis,
    clusters:input.clusters||old.clusters,
    tag_translations:{...old.tag_translations,...input.tag_translations},
    metadata:{...old.metadata,...meta,updated_at:now,products:total,clusters_stale:maintenance?(meta.clusters_stale??old.metadata.clusters_stale):!!(meta.clusters_stale||stats.source_conflicts||stats.preserved_classifications||total>count),last_import:maintenance?old.metadata.last_import:summary},
  };
  if(size(JSON.stringify(header))>750_000)throw new CatalogWriteError('目录元数据过大。',413);
  const [saved]=await db.batch([
    db.prepare(`INSERT INTO atlas_state(id,revision,header)
      SELECT 1,?,? WHERE (SELECT revision FROM atlas_state WHERE id=1) IS ?
      AND (SELECT COUNT(*) FROM atlas_seen WHERE batch=?)=?
      AND (SELECT COUNT(*) FROM atlas_receipt WHERE batch=?)=?
      ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,header=excluded.header`)
      .bind(job.id,JSON.stringify(header),legacy?null:job.base,job.id,count,job.id,parts),
    db.prepare(`INSERT INTO atlas_current(appid,batch) SELECT appid,batch FROM atlas_record
      WHERE batch=? AND EXISTS(SELECT 1 FROM atlas_state WHERE revision=?)
      ON CONFLICT(appid) DO UPDATE SET batch=excluded.batch`).bind(job.id,job.id),
    db.prepare('UPDATE atlas_import SET published=? WHERE id=? AND EXISTS(SELECT 1 FROM atlas_state WHERE revision=?)')
      .bind(now,job.id,job.id),
    db.prepare(`UPDATE atlas_state SET header=json_set(header,
      '$.metadata.model_valid_products',(SELECT COALESCE(SUM(model),0) FROM ${LIVE_ROWS}),
      '$.metadata.model_failed_products',(SELECT COALESCE(SUM(failed),0) FROM ${LIVE_ROWS}))
      WHERE revision=?`).bind(job.id),
  ]);
  if(!saved.meta.changes)throw conflict();
  return {ok:true,products:total,...summary,revision:job.id};
}

async function legacySource() {
  const head=await bucket()?.head(KEY);
  if(head&&head.size>24_000_000)throw new CatalogWriteError('旧目录超过在线迁移大小，需从本地备份分批导入。',413);
  return 'legacy:'+(head?.etag||'seed');
}

export async function bulkAction(db:D1Database,input:any) {
  if(!validId(input?.id))throw new CatalogWriteError('导入会话 ID 无效。');
  const {id,action}=input;
  const state=await catalogState(db);
  if(action==='begin'){
    if(!state)throw new CatalogWriteError('请先迁移原有目录。',409);
    await start(db,id,state.revision);
    return {ok:true};
  }
  if(action==='migrate'){
    if(state)return {ok:true,done:true};
    const base=await legacySource();
    const job=await start(db,id,base);
    const part=Number(input.part);
    if(!Number.isSafeInteger(part)||part<0)throw new CatalogWriteError('迁移批次无效。');
    const legacy=await readCatalog();
    if(await legacySource()!==base)throw conflict();
    const count=legacy.products.length, parts=Math.ceil(count/BATCH_SIZE);
    if(part>=parts)throw new CatalogWriteError('迁移批次无效。');
    await append(db,job,part,legacy.products.slice(part*BATCH_SIZE,(part+1)*BATCH_SIZE),true);
    if(part+1<parts)return {ok:true,done:false,migrated:(part+1)*BATCH_SIZE,total:count};
    if(await legacySource()!==base)throw conflict();
    return {...await finish(db,job,count,parts,headerOf(legacy),true),done:true};
  }
  const job=await readJob(db,id);
  if(action==='cancel'){
    if(job.published)return {ok:true};
    await db.batch([
      db.prepare('DELETE FROM atlas_record WHERE batch=? AND EXISTS(SELECT 1 FROM atlas_import WHERE id=? AND published IS NULL)').bind(id,id),
      db.prepare('DELETE FROM atlas_seen WHERE batch=? AND EXISTS(SELECT 1 FROM atlas_import WHERE id=? AND published IS NULL)').bind(id,id),
      db.prepare('DELETE FROM atlas_receipt WHERE batch=? AND EXISTS(SELECT 1 FROM atlas_import WHERE id=? AND published IS NULL)').bind(id,id),
      db.prepare('DELETE FROM atlas_import WHERE id=? AND published IS NULL').bind(id),
    ]);
    return {ok:true};
  }
  if(job.base.startsWith('legacy:'))throw new CatalogWriteError('迁移会话只能读取原有目录。');
  if(action==='append')return append(db,job,input.part,input.products);
  if(action==='finish')return finish(db,job,input.count,input.parts,input.header||{});
  throw new CatalogWriteError('导入操作无效。');
}

export async function applyProducts(db:D1Database,state:NonNullable<Awaited<ReturnType<typeof catalogState>>>,products:any[],header:Partial<CatalogHeader>) {
  if(!products.length)return;
  const job=await start(db,crypto.randomUUID(),state.revision);
  await append(db,job,0,products);
  await finish(db,job,products.length,1,header,false,true);
}
