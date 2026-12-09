import {env} from 'cloudflare:workers';
import {readCatalog,type Dataset} from './catalog';
import {buildFacetGroups,type FacetGroup} from './facets';
import facetTaxonomy from './facet-taxonomy.json';
import {comparePositive,compareYear,coverageOf,isReleasedGame} from './insights';
import {normalizeFacet,projectProduct} from './catalog-projection';

export const PAGE_SIZE = 24;
export const BATCH_SIZE = 24;
export const REQUEST_BYTES = 4_000_000;
export const RECORD_BYTES = 750_000;
export const LIVE_ROWS = 'atlas_current AS c JOIN atlas_record AS r ON r.batch=c.batch AND r.appid=c.appid';
export type CatalogHeader = Omit<Dataset,'products'>;
export type CatalogState = {revision:string; header:CatalogHeader};
export const database = () => env.DB;
export const headerOf = ({analysis,clusters,tag_translations,metadata}:Dataset):CatalogHeader => ({analysis,clusters,tag_translations,metadata});

export async function catalogState(db=database()):Promise<CatalogState|null> {
  if(!db)return null;
  const state = await db.prepare('SELECT revision,header FROM atlas_state WHERE id=1').first<{revision:string;header:string}>();
  return state && {revision:state.revision,header:JSON.parse(state.header)};
}

export async function readProduct(appid:number, imageOnly=false) {
  if(!Number.isSafeInteger(appid)||appid<=0)return null;
  const db=database();
  if(db){
    const row=await db.prepare(`SELECT ${imageOnly?"json_extract(r.detail,'$.images')":"r.detail"} AS value, EXISTS(SELECT 1 FROM atlas_state) AS active
      FROM (SELECT 1) LEFT JOIN (${LIVE_ROWS}) ON c.appid=?`).bind(appid).first<{value:string|null;active:number}>();
    if(row?.active)return row.value ? (imageOnly ? {images:JSON.parse(row.value)} : JSON.parse(row.value)) : null;
  }
  return (await readCatalog()).products.find(p=>p.appid===appid)||null;
}

type Options={themeGroups:Pick<FacetGroup,'name'|'count'>[];settingGroups:Pick<FacetGroup,'name'|'count'>[];mechOptions:string[];years:number[];tagOptions:[string,string][]};
const byName=(a:string,b:string)=>a.localeCompare(b,'zh-CN');

function legacyOptions(products:any[]):Options {
  const groups=(dim:'themes'|'settings')=>buildFacetGroups(products,dim).map(({name,count})=>({name,count}));
  const projections=products.map(projectProduct);
  const tags=new Map<string,string>();
  for(const p of projections)for(const [en,zh] of p.filters.tags)tags.set(en,zh);
  return {
    themeGroups:groups('themes'),settingGroups:groups('settings'),
    mechOptions:[...new Set(projections.flatMap(p=>p.filters.labels))].sort(byName),
    years:[...new Set(projections.flatMap(p=>p.year?[p.year]:[]))].sort((a,b)=>b-a),
    tagOptions:[...tags].sort((a,b)=>byName(a[1],b[1])),
  };
}

export async function catalogOverview(publishedOnly:boolean) {
  const db=database(),state=await catalogState(db);
  if(!db||!state){
    const legacy=await readCatalog();
    return {products:legacy.products.length,metadata:legacy.metadata,clusters:legacy.clusters,tag_translations:legacy.tag_translations,coverage:coverageOf(legacy.products),indexed:false,bulkAvailable:!!db,
      ...legacyOptions(publishedOnly?legacy.products.filter(isReleasedGame):legacy.products)};
  }
  const included=publishedOnly?' WHERE r.released=1':'';
  const [counts,lists,years]=await db.batch<Record<string,unknown>>([
    db.prepare(`SELECT COUNT(*) AS products, COALESCE(SUM(released),0) AS released,
      COALESCE(SUM(released AND json_extract(filters,'$.supported')),0) AS supported,
      COALESCE(SUM(released AND model),0) AS model, COALESCE(SUM(cover),0) AS covers,
      COALESCE(SUM(screenshots),0) AS screenshots FROM ${LIVE_ROWS}`),
    db.prepare(`SELECT d.key AS kind, j.value AS value, COUNT(*) AS n FROM ${LIVE_ROWS},
      json_each(json_extract(r.filters,'$'), '$') d, json_each(d.value) j
      WHERE d.key IN ('themeOptions','settingOptions','labels','tags') ${publishedOnly?'AND r.released=1':''}
      GROUP BY d.key,j.value`),
    db.prepare(`SELECT DISTINCT r.year AS year FROM ${LIVE_ROWS}${included}${included?' AND':' WHERE'} r.year IS NOT NULL ORDER BY r.year DESC`),
  ]);
  const [total]=counts.results as {products:number;released:number;supported:number;model:number;covers:number;screenshots:number}[];
  const options=lists.results as {kind:string;value:string;n:number}[];
  const groups=(kind:string)=>options.filter(o=>o.kind===kind&&o.n>=facetTaxonomy.minimum_products).map(o=>({name:o.value,count:o.n}))
    .sort((a,b)=>b.count-a.count||byName(a.name,b.name)).slice(0,facetTaxonomy.maximum_per_dimension);
  const tagOptions=[...new Map(options.filter(o=>o.kind==='tags').map(o=>JSON.parse(o.value) as [string,string]))].sort((a,b)=>byName(a[1],b[1]));
  return {
    products:total.products,indexed:true,bulkAvailable:true,metadata:{...state.header.metadata,covers:total.covers,screenshots:total.screenshots},
    clusters:state.header.clusters,tag_translations:state.header.tag_translations,
    coverage:{released:total.released,supported:total.supported,pending:total.released-total.supported,model:total.model},
    themeGroups:groups('themeOptions'),settingGroups:groups('settingOptions'),
    mechOptions:options.filter(o=>o.kind==='labels').map(o=>o.value).sort(byName),
    years:(years.results as {year:number}[]).map(row=>row.year),tagOptions,
  };
}

export async function catalogPage(params:URLSearchParams) {
  const db=database(),state=await catalogState(db);
  const legacy=db&&state?null:await readCatalog();
  const revision=state?.revision||legacy?.metadata?.updated_at||'seed';
  const cursor=params.get('cursor');
  const start=cursor?Number(cursor.slice(cursor.lastIndexOf(':')+1)):0;
  if(!Number.isSafeInteger(start)||start<0||start>100_000)throw new Error('分页游标无效');
  if(cursor&&cursor.slice(0,cursor.lastIndexOf(':'))!==revision)throw new Error('REVISION_CONFLICT');
  const value=(name:string)=>params.get(name)||'';
  const [q,primary,theme,setting,mechanism,tag,year,direction,sort,evidence]=
    ['q','primary','theme','setting','mechanism','tag','year','direction','sort','evidence'].map(value);
  const released=value('publishedOnly')!=='0',scope=value('scope')||'store_page_all_reviews';
  const clusterId=value('cluster');
  const cluster=(state?.header.clusters||legacy?.clusters)?.clusters?.find((c:any)=>String(c.id)===clusterId);
  const tags:string[]=[...new Set<string>((cluster?.tags||[]).filter((v:any)=>typeof v==='string'&&v.trim()).map((v:string)=>v.trim().toLowerCase()))];
  const term=q.toLocaleLowerCase().slice(0,512);
  const conditions:string[]=[],bindings:(string|number)[]=[];
  const add=(sql:string,...values:(string|number)[])=>{conditions.push(sql);bindings.push(...values);};
  const member=(key:string)=>`EXISTS (SELECT 1 FROM json_each(r.filters,'$.${key}') WHERE value=?)`;
  if(released||clusterId) add('r.released=1');
  if(primary)add('r.class=?',primary);
  if(theme)add(member('themes'),normalizeFacet(theme));
  if(setting)add(member('settings'),normalizeFacet(setting));
  if(mechanism)add(member('labels'),mechanism);
  if(direction)add(member(mechanism?'directionLabels':'directions'),mechanism?JSON.stringify([direction,mechanism]):direction);
  if(tag)add("EXISTS (SELECT 1 FROM json_each(r.filters,'$.tags') WHERE json_extract(value,'$[0]')=?)",tag);
  if(year)add('r.year=?',Number(year)||-1);
  if(evidence==='failed')add('r.failed=1');
  if(evidence==='supported'||evidence==='unsupported'){
    const sql=mechanism?member('supportedMechanisms'):"json_extract(r.filters,'$.supported')=1";
    add(evidence==='supported'?sql:`NOT (${sql})`,...(mechanism?[mechanism]:[]));
  }
  if(clusterId){
    if(!cluster)add('0');
    else if(!tags.length)add('r.appid IN (SELECT value FROM json_each(?))',JSON.stringify(cluster.appids||[]));
    else add("(SELECT count(*) FROM json_each(r.filters,'$.normalizedTags') WHERE value IN (SELECT value FROM json_each(?)))>=2",JSON.stringify(tags));
  }
  if(term)add('instr(r.search,?)>0',term);
  const result=(products:any[],total:number)=>({products,total,nextCursor:start+products.length<total?`${revision}:${start+products.length}`:null});
  if(!db||legacy){
    const selected=(legacy?.products||[]).map(p=>({p,v:projectProduct(p)})).filter(({p,v})=>{
      const f=v.filters, supported=mechanism?f.supportedMechanisms.includes(mechanism):f.supported;
      const clusterMatches=!clusterId||cluster&&v.released&&(tags.length?f.normalizedTags.filter(t=>tags.includes(t)).length>=2:(cluster.appids||[]).includes(p.appid));
      return clusterMatches&&(!released||v.released)&&(!primary||v.primary===primary)&&(!theme||f.themes.includes(normalizeFacet(theme)))&&
        (!setting||f.settings.includes(normalizeFacet(setting)))&&(!mechanism||f.labels.includes(mechanism))&&
        (!direction||(mechanism?f.directionLabels.includes(JSON.stringify([direction,mechanism])):f.directions.includes(direction)))&&
        (!tag||f.tags.some(([en]:string[])=>en===tag))&&(!year||String(v.year)===year)&&
        (evidence==='supported'?supported:evidence==='unsupported'?!supported:evidence==='failed'?v.failed:true)&&(!term||v.search.includes(term));
    }).sort((a,b)=>sort==='positive'?comparePositive(a.p,b.p,scope):sort==='name'?a.v.name.localeCompare(b.v.name)||a.p.appid-b.p.appid:compareYear(a.p,b.p,sort!=='old'));
    return result(selected.slice(start,start+PAGE_SIZE).map(({v})=>v.card),selected.length);
  }
  const where=conditions.length?'WHERE '+conditions.join(' AND '):'';
  const positive=scope==='english_language'?'en_positive':'all_positive';
  const order=sort==='positive'?`r.${positive} DESC NULLS LAST`:sort==='name'?'r.name_sort ASC':sort==='old'?'r.year ASC NULLS LAST':'r.year DESC NULLS LAST';
  const [count,page,active]=await db.batch<Record<string,unknown>>([
    db.prepare(`SELECT COUNT(*) AS total FROM ${LIVE_ROWS} ${where}`).bind(...bindings),
    db.prepare(`SELECT r.card FROM ${LIVE_ROWS} ${where} ORDER BY ${order},r.appid ASC LIMIT ? OFFSET ?`).bind(...bindings,PAGE_SIZE,start),
    db.prepare('SELECT revision FROM atlas_state WHERE id=1'),
  ]);
  if(active.results[0]?.revision!==revision)throw new Error('REVISION_CONFLICT');
  return result(page.results.map(row=>JSON.parse(String(row.card))),Number(count.results[0]?.total||0));
}
