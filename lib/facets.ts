import taxonomy from './facet-taxonomy.json';

export type FacetDimension='themes'|'settings';
type FacetValue=string|{name?:string};
export type FacetProduct={appid:number;themes?:FacetValue[];settings?:FacetValue[]};
export type FacetGroup={name:string;count:number;appids:number[];aliases:string[]};
const normalize=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
export function rawFacetNames(p:FacetProduct,dimension?:FacetDimension):string[] {
 const values=dimension?p[dimension]||[]:[...(p.themes||[]),...(p.settings||[])];
 return [...new Set(values.map(v=>typeof v==='string'?v:v?.name||'').map(v=>v.trim()).filter(Boolean))];
}
export function semanticFacets(p:FacetProduct,dimension:FacetDimension):string[] {
 const names=rawFacetNames(p).map(normalize);
 return taxonomy[dimension].filter(group=>names.some(name=>group.terms.some(term=>name.includes(normalize(term))))).map(group=>group.name);
}
export function hasFacet(p:FacetProduct,name:string,dimension:FacetDimension):boolean {
 return semanticFacets(p,dimension).includes(name)||rawFacetNames(p,dimension).some(raw=>normalize(raw)===normalize(name));
}
export function buildFacetGroups(products:FacetProduct[],dimension:FacetDimension,minimumProducts=taxonomy.minimum_products):FacetGroup[] {
 return taxonomy[dimension].map(group=>{
  const members=new Map<number,FacetProduct>();const aliases=new Set<string>();
  for(const p of products){
   const matched=rawFacetNames(p).filter(name=>group.terms.some(term=>normalize(name).includes(normalize(term))));
   if(!matched.length)continue;
   members.set(p.appid,p);for(const name of matched)aliases.add(name);
  }
  return {name:group.name,count:members.size,appids:[...members.keys()],aliases:[...aliases].sort((a,b)=>a.localeCompare(b,'zh-CN'))};
 }).filter(group=>group.count>=minimumProducts).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh-CN')).slice(0,taxonomy.maximum_per_dimension);
}
export function representativeFacets(p:FacetProduct,dimension:FacetDimension,groups:(Pick<FacetGroup,'name'>&Partial<Pick<FacetGroup,'appids'>>)[]):string[] {
 const ids=new Set(groups.filter(group=>!group.appids||group.appids.includes(p.appid)).map(group=>group.name));
 return semanticFacets(p,dimension).filter(name=>ids.has(name)).sort((a,b)=>groups.findIndex(g=>g.name===a)-groups.findIndex(g=>g.name===b)).slice(0,3);
}
export function facetStatistics(products:FacetProduct[]) {
 const raw=new Set(products.flatMap(p=>rawFacetNames(p)));
 const themes=buildFacetGroups(products,'themes'),settings=buildFacetGroups(products,'settings');
 return {rawNames:raw.size,themes,settings,coveredProducts:products.filter(p=>[...themes,...settings].some(g=>g.appids.includes(p.appid))).length};
}
