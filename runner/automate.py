"""One run: optional pull → token-bounded HY → analysis → media/Chinese → optional sync."""
import argparse,hashlib,json,os,pathlib,subprocess,sys,urllib.request
ROOT=pathlib.Path(__file__).resolve().parent
SITE='https://avg-product-atlas-gin.glowinghinny10.chatgpt.site'
def credential(env_name,account):
    if os.environ.get(env_name):return os.environ[env_name]
    try:
        import keyring
        return keyring.get_password('AVG-Product-Atlas',account)
    except Exception:return None
def call_site(token,data=None):
    req=urllib.request.Request(SITE+'/api/catalog',data=json.dumps(data,ensure_ascii=False).encode() if data is not None else None,headers={'OAI-Sites-Authorization':'Bearer '+token,'Content-Type':'application/json'},method='POST' if data is not None else 'GET')
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs):return None
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=60) as r:return json.load(r)
def run(script,*args,env=None):subprocess.run([sys.executable,str(ROOT/script),*args],cwd=ROOT,env=env,check=True)
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--limit',type=int,default=20);ap.add_argument('--max-total-tokens',type=int,default=2_000_000);ap.add_argument('--prepare-only',action='store_true');ap.add_argument('--no-sync',action='store_true');a=ap.parse_args()
    site_token=credential('SITES_ACCESS_TOKEN','site-token');base_revision=None
    if site_token:
        incoming=call_site(site_token);base_revision=incoming['metadata'].get('updated_at')
        (ROOT/'products.json').write_text(json.dumps(incoming['products'],ensure_ascii=False,indent=2), encoding='utf-8');print('已读取在线目录',len(incoming['products']))
    D=json.loads((ROOT/'products.json').read_text(encoding='utf-8-sig'))
    for d in D:
        canonical={k:d.get(k) for k in ['name','short_description','about_the_game']};canonical['tags']=[{'id':t['tagid'],'rank':t.get('rank'),'name':t.get('name_en',t['name'])}for t in d.get('tags',[])]
        d['source_hash']=hashlib.sha256(json.dumps(canonical,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    (ROOT/'products.json').write_text(json.dumps(D,ensure_ascii=False,indent=2), encoding='utf-8')
    if a.prepare_only:run('model_jobs.py','prepare')
    else:
        token=credential('HY_API_KEY','hy-token')
        if not token:raise SystemExit('未配置HY凭证。请先运行 setup_runner.py；或使用 --prepare-only 仅准备清单。')
        localenv=dict(os.environ);localenv['HY_API_KEY']=token
        run('model_jobs.py','run','--limit',str(a.limit),'--max-total-tokens',str(a.max_total_tokens),env=localenv)
    run('analyze.py');run('enrich_media_tags.py')
    output=json.loads((ROOT/'atlas_payload.json').read_text(encoding='utf-8-sig'))
    if site_token and not a.no_sync:
        output['_expected_revision']=base_revision;result=call_site(site_token,output);print('同步完成',result.get('products'))
        run('cache_images.py','--screenshots','3')
        from sync_media import upload_cache
        upload_cache(ROOT/'media-cache',site_token)
    else:print('结果已生成：atlas_payload.json。可在站点“数据与自动化”页导入。')
if __name__=='__main__':main()
