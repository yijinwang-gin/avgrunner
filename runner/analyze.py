"""Rule candidates, inherited manual labels, real tag clustering and cross-tabs."""
import collections,datetime,json,math,pathlib,re
from rules import extract,VERSION,attach_input_context
ROOT=pathlib.Path(__file__).resolve().parent
MECHANIC_TAGS={'Choices Matter','Multiple Endings','Point & Click','Puzzle','Investigation','Typing','Interactive Fiction','Choose Your Own Adventure','Exploration','Dialogue Heavy','Nonlinear','Simulation','Strategy','RPG','CRPG','JRPG','Management','Card Battler','Card Game','Deckbuilding','Dice','Tabletop','Turn-Based Combat','Turn-Based Tactics','Turn-Based Strategy','Strategy RPG','Tactical RPG','Turn-Based','Action','Action-Adventure','Action RPG','Roguelike','Roguelite','Hidden Object','Escape Room','Word Game','Life Sim','Dating Sim','Shop Keeper','Crafting','Survival','Open World','Resource Management','Time Management','Colony Sim','Walking Simulator','QTE','Clicker','Idle'}
THEME_TAGS={'Mystery','Detective','Horror','Psychological Horror','Romance','Sci-fi','Cyberpunk','Fantasy','Dark Fantasy','Comedy','Dark Comedy','Dark Humor','Historical','Crime','Supernatural','Military','Political','Space','Dystopian','Artificial Intelligence','Superhero','Vampires','Pirates','Werewolves','Post-apocalyptic','School','Time Travel','Lovecraftian','Noir','Thriller','Zombies','Demons','LGBTQ+','Otome'}
STYLE_TAGS={'Anime','Pixel Graphics','2D','3D','FMV','Cinematic','Hand-drawn','Realistic','Cartoony','Stylized','Retro','Comic Book','Cute','Colorful','Minimalist','Text-Based','Beautiful','Surreal','Abstract','Voxel'}
DROP={'Visual Novel','Story Rich','Singleplayer','Indie','Adventure','Casual','Free to Play','Great Soundtrack','Soundtrack','Atmospheric','Nudity','Sexual Content','Mature','Violent','Gore'}

def primary_manual(c,aid):
    code=c['primary_code']
    if aid in [716500,1035990,3884860]:return '复合玩法'
    if code=='M01' or aid==648100:return '基础玩法'
    if code in ['M02','M03','M06'] or aid in [368370,491950,3224600,787480,413410,2739630]:return '替代玩法'
    if code in ['M04','M05','M07','M08','M09']:return '复合玩法'
    return '待判断' if code=='U01' else '范围外候选'

def cluster_tags(D):
    import numpy as np
    from scipy.cluster.hierarchy import linkage,fcluster
    from scipy.spatial.distance import squareform
    sets={d['appid']:{t['name'].strip() for t in d.get('tags',[])} for d in D};freq=collections.Counter(t for ts in sets.values() for t in ts)
    minfreq=max(5,math.ceil(len(D)*.015));pairs=[]
    allowed=(MECHANIC_TAGS|THEME_TAGS|STYLE_TAGS)-DROP
    tags=sorted(t for t in freq if t in allowed and freq[t]>=minfreq)
    for i,a in enumerate(tags):
        for b in tags[i+1:]:
            n=sum(a in ts and b in ts for ts in sets.values());union=freq[a]+freq[b]-n
            if n>=5:pairs.append({'a':a,'b':b,'count':n,'jaccard':round(n/union,4),'lift':round(n*len(D)/freq[a]/freq[b],3)})
    clusters=[]
    for dimension,allowed_dim in [('玩法标签',MECHANIC_TAGS),('题材与设定标签',THEME_TAGS),('表现形式标签',STYLE_TAGS)]:
        tt=sorted(t for t in tags if t in allowed_dim)
        if len(tt)<2:continue
        matrix=np.zeros((len(tt),len(tt)))
        for i,a in enumerate(tt):
            for j,b in enumerate(tt[:i]):
                n=sum(a in ts and b in ts for ts in sets.values());matrix[i,j]=matrix[j,i]=1-n/(freq[a]+freq[b]-n)
        labels=fcluster(linkage(squareform(matrix),method='average'),t=.7,criterion='distance')
        for group in sorted(set(labels)):
            members=[t for t,g in zip(tt,labels) if g==group]
            if len(members)<2:continue
            members.sort(key=lambda t:(-freq[t],t));ids=[aid for aid,ts in sets.items() if len(ts&set(members))>=2]
            clusters.append({'id':f'cluster-{len(clusters)+1}','dimension':dimension,'tags':members,'label':' / '.join(members[:3]),'count':len(ids),'appids':ids,'membership':'至少命中该簇2个标签；作品可跨簇'})
    return {'method':'标签二元共现 → Jaccard距离 → 平均连接层次聚类；按玩法、题材设定、表现形式分别运行','min_tag_frequency':minfreq,'distance_cut':.7,'excluded_generic_tags':sorted(DROP),'tag_frequencies':dict(freq.most_common()),'clusters':clusters,'strong_pairs':sorted(pairs,key=lambda p:(-p['jaccard'],-p['count']))[:60],'unmapped_tags':dict((t,n) for t,n in freq.most_common() if t not in allowed and t not in DROP)}

def main():
    D=json.loads((ROOT/'products.json').read_text(encoding='utf-8-sig'));cal={d['appid']:d for d in json.loads((ROOT/'calibration_50.json').read_text(encoding='utf-8-sig'))};models=json.loads((ROOT/'model_results.json').read_text(encoding='utf-8-sig')) if (ROOT/'model_results.json').exists() else {}
    supplemental=json.loads((ROOT/'supplemental_sources.json').read_text(encoding='utf-8-sig')) if (ROOT/'supplemental_sources.json').exists() else {}
    agreement=[]
    for d in D:
        if str(d['appid']) in supplemental:d['supplemental']=supplemental[str(d['appid'])]
        r=extract(d);d['rule_candidate']=r
        d['themes']=r['themes'];d['settings']=r['settings']
        d['classification']={'primary':r['primary'],'status':'规则候选','engine':'rules','mechanisms':r['mechanisms'],'summary':d.get('short_description','')[:220]}
        if d['appid'] in cal:
            c=cal[d['appid']]['mechanism_classification'];p=primary_manual(c,d['appid'])
            agreement.append({'appid':d['appid'],'name':d['name'],'manual':p,'rule':r['primary'],'same':p==r['primary']})
            d['classification']={'primary':p,'status':'沿用人工初分','engine':'inherited_manual','mechanisms':r['mechanisms'],'manual_subtype':c['subtype'],'manual_evidence':c['evidence_quote'],'summary':c['interpretation'],'note':'三大类由前轮细分类映射；机制词条的规则候选仍单独标识。'}
        d.pop('classification_attempt',None)
        m=models.get(str(d['appid']))
        if m and m.get('validation')=='failed':d['classification_attempt']={'status':'failed','error':m.get('error','Unknown failure'),'response_info':m.get('response_info',{})}
        if m and m.get('source_hash')==d.get('source_hash') and m.get('validation')=='passed':
            o=attach_input_context(dict(m['output']),d) if not m['output'].get('input_context') else m['output'];d['classification']={**o,'uncertain':bool(o.get('uncertain') or m.get('needs_review')),'engine':'model','status':'模型标注（低置信或警告）' if m.get('needs_review') else '模型标注（未人工审查）','model':m['model'],'prompt_version':m.get('prompt_version'),'quality_review_attempt':m.get('review_attempt')}
            d['themes']=[{'name':x,'basis':'model'} for x in o['themes']];d['settings']=[{'name':x,'basis':'model'} for x in o['settings']]
        elif d.get('supplemental',{}).get('primary'):
            s=d['supplemental'];d['classification']={'primary':s['primary'],'status':'补充来源初分','engine':'supplemental_manual','mechanisms':[{**x,'source_url':s['source_url']} for x in s['mechanisms']],'summary':s['summary']}
        ys=re.findall(r'\b(?:19|20)\d{2}\b',d.get('steam_release_date',''));d['year']=int(ys[-1]) if ys else None
        d['pool']='补充校准池' if d.get('visual_novel_rank') is None and d.get('cohort')=='已知机制校准' else 'VN标签候选池'
        d['release_status']='未发售' if d.get('coming_soon') else '已发售'
    released=[d for d in D if not d.get('coming_soon')]
    tag=cluster_tags([d for d in released if d.get('tags')]);tag['analysis_universe']=len(released)
    counts=collections.Counter(d['classification']['primary'] for d in D);statuses=collections.Counter(d['classification']['status'] for d in D)
    mechanisms=collections.Counter();cross=collections.Counter();primarythemes=collections.Counter();yearcat=collections.Counter()
    for d in D:
        names={m['name'] for m in d['classification'].get('mechanisms',[])}
        for name in names:
            mechanisms[name]+=1
            for t in {t['name'] for t in d['themes']}:cross[(name,t)]+=1
        for t in {t['name'] for t in d['themes']}:primarythemes[(d['classification']['primary'],t)]+=1
        if d['year']:yearcat[(d['year'],d['classification']['primary'])]+=1
    benchmarks=[]
    for p in ['基础玩法','替代玩法','复合玩法']:
        # Review language is held constant in the ranking.
        eligible=[d for d in D if d['classification']['primary']==p and d.get('review_summary',{}).get('scope')=='english_language']
        eligible.sort(key=lambda d:-d['review_summary']['total_reviews'])
        benchmarks.append({'primary':p,'metric':'英语评价数；不是销量','appids':[d['appid'] for d in eligible[:5]]})
    summary={'n':len(D),'released_count':len(released),'upcoming_count':len(D)-len(released),'metadata_success':sum(bool(d.get('tags') and d.get('about_the_game')) for d in D),'supplemented_count':sum(bool(d.get('supplemental')) for d in D),'year_min':min(d['year'] for d in released if d['year']),'year_max':max(d['year'] for d in released if d['year']),'primary_counts':dict(counts),'status_counts':dict(statuses),'mechanism_candidate_counts':dict(mechanisms.most_common()),'mechanism_theme_cross':[{'mechanism':a,'theme':b,'count':n} for (a,b),n in cross.most_common(40)],'primary_theme_cross':[{'primary':a,'theme':b,'count':n} for (a,b),n in primarythemes.most_common()],'year_primary':[{'year':a,'primary':b,'count':n} for (a,b),n in sorted(yearcat.items())],'benchmarks':benchmarks,'model_api_calls':0,'rules_manual_agreement':{'n':len(agreement),'same':sum(a['same'] for a in agreement),'mismatches':[a for a in agreement if not a['same']],'note':'仅与上轮人工初分作一致性对照，不是独立准确率测评。'},'caveat':'确定性混合样本，不推算市场总体；规则候选不等于模型/人工核验。'}
    summary['model_valid_products']=sum(d.get('classification',{}).get('engine')=='model' for d in D)
    summary['model_failed_products']=sum(d.get('classification_attempt',{}).get('status')=='failed' for d in D)
    usage=ROOT/'usage.jsonl'
    if usage.exists():
        entries=[json.loads(s) for s in usage.read_text(encoding='utf-8-sig').splitlines() if s.strip()]
        summary['model_api_calls']=sum(e.get('status')=='reserved' for e in entries) or sum(e.get('status')=='received' for e in entries)
    for name,data in [('catalog.json',D),('analysis.json',summary),('tag_clusters.json',tag)]: (ROOT/name).write_text(json.dumps(data,ensure_ascii=False,indent=2), encoding='utf-8')
    print(json.dumps({k:v for k,v in summary.items() if k not in ['mechanism_theme_cross','primary_theme_cross','year_primary','benchmarks','rules_manual_agreement']},ensure_ascii=False,indent=2))

if __name__=='__main__':main()
