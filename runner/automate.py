"""One run: optional pull → token-bounded HY → analysis → media/Chinese → optional sync."""
import argparse,hashlib,json,os,pathlib,subprocess,sys,time,urllib.request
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
    ap=argparse.ArgumentParser();ap.add_argument('--limit',type=int,default=20);ap.add_argument('--max-total-tokens',type=int,default=2_000_000);ap.add_argument('--prepare-only',action='store_true');ap.add_argument('--no-sync',action='store_true');ap.add_argument('--recover-only',action='store_true');ap.add_argument('--retry-failed',action='store_true');ap.add_argument('--group-size',type=int,default=3);a=ap.parse_args()
    site_token=None if a.recover_only else credential('SITES_ACCESS_TOKEN','site-token');base_revision=None
    if site_token:
        incoming=call_site(site_token);base_revision=incoming['metadata'].get('updated_at')
        (ROOT/'products.json').write_text(json.dumps(incoming['products'],ensure_ascii=False,indent=2), encoding='utf-8');print('已读取在线目录',len(incoming['products']))
    D=json.loads((ROOT/'products.json').read_text(encoding='utf-8-sig'))
    for d in D:
        canonical={k:d.get(k) for k in ['name','short_description','about_the_game']};canonical['tags']=[{'id':t['tagid'],'rank':t.get('rank'),'name':t.get('name_en',t['name'])}for t in d.get('tags',[])]
        d['source_hash']=hashlib.sha256(json.dumps(canonical,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    (ROOT/'products.json').write_text(json.dumps(D,ensure_ascii=False,indent=2), encoding='utf-8')
    model_failed=False
    if a.recover_only:
        from recover_cache import recover
        lock=ROOT/'model_run.lock'
        try:fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY);os.close(fd)
        except FileExistsError:raise SystemExit('已有任务持有model_run.lock；请确认原任务结束，不要并行恢复。')
        try:report=recover(ROOT)
        finally:lock.unlink(missing_ok=True)
        model_failed=not report.get('valid_results_total') or bool(report.get('failed_results_total'))
    elif a.prepare_only:run('model_jobs.py','prepare')
    else:
        token=credential('HY_API_KEY','hy-token')
        if not token:raise SystemExit('未配置HY凭证。请先运行 setup_runner.py；或使用 --recover-only 离线诊断已有缓存。')
        localenv=dict(os.environ);localenv['HY_API_KEY']=token
        args=[sys.executable,str(ROOT/'model_jobs.py'),'run','--limit',str(a.limit),'--max-total-tokens',str(a.max_total_tokens),'--group-size',str(a.group_size)]
        if a.retry_failed:args.append('--retry-failed')
        result=subprocess.run(args,cwd=ROOT,env=localenv)
        if result.returncode not in (0,2):raise SystemExit(result.returncode)
        model_failed=result.returncode==2
    previous=ROOT/'atlas_payload.json'
    if previous.exists():
        backups=ROOT/'backups';backups.mkdir(exist_ok=True)
        (backups/('atlas_payload-'+str(time.time_ns())+'.json')).write_bytes(previous.read_bytes())
    run('analyze.py');run('enrich_media_tags.py')
    output=json.loads((ROOT/'atlas_payload.json').read_text(encoding='utf-8-sig'))
    valid=output['metadata'].get('model_valid_products',0);failed=output['metadata'].get('model_failed_products',0)
    print(f'当前有效模型分类 {valid} 款；标注失败 {failed} 款。',flush=True)
    if output['metadata'].get('classification_export_ready') is False:
        print('没有有效模型分类；atlas_payload.json仅供诊断，网站会拒绝作为分类更新导入。请查看recovery_report.json或run_report.json。',flush=True)
        raise SystemExit(2)
    if model_failed or failed:
        print('任务未全部成功：已保留有效结果，不自动同步；可检查报告后手动导入部分结果。',flush=True)
        raise SystemExit(2)
    if site_token and not a.no_sync:
        output['_expected_revision']=base_revision;result=call_site(site_token,output);print('同步完成',result.get('products'))
        run('cache_images.py','--screenshots','3')
        from sync_media import upload_cache
        upload_cache(ROOT/'media-cache',site_token)
    else:print('结果已生成：atlas_payload.json。可在站点“数据与自动化”页导入。')
if __name__=='__main__':main()
