"""Upload cached public game images to the private site's persistent media store."""
import argparse,base64,concurrent.futures,json,os,pathlib,sys,time,urllib.error,urllib.request
SITE='https://avg-product-atlas-gin.glowinghinny10.chatgpt.site'
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
def upload_cache(cache,token,watch=False):
 cache=pathlib.Path(cache);receipt=cache/'uploaded.json';done=set(json.loads(receipt.read_text(encoding='utf-8-sig'))) if receipt.exists() else set();pending=[];known=set();errors=0;opener=urllib.request.build_opener(NoRedirect());started=time.monotonic()
 def expand(row):
  if 'error'in row:return []
  out=[{'appid':row['appid'],'kind':row['kind'],'index':row['index'],'file':row['file']}]
  if row.get('thumbnail_file'):out.append({'appid':row['appid'],'kind':'thumb','index':row['index'],'file':row['thumbnail_file']})
  return out
 def key(row):return f"{row['appid']}:{row['kind']}:{row['index']}"
 def send(rows):
  assets=[{k:r[k] for k in ['appid','kind','index']}|{'content_type':'image/jpeg','base64':base64.b64encode(pathlib.Path(r['file']).read_bytes()).decode()}for r in rows]
  body=json.dumps({'assets':assets}).encode()
  for attempt in range(3):
   try:
    req=urllib.request.Request(SITE+'/api/media/import',data=body,headers={'OAI-Sites-Authorization':'Bearer '+token,'Content-Type':'application/json'},method='POST')
    with opener.open(req,timeout=60) as response:result=json.load(response)
    if result.get('ok') and result.get('saved')==len(rows):return [key(r) for r in rows]
   except urllib.error.HTTPError as e:
    if e.code in [401,403,400,413]:raise RuntimeError('Image import HTTP '+str(e.code))
   except (OSError,ValueError):pass
   time.sleep(attempt+1)
  raise RuntimeError('Image upload retries exhausted')
 with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
  inflight={};all_rows=None
  while True:
   complete=(cache/'manifest.json').exists()
   if complete and all_rows is None:all_rows=json.loads((cache/'manifest.json').read_text(encoding='utf-8-sig'))
   rows=all_rows or []
   if all_rows is None:
    for p in cache.glob('*.meta.json'):
     try:rows.append(json.loads(p.read_text(encoding='utf-8-sig')))
     except (OSError,ValueError):pass
   for row in rows:
    for asset in expand(row):
     k=key(asset)
     if k not in done and k not in known:pending.append(asset);known.add(k)
   pending.sort(key=lambda r:(r['kind']!='cover',r['index'],r['appid'],r['kind']=='thumb'))
   while pending and len(inflight)<4:
    batch=[];size=0
    while pending and len(batch)<16:
     n=pathlib.Path(pending[0]['file']).stat().st_size
     if batch and size+n>3_000_000:break
     batch.append(pending.pop(0));size+=n
    inflight[ex.submit(send,batch)]=batch
   finished=[f for f in inflight if f.done()]
   for f in finished:
    batch=inflight.pop(f)
    try:done.update(f.result());receipt.write_text(json.dumps(sorted(done)), encoding='utf-8')
    except Exception:
     errors+=len(batch);print('IMAGE_IMPORT_FAILED',len(batch),flush=True);raise
    if len(done)%80<8:print('IMAGE_UPLOAD',len(done),'seconds',round(time.monotonic()-started),flush=True)
   if complete and not pending and not inflight:break
   if not watch and not pending and not inflight:break
   time.sleep(.25 if inflight else 1)
 print('IMAGE_UPLOAD_DONE',len(done),'errors',errors,flush=True);return done
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--cache',type=pathlib.Path,default=pathlib.Path(__file__).resolve().parent/'media-cache');ap.add_argument('--watch',action='store_true');ap.add_argument('--private-input',action='store_true');a=ap.parse_args()
 if a.private_input:
  import termios
  x=termios.tcgetattr(sys.stdin.fileno());x[3]&=~termios.ECHO;termios.tcsetattr(sys.stdin.fileno(),termios.TCSANOW,x);print('Ready for private media-upload credential.',flush=True);token=json.loads(sys.stdin.readline())['token']
 else:
  from automate import credential
  token=credential('SITES_ACCESS_TOKEN','site-token')
 if not token:raise SystemExit('站点服务访问凭证尚未配置；HY token不能用作站点同步凭证。')
 upload_cache(a.cache,token,a.watch)
if __name__=='__main__':main()
