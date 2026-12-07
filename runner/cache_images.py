"""Download public Steam cover + first screenshots; cache JPEG previews locally."""
import argparse,concurrent.futures,hashlib,io,json,pathlib,time,urllib.request
from PIL import Image
ROOT=pathlib.Path(__file__).resolve().parent
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--data',type=pathlib.Path,default=ROOT/'atlas_payload.json');ap.add_argument('--output',type=pathlib.Path,default=ROOT/'media-cache');ap.add_argument('--screenshots',type=int,default=3);ap.add_argument('--workers',type=int,default=8);a=ap.parse_args();a.output.mkdir(parents=True,exist_ok=True)
 D=json.loads(a.data.read_text(encoding='utf-8-sig'))['products'];tasks=[]
 for d in D:
  
  if not d['images'].get('cached_cover'):tasks.append((d['appid'],'cover',0,d['images']['cover']))
  for i,s in enumerate(d['images'].get('screenshots',[])[:a.screenshots]):
   if i>=d['images'].get('cached_screenshots',0):tasks.append((d['appid'],'full',i,s['full']))
 def fetch(t):
  appid,kind,index,url=t;p=a.output/(hashlib.sha256(url.encode()).hexdigest()[:20]+'.jpg');thumb=p.with_suffix('.thumb.jpg');meta=p.with_suffix('.meta.json')
  for attempt in range(2):
   try:
    if not p.exists():
     req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
     with urllib.request.urlopen(req,timeout=22) as r:raw=r.read()
     im=Image.open(io.BytesIO(raw)).convert('RGB');im.save(p,'JPEG',quality=88,optimize=True)
    if kind=='full' and not thumb.exists():
     im=Image.open(p);im.thumbnail((360,203));im.save(thumb,'JPEG',quality=78,optimize=True)
    result={'appid':appid,'kind':kind,'index':index,'file':str(p.resolve()),'content_type':'image/jpeg','source_url':url}
    if kind=='full':result['thumbnail_file']=str(thumb.resolve())
    meta.write_text(json.dumps(result), encoding='utf-8');return result
   except Exception as e:
    if attempt:return {'appid':appid,'kind':kind,'index':index,'error':type(e).__name__}
    time.sleep(.5)
 start=time.monotonic();results=[]
 with concurrent.futures.ThreadPoolExecutor(max_workers=a.workers) as ex:
  for f in concurrent.futures.as_completed([ex.submit(fetch,t) for t in tasks]):
   results.append(f.result())
   if len(results)%40==0:print('IMAGES',len(results),'/',len(tasks),'errors',sum('error'in r for r in results),'seconds',round(time.monotonic()-start),flush=True)
 (a.output/'manifest.json').write_text(json.dumps(results,ensure_ascii=False,indent=2), encoding='utf-8');print('IMAGE_DOWNLOAD_DONE',len(results),'errors',sum('error'in r for r in results),flush=True)
if __name__=='__main__':main()
