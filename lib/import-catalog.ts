import type {Dataset} from './catalog';
import {mergeReviews} from './steam-reviews';

export function validateImport(input:Dataset) {
 if(!Array.isArray(input?.products)||input.products.length===0||input.products.length>30000)throw new Error('产品数组为空或格式错误');
 const ids=new Set<number>();
 for(const p of input.products){
  if(!Number.isInteger(p.appid)||ids.has(p.appid)||typeof p.name!=='string')throw new Error('产品ID缺失或重复');ids.add(p.appid);
  const version=Number(String(p.classification?.prompt_version||'').match(/-v(\d+)/)?.[1]||0);
  if(p.classification?.engine==='model'&&version>=10&&!['基础玩法','替代玩法','复合玩法'].includes(p.classification?.primary))throw new Error(`AppID ${p.appid} 的 v10+ 模型分类不属于基础、替代、复合三类`);
 }
 const valid=input.products.filter(p=>p.classification?.engine==='model').length;
 const failed=input.products.filter(p=>p.classification_attempt?.status==='failed').length;
 if(input.metadata?.classification_export_ready===false||(Number(input.metadata?.hy_calls)>0&&valid===0))throw new Error(`文件记录了HY调用，但有效模型分类为0款（失败记录${failed}款）。这不是成功的分类更新，请先运行离线恢复并查看报告。`);
 return {valid,failed};
}

const sameSource=(a:any,b:any)=>['name','short_description','about_the_game'].every(k=>(a[k]||'')===(b[k]||''));
export function mergeImport(current:Dataset,incoming:Dataset) {
 const quality=validateImport(incoming), map=new Map(current.products.map(p=>[p.appid,p]));
 let added=0,classificationUpdated=0,preservedClassifications=0,sourceConflicts=0;
 for(const p of incoming.products){
  const old=map.get(p.appid);
  if(!old){map.set(p.appid,p);added++;if(p.classification?.engine==='model')classificationUpdated++;continue;}
  const compatible=sameSource(old,p);
  // A stale file may contribute classifications, but cannot replace a newer source.
  const oldTime=Date.parse(old.details_fetched_at_utc||old.collected_at_utc||'')||0;
  const newTime=Date.parse(p.details_fetched_at_utc||p.collected_at_utc||'')||0;
  const reviews=mergeReviews(old,p);
  if(!compatible&&oldTime>=newTime){sourceConflicts++;map.set(p.appid,{...old,...reviews});continue;}
  const merged={...old,...p,...reviews,images:{...old.images,...p.images}};
  const version=(c:typeof p.classification)=>Number(String(c?.prompt_version||'').match(/-v(\d+)/)?.[1]||0);
  const retainOpenClassification=compatible&&old.classification?.engine==='model'&&version(old.classification)>=7&&version(old.classification)>version(p.classification);
  if(p.classification?.engine==='model'&&!retainOpenClassification)classificationUpdated++;
  else if(compatible&&old.classification?.engine==='model'){
   merged.classification=old.classification;merged.themes=old.themes;merged.settings=old.settings;merged.source_hash=old.source_hash;preservedClassifications++;
  }
  map.set(p.appid,merged);
 }
 const products=[...map.values()],analysis=catalogAnalysis(incoming.analysis);
 for(const p of products)analysis.add(p);
 const incomingIds=new Set(incoming.products.map(p=>p.appid));
 const retained=current.products.filter(p=>!incomingIds.has(p.appid)).length;
 const data:Dataset={products,analysis:analysis.snapshot(),clusters:incoming.clusters||current.clusters,tag_translations:{...current.tag_translations,...incoming.tag_translations},metadata:{...current.metadata,...incoming.metadata,products:products.length,covers:products.filter(p=>p.images?.cover).length,screenshots:products.reduce((n,p)=>n+(p.images?.screenshots?.length||0),0),clusters_stale:retained>0||sourceConflicts>0||preservedClassifications>0||!!incoming.metadata?.clusters_stale}};
 const summary={added,classification_updated:classificationUpdated,preserved_products:retained,preserved_classifications:preservedClassifications,source_conflicts:sourceConflicts,model_valid_in_file:quality.valid,model_failed_in_file:quality.failed,model_valid_total:data.analysis.model_valid_products};
 data.metadata.last_import=summary;data.metadata.model_valid_products=data.analysis.model_valid_products;data.metadata.model_failed_products=data.analysis.model_failed_products;
 return {data,summary};
}

export function catalogAnalysis(previous:Record<string,unknown>={}) {
 const primary:Record<string,number>={},status:Record<string,number>={},mechanisms:Record<string,number>={};
 let n=0,upcoming=0,models=0,failed=0;
 return {
  add(p:any){
   n++;
   if(p.coming_soon)upcoming++;
   if(p.classification?.engine==='model')models++;
   if(p.classification_attempt?.status==='failed')failed++;
   const c=p.classification||{},name=c.primary||'待判断',label=c.status||'待标注';
   primary[name]=(primary[name]||0)+1;
   status[label]=(status[label]||0)+1;
   for(const key of new Set<string>((c.mechanisms||[]).map((m:any)=>m.name)))mechanisms[key]=(mechanisms[key]||0)+1;
  },
  snapshot(){
   return {...previous,n,released_count:n-upcoming,upcoming_count:upcoming,primary_counts:primary,status_counts:status,
    mechanism_candidate_counts:mechanisms,model_valid_products:models,model_failed_products:failed};
  },
 };
}
