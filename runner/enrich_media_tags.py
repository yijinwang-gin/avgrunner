"""Reuse cached store image metadata; localize tags by Steam tag IDs."""
import json,pathlib
ROOT=pathlib.Path(__file__).resolve().parent
def main():
    tags=json.loads((ROOT/'tags_zh_0.json').read_text(encoding='utf-8-sig'));zh={int(t['tagid']):t['name'] for t in tags}
    records={}
    for p in (ROOT/'raw').glob('*.json'):
        if not len(p.stem)==20:continue
        o=json.loads(p.read_text(encoding='utf-8-sig'))
        if '/api/appdetails?' not in o.get('url',''):continue
        try:
            for appid,v in json.loads(o['body']).items():
                if v.get('success'):records[int(appid)]=v['data']
        except (ValueError,AttributeError):continue
    D=json.loads((ROOT/'catalog.json').read_text(encoding='utf-8-sig'));names={};screens=0
    for d in D:
        data=records.get(d['appid'],{})
        previous=d.get('images',{})
        d['images']={**previous,'cover':data.get('header_image') or data.get('capsule_image') or previous.get('cover'),'capsule':data.get('capsule_image') or previous.get('capsule'),'screenshots':[{'id':s.get('id'),'thumbnail':s.get('path_thumbnail'),'full':s.get('path_full')} for s in data.get('screenshots',[])] or previous.get('screenshots',[]),'source_url':d['details_source_url']}
        screens+=len(d['images']['screenshots'])
        for t in d.get('tags',[]):
            t['name_en']=t['name'].strip();t['name_zh']=zh.get(t['tagid'],t['name_en']);names[t['name_en']]=t['name_zh']
    T=json.loads((ROOT/'tag_clusters.json').read_text(encoding='utf-8-sig'))
    for c in T['clusters']:c['tags_zh']=[names.get(t,t) for t in c['tags']];c['label_zh']=' / '.join(c['tags_zh'][:3])
    out={'products':D,'analysis':json.loads((ROOT/'analysis.json').read_text(encoding='utf-8-sig')),'clusters':T,'tag_translations':names,'metadata':{'version':'2026-12-07-images-zh-v1','products':len(D),'covers':sum(bool(d['images']['cover']) for d in D),'screenshots':screens,'unique_tags':len(names),'localized_tags':sum(t in names and names[t]!=t for t in names),'tag_translation_source':'https://store.steampowered.com/tagdata/populartags/schinese','image_source':'Steam store appdetails; original CDN image URLs retained','hy_calls':json.loads((ROOT/'analysis.json').read_text(encoding='utf-8-sig')).get('model_api_calls',0)}}
    for name in ['run_report.json','recovery_report.json']:
        report=ROOT/name
        if report.exists():out['metadata'][name.replace('.json','')]=json.loads(report.read_text(encoding='utf-8-sig'))
    out['metadata']['model_valid_products']=out['analysis'].get('model_valid_products',0)
    out['metadata']['model_failed_products']=out['analysis'].get('model_failed_products',0)
    out['metadata']['classification_export_ready']=bool(out['metadata']['model_valid_products']) if out['metadata']['hy_calls'] or out['metadata'].get('recovery_report') else True
    (ROOT/'atlas_payload.json').write_text(json.dumps(out,ensure_ascii=False,indent=2), encoding='utf-8');print(json.dumps(out['metadata'],ensure_ascii=False,indent=2))
if __name__=='__main__':main()
