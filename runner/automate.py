"""Local run: HY → analysis → media/Chinese → manual owner import; optional budgets."""
import argparse,hashlib,json,os,pathlib,subprocess,sys,time
ROOT=pathlib.Path(__file__).resolve().parent
SITE='https://avg-product-atlas.glowinghinny10.chatgpt.site'
def credential(env_name,account):
    if os.environ.get(env_name):return os.environ[env_name]
    try:
        import keyring
        return keyring.get_password('AVG-Product-Atlas',account)
    except Exception:return None
def run(script,*args,env=None):subprocess.run([sys.executable,str(ROOT/script),*args],cwd=ROOT,env=env,check=True)
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--limit',type=int,default=20);ap.add_argument('--max-total-tokens',type=int,help='Optional cumulative reservation cap; omitted means unlimited');ap.add_argument('--prepare-only',action='store_true');ap.add_argument('--no-sync',action='store_true');ap.add_argument('--recover-only',action='store_true');ap.add_argument('--retry-failed',action='store_true');ap.add_argument('--group-size',type=int,default=3);ap.add_argument('--include-calibration',action='store_true');ap.add_argument('--refresh-classification',action='store_true');ap.add_argument('--smoke-test',action='store_true',help='Single-product classification and self-check; extra review only for conflicts, no automatic response retries')
    ap.add_argument('--continue-on-server-error',action='store_true',help='Defer HTTP 5xx batches and retry them on a later run; preserve all reservations')
    ap.add_argument('--retry-unresolved-job',help='Authorize retry of one outstanding job; preserve its existing reservation')
    ap.add_argument('--review-appids',nargs='+',type=int,help='Explicitly audit only the named existing products')
    a=ap.parse_args()
    if a.review_appids and (a.recover_only or any(aid<=0 for aid in a.review_appids)):ap.error('Review IDs must be positive and cannot be used in offline recovery')
    if (a.continue_on_server_error or a.retry_unresolved_job) and (a.recover_only or a.prepare_only or a.smoke_test):
        ap.error('Server error continuation requires a normal online run')
    if a.limit<1 or (a.max_total_tokens is not None and a.max_total_tokens<1):ap.error('limit and explicit token cap must be positive')
    if (ROOT/'model_run.lock').exists():raise SystemExit('已有任务正在运行；请等任务结束后再启动，不要并行更新运行文件。')
    D=json.loads((ROOT/'products.json').read_text(encoding='utf-8-sig'))
    supplemental_path=ROOT/'supplemental_sources.json'
    supplemental=json.loads(supplemental_path.read_text(encoding='utf-8-sig')) if supplemental_path.exists() else {}
    for d in D:
        if str(d['appid']) in supplemental:d['supplemental']=supplemental[str(d['appid'])]
        canonical={k:d.get(k) for k in ['name','short_description','about_the_game']};canonical['tags']=[{'id':t['tagid'],'rank':t.get('rank'),'name':t.get('name_en',t['name'])}for t in d.get('tags',[])]
        if d.get('supplemental'):canonical['supplemental']={k:d['supplemental'].get(k) for k in ['text','source_url']}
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
    elif a.prepare_only:
        options=['--limit',str(a.limit),'--group-size',str(a.group_size)]
        if a.include_calibration:options.append('--include-calibration')
        if a.refresh_classification:options.append('--refresh-classification')
        if a.review_appids:options.extend(['--review-appids',*map(str,a.review_appids)])
        if a.retry_failed:options.append('--retry-failed')
        run('model_jobs.py','prepare',*options);return
    else:
        token=credential('HY_API_KEY','hy-token')
        if not token:raise SystemExit('未配置HY凭证。请先运行 setup_runner.py；或使用 --recover-only 离线诊断已有缓存。')
        localenv=dict(os.environ);localenv['HY_API_KEY']=token
        args=[sys.executable,str(ROOT/'model_jobs.py'),'run','--limit',str(a.limit),'--group-size',str(a.group_size)]
        if a.max_total_tokens is not None:args.extend(['--max-total-tokens',str(a.max_total_tokens)])
        if a.retry_failed:args.append('--retry-failed')
        if a.include_calibration:args.append('--include-calibration')
        if a.refresh_classification:args.append('--refresh-classification')
        if a.review_appids:args.extend(['--review-appids',*map(str,a.review_appids)])
        if a.smoke_test:args.append('--smoke-test')
        if a.continue_on_server_error:args.append('--continue-on-server-error')
        if a.retry_unresolved_job:args.extend(['--retry-unresolved-job',a.retry_unresolved_job])
        result=subprocess.run(args,cwd=ROOT,env=localenv)
        if result.returncode not in (0,2):raise SystemExit(result.returncode)
        model_failed=result.returncode==2
    previous=ROOT/'atlas_payload.json'
    if previous.exists():
        backups=ROOT/'backups';backups.mkdir(exist_ok=True)
        (backups/('atlas_payload-'+str(time.time_ns())+'.json')).write_bytes(previous.read_bytes())
    run('analyze.py');run('enrich_media_tags.py')
    output=json.loads((ROOT/'atlas_payload.json').read_text(encoding='utf-8-sig'))
    output['metadata']['last_operation']='offline_recovery' if a.recover_only else 'model_run'
    (ROOT/'atlas_payload.json').write_text(json.dumps(output,ensure_ascii=False,indent=2),encoding='utf-8')
    valid=output['metadata'].get('model_valid_products',0);failed=output['metadata'].get('model_failed_products',0)
    print(f'全库有效模型结果 {valid} 款；历史/当前失败共 {failed} 款（不代表本批失败）。',flush=True)
    if output['metadata'].get('classification_export_ready') is False:
        print('没有有效模型分类；atlas_payload.json仅供诊断，网站会拒绝作为分类更新导入。请查看recovery_report.json或run_report.json。',flush=True)
        raise SystemExit(2)
    if model_failed:
        report_path=ROOT/'run_report.json'
        report=json.loads(report_path.read_text(encoding='utf-8-sig')) if not a.recover_only and report_path.exists() else {}
        if a.recover_only:print(f'离线恢复完成：有效{valid}款，仍有{failed}款无法恢复；本次没有调用模型。',flush=True)
        elif report.get('deferred_batches') and not report.get('stopped'):
            print(f"本轮已执行至末批，尚有{report['unprocessed']}款因接口5xx待续跑，另有{report['failed']}款校验失败。",flush=True)
        elif report.get('status')=='completed_with_failures':print(f"本轮已全部处理，但有{report.get('failed',0)}款校验失败；有效结果已保存，失败项另行复核。",flush=True)
        else:print(f"本轮中途停止，尚有{report.get('unprocessed','未知')}款未处理；有效结果已保存，详见报告。",flush=True)
        raise SystemExit(2)
    print('结果已生成：atlas_payload.json。登录站点所有者账号，在“数据与自动化”页导入后才会更新线上。')
if __name__=='__main__':main()
