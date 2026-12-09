const MAX_BATCH=24;
const MAX_BATCH_BYTES=3_500_000;
const MAX_RECORD_CHARS=750_000;
const MAX_HEADER_CHARS=750_000;
const encoder=new TextEncoder();

/** Read the products array one object at a time, retaining only the surrounding metadata. */
export async function scanCatalogFile(file:Blob,onProduct:(product:any)=>void|Promise<void>) {
  const reader=file.stream().pipeThrough(new TextDecoderStream('utf-8',{fatal:true})).getReader();
  let header='',record='',key='',quoted=false,escaped=false,readingKey=false;
  let depth=0,inProducts=false,found=false,rootArray=false,expectsKey=false,expectsArray=false;
  let itemDepth=0,afterItem=false,afterComma=false,count=0;
  const syntax=()=>new Error('请选择有效的 atlas_payload.json 产品库文件。');
  const whitespace=(ch:string)=>ch===' '||ch==='\n'||ch==='\r'||ch==='\t';
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      for(const ch of value){
        if(inProducts){
          if(itemDepth){
            record+=ch;
            if(record.length>MAX_RECORD_CHARS)throw new Error('单款产品资料过大。');
            if(quoted){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')quoted=false;continue;}
            if(ch==='"')quoted=true;
            else if(ch==='{'||ch==='[')itemDepth++;
            else if(ch==='}'||ch===']')itemDepth--;
            if(!itemDepth){
              await onProduct(JSON.parse(record));
              record='';afterItem=true;afterComma=false;count++;
            }
          }else if(!whitespace(ch)){
            if(ch===']'&&!afterComma){inProducts=false;header+=rootArray?']}':']';}
            else if(ch===','&&afterItem){afterItem=false;afterComma=true;}
            else if(ch==='{'&&!afterItem){itemDepth=1;record='{';}
            else throw syntax();
          }
          continue;
        }
        if(!found&&!depth&&ch==='['&&!header.trim()){
          rootArray=true;found=true;inProducts=true;header='{"products":[';
          continue;
        }
        header+=ch;
        if(header.length>MAX_HEADER_CHARS)throw new Error('产品库的目录元数据过大。');
        if(quoted){
          if(readingKey)key+=ch;
          if(escaped)escaped=false;
          else if(ch==='\\')escaped=true;
          else if(ch==='"'){
            quoted=false;
            if(readingKey){
              expectsArray=JSON.parse(key)==='products';
              readingKey=false;expectsKey=false;key='';
            }
          }
          continue;
        }
        if(expectsArray&&!whitespace(ch)&&ch!==':'){
          if(ch!=='['||found)throw syntax();
          expectsArray=false;inProducts=true;found=true;
          continue;
        }
        if(ch==='"'){quoted=true;readingKey=depth===1&&expectsKey;if(readingKey)key='"';}
        else if(ch==='{'||ch==='['){depth++;if(depth===1&&ch==='{')expectsKey=true;}
        else if(ch==='}'||ch===']')depth--;
        else if(ch===','&&depth===1)expectsKey=true;
      }
    }
    if(!found||inProducts||!count)throw syntax();
    const envelope=JSON.parse(header);
    if(!Array.isArray(envelope.products)||envelope.products.length)throw syntax();
    return {analysis:envelope.analysis,metadata:envelope.metadata,clusters:envelope.clusters,tag_translations:envelope.tag_translations};
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

type ImportResult={products:number;model_valid_in_file:number;model_failed_in_file:number;added:number;preserved_products:number;source_conflicts:number};

async function send<T=unknown>(input:unknown):Promise<T> {
  const body=JSON.stringify(input);
  for(let attempt=0;;attempt++){
    let response:Response;
    try{response=await fetch('/api/catalog/bulk',{method:'POST',headers:{'Content-Type':'application/json'},body});}
    catch(error){if(!attempt)continue;throw error;}
    if(response.status>=500&&!attempt)continue;
    const result=(await response.json()) as T&{error?:string};
    if(!response.ok)throw new Error(result.error||'导入失败。');
    return result;
  }
}

let initializing:Promise<void>|undefined;
export function prepareCatalogStorage(progress:(text:string)=>void) {
  if(initializing)return initializing;
  initializing=(async()=>{
    const id=crypto.randomUUID();
    try{
      for(let part=0;;part++){
        const result=await send<{done:boolean;migrated:number;total:number}>({action:'migrate',id,part});
        if(result.done)return;
        progress(`正在迁移现有目录… ${result.migrated} / ${result.total} 款`);
      }
    }catch(error){await send({action:'cancel',id}).catch(()=>{});throw error;}
  })().finally(()=>{initializing=undefined;});
  return initializing;
}

export async function uploadCatalog(file:File,progress:(text:string)=>void) {
  const id=crypto.randomUUID();
  await send({action:'begin',id});
  let products:any[]=[],bytes=0,count=0,parts=0;
  async function flush(){
    if(!products.length)return;
    await send({action:'append',id,part:parts,products});
    count+=products.length;parts++;
    progress(`正在导入… 已校验 ${count.toLocaleString()} 款`);
    products=[];bytes=0;
  }
  try{
    const header=await scanCatalogFile(file,async product=>{
      const length=encoder.encode(JSON.stringify(product)).byteLength;
      if(length>MAX_RECORD_CHARS)throw new Error(`AppID ${product.appid??'未知'} 的单款产品资料过大。`);
      if(products.length>=MAX_BATCH||bytes+length>MAX_BATCH_BYTES)await flush();
      if(count+products.length>=30_000)throw new Error('导入文件超过 30,000 款。');
      products.push(product);bytes+=length+1;
    });
    await flush();
    return await send<ImportResult>({action:'finish',id,count,parts,header});
  }catch(error){
    await send({action:'cancel',id}).catch(()=>{});
    throw error;
  }
}
