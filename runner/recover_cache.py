"""Recover cached responses without importing any HTTP client or reading a key."""
import argparse,collections,datetime,json,pathlib,re,time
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
    report={'mode':'offline-recovery','draft_cache_batches':0,'api_calls_this_run':0,'cached_batches':0,'successful':0,'failed':0,'missing_cache_batches':0,'finish_reasons':{},'diagnostics':[],'manifest_errors':[],'invalid_manifest_lines':0}
    reasons=collections.Counter();seen=set();manifest_files=sorted((root/'job_history').glob('*.jsonl'))+sorted(root.glob('jobs_*.jsonl'))
    for manifest in manifest_files:
        try:lines=manifest.read_bytes().splitlines()
        except OSError as exc:
            report['manifest_errors'].append({'file':str(manifest.relative_to(root)),'error':type(exc).__name__});continue
        for line_number,raw_line in enumerate(lines,1):
            if not raw_line.strip():continue
            try:
                line=raw_line.decode('utf-8-sig')
                if not line.strip():continue
                job=json.loads(line)
                if not isinstance(job,dict):raise ValueError('Manifest record must be an object')
                key=job.get('custom_id');ids=job.get('appids');body=job.get('body')
                if not isinstance(key,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,160}',key):raise ValueError('Invalid manifest job ID')
                if not isinstance(ids,list) or not ids or any(isinstance(a,bool) or not isinstance(a,int) for a in ids) or len(ids)!=len(set(ids)):raise ValueError('Invalid manifest AppIDs')
                if not isinstance(body,dict):raise ValueError('Invalid manifest request body')
                messages=body.get('messages')
                if not isinstance(messages,list) or len(messages)<2 or not isinstance(messages[1],dict) or not isinstance(messages[1].get('content'),str):raise ValueError('Missing manifest input text')
                if any(not isinstance(job.get(k,{}),dict) for k in ('sources','input_sources')):raise ValueError('Invalid manifest source metadata')
            except (ValueError,UnicodeError) as exc:
                # Preserve the exact input file; a broken line must not hide healthy jobs.
                error={'file':str(manifest.relative_to(root)),'line':line_number,'error':type(exc).__name__}
                if isinstance(exc,json.JSONDecodeError):error.update(column=exc.colno,message=exc.msg)
                else:error['message']=str(exc)[:160]
                report['manifest_errors'].append(error);report['invalid_manifest_lines']+=1;continue
            cp=root/'model_cache'/(key+'.json')
            if key in seen:continue
            if not cp.exists():report['missing_cache_batches']+=1;continue
            seen.add(key)
            if job.get('workflow_stage')=='draft':
                report['draft_cache_batches']+=1
                continue
            raw={};valid={};errors={};warning=None
            try:
                supplied=json.loads(job['body']['messages'][1]['content'])
                # Validate the exact text originally sent, not an updated prompt's reconstruction.
                batch=[{'appid':x['appid'],'name':x.get('name',''),'short_description':x['text'],'about_the_game':'','tags':[],'_validation_text':x['text']} for x in supplied]
                for item in batch:
                    if item['appid'] in products:
                        current=products[item['appid']];item['source_hash']=current.get('source_hash');item['_input_sources']=job.get('input_sources',{}).get(str(item['appid']),input_sources(current))
                if job.get('workflow_stage') in ('review','final'):
                    for item in batch:
                        item['_require_interaction_facts']=True;item['_require_quality_review']=True
                        item['_decisive_classification']=job.get('classification_policy')=='semantic'
                        item['_three_class_classification']=job.get('prompt_version')==PROMPT_VERSION
                        item['_quality_review_mode']='self_check' if job['workflow_stage']=='final' else 'independent'
                raw=read(cp);valid,errors,warning=parse_response(raw,batch,ALLOWED)
                for x in supplied:
                    current=products.get(x['appid'])
                    original_hash=job.get('sources',{}).get(str(x['appid']))
                    if not current or (current.get('source_hash')!=original_hash if original_hash else request_record(current)['text']!=x['text']):
                        valid.pop(x['appid'],None);errors[x['appid']]='SOURCE_CHANGED: cached text differs from current source'
            except (ValueError,KeyError,TypeError,IndexError) as exc:errors={aid:str(exc) for aid in job.get('appids',[])}
            info=response_info(raw);reasons[info['finish_reason']]+=1
            for aid in job.get('appids',[]):
                old=outputs.get(str(aid),{});d=products.get(aid)
                if not d:continue
                if job.get('workflow_stage')=='final' and old.get('workflow_stage')=='review' and old.get('draft_job')==key and old.get('validation')=='passed':
                    valid.pop(aid,None);continue
                # Revalidate an existing result from its own raw response, not another job.
                original=original_outputs.get(str(aid),{})
                upgrades_final=job.get('workflow_stage')=='review' and job.get('draft_job')==original.get('job') and original.get('workflow_stage')=='final'
                if original.get('validation')=='passed' and original.get('source_hash')==d.get('source_hash') and not upgrades_final:
                    if original.get('validated_with_prompt')==PROMPT_VERSION:continue
                    if original.get('job') and original['job']!=key:continue
                base={'engine':'model','model':job.get('body',{}).get('model','unknown'),'tier':'cheap','source_hash':d.get('source_hash'),'prompt_version':job.get('prompt_version',old.get('prompt_version','legacy-cache')),'validated_with_prompt':PROMPT_VERSION,'response_info':info,'job':key,'workflow_stage':job.get('workflow_stage','legacy'),'draft_job':job.get('draft_job'),'recovered_from_cache':True}
                if aid in valid:
                    p=valid[aid];outputs[str(aid)]={**base,'validation':'passed','output':p,'needs_review':bool(warning) or p['uncertain'] or p['primary']=='待判断','warning':warning}
                elif aid in errors and old.get('validation')!='passed':outputs[str(aid)]={**base,'validation':'failed','needs_review':True,'error':errors[aid]}
            report['cached_batches']+=1;report['successful']+=len(valid);report['failed']+=len(errors)
            report['diagnostics'].append({'job':key,'appids':job.get('appids',[]),**info,'warning':warning,'successful':len(valid),'failed':len(errors),'errors':{str(k):v for k,v in errors.items()}})
    report['finish_reasons']=dict(reasons)
    report['valid_results_total']=sum(m.get('validation')=='passed' and products.get(int(aid),{}).get('source_hash')==m.get('source_hash') for aid,m in outputs.items())
    report['failed_results_total']=sum(m.get('validation')=='failed' for m in outputs.values())
    report['status']='recovered_with_manifest_errors' if report['valid_results_total'] and report['manifest_errors'] else 'recovered' if report['valid_results_total'] else 'no_valid_results'
    if report['manifest_errors']:report['manifest_warning']='已跳过损坏或无效清单记录；文件与行号见manifest_errors，原文件未修改。损坏记录对应的结果未必能恢复，成功数量以valid_results_total为准。'
    if not manifest_files:report['message']='找不到jobs_*.jsonl请求清单；请保留原目录，不要重新生成覆盖清单。'
    elif not report['cached_batches']:report['message']='清单存在损坏或无效记录，尚未找到可恢复的完整请求；请查看manifest_errors，保留原文件。' if report['manifest_errors'] else '找到请求清单，但没有匹配响应缓存。'
    elif not report['valid_results_total']:report['message']='未恢复有效分类。请查看finish_reasons和diagnostics；本次没有调用模型。'
    dump(target,outputs);dump(root/'recovery_report.json',report)
    print(json.dumps({k:v for k,v in report.items() if k!='diagnostics'},ensure_ascii=False,indent=2),flush=True)
    return report

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--directory',type=pathlib.Path,default=pathlib.Path(__file__).resolve().parent);a=ap.parse_args();recover(a.directory)
