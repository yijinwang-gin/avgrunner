"""Prepare grouped Hunyuan requests, validate evidence, cache and budget calls.
Default command is prepare: it writes requests and estimates, and NEVER calls an API.
Online execution requires `run`, an environment key, and an explicit CNY budget.
"""
import argparse,datetime,hashlib,json,os,pathlib,urllib.error,urllib.request
from rules import SYSTEM,RULES,PROMPT_VERSION,request_record,cache_key,validate
ROOT=pathlib.Path(__file__).resolve().parent
ALLOWED={r[0] for r in RULES}|{'其他机制'}
SYSTEM=SYSTEM+'\n机制名称必须从以下词表选取：'+','.join(sorted(ALLOWED))+'。未知操作用其他机制并提供原句。'

def dump(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2), encoding='utf-8')
def make_body(records,profile):
    return {'model':profile['model'],'messages':[{'role':'system','content':SYSTEM},{'role':'user','content':json.dumps([request_record(d) for d in records],ensure_ascii=False)}],'response_format':{'type':'json_object'},'max_tokens':len(records)*650+256,'stream':False,**profile.get('body_options',{})}

def cost(input_tokens,output_tokens,profile):
    if profile.get('input_per_million') is None or profile.get('output_per_million') is None:return None
    return (input_tokens*profile['input_per_million']+output_tokens*profile['output_per_million'])/1_000_000
def estimate(body,profile):
    text=json.dumps(body['messages'],ensure_ascii=False)
    # Estimates are not actual tokenizer counts. UTF-8 byte length + framing is a
    # deliberately conservative reservation to avoid spending based on averages.
    upper=len(text.encode('utf-8'))+1024
    approx=len(text)/3
    return {'input_tokens_heuristic':round(approx),'input_tokens_reserved':upper,'output_tokens_reserved':body['max_tokens'],'reserved_cost_cny':cost(upper,body['max_tokens'],profile),'illustrative_cost_cny':cost(approx,len(json.loads(body['messages'][1]['content']))*300,profile)}

def model_results():
    p=ROOT/'model_results.json';return json.loads(p.read_text(encoding='utf-8-sig')) if p.exists() else {}

def select_records(tier,include_calibration=False):
    D=json.loads((ROOT/'products.json').read_text(encoding='utf-8-sig'));manual={d['appid'] for d in json.loads((ROOT/'calibration_50.json').read_text(encoding='utf-8-sig'))}
    previous=model_results()
    if tier=='review':return [d for d in D if str(d['appid']) in previous and previous[str(d['appid'])].get('needs_review')]
    return [d for d in D if (include_calibration or d['appid'] not in manual) and d.get('about_the_game') and d.get('tags') and (not previous.get(str(d['appid'])) or previous[str(d['appid'])].get('source_hash')!=d.get('source_hash') or previous[str(d['appid'])].get('prompt_version')!=PROMPT_VERSION)]

def prepare(tier,batch_size=10,include_calibration=False,limit=None):
    config=json.loads((ROOT/'model_profiles.json').read_text(encoding='utf-8-sig'));profile=config[tier]
    D=select_records(tier,include_calibration)
    if limit is not None:D=D[:limit]
    jobs=[]
    for i in range(0,len(D),batch_size):
        records=D[i:i+batch_size];body=make_body(records,profile)
        key=hashlib.sha256((cache_key(records,profile)+SYSTEM).encode()).hexdigest()
        jobs.append({'custom_id':key,'method':'POST','url':'/v1/chat/completions','body':body,'appids':[d['appid'] for d in records],'estimate':estimate(body,profile)})
    with (ROOT/f'jobs_{tier}.jsonl').open('w', encoding='utf-8') as f:
        for j in jobs:f.write(json.dumps(j,ensure_ascii=False)+'\n')
    priced=profile.get('input_per_million') is not None and profile.get('output_per_million') is not None
    report={'tier':tier,'model':profile['model'] or '内部模型名待配置','products':len(D),'requests':len(jobs),'group_size':batch_size,'input_tokens_heuristic':sum(j['estimate']['input_tokens_heuristic'] for j in jobs),'input_tokens_reserved':sum(j['estimate']['input_tokens_reserved'] for j in jobs),'output_tokens_reserved':sum(j['estimate']['output_tokens_reserved'] for j in jobs),'illustrative_cost_cny':round(sum(j['estimate']['illustrative_cost_cny'] for j in jobs),4) if priced else None,'reserved_cost_cny':round(sum(j['estimate']['reserved_cost_cny'] for j in jobs),4) if priced else None,'pricing_date':config['pricing_checked_on'],'pricing_source':config['pricing_source'],'api_calls':0,'note':'Token数为字符启发式估算；真实用量以usage为准。内部计费未知时不估金额，只设token上限。分组调用并非平台Batch折扣。'}
    dump(ROOT/f'model_plan_{tier}.json',report);print(json.dumps(report,ensure_ascii=False,indent=2));return jobs,D,profile

def run(tier,budget,batch_size,include_calibration=False,max_total_tokens=None,limit=None):
    jobs,D,profile=prepare(tier,batch_size,include_calibration,limit)
    if not profile.get('endpoint') or not profile.get('model'):raise RuntimeError('Internal HY endpoint/model not configured; no request sent.')
    key=os.environ.get(profile['key_env'])
    if not key:raise RuntimeError('API key not configured. Set the configured env var privately; no request sent.')
    if budget is None and not max_total_tokens:raise ValueError('Set a money budget with prices or a total token reservation cap')
    if budget is not None and (budget<=0 or cost(1,1,profile) is None):raise ValueError('Money budget needs positive configured unit prices')
    # One writer at a time keeps the reservation ledger correct.
    lock=ROOT/'model_run.lock'
    try:fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY);os.close(fd)
    except FileExistsError:raise RuntimeError('Another run or unresolved prior run holds the lock')
    try:_run_jobs(jobs,D,profile,tier,budget,key,max_total_tokens)
    finally:lock.unlink(missing_ok=True)

def _run_jobs(jobs,D,profile,tier,budget,key,max_total_tokens=None):
    cachedir=ROOT/'model_cache';cachedir.mkdir(exist_ok=True);ledger=ROOT/'usage.jsonl'
    records={d['appid']:d for d in D};outputs=model_results()
    # Budget is cumulative for this dataset directory, so a rerun cannot reset it.
    prior=[json.loads(s) for s in ledger.read_text(encoding='utf-8-sig').splitlines()] if ledger.exists() else []
    debited=sum(r.get('reserved_cost_cny') or 0 for r in prior if r.get('status')=='reserved')
    tokens_reserved=sum(r.get('reserved_tokens',0) for r in prior if r.get('status')=='reserved')
    unresolved={r['job'] for r in prior if r.get('status')=='reserved'}-{r['job'] for r in prior if r.get('status')=='received'}
    # Reservations are retained even after success (conservative upper accounting).
    for job in jobs:
        cp=cachedir/(job['custom_id']+'.json');batch=[records[a] for a in job['appids']]
        if cp.exists():response=json.loads(cp.read_text(encoding='utf-8-sig'))
        else:
            if job['custom_id'] in unresolved:
                print('UNRESOLVED_PRIOR_REQUEST_STOP; check server usage before retrying');break
            reserve=job['estimate']['reserved_cost_cny'] or 0
            rt=job['estimate']['input_tokens_reserved']+job['estimate']['output_tokens_reserved']
            if budget is not None and debited+reserve>budget:print('BUDGET_STOP',round(debited,4),flush=True);break
            if max_total_tokens and tokens_reserved+rt>max_total_tokens:print('TOKEN_CAP_STOP',tokens_reserved,flush=True);break
            entry={'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat(),'job':job['custom_id'],'tier':tier,'model':profile['model'],'status':'reserved','reserved_cost_cny':reserve if cost(1,1,profile) is not None else None,'reserved_tokens':rt}
            with ledger.open('a', encoding='utf-8') as f:f.write(json.dumps(entry)+'\n')
            debited+=reserve;tokens_reserved+=rt
            req=urllib.request.Request(profile['endpoint'],data=json.dumps(job['body']).encode(),headers={'Content-Type':'application/json',profile.get('auth_header','Authorization'):profile.get('auth_prefix','Bearer ')+key},method='POST')
            # Never auto-retry an uncertain paid request; retain the reservation.
            try:
                with urllib.request.urlopen(req,timeout=60) as r:response=json.loads(r.read())
            except Exception as exc:
                print('REQUEST_STOP',type(exc).__name__,'reservation retained; no automatic retry',flush=True);break
            dump(cp,response)
            usage=response.get('usage',{})
            entry={'job':job['custom_id'],'tier':tier,'status':'received','usage':usage,'estimated_charge_cny':cost(usage.get('prompt_tokens',0),usage.get('completion_tokens',0),profile),'includes_cache_discount':False}
            with ledger.open('a', encoding='utf-8') as f:f.write(json.dumps(entry)+'\n')
            if not all(isinstance(usage.get(k),int) for k in ['prompt_tokens','completion_tokens']):print('USAGE_MISSING_STOP');break
        try:
            choice=response['choices'][0]
            if choice.get('finish_reason')!='stop':raise ValueError('Truncated or unfinished completion')
            text=choice['message']['content'];text=text.strip()
            if text.startswith('```'):text=text.split('\n',1)[1].rsplit('```',1)[0]
            parsed=validate(json.loads(text),batch)
            if any(m['name'] not in ALLOWED for p in parsed for m in p['mechanisms']):raise ValueError('Mechanism name outside codebook')
            for p in parsed:
                aid=p['appid'];outputs[str(aid)]={'engine':'model','model':profile['model'],'tier':tier,'source_hash':records[aid].get('source_hash'),'prompt_version':PROMPT_VERSION,'output':p,'needs_review':p['uncertain'] or p['primary']=='待判断','validation':'passed'}
        except Exception as exc:
            for d in batch:outputs[str(d['appid'])]={'engine':'model','model':profile['model'],'tier':tier,'source_hash':d.get('source_hash'),'prompt_version':PROMPT_VERSION,'validation':'failed','needs_review':True,'error':type(exc).__name__+': '+str(exc)}
        dump(ROOT/'model_results.json',outputs)
    print('MODEL_RESULTS',len(outputs),'reserved_cny',round(debited,4),'reserved_tokens',tokens_reserved)

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('command',choices=['prepare','run']);ap.add_argument('--tier',choices=['cheap','review'],default='cheap');ap.add_argument('--group-size',type=int,default=10);ap.add_argument('--budget-cny',type=float);ap.add_argument('--max-total-tokens',type=int);ap.add_argument('--limit',type=int);ap.add_argument('--include-calibration',action='store_true');a=ap.parse_args()
    if not 1<=a.group_size<=10:raise SystemExit('Group size must be 1..10')
    if a.command=='prepare':prepare(a.tier,a.group_size,a.include_calibration,a.limit)
    else:run(a.tier,a.budget_cny,a.group_size,a.include_calibration,a.max_total_tokens,a.limit)
