"""Recover cached responses without importing any HTTP client or reading a key."""
import argparse,collections,datetime,json,pathlib,time
from rules import PROMPT_VERSION,request_record,input_sources
from response_tools import parse_response,response_info

def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def dump(p,d):
    tmp=p.with_suffix(p.suffix+'.tmp');tmp.write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding='utf-8');tmp.replace(p)

def recover(root):
    from model_jobs import ALLOWED
    root=pathlib.Path(root);products={d['appid']:d for d in read(root/'products.json')}
    target=root/'model_results.json';outputs=read(target) if target.exists() else {}
    if target.exists():
        backup=root/'backups';backup.mkdir(exist_ok=True);dump(backup/('model_results-'+str(time.time_ns())+'.json'),outputs)
    original_outputs=dict(outputs)
    report={'mode':'offline-recovery','api_calls_this_run':0,'cached_batches':0,'successful':0,'failed':0,'missing_cache_batches':0,'finish_reasons':{},'diagnostics':[]}
    reasons=collections.Counter();seen=set();manifest_files=sorted((root/'job_history').glob('*.jsonl'))+sorted(root.glob('jobs_*.jsonl'))
    for manifest in manifest_files:
        for line in manifest.read_text(encoding='utf-8-sig').splitlines():
            if not line.strip():continue
            job=json.loads(line);key=job.get('custom_id');cp=root/'model_cache'/(str(key)+'.json')
            if key in seen:continue
            seen.add(key)
            if not cp.exists():report['missing_cache_batches']+=1;continue
            raw={};valid={};errors={};warning=None
            try:
                supplied=json.loads(job['body']['messages'][1]['content'])
                # Validate the exact text originally sent, not an updated prompt's reconstruction.
                batch=[{'appid':x['appid'],'name':x.get('name',''),'short_description':x['text'],'about_the_game':'','tags':[],'_validation_text':x['text']} for x in supplied]
                for item in batch:
                    if item['appid'] in products:
                        current=products[item['appid']];item['source_hash']=current.get('source_hash');item['_input_sources']=job.get('input_sources',{}).get(str(item['appid']),input_sources(current))
                raw=read(cp);valid,errors,warning=parse_response(raw,batch,ALLOWED)
                for x in supplied:
                    current=products.get(x['appid'])
                    original_hash=job.get('sources',{}).get(str(x['appid']))
                    if not current or (current.get('source_hash')!=original_hash if original_hash else request_record(current)['text']!=x['text']):
                        valid.pop(x['appid'],None);errors[x['appid']]='SOURCE_CHANGED: cached text differs from current source'
            except (ValueError,KeyError,TypeError) as exc:errors={aid:str(exc) for aid in job.get('appids',[])}
            info=response_info(raw);reasons[info['finish_reason']]+=1
            for aid in job.get('appids',[]):
                old=outputs.get(str(aid),{});d=products.get(aid)
                if not d:continue
                # Revalidate an existing result from its own raw response, not another job.
                original=original_outputs.get(str(aid),{})
                if original.get('validation')=='passed' and original.get('source_hash')==d.get('source_hash'):
                    if original.get('validated_with_prompt')==PROMPT_VERSION:continue
                    if original.get('job') and original['job']!=key:continue
                base={'engine':'model','model':job.get('body',{}).get('model','unknown'),'tier':'cheap','source_hash':d.get('source_hash'),'prompt_version':job.get('prompt_version',old.get('prompt_version','legacy-cache')),'validated_with_prompt':PROMPT_VERSION,'response_info':info,'job':key,'recovered_from_cache':True}
                if aid in valid:
                    p=valid[aid];outputs[str(aid)]={**base,'validation':'passed','output':p,'needs_review':bool(warning) or p['uncertain'] or p['primary']=='待判断','warning':warning}
                elif aid in errors and old.get('validation')!='passed':outputs[str(aid)]={**base,'validation':'failed','needs_review':True,'error':errors[aid]}
            report['cached_batches']+=1;report['successful']+=len(valid);report['failed']+=len(errors)
            report['diagnostics'].append({'job':key,'appids':job.get('appids',[]),**info,'successful':len(valid),'failed':len(errors),'errors':{str(k):v for k,v in errors.items()}})
    report['finish_reasons']=dict(reasons)
    report['valid_results_total']=sum(m.get('validation')=='passed' and products.get(int(aid),{}).get('source_hash')==m.get('source_hash') for aid,m in outputs.items())
    report['failed_results_total']=sum(m.get('validation')=='failed' for m in outputs.values())
    report['status']='recovered' if report['valid_results_total'] else 'no_valid_results'
    if not manifest_files:report['message']='找不到jobs_*.jsonl请求清单；请保留原目录，不要重新生成覆盖清单。'
    elif not report['cached_batches']:report['message']='找到请求清单，但没有匹配响应缓存。'
    elif not report['valid_results_total']:report['message']='未恢复有效分类。请查看finish_reasons和diagnostics；本次没有调用模型。'
    dump(target,outputs);dump(root/'recovery_report.json',report)
    print(json.dumps({k:v for k,v in report.items() if k!='diagnostics'},ensure_ascii=False,indent=2),flush=True)
    return report

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--directory',type=pathlib.Path,default=pathlib.Path(__file__).resolve().parent);a=ap.parse_args();recover(a.directory)
