"""Incrementally fetch Steam review summaries without changing HY inputs or results."""
import argparse,datetime,json,os,pathlib,time,urllib.error,urllib.parse,urllib.request
ROOT=pathlib.Path(__file__).resolve().parent
FIELDS=('review_summary','positive_pct','review_status','review_attempt')

def read(path):return json.loads(path.read_text(encoding='utf-8-sig'))
def dump(path,data):
    tmp=path.with_suffix(path.suffix+'.tmp')
    with tmp.open('w',encoding='utf-8') as f:
        json.dump(data,f,ensure_ascii=False,indent=2);f.flush();os.fsync(f.fileno())
    tmp.replace(path)
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def review_url(appid):
    if type(appid) is not int or appid<=0:raise ValueError('Invalid Steam AppID')
    params={'appid':appid,'languages':['all'],'display_language':'english','filter':1,'review_type':0,'purchase_type':1,'num_per_page':1,'cursor':'*','filter_offtopic_activity':True}
    return 'https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?'+urllib.parse.urlencode({'input_json':json.dumps(params,separators=(',',':'))})
def exact_summary(product):
    r=product.get('review_summary') or {}
    if not isinstance(r,dict):return False
    values=[r.get(k) for k in ('total_reviews','total_positive','total_negative')]
    return r.get('scope')=='store_page_all_reviews' and all(type(n) is int and n>=0 for n in values) and values[1]+values[2]==values[0]
def parse_summary(raw,url):
    if not isinstance(raw,dict):raise ValueError('Steam review summary unavailable')
    body=raw.get('response',raw)
    r=body.get('query_summary') if isinstance(body,dict) else None
    if ('success' in raw and raw['success']!=1) or not isinstance(r,dict):raise ValueError('Steam review summary unavailable')
    values=[r.get(k) for k in ('total_reviews','total_positive','total_negative')]
    if any(type(n) is not int or n<0 for n in values) or values[1]+values[2]!=values[0]:raise ValueError('Invalid or inconsistent Steam review counts')
    total,positive,negative=values
    return {'review_summary':{'total_reviews':total,'total_positive':positive,'total_negative':negative,'review_score_desc':r.get('review_score_desc',''),'scope':'store_page_all_reviews','language':'all','purchase_type':'all','review_type':'all','filter_offtopic_activity':1,'source_url':raw.get('source_url',url),'fetched_at_utc':raw.get('fetched_at_utc') or now(),'api':'IUserReviewsService.GetAppReviews.v1'},'positive_pct':round(positive/total*100,1) if total else None,'review_status':'scored' if total else 'no_user_reviews'}
def fetch_summary(appid,cache,refresh=False,timeout=25,retries=2,allow_network=True):
    url=review_url(appid);cp=cache/f'{appid}.json'
    if cp.exists() and not refresh:
        try:return parse_summary(read(cp),url),False
        except (ValueError,TypeError,KeyError):pass
    if not allow_network:raise FileNotFoundError('No valid cached review summary for '+str(appid))
    for attempt in range(retries+1):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'AVG-Product-Atlas/1.0 (public review summary)','Accept':'application/json'})
            with urllib.request.urlopen(req,timeout=timeout) as response:
                if urllib.parse.urlsplit(response.geturl()).hostname!='api.steampowered.com' or '/IUserReviewsService/GetAppReviews/v1/' not in response.geturl():raise ValueError('STEAM_REDIRECT: review service returned an unexpected page')
                if 'json' not in response.headers.get('Content-Type','').lower():raise ValueError('STEAM_NON_JSON: review endpoint did not return JSON')
                raw=json.loads(response.read())
            result=parse_summary(raw,url)
            # Store only the summary, never user review bodies.
            body=raw.get('response',raw)
            dump(cp,{'response':{'query_summary':body['query_summary']},'source_url':url,'fetched_at_utc':result['review_summary']['fetched_at_utc']})
            return result,True
        except urllib.error.HTTPError as exc:
            if exc.code!=429 and not 500<=exc.code<600:raise
            if attempt==retries:raise
            time.sleep(min(30,5*(attempt+1)))
        except (OSError,ValueError) as exc:
            if attempt==retries:raise
            time.sleep(2*(attempt+1))

def cached_ids(root,products):
    ids=set()
    for p in products:
        cp=root/'review_cache'/f'{p["appid"]}.json'
        if not cp.exists():continue
        try:parse_summary(read(cp),review_url(p['appid']));ids.add(p['appid'])
        except (OSError,ValueError,TypeError,KeyError):pass
    return ids

def fetch_only(root=ROOT,limit=None,pause=1,refresh=False):
    root=pathlib.Path(root);lock=root/'review_fetch.lock'
    try:fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY);os.close(fd)
    except FileExistsError:raise RuntimeError('Another review fetch is active')
    try:
        products=read(root/'products.json');known=cached_ids(root,products)
        selected=[p for p in products if refresh or (not exact_summary(p) and p['appid'] not in known)]
        pending=len(selected)
        if limit is not None:selected=selected[:limit]
        cache=root/'review_cache';cache.mkdir(exist_ok=True)
        report={'mode':'fetch-only','started_at_utc':now(),'planned':len(selected),'successful':0,'failed':0,'prior_cached_products':len(known),'model_calls':0,'product_files_written':0,'diagnostics':[],'stopped':None}
        consecutive=0
        for index,p in enumerate(selected,1):
            try:
                fetch_summary(p['appid'],cache,refresh);report['successful']+=1;consecutive=0
            except (OSError,ValueError,TypeError,KeyError) as exc:
                report['failed']+=1;consecutive+=1;report['diagnostics'].append({'appid':p['appid'],'error':type(exc).__name__+': '+str(exc)[:180]})
            report['cached_products_total']=len(known)+report['successful']
            report['remaining_to_fetch']=pending-report['successful']
            dump(root/'review_fetch_report.json',report)
            print(f'Review cache {index}/{len(selected)}: success {report["successful"]}, failed {report["failed"]}, total {report["cached_products_total"]}',flush=True)
            if consecutive>=5:report['stopped']='CONSECUTIVE_REVIEW_ERRORS';break
            if pause:time.sleep(pause)
        final_ids=cached_ids(root,products)
        report['finished_at_utc']=now();report['cached_products_total']=len(final_ids);report['remaining_to_fetch']=sum(not exact_summary(p) and p['appid'] not in final_ids for p in products)
        dump(root/'review_fetch_report.json',report);print(json.dumps({k:v for k,v in report.items() if k!='diagnostics'},ensure_ascii=False,indent=2));return report
    finally:lock.unlink(missing_ok=True)

def backfill(root=ROOT,limit=None,refresh=False,execute=False,pause=.4,include_seed=False,cache_only=False):
    root=pathlib.Path(root);source=root/'products.json';products=read(source)
    selected=[p for p in products if refresh or not exact_summary(p)]
    if limit is not None:selected=selected[:limit]
    report={'mode':'reviews-only','started_at_utc':now(),'planned':len(selected),'successful':0,'failed':0,'network_summaries':0,'cached_summaries':0,'model_calls':0,'diagnostics':[],'stopped':None}
    if not execute:
        report['mode']='dry-run';print(json.dumps({k:v for k,v in report.items() if k!='diagnostics'},ensure_ascii=False,indent=2));return report
    if (root/'review_fetch.lock').exists():raise RuntimeError('Review fetch is active; wait before applying cached summaries')
    lock=root/'model_run.lock'
    try:fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY);os.close(fd)
    except FileExistsError:raise RuntimeError('HY/recovery task is active; wait before updating review data')
    try:
        products=read(source)
        selected=[p for p in products if refresh or not exact_summary(p)]
        if limit is not None:selected=selected[:limit]
        report['planned']=len(selected)
        targets={source:products}
        for name in ('atlas_payload.json','catalog.json'):
            p=root/name
            if p.exists():targets[p]=read(p)
        seed=root.parent/'lib'/'seed.json'
        if include_seed and seed.exists():targets[seed]=read(seed)
        backups=root/'backups';backups.mkdir(exist_ok=True);stamp=str(time.time_ns())
        for path in targets:(backups/(stamp+'-reviews-'+path.name)).write_bytes(path.read_bytes())
        cache=root/'review_cache';cache.mkdir(exist_ok=True)
        indexes={path:{p['appid']:p for p in (data if isinstance(data,list) else data['products'])} for path,data in targets.items()}
        consecutive_errors=0
        for index,product in enumerate(selected,1):
            aid=product['appid']
            try:
                patch,network=fetch_summary(aid,cache,refresh,allow_network=not cache_only)
                patch['review_attempt']={'status':'passed','fetched_at_utc':patch['review_summary']['fetched_at_utc']}
                report['successful']+=1;report['network_summaries' if network else 'cached_summaries']+=1;consecutive_errors=0
            except (OSError,ValueError,TypeError,KeyError) as exc:
                patch={'review_attempt':{'status':'failed','fetched_at_utc':now(),'error':type(exc).__name__+': '+str(exc)[:180]}}
                report['failed']+=1;consecutive_errors+=1
                report['diagnostics'].append({'appid':aid,**patch['review_attempt']})
            for path,items in indexes.items():
                if aid in items:
                    if path==seed and 'review_summary' not in patch:continue
                    items[aid].update(patch)
                    data=targets[path]
                    if isinstance(data,dict):data.setdefault('metadata',{})['reviews_updated_at_utc']=now()
                    dump(path,data)
            report['remaining']=report['planned']-report['successful']-report['failed'];dump(root/'review_backfill_report.json',report)
            print(f'Reviews {index}/{len(selected)}: success {report["successful"]}, failed {report["failed"]}',flush=True)
            if consecutive_errors>=5:report['stopped']='CONSECUTIVE_REVIEW_ERRORS';break
            if pause:time.sleep(pause)
        report['finished_at_utc']=now();report['exact_products_total']=sum(exact_summary(p) for p in products)
        report['remaining']=report['planned']-report['successful']-report['failed']
        dump(root/'review_backfill_report.json',report)
        print(json.dumps({k:v for k,v in report.items() if k!='diagnostics'},ensure_ascii=False,indent=2));return report
    finally:lock.unlink(missing_ok=True)

if __name__=='__main__':
    ap=argparse.ArgumentParser();mode=ap.add_mutually_exclusive_group();mode.add_argument('--run',action='store_true');mode.add_argument('--fetch-only',action='store_true');mode.add_argument('--apply-cache-only',action='store_true');ap.add_argument('--limit',type=int);ap.add_argument('--refresh',action='store_true');ap.add_argument('--include-seed',action='store_true');ap.add_argument('--pause',type=float,default=1);a=ap.parse_args()
    if (a.limit is not None and a.limit<1) or a.pause<0:ap.error('limit must be positive and pause nonnegative')
    if a.apply_cache_only and a.refresh:ap.error('Offline cache application cannot force network refresh')
    if a.fetch_only:result=fetch_only(limit=a.limit,refresh=a.refresh,pause=a.pause)
    else:result=backfill(limit=a.limit,refresh=a.refresh,execute=a.run or a.apply_cache_only,pause=0 if a.apply_cache_only else a.pause,include_seed=a.include_seed,cache_only=a.apply_cache_only)
    if result['failed'] or result['stopped']:raise SystemExit(2)
