"""Prepare grouped Hunyuan requests, validate evidence, cache and budget calls.
Default command is prepare: it writes requests and estimates, and NEVER calls an API.
Online execution requires `run` and an environment key; budgets are optional.
"""
import argparse,datetime,hashlib,json,os,pathlib,time,urllib.error,urllib.request,uuid
from response_tools import parse_response,response_info,usage_of
from rules import SYSTEM,REVIEW_SYSTEM,RULES,PROMPT_VERSION,request_record,cache_key,validate,input_sources
ROOT=pathlib.Path(__file__).resolve().parent
ALLOWED={r[0] for r in RULES}|{'其他机制','调查搜证','逻辑推理','社会博弈','职业操作','资源管理','养成','卡牌','动作反应','节奏操作','物品制作','自由对话','手机互动','妄想选择','语句组合','剧情选择','线性阅读'}
SYSTEM=SYSTEM+'\n可复用的机制参考名称：'+','.join(sorted(ALLOWED))+'。不匹配时允许新机制名，提供具体操作和方向建议；不要求原句。'

def dump(p,d):
    tmp=p.with_suffix(p.suffix+'.tmp');tmp.write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding='utf-8');tmp.replace(p)
def make_body(records,profile):
    options=profile.get('body_options',{})
    if not isinstance(options,dict):raise ValueError('body_options must be an object')
    if set(options)&{'model','messages','stream','max_tokens','max_completion_tokens'}:raise ValueError('body_options cannot override protected request fields; use max_output_tokens')
    cap=profile.get('max_output_tokens')
    if cap is not None:
        if isinstance(cap,bool) or not isinstance(cap,int) or not 512<=cap<=65536:raise ValueError('max_output_tokens must be null or an integer in 512..65536')
    body={**options,'model':profile['model'],'messages':[{'role':'system','content':SYSTEM},{'role':'user','content':json.dumps([request_record(d) for d in records],ensure_ascii=False)}],'stream':False}
    if cap is not None:body['max_tokens']=cap
    if profile.get('use_response_format',False):body['response_format']={'type':'json_object'}
    return body

def cost(input_tokens,output_tokens,profile):
    if profile.get('input_per_million') is None or profile.get('output_per_million') is None:return None
    return (input_tokens*profile['input_per_million']+output_tokens*profile['output_per_million'])/1_000_000
def estimate(body,profile):
    text=json.dumps(body['messages'],ensure_ascii=False)
    # Estimates are not actual tokenizer counts. UTF-8 byte length + framing is a
    # deliberately conservative reservation to avoid spending based on averages.
    upper=len(text.encode('utf-8'))+1024
    approx=len(text)/3
    output=body.get('max_tokens',profile.get('output_tokens_reservation',32768))
    if isinstance(output,bool) or not isinstance(output,int) or output<1:raise ValueError('Without max_output_tokens, configure a positive output_tokens_reservation for budget planning; it is not sent to the API')
    return {'input_tokens_heuristic':round(approx),'input_tokens_reserved':upper,'output_tokens_reserved':output,'reserved_cost_cny':cost(upper,output,profile),'illustrative_cost_cny':cost(approx,len(json.loads(body['messages'][1]['content']))*300,profile)}

def make_review_job(draft_job,valid,records,profile):
    selected=[d for d in records if d['appid'] in valid]
    body=make_body(selected,profile)
    body['messages'][0]['content']=SYSTEM+'\n'+REVIEW_SYSTEM
    inputs=[]
    for d in selected:
        draft={k:v for k,v in valid[d['appid']].items() if k!='input_context'}
        inputs.append({**request_record(d),'draft':draft})
    body['messages'][1]['content']=json.dumps(inputs,ensure_ascii=False)
    fingerprint=hashlib.sha256(json.dumps(body,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    return {**draft_job,'custom_id':fingerprint+'-review','workflow_stage':'review','draft_job':draft_job['custom_id'],'appids':[d['appid'] for d in selected],'body':body,'estimate':estimate(body,profile),'retry_attempt':0,'original_job':fingerprint+'-review'}

def model_results():
    p=ROOT/'model_results.json';return json.loads(p.read_text(encoding='utf-8-sig')) if p.exists() else {}

def select_records(tier,include_calibration=False,retry_failed=False,refresh_classification=False,review_appids=None):
    D=json.loads((ROOT/'products.json').read_text(encoding='utf-8-sig'));manual={d['appid'] for d in json.loads((ROOT/'calibration_50.json').read_text(encoding='utf-8-sig'))}
    if review_appids:
        selected=set(review_appids);known={d['appid'] for d in D}
        if any(type(a) is not int or a<=0 for a in selected) or selected-known:raise ValueError('Review AppIDs must exist in local products')
        return [d for d in D if d['appid'] in selected]
    previous=model_results()
    if tier=='review':return [d for d in D if str(d['appid']) in previous and previous[str(d['appid'])].get('needs_review')]
    selected=[]
    for d in D:
        if (not include_calibration and d['appid'] in manual) or not (d.get('about_the_game') or d.get('short_description') or d.get('supplemental',{}).get('text')):continue
        prev=previous.get(str(d['appid']))
        # A prompt edit must not silently re-bill valid classifications.
        if prev and prev.get('validation')=='passed' and prev.get('source_hash')==d.get('source_hash') and (not refresh_classification or prev.get('prompt_version')==PROMPT_VERSION or prev.get('validated_with_prompt')==PROMPT_VERSION):continue
        if prev and prev.get('validation')=='failed' and not retry_failed:continue
        selected.append(d)
    return selected

def prepare(tier,batch_size=3,include_calibration=False,limit=None,retry_failed=False,smoke_test=False,refresh_classification=False,review_appids=None):
    config=json.loads((ROOT/'model_profiles.json').read_text(encoding='utf-8-sig'));profile=config[tier]
    D=select_records(tier,include_calibration,retry_failed,refresh_classification,review_appids)
    if smoke_test:
        D=select_records(tier,include_calibration,True,refresh_classification,review_appids)[:1];batch_size=1
    elif limit is not None:D=D[:limit]
    jobs=[];previous=model_results()
    for i in range(0,len(D),batch_size):
        records=D[i:i+batch_size];body=make_body(records,profile)
        retrying_failed=retry_failed and any(previous.get(str(d['appid']),{}).get('validation')=='failed' for d in records)
        key=hashlib.sha256((cache_key(records,profile)+SYSTEM+(uuid.uuid4().hex if smoke_test or retrying_failed else '')).encode()).hexdigest()
        jobs.append({'custom_id':key,'workflow_stage':'final','classification_policy':'semantic','method':'POST','url':'/v1/chat/completions','body':body,'appids':[d['appid'] for d in records],'estimate':estimate(body,profile),'prompt_version':PROMPT_VERSION,'sources':{str(d['appid']):d.get('source_hash') for d in records},'input_sources':{str(d['appid']):input_sources(d) for d in records}})
    manifest=ROOT/f'jobs_{tier}.jsonl'
    # Finish a durable temporary file before archiving/replacing the old manifest.
    temporary=manifest.with_suffix('.jsonl.tmp')
    with temporary.open('w',encoding='utf-8') as f:
        for j in jobs:f.write(json.dumps(j,ensure_ascii=False)+'\n')
        f.flush();os.fsync(f.fileno())
    if manifest.exists():
        archive=ROOT/'job_history';archive.mkdir(exist_ok=True);manifest.replace(archive/(str(time.time_ns())+'_'+manifest.name))
    temporary.replace(manifest)
    priced=profile.get('input_per_million') is not None and profile.get('output_per_million') is not None
    report={'tier':tier,'model':profile['model'] or '内部模型名待配置','products':len(D),'requests':len(jobs),'expected_review_requests':0,'conditional_review_max':len(jobs),'workflow':'classify_self_check_then_review_conflicts','group_size':batch_size,'input_tokens_heuristic':sum(j['estimate']['input_tokens_heuristic'] for j in jobs),'input_tokens_reserved':sum(j['estimate']['input_tokens_reserved'] for j in jobs),'output_tokens_reserved':sum(j['estimate']['output_tokens_reserved'] for j in jobs),'illustrative_cost_cny':round(sum(j['estimate']['illustrative_cost_cny'] for j in jobs),4) if priced else None,'reserved_cost_cny':round(sum(j['estimate']['reserved_cost_cny'] for j in jobs),4) if priced else None,'pricing_date':config['pricing_checked_on'],'pricing_source':config['pricing_source'],'api_calls':0,'smoke_test':smoke_test,'request_output_limit':profile.get('max_output_tokens'),'timeout_seconds':int(profile.get('timeout_seconds',180)),'note':'输入为启发式预留；真实用量以usage为准。request_output_limit=null表示不发送输出上限，输出预留只供预算检查，不传给API，也不会中途截断回答；服务端仍有自身上限。内部计费未知时不估金额。分组调用并非平台Batch折扣。'}
    dump(ROOT/f'model_plan_{tier}.json',report);print(json.dumps(report,ensure_ascii=False,indent=2));return jobs,D,profile

def run(tier,budget,batch_size,include_calibration=False,max_total_tokens=None,limit=None,retry_failed=False,smoke_test=False,refresh_classification=False,continue_on_server_error=False,retry_unresolved_job=None,review_appids=None):
    jobs,D,profile=prepare(tier,batch_size,include_calibration,limit,retry_failed,smoke_test,refresh_classification,review_appids)
    if smoke_test and len(D)!=1:raise RuntimeError('No eligible product for smoke test; no API request sent.')
    if not profile.get('endpoint') or not profile.get('model'):raise RuntimeError('Internal HY endpoint/model not configured; no request sent.')
    key=os.environ.get(profile['key_env'])
    if not key:raise RuntimeError('API key not configured. Set the configured env var privately; no request sent.')
    if max_total_tokens is not None and max_total_tokens<=0:raise ValueError('Explicit token cap must be positive')
    if budget is not None and (budget<=0 or cost(1,1,profile) is None):raise ValueError('Money budget needs positive configured unit prices')
    # One writer at a time keeps the reservation ledger correct.
    lock=ROOT/'model_run.lock'
    try:fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY);os.close(fd)
    except FileExistsError:raise RuntimeError('Another run or unresolved prior run holds the lock')
    try:return _run_jobs(jobs,D,profile,tier,budget,key,max_total_tokens,smoke_test,continue_on_server_error,retry_unresolved_job)
    finally:lock.unlink(missing_ok=True)

def _run_jobs(jobs,D,profile,tier,budget,key,max_total_tokens=None,smoke_test=False,continue_on_server_error=False,retry_unresolved_job=None):
    cachedir=ROOT/'model_cache';cachedir.mkdir(exist_ok=True);ledger=ROOT/'usage.jsonl'
    records={d['appid']:d for d in D};outputs=model_results();start=time.monotonic()
    prior=[json.loads(s) for s in ledger.read_text(encoding='utf-8-sig').splitlines() if s.strip()] if ledger.exists() else []
    debited=sum(r.get('reserved_cost_cny') or 0 for r in prior if r.get('status')=='reserved')
    tokens_reserved=sum(r.get('reserved_tokens',0) for r in prior if r.get('status')=='reserved')
    latest={r['job']:r['status'] for r in prior}
    unresolved={job for job,status in latest.items() if status=='reserved' or (status=='server_error' and not continue_on_server_error)}
    if retry_unresolved_job:
        if smoke_test or retry_unresolved_job not in unresolved:
            raise ValueError('--retry-unresolved-job requires an outstanding job and cannot be used with --smoke-test')
        with ledger.open('a',encoding='utf-8') as f:
            f.write(json.dumps({'job':retry_unresolved_job,'status':'retry_authorized'})+'\n')
        unresolved.remove(retry_unresolved_job)
    prior_tokens_reserved=tokens_reserved
    actual={k:sum(r.get('usage',{}).get(k,0) for r in prior if r.get('status')=='received') for k in ['prompt_tokens','completion_tokens']}
    report={'mode':'online','planned':len(D),'completed_batches':0,'successful':0,'failed':0,'api_calls_this_run':0,'stopped':None,'diagnostics':[],'smoke_test':smoke_test,'prior_unresolved_requests':len(unresolved),'classified':0,'needs_review':0}
    consecutive_invalid_batches=0
    consecutive_server_errors=0
    report['deferred_batches']=[]
    report['response_retries']=[]
    report['max_total_tokens']=max_total_tokens
    report['draft_batches']=0;report['review_batches']=0;report['self_check_batches']=0
    jobs=list(jobs)
    for index,job in enumerate(jobs,1):
        cp=cachedir/(job['custom_id']+'.json');batch=[{**records[a]} for a in job['appids']]
        if job.get('workflow_stage') in ('draft','review','final'):
            for d in batch:
                d['_require_interaction_facts']=True;d['_require_quality_review']=job['workflow_stage'] in ('review','final')
                d['_decisive_classification']=job.get('classification_policy')=='semantic'
                d['_quality_review_mode']='self_check' if job['workflow_stage']=='final' else 'independent'
        if cp.exists():response=json.loads(cp.read_text(encoding='utf-8-sig'))
        else:
            if unresolved and not smoke_test:report['stopped']='UNRESOLVED_PRIOR_REQUEST_STOP: 旧请求计费状态未知；不要删除usage.jsonl。可用--smoke-test发起一次独立诊断，旧预留仍保留。';break
            reserve=job['estimate']['reserved_cost_cny'] or 0
            rt=job['estimate']['input_tokens_reserved']+job['estimate']['output_tokens_reserved']
            if budget is not None and debited+reserve>budget:report['stopped']='BUDGET_STOP';break
            if max_total_tokens and tokens_reserved-(prior_tokens_reserved if smoke_test else 0)+rt>max_total_tokens:report['stopped']='TOKEN_CAP_STOP';break
            entry={'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat(),'job':job['custom_id'],'tier':tier,'model':profile['model'],'status':'reserved','reserved_cost_cny':reserve if cost(1,1,profile) is not None else None,'reserved_tokens':rt}
            with ledger.open('a',encoding='utf-8') as f:f.write(json.dumps(entry)+'\n')
            debited+=reserve;tokens_reserved+=rt
            req=urllib.request.Request(profile['endpoint'],data=json.dumps(job['body']).encode('utf-8'),headers={'Content-Type':'application/json',profile.get('auth_header','Authorization'):profile.get('auth_prefix','Bearer ')+key},method='POST')
            report['api_calls_this_run']+=1
            print(f'正在请求批次 {index}/{len(jobs)}，本批 {len(batch)} 款',flush=True)
            try:
                with urllib.request.urlopen(req,timeout=int(profile.get('timeout_seconds',180))) as r:response=json.loads(r.read())
            except urllib.error.HTTPError as exc:
                if 500<=exc.code<600 and continue_on_server_error and not smoke_test:
                    with ledger.open('a',encoding='utf-8') as f:
                        f.write(json.dumps({'job':job['custom_id'],'status':'server_error','http_status':exc.code})+'\n')
                    report['deferred_batches'].append({'job':job['custom_id'],'appids':job['appids'],'http_status':exc.code})
                    consecutive_server_errors+=1
                    print(f'批次 {index}/{len(jobs)} 返回 HTTP {exc.code}，待下轮处理，保留本次预算预留',flush=True)
                    if consecutive_server_errors>=3:
                        report['stopped']='CONSECUTIVE_SERVER_ERROR_STOP: three consecutive HTTP 5xx responses';break
                    time.sleep(5*consecutive_server_errors)
                    continue
                # An explicit HTTP rejection is settled; transport timeouts remain unresolved.
                if exc.code in (400,401,403,404,405,413,415,422,429):
                    with ledger.open('a',encoding='utf-8') as f:f.write(json.dumps({'job':job['custom_id'],'status':'rejected','http_status':exc.code})+'\n')
                report['stopped']='HTTP_REJECTED_STOP: '+str(exc.code)+'; check endpoint/authentication/request compatibility';break
            except Exception as exc:
                report['stopped']='REQUEST_STOP: '+type(exc).__name__+'; request status unknown; reservation retained';break
            consecutive_server_errors=0
            dump(cp,response);usage=usage_of(response)
            entry={'job':job['custom_id'],'tier':tier,'status':'received','usage':usage,'estimated_charge_cny':cost(usage.get('prompt_tokens',0),usage.get('completion_tokens',0),profile),'includes_cache_discount':False}
            with ledger.open('a',encoding='utf-8') as f:f.write(json.dumps(entry)+'\n')
            for k in actual:actual[k]+=usage.get(k,0)
        info=response_info(response);valid={};errors={};warning=None;response_error=False
        try:valid,errors,warning=parse_response(response,batch,ALLOWED)
        except (ValueError,TypeError,KeyError) as exc:
            response_error=True;errors={d['appid']:str(exc) for d in batch}
        attempt=job.get('retry_attempt',0)
        if response_error and not smoke_test and attempt<2:
            retry={**job,'custom_id':job.get('original_job',job['custom_id'])+'-retry'+str(attempt+1),'original_job':job.get('original_job',job['custom_id']),'retry_attempt':attempt+1}
            # Each attempt gets its own immutable cache, manifest and usage entry.
            archive=ROOT/'job_history';archive.mkdir(exist_ok=True)
            path=archive/(str(time.time_ns())+'_response_retry.jsonl')
            path.write_text(json.dumps(retry,ensure_ascii=False)+'\n',encoding='utf-8')
            jobs.insert(index,retry)
            report['response_retries'].append({'job':job['custom_id'],'retry_job':retry['custom_id'],'appids':job['appids'],'error':next(iter(errors.values()))})
            dump(ROOT/'run_report.json',report)
            print('响应无法安全修复，自动重试本批；原缓存与用量保留。',flush=True)
            continue
        if job.get('workflow_stage')=='draft':
            report['draft_batches']+=1
            report['diagnostics'].append({'job':job['custom_id'],'workflow_stage':'draft','appids':job['appids'],'valid_drafts':len(valid),'failed':len(errors),'warning':warning,**info})
            if valid:
                review=make_review_job(job,valid,batch,profile)
                archive=ROOT/'job_history';archive.mkdir(exist_ok=True)
                (archive/(str(time.time_ns())+'_quality_review.jsonl')).write_text(json.dumps(review,ensure_ascii=False)+'\n',encoding='utf-8')
                jobs.insert(index,review)
                # Never publish drafts, including when a later review request fails.
                batch=[d for d in batch if d['appid'] not in valid]
                valid={}
            if not errors:
                if len(usage_of(response))<2 and (budget is not None or max_total_tokens is not None):report['stopped']='USAGE_MISSING_STOP';break
                print('交互事实草稿已缓存，接下来独立复核；尚未写入最终分类。',flush=True)
                dump(ROOT/'run_report.json',report)
                continue
        if job.get('workflow_stage')=='final':
            report['self_check_batches']+=1
            conflicts={aid:p for aid,p in valid.items() if any(x!='INTERACTION_FACTS_INSUFFICIENT' for x in p.get('quality_checks',{}).get('consistency_issues',[])) or p.get('quality_review',{}).get('issues')}
            if conflicts:
                review=make_review_job(job,conflicts,batch,profile)
                archive=ROOT/'job_history';archive.mkdir(exist_ok=True)
                (archive/(str(time.time_ns())+'_quality_review.jsonl')).write_text(json.dumps(review,ensure_ascii=False)+'\n',encoding='utf-8')
                jobs.insert(index,review)
                for aid in conflicts:
                    valid.pop(aid)
                    if str(aid) in outputs:
                        outputs[str(aid)]['needs_review']=True
                        outputs[str(aid)]['review_attempt']={'status':'pending','job':review['custom_id'],'stage':'review'}
                batch=[d for d in batch if d['appid'] not in conflicts]
                dump(ROOT/'model_results.json',outputs)
                report['diagnostics'].append({'job':job['custom_id'],'workflow_stage':'final','conditional_review_appids':list(conflicts),**info})
        if job.get('workflow_stage')=='review':report['review_batches']+=1
        for d in batch:
            aid=d['appid'];base={'engine':'model','model':profile['model'],'tier':tier,'source_hash':d.get('source_hash'),'prompt_version':job.get('prompt_version',PROMPT_VERSION),'validated_with_prompt':PROMPT_VERSION,'response_info':info,'job':job['custom_id'],'workflow_stage':job.get('workflow_stage','legacy'),'draft_job':job.get('draft_job')}
            if aid in valid:
                p=valid[aid];outputs[str(aid)]={**base,'output':p,'needs_review':bool(warning) or p['uncertain'] or p['primary']=='待判断','validation':'passed','warning':warning}
            elif outputs.get(str(aid),{}).get('validation')!='passed':outputs[str(aid)]={**base,'validation':'failed','needs_review':True,'error':errors.get(aid,'Unknown validation failure')}
            elif job.get('workflow_stage') in ('draft','review','final'):
                outputs[str(aid)]['needs_review']=True
                outputs[str(aid)]['review_attempt']={'status':'failed','job':job['custom_id'],'stage':job['workflow_stage'],'error':errors.get(aid,'Unknown review failure')}
        report['completed_batches']+=1;report['successful']+=len(valid);report['failed']+=len(errors)
        report['classified']+=sum(not outputs[str(aid)]['needs_review'] for aid in valid)
        report['needs_review']+=sum(outputs[str(aid)]['needs_review'] for aid in valid)
        report['diagnostics'].append({'job':job['custom_id'],'appids':job['appids'],**info,'warning':warning,'workflow_stage':job.get('workflow_stage','legacy'),'retry_attempt':attempt,'successful':len(valid),'failed':len(errors),'errors':{str(k):v for k,v in errors.items()}})
        dump(ROOT/'model_results.json',outputs)
        print(f"批次 {index}/{len(jobs)}：有效结果 {len(valid)} / 失败 {len(errors)}；大类已确定 {report['classified']} / 待复核 {report['needs_review']}；累计输入 {actual['prompt_tokens']} / 输出 {actual['completion_tokens']} tokens；耗时 {round(time.monotonic()-start)} 秒",flush=True)
        if errors and smoke_test:report['stopped']='SMOKE_VALIDATION_STOP: 单款试跑未通过';break
        consecutive_invalid_batches=consecutive_invalid_batches+1 if errors and not valid else 0
        if consecutive_invalid_batches>=3:report['stopped']='CONSECUTIVE_VALIDATION_STOP: 连续3组无有效结果，暂停检查';break
        if errors:print('本组单款校验失败已记录，继续下一组；有效结果已保存。',flush=True)
        if len(usage_of(response))<2:
            if budget is not None or max_total_tokens is not None:report['stopped']='USAGE_MISSING_STOP';break
            report.setdefault('usage_warnings',[]).append({'job':job['custom_id'],'warning':'usage missing; not treated as zero usage'})
    report.update({'actual_usage':actual,'reserved_tokens':tokens_reserved,'reserved_cny':debited,'elapsed_seconds':round(time.monotonic()-start)})
    report['unprocessed']=max(0,len(D)-report['successful']-report['failed'])
    report['status']='interrupted' if report['stopped'] else 'completed_with_failures' if report['failed'] or report['deferred_batches'] else 'completed'
    dump(ROOT/'run_report.json',report)
    if report['stopped']:print(report['stopped'],flush=True)
    print('MODEL_RESULTS',json.dumps({k:v for k,v in report.items() if k!='diagnostics'},ensure_ascii=False),flush=True)
    return report

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('command',choices=['prepare','run']);ap.add_argument('--tier',choices=['cheap','review'],default='cheap');ap.add_argument('--group-size',type=int,default=3);ap.add_argument('--budget-cny',type=float);ap.add_argument('--max-total-tokens',type=int);ap.add_argument('--limit',type=int);ap.add_argument('--include-calibration',action='store_true');ap.add_argument('--retry-failed',action='store_true');ap.add_argument('--smoke-test',action='store_true');ap.add_argument('--refresh-classification',action='store_true')
    ap.add_argument('--continue-on-server-error',action='store_true',help='Defer HTTP 5xx batches and retry them on a later run; preserve all reservations')
    ap.add_argument('--retry-unresolved-job',help='Authorize retry of one outstanding job; preserve its existing reservation')
    ap.add_argument('--review-appids',nargs='+',type=int,help='Explicitly reclassify only these existing AppIDs with facts and independent review')
    a=ap.parse_args()
    if not 1<=a.group_size<=10:raise SystemExit('Group size must be 1..10')
    if a.command=='prepare':prepare(a.tier,a.group_size,a.include_calibration,a.limit,a.retry_failed,a.smoke_test,a.refresh_classification,a.review_appids)
    else:
        result=run(a.tier,a.budget_cny,a.group_size,a.include_calibration,a.max_total_tokens,a.limit,a.retry_failed,a.smoke_test,a.refresh_classification,a.continue_on_server_error,a.retry_unresolved_job,a.review_appids)
        if result.get('stopped') or result.get('failed') or result.get('deferred_batches'):raise SystemExit(2)
