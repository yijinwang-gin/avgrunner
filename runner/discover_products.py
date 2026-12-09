"""Discover released Steam products via paginated, multi-sort store search and merge into products.json.

Purpose: enlarge the入库 sample. Mirrors the original (out-of-repo) collector that produced the
existing records (each carries search_offset / cohort "搜索发现:*"), but adds:
  - paging across many pages (not just the first 50)
  - several sort_by passes, unioned and de-duplicated, to reach beyond any single-sort depth cap
  - explicit filtering that keeps only released game titles (drops demos / non-game types and,
    by default, unreleased "coming soon" entries)

Scope: this script DISCOVERS and fetches store details + ordered tags + review summaries (好评数),
all inline per product. It does NOT call HY; run automate.py afterwards for model classification.
Review summaries reuse backfill_reviews.fetch_summary and are cached under review_cache/, so new
products are入库 already carrying好评数. Use --no-reviews to skip; any that failed or were skipped
can later be补齐 with `python runner/backfill_reviews.py --run`.

Usage (from repo root, PowerShell):
  $env:PYTHONUTF8 = '1'
  python runner/discover_products.py --dry-run --max-pages 2   # quick: how many new candidates
  python runner/discover_products.py                           # full collect (details+tags+reviews)
  python runner/discover_products.py --limit 200               # cap this run to 200 new products
  python runner/discover_products.py --no-reviews              # details/tags only, skip好评数
  python runner/discover_products.py --tags "" --category1 998 # widen beyond the Visual Novel tag
"""
import argparse,datetime,html as htmllib,json,os,pathlib,re,time,urllib.error,urllib.parse,urllib.request
from backfill_reviews import fetch_summary as fetch_review_summary

ROOT=pathlib.Path(__file__).resolve().parent
UA='AVG-Product-Atlas/1.0 (public store discovery)'
JSON_HEADERS={'User-Agent':UA,'Accept':'application/json'}
# Mature-content cookies so adult visual novels still expose InitAppTagModal and appdetails.
STORE_HEADERS={'User-Agent':UA,'Accept':'text/html',
               'Cookie':'birthtime=0; mature_content=1; wants_mature_content=1; lastagecheckage=1-0-1970'}
ROW_RE=re.compile(r'data-ds-appid="(\d+)"[\s\S]*?<span class="title">([^<]*)</span>')

def read(path):return json.loads(path.read_text(encoding='utf-8-sig'))
def dump(path,data):
    tmp=path.with_suffix(path.suffix+'.tmp')
    with tmp.open('w',encoding='utf-8') as f:
        json.dump(data,f,ensure_ascii=False,indent=2);f.flush();os.fsync(f.fileno())
    tmp.replace(path)
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def plain(s):
    s=re.sub(r'<br\s*/?>|</p>','\n',s or '',flags=re.I);s=re.sub(r'<[^>]*>','',s)
    return htmllib.unescape(s).strip()

def _request(url,headers,binary,timeout,retries):
    for attempt in range(retries+1):
        try:
            req=urllib.request.Request(url,headers=headers)
            with urllib.request.urlopen(req,timeout=timeout) as r:
                raw=r.read()
                return raw if binary else json.loads(raw)
        except urllib.error.HTTPError as e:
            if e.code!=429 and not 500<=e.code<600:raise
            if attempt==retries:raise
            time.sleep(min(30,5*(attempt+1)))
        except (OSError,ValueError):
            if attempt==retries:raise
            time.sleep(2*(attempt+1))
def http_json(url,timeout=25,retries=2):return _request(url,JSON_HEADERS,False,timeout,retries)
def http_text(url,timeout=25,retries=2):return _request(url,STORE_HEADERS,True,timeout,retries).decode('utf-8','replace')

def search_url(tags,category1,sort,start,count):
    q=[('start',start),('count',count),('l','english'),('cc','us'),('infinite',1),('sort_by',sort)]
    if category1:q.append(('category1',category1))
    if tags:q.append(('tags',tags))
    return 'https://store.steampowered.com/search/results/?'+urllib.parse.urlencode(q)

def discover_ids(tags,category1,sorts,max_pages,count,existing,pause,report):
    """Return {appid: (sort, start, title)} for candidates not already in the catalog."""
    found={}
    for sort in sorts:
        for page in range(max_pages):
            start=page*count;url=search_url(tags,category1,sort,start,count)
            try:data=http_json(url)
            except Exception as e:
                report['diagnostics'].append({'stage':'search','sort':sort,'start':start,'error':str(e)[:180]});break
            html=data.get('results_html') or '';rows=ROW_RE.findall(html)
            if not rows:break
            new_here=0
            for aid,title in rows:
                aid=int(aid)
                if aid in existing or aid in found:continue
                found[aid]=(sort,start,plain(title));new_here+=1
            total=data.get('total_count')
            print(f'[discover] sort={sort} start={start} rows={len(rows)} new={new_here} '
                  f'candidates={len(found)} total={total}',flush=True)
            if pause:time.sleep(pause)
            if total is not None and start+count>=int(total):break
    return found

def fetch_detail(appid,zh,pause,with_reviews=True):
    """Fetch appdetails + ordered store tags (+ review summary). Returns (record, skip_reason)."""
    du=f'https://store.steampowered.com/api/appdetails?appids={appid}&l=english&cc=us'
    res=http_json(du);x=res.get(str(appid))
    if not x or not x.get('success'):return None,'appdetails_unavailable'
    v=x.get('data') or {}
    if v.get('type')!='game':return None,'type:'+str(v.get('type'))
    su=f'https://store.steampowered.com/app/{appid}/?l=english&cc=us';tags=[]
    try:
        page=http_text(su)
        m=re.search(r'InitAppTagModal\(\s*'+str(appid)+r'\s*,\s*(\[.*?\])\s*,',page,re.S)
        if m:
            for i,t in enumerate(json.loads(m.group(1))):
                name=str(t.get('name','')).strip()
                tags.append({'rank':i+1,'tagid':t.get('tagid'),'name':name,'count':t.get('count'),
                             'browseable':t.get('browseable',True),'name_en':name,
                             'name_zh':zh.get(t.get('tagid'),name)})
    except Exception:
        pass
    if pause:time.sleep(pause)
    rd=v.get('release_date') or {};coming=bool(rd.get('coming_soon'))
    years=re.findall(r'(?:19|20)\d{2}',str(rd.get('date') or ''))
    about=plain(v.get('about_the_game'));detailed=plain(v.get('detailed_description'))
    rec={'appid':appid,'name':v.get('name'),'type':v.get('type'),'store_url':su,'details_source_url':du,
         'short_description':plain(v.get('short_description')),'about_the_game':about,
         'detailed_description':detailed or about,'steam_release_date':rd.get('date'),
         'coming_soon':coming,'year':int(years[-1]) if years else None,
         'release_status':'未发售' if coming else '已发售','developers':v.get('developers') or [],
         'publishers':v.get('publishers') or [],'is_free':v.get('is_free'),
         'price':v.get('price_overview') or {},'tags':tags,
         'visual_novel_rank':next((t['rank'] for t in tags if t['tagid']==3799),None),
         'images':{'cover':v.get('header_image') or v.get('capsule_image'),'capsule':v.get('capsule_image'),
                   'screenshots':[{'id':s.get('id'),'thumbnail':s.get('path_thumbnail'),'full':s.get('path_full')}
                                  for s in (v.get('screenshots') or [])],'source_url':du},
         'review_status':'pending-refresh','errors':[]}
    if with_reviews:
        try:
            cache=ROOT/'review_cache';cache.mkdir(exist_ok=True)
            patch,_=fetch_review_summary(appid,cache)
            rec.update(patch)
            rec['review_attempt']={'status':'passed','fetched_at_utc':patch['review_summary']['fetched_at_utc']}
        except Exception as e:
            rec['review_status']='fetch_failed';rec['errors'].append({'stage':'reviews','error':str(e)[:180]})
        if pause:time.sleep(pause)
    return rec,None

def run(tags,category1,sorts,max_pages,count,limit,pause,save_every,include_coming_soon,dry_run,with_reviews=True):
    for other in ('model_run.lock','review_fetch.lock'):
        if (ROOT/other).exists():raise SystemExit(f'检测到 {other}，有任务正在写运行文件；请等其结束后再采集。')
    lock=ROOT/'discover.lock'
    try:fd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY);os.close(fd)
    except FileExistsError:raise SystemExit('已有采集任务持有 discover.lock；请确认原任务结束，不要并行采集。')
    try:
        products=read(ROOT/'products.json');existing={p['appid'] for p in products}
        report={'started_at_utc':now(),'params':{'tags':tags,'category1':category1,'sorts':sorts,
                'max_pages':max_pages,'count':count,'limit':limit,'include_coming_soon':include_coming_soon,
                'with_reviews':with_reviews},
                'catalog_before':len(products),'discovered':0,'added':0,'skipped_demo_or_nongame':0,
                'skipped_unreleased':0,'skipped_unavailable':0,'review_failed':0,'skip_reasons':{},'diagnostics':[],'stopped':None}
        zh={}
        try:zh={t['tagid']:t['name'] for t in http_json('https://store.steampowered.com/tagdata/populartags/schinese')}
        except Exception as e:report['diagnostics'].append({'stage':'tags_zh','error':str(e)[:180]})
        found=discover_ids(tags,category1,sorts,max_pages,count,existing,pause,report)
        report['discovered']=len(found)
        if dry_run:
            report['finished_at_utc']=now();report['candidate_appids']=sorted(found)
            dump(ROOT/'discover_report.json',report)
            print(json.dumps({k:v for k,v in report.items() if k not in ('diagnostics','candidate_appids')},
                             ensure_ascii=False,indent=2));return report
        consecutive=0
        for i,(aid,(sort,start,title)) in enumerate(sorted(found.items()),1):
            if limit and report['added']>=limit:break
            try:rec,skip=fetch_detail(aid,zh,pause,with_reviews)
            except Exception as e:rec,skip=None,'detail_error';report['diagnostics'].append({'appid':aid,'error':str(e)[:180]})
            if rec is None:
                report['skip_reasons'][skip]=report['skip_reasons'].get(skip,0)+1
                if skip=='detail_error':
                    report['skipped_unavailable']+=1;consecutive+=1
                    if consecutive>=8:report['stopped']='CONSECUTIVE_ERRORS';break
                elif (skip or '').startswith('type:'):report['skipped_demo_or_nongame']+=1
                else:report['skipped_unavailable']+=1
                continue
            consecutive=0
            if rec['coming_soon'] and not include_coming_soon:
                report['skipped_unreleased']+=1;continue
            if rec.get('review_status')=='fetch_failed':report['review_failed']+=1
            rec.update({'search_name':title or rec.get('name'),'cohort':f'搜索发现:{sort}',
                        'search_url':search_url(tags,category1,sort,start,count),'search_offset':start,
                        'collected_at_utc':now(),'details_fetched_at_utc':now()})
            products.append(rec);existing.add(aid);report['added']+=1
            if report['added']%save_every==0:
                dump(ROOT/'products.json',products);dump(ROOT/'discover_report.json',report)
            print(f'[detail] {i}/{len(found)} +{report["added"]} appid={aid} {rec.get("name")}',flush=True)
        dump(ROOT/'products.json',products)
        report['finished_at_utc']=now();report['catalog_after']=len(products)
        dump(ROOT/'discover_report.json',report)
        print(json.dumps({k:v for k,v in report.items() if k!='diagnostics'},ensure_ascii=False,indent=2))
        return report
    finally:
        lock.unlink(missing_ok=True)

def main():
    ap=argparse.ArgumentParser(description='Discover and merge released Steam products into products.json.')
    ap.add_argument('--tags',default='3799',help='Steam tag id filter (default 3799 = Visual Novel; "" to widen).')
    ap.add_argument('--category1',default='998',help='Steam category1 filter (default 998 = Games).')
    ap.add_argument('--sorts',default='Released_DESC,Name_ASC,Reviews_DESC,Price_ASC',
                    help='Comma-separated sort_by passes; union is de-duplicated. NOTE: Steam total_count varies by sort '
                         '(Reviews_DESC~6.5k, Released_DESC~9.3k, Name_ASC/Price_ASC~13k for tag 3799), and single-sort '
                         'paging has a depth cap, so union several sorts to approach the true full set.')
    ap.add_argument('--max-pages',type=int,default=200,help='Max pages per sort pass (default 200 = page to the end; use small values with --dry-run).')
    ap.add_argument('--count',type=int,default=100,help='Results per page (Steam caps at 100).')
    ap.add_argument('--limit',type=int,help='Cap new products added this run (default: unlimited).')
    ap.add_argument('--pause',type=float,default=1.5,help='Seconds between Steam requests.')
    ap.add_argument('--save-every',type=int,default=25,help='Checkpoint products.json every N additions.')
    ap.add_argument('--include-coming-soon',action='store_true',help='Also keep unreleased titles (default drops them).')
    ap.add_argument('--no-reviews',action='store_true',help='Skip fetching review summaries (好评数) during collection.')
    ap.add_argument('--dry-run',action='store_true',help='Only discover and count candidates; no detail fetch, no writes to products.json.')
    a=ap.parse_args()
    if a.max_pages<1 or a.count<1 or a.count>100 or a.pause<0 or a.save_every<1:
        ap.error('max-pages>=1, 1<=count<=100, pause>=0, save-every>=1')
    if a.limit is not None and a.limit<1:ap.error('limit must be positive')
    sorts=[s.strip() for s in a.sorts.split(',') if s.strip()]
    if not sorts:ap.error('at least one sort_by is required')
    report=run(a.tags,a.category1,sorts,a.max_pages,a.count,a.limit,a.pause,a.save_every,
               a.include_coming_soon,a.dry_run,with_reviews=not a.no_reviews)
    if report.get('stopped'):raise SystemExit(2)

if __name__=='__main__':main()
