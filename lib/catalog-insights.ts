import {readCatalog} from './catalog';
import {catalogState,database,LIVE_ROWS} from './catalog-index';
import {
  PLAY_DIRECTIONS,UNGROUPED_DIRECTION,buildDirections,coverageOf,directionCoverage,selectCases,selectRepresentatives,
  type ReviewScope,
} from './insights';
import taxonomy from './facet-taxonomy.json';

const scopeAll='store_page_all_reviews',scopeEnglish='english_language';
const groups=[...PLAY_DIRECTIONS,{name:UNGROUPED_DIRECTION,description:'未归组机制、无方向产品与待补玩法，均保留可见',tags:[]}];
const issueKeys=['ungrouped','noDirection','unmappedCore','auxiliaryOnly','uncertain'] as const;
const byName=(a:string,b:string)=>a.localeCompare(b,'zh');
const compactCase=(item:ReturnType<typeof selectRepresentatives>['cases'][number])=>{
  const {appid,name,name_zh,name_zh_source_url,review_summary,positive_pct,is_free,year}=item.product;
  return {...item,product:{appid,name,name_zh,name_zh_source_url,review_summary,positive_pct,is_free,year}};
};

async function legacyInsights(direction:string,mechanism:string,scope:ReviewScope,includeCandidates:boolean):Promise<InsightSnapshot> {
  const {products}=await readCatalog();
  const directions=buildDirections(products,includeCandidates);
  const active=directions.find(group=>group.name===direction)||directions[0];
  const selected=active.rows.find(row=>row.name===mechanism);
  const picks=selected?selectCases(selected,scope,active.name):selectRepresentatives(active.products,scope,active.tags,active.name);
  const issues=directionCoverage(products);
  const rows=active.rows.map(({products,...row})=>({...row,count:products.length}));
  return {
    coverage:coverageOf(products),directions:directions.map(g=>({name:g.name,description:g.description,count:g.products.length})),
    rows,selected:rows.find(r=>r.name===mechanism)||null,
    picks:{...picks,cases:picks.cases.map(compactCase)},
    issues:{...Object.fromEntries(issueKeys.map(k=>[k,issues[k].length])),issueProducts:issues.issueProducts.slice(0,10).map(p=>compactCase({product:p,kind:'',reason:'',quote:'',explanation:'',basis:''}).product)} as InsightSnapshot['issues'],
  };
}

type Row={name:string;count:number;supported:number;candidates:number;themes:{name:string;count:number}[];settings:{name:string;count:number}[];years:{year:number;count:number}[]};
export type InsightSnapshot={
  coverage:ReturnType<typeof coverageOf>;
  directions:{name:string;description:string;count:number}[];
  rows:Row[];selected:Row|null;
  picks:ReturnType<typeof selectRepresentatives>;
  issues:Record<(typeof issueKeys)[number],number>&{issueProducts:any[]};
};

export async function catalogInsights(params:URLSearchParams):Promise<InsightSnapshot> {
  const includeCandidates=params.get('candidates')==='1';
  const direction=groups.find(group=>group.name===params.get('direction'))?.name||groups[0].name;
  const mechanism=params.get('mechanism')||'';
  const requested=params.get('scope');
  const scope:ReviewScope=requested==='auto'||requested===scopeEnglish?requested:scopeAll;
  const db=database(),state=await catalogState(db);
  if(!db||!state)return legacyInsights(direction,mechanism,scope,includeCandidates);
  const dirKey=includeCandidates?'insightDirectionsAll':'insightDirectionsSupported';
  const supportedClause=includeCandidates?'':"AND EXISTS (SELECT 1 FROM json_each(r.filters,'$.supportedMechanisms') WHERE value=json_extract(j.value,'$[1]'))";
  const [dirCounts,rowCounts,coverageRows,issueRows]=await db.batch<Record<string,unknown>>([
    db.prepare(`SELECT j.value AS name, COUNT(*) AS n FROM ${LIVE_ROWS},json_each(r.filters,'$.${dirKey}') AS j
      WHERE r.released=1 GROUP BY j.value`),
    db.prepare(`SELECT json_extract(j.value,'$[1]') AS name, COUNT(*) AS n,
      SUM(EXISTS(SELECT 1 FROM json_each(r.filters,'$.supportedMechanisms') WHERE value=json_extract(j.value,'$[1]'))) AS supported
      FROM ${LIVE_ROWS},json_each(r.filters,'$.directionLabels') AS j
      WHERE r.released=1 AND json_extract(j.value,'$[0]')=? ${supportedClause} GROUP BY name`).bind(direction),
    db.prepare(`SELECT COUNT(*) AS released, COALESCE(SUM(model),0) AS model, COALESCE(SUM(json_extract(filters,'$.supported')),0) AS supported,
      ${issueKeys.map(key=>`COALESCE(SUM(json_extract(filters,'$.issues.${key}')),0) AS ${key}`).join(',')}
      FROM ${LIVE_ROWS} WHERE r.released=1`),
    db.prepare(`SELECT r.card FROM ${LIVE_ROWS} WHERE r.released=1 AND
      (json_extract(r.filters,'$.issues.ungrouped') OR json_extract(r.filters,'$.issues.noDirection') OR json_extract(r.filters,'$.issues.uncertain'))
      ORDER BY r.all_positive DESC NULLS LAST,r.appid LIMIT 10`),
  ]);
  const rows:Row[]=rowCounts.results.map(row=>({name:String(row.name),count:Number(row.n),supported:Number(row.supported),candidates:Number(row.n)-Number(row.supported),themes:[],settings:[],years:[]}))
    .sort((a,b)=>b.count-a.count||byName(a.name,b.name));
  const active=rows.find(row=>row.name===mechanism)||null;
  if(active){
    const pair=JSON.stringify([direction,active.name]);
    const from=`FROM ${LIVE_ROWS},json_each(r.filters,'$.directionLabels') AS j`;
    const where=`WHERE r.released=1 AND j.value=? ${supportedClause}`;
    const [facets,years]=await db.batch<Record<string,unknown>>([
      db.prepare(`SELECT d.key AS kind, e.value AS name, COUNT(*) AS n ${from},
        json_each(r.filters) AS d,json_each(d.value) AS e ${where}
        AND d.key IN ('themeOptions','settingOptions') GROUP BY kind,name`).bind(pair),
      db.prepare(`SELECT r.year AS year, COUNT(*) AS n ${from} ${where} AND r.year IS NOT NULL GROUP BY r.year ORDER BY r.year`).bind(pair),
    ]);
    const facet=(kind:string)=>facets.results.filter(row=>row.kind===kind).map(row=>({name:String(row.name),count:Number(row.n)}))
      .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh-CN')).slice(0,taxonomy.maximum_per_dimension);
    active.themes=facet('themeOptions');active.settings=facet('settingOptions');
    active.years=years.results.map(row=>({year:Number(row.year),count:Number(row.n)}));
  }
  const match=active?JSON.stringify([direction,active.name]):direction;
  const key=active?'representativeLabels':'representativeDirections';
  const filter=`WHERE r.released=1 AND EXISTS(SELECT 1 FROM json_each(r.filters,'$.${key}') WHERE value=?)`;
  const counts=await db.prepare(`SELECT COALESCE(SUM(all_positive>0),0) AS all_count,COALESCE(SUM(en_positive>0),0) AS en_count
    FROM ${LIVE_ROWS} ${filter}`).bind(match).first<{all_count:number;en_count:number}>();
  const resolved=scope==='auto'?((counts?.all_count||0)>=(counts?.en_count||0)?scopeAll:scopeEnglish):scope;
  const score=resolved===scopeEnglish?'en_positive':'all_positive';
  const top=await db.prepare(`SELECT r.detail FROM ${LIVE_ROWS} ${filter} AND r.${score}>0 ORDER BY r.${score} DESC,r.appid LIMIT 5`)
    .bind(match).all<{detail:string}>();
  const picked=selectRepresentatives(top.results.map(row=>JSON.parse(row.detail)),resolved,active?[active.name]:rows.map(row=>row.name),direction);
  const cv=coverageRows.results[0];
  if((await catalogState(db))?.revision!==state.revision)throw new Error('REVISION_CONFLICT');
  return {
    coverage:{released:Number(cv.released),model:Number(cv.model),supported:Number(cv.supported),pending:Number(cv.released)-Number(cv.supported)},
    directions:groups.map(group=>({name:group.name,description:group.description,count:Number(dirCounts.results.find(row=>row.name===group.name)?.n||0)})),
    rows,selected:active,
    picks:{...picked,comparableCount:(resolved===scopeEnglish?counts?.en_count:counts?.all_count)||0,cases:picked.cases.map(compactCase)},
    issues:{...Object.fromEntries(issueKeys.map(key=>[key,Number(cv[key])])),issueProducts:issueRows.results.map(row=>JSON.parse(String(row.card)))} as InsightSnapshot['issues'],
  };
}
