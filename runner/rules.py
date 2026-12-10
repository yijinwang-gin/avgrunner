"""Evidence-first inexpensive extraction. Rule output remains provisional."""
import hashlib,json,pathlib,re
from interaction_quality import validate_facts,apply_quality
VERSION='rules-2026-12-07-v1'
THEMES={'Mystery':'悬疑','Detective':'侦探','Horror':'恐怖','Psychological Horror':'心理恐怖','Romance':'恋爱','Sci-fi':'科幻','Cyberpunk':'赛博朋克','Fantasy':'奇幻','Dark Fantasy':'黑暗奇幻','Comedy':'喜剧','Dark Comedy':'黑色喜剧','Historical':'历史','Crime':'犯罪','Supernatural':'超自然','Military':'军事','Political':'政治'}
SETTINGS={'Time Travel':'时间旅行','Space':'太空','Dystopian':'反乌托邦','Artificial Intelligence':'人工智能','Superhero':'超级英雄','Vampires':'吸血鬼','Pirates':'海盗','Werewolves':'狼人','Post-apocalyptic':'末世','School':'校园'}
RULES=[
 ('手机触发','替代玩法','改变分支',r'phone trigger|cellphone.{0,80}(?:answer|ignore)'),
 ('妄想触发','替代玩法','改变分支',r'pick your delusions|choose to explore disturbing nightmares'),
 ('饮品影响叙事','替代玩法','改变人物／剧情',r'branches are determined not by the dialogue options|through the drinks you prepare|drinks you serve can change|mix the perfect cocktail to manipulate'),
 ('占卜卡制作','替代玩法','改变人物／剧情',r'craft unique divination cards'),
 ('信息提交','替代玩法','改变人物／剧情',r'information you (?:supply|provide|submit).{0,100}consequences'),
 ('文书裁决','替代玩法','规则裁决',r'documents provided by travelers|do some paperwork'),
 ('词语组合','替代玩法','信息解锁',r'actively combine words|combine words together'),
 ('信息检索','替代玩法','信息获取',r'search the video database|search.{0,30}(?:database|keywords)'),
 ('证据辩论','替代玩法','推理推进',r'(?:right|present|submit|pieces of).{0,30}evidence|dissect.{0,30}statements|courtroom adventure'),
 ('身份讨论／投票','复合玩法','推理推进',r'social deduction|vote to put them into cold sleep'),
 ('空间探索','复合玩法','探索推进',r'point.?[ &-]?(?:and|&)?.?click|explor(?:e|ation).{0,35}(?:world|town|map|room|city|venue)|freely explor'),
 ('解谜','复合玩法','解谜推进',r'\bpuzzles?\b|escape.the.room|solve.{0,30}riddles'),
 ('语言破译','复合玩法','信息获取',r'translate.{0,40}hieroglyph|wrong translation'),
 ('植物鉴定','复合玩法','知识应用',r'identif(?:y|ying).{0,30}plant'),
 ('资源／时间分配','复合玩法','行动限制',r'resource management|survival mechanics|quests restricted by in.game time|assign.{0,50}dice|dice.{0,50}(?:assign|choose what to do)'),
 ('人员派遣','复合玩法','行动配置',r'deploy the right|dispatch.{0,40}(?:heroes|team)|manage your roster'),
 ('骰子检定','复合玩法','数值检定',r'dice rolls?|roll (?:the )?dice'),
 ('战斗','复合玩法','战斗系统',r'turn.based.{0,30}(?:combat|battl|tactic)|top.down action|card.battling|combat phase|immersive combat|tactical combat'),
 ('卡牌构筑','复合玩法','构筑系统',r'flexible deckbuilding|deck.building|build a deck'),
 ('经营管理','复合玩法','经营系统',r'(?:resource|business|shop|tavern|restaurant|farm|economic) management|manage.{0,30}(?:economy|business|restaurant|shop)'),
 ('训练竞赛','复合玩法','养成系统',r'in.depth training system|participate in.and win.as many races'),
 ('独立纸牌小游戏','复合玩法','补充小游戏',r'kabufuda solitaire'),
 ('小游戏','复合玩法','补充小游戏',r'mini.?games|小游戏'),
 ('QTE','复合玩法','操作反馈',r'quick.time events?|\bQTEs?\b'),
]
NEG_MANAGEMENT=re.compile(r'not a management game|no tavern management|no economy|没有.{0,8}经营',re.I)

def text_of(d):return d.get('short_description','')+'\n'+d.get('about_the_game','')+'\n'+d.get('supplemental',{}).get('text','')
def extract(d):
    text=text_of(d);tags={t['name'].strip() for t in d.get('tags',[])};signals=[]
    for name,category,role,pat in RULES:
        if name=='经营管理' and NEG_MANAGEMENT.search(text):continue
        m=re.search(pat,text,re.I|re.S)
        if m:
            left=max(text.rfind('\n',0,m.start()),text.rfind('. ',0,m.start()))+1
            right=text.find('\n',m.end());right=right if right>=0 else min(len(text),m.end()+180)
            excerpt=text[max(left,m.start()-100):min(right,m.end()+180)].strip()
            source=d.get('supplemental',{}).get('source_url') if m[0] in d.get('supplemental',{}).get('text','') else d.get('details_source_url',d.get('store_url'))
            signals.append({'name':name,'category_signal':category,'role':role,'quote':m[0],'context':excerpt,'source_url':source})
    cats={s['category_signal'] for s in signals}
    explicit=bool(re.search(r'choice.driven|dialogue (?:choices|options)|making choices|multiple endings|branching (?:story|narrative)|static visual novel|novel for the user to read|kinetic novel',text,re.I))
    primary_hint='复合玩法' if '复合玩法' in cats else '替代玩法' if '替代玩法' in cats else '基础玩法' if explicit else '待判断'
    primary='待判断'  # Regex signals recall evidence; they cannot settle product structure.
    exclusions=bool(re.search(r'(?:hidden cats|find the cats|100 adorable cats)',text,re.I) and re.search(r'color by numbers',text,re.I))
    if exclusions:primary='范围外候选'
    settings=[{'name':label,'basis':'tag:'+tag} for tag,label in SETTINGS.items() if tag in tags]
    if re.search(r'time loop|repeatedly play through.{0,10}loops|stuck in.{0,30}loop',text,re.I):settings.append({'name':'时间循环','basis':'description'})
    return {'engine':'rules','version':VERSION,'status':'规则候选，未语义复核','primary':primary,'primary_hint':primary_hint,'mechanisms':signals,'themes':[{'name':label,'basis':'tag:'+tag} for tag,label in THEMES.items() if tag in tags],'settings':settings,'needs_model':True,'reason':'证据匹配只负责召回；大类与耦合关系需模型/人工判读'}

PROMPT_VERSION='taxonomy-2026-12-10-v10-three-class'
PRIMARY_CLASSES=('基础玩法','替代玩法','复合玩法')
DIRECTIONS=('阅读与选择','探索与解谜','模拟与经营','养成与策略','战斗与操作')
SYSTEM='根据输入资料理解游戏核心交互。基础=阅读推进和常规剧情选项为主；替代=其他核心交互取代常规剧情选项，包括手机回复、调饮等分支操作，不要求独立玩法循环；复合=常规选项与其他持续核心玩法并存。目标是快速准确给出最合理分类：综合简介、正文、标签和补充资料，允许有依据的语义推断，不要求资料逐项声明其他玩法不存在。普通阅读或常规选择主导且没有其他核心结构信号时判基础；手机、调饮等操作承担主要分支时判替代；常规选项与持续核心玩法均为核心时判复合。普通选项或对话仅仅出现不等于核心，阅读本身也不等于常规剧情选项；多种结构并存时按主要推进和分支操作判断，不按机制数量判断。每款必须从基础玩法、替代玩法、复合玩法中选择最合理的一类；输入已预先筛选为研究范围，即使资料不足或存在局部矛盾也要给出最可能大类，不输出待判断或范围外候选。资料不足时将uncertain设为true，但不得因此改变或省略大类。偶发小游戏不直接判复合。题材与玩法分开：枪械题材不等于射击操作，悬疑不等于推理，手机/妄想选择不等于社会博弈。机制参考词表不是封闭名单：无合适名称时给出简短明确的新机制名和玩家操作，不强塞其他机制、不用题材命名。记录有资料支持的有效机制，同义操作不重复，通用存档/菜单/设置不算研究机制，不为凑标签增加条目。每条机制给directions数组，从阅读与选择、探索与解谜、模拟与经营、养成与策略、战斗与操作中选择，可多选；不适合任何方向时用[]，不能强塞。机制地位分别标核心/辅助/未知，辅助百科不等于核心推理解谜。只输出分类、具体操作和简短理解理由，不抄原句、不输出引文或编造来源；资料和链接由程序关联。仅输出JSON，覆盖全部AppID，不设六条机制的截断目标，题材与设定分别只选最主要的0—3项独立概念，不能为凑满而增加，也不能拼接成校园恋爱/科幻悬疑等复合标签。格式：{"products":[{"appid":整数,"primary":"基础玩法|替代玩法|复合玩法","classification_reason":"80字内说明分类理由或不确定原因","mechanisms":[{"name":"标准或新机制名称","directions":["方向名称"],"role":"改变分支|信息推进|行动限制|补充系统|待判断","prominence":"核心|辅助|未知","operation":"简短描述玩家做什么"}],"themes":["题材"],"settings":["设定"],"uncertain":布尔,"summary":"60字内中文概述"}]}。常规剧情选项标剧情选择，纯阅读标线性阅读，不输出思考或Markdown。'

FACT_SYSTEM='先识别玩家主要操作，再综合分类，最后在本次回答内自检并直接输出修正后的结果。每产品增加interaction_facts，包含in_scope、regular_choices、replacement_interaction、independent_gameplay，每项为{"status":"yes|no|unknown","basis":"40字内概括直接依据或语义推断"}。可以根据整体结构判断yes/no，纯未提及可填unknown；unknown不自动否决已有主要结构。选择重要、多结局标签可辅助判断但不单独证明常规选项，须结合具体操作；普通对话不是剧情选项。每条机制增加structure_role="reading|regular_choice|replaces_choices|independent_loop|support|unknown"和简短basis：阅读推进用reading，可为核心；百科和偶发小游戏用support且为辅助；手机/调饮用replaces_choices，不要求独立循环。保留主要阅读，不为消除检查冲突而删除或降为辅助。描述做到资料支持的粒度，不补造具体步骤。classification_reason用一句话直接说明主要玩法与类别，避免反复写未明确、无法证明等防御性描述。每产品增加quality_review={"decision":"confirmed|corrected|insufficient","issues":["仅未解决的关键结构矛盾"],"reason":"30字内自检结论"}；正常结果issues=[]、uncertain=false。主要操作难以识别或关键结构冲突未解时可标insufficient并将uncertain设为true，但仍必须从基础、替代、复合中给出最可能大类，不能输出待判断。'
REVIEW_SYSTEM='这是旧任务的独立复核阶段。重新读取原始text和tags，纠正draft中classification与交互结构的实际冲突；draft不是资料来源。综合推断最合理类别，不因缺少否定陈述或局部unknown省略大类。保留核心阅读，用reading；辅助工具不升核心。输出完整修正JSON、interaction_facts、机制structure_role/basis、quality_review。已解决问题不要留issues；即使仍有不确定也只能标insufficient和uncertain，必须在基础、替代、复合中保留最可能大类。'
def facet_vocabulary():
    p=pathlib.Path(__file__).resolve().parent.parent/'lib'/'facet-taxonomy.json'
    if not p.exists():return ''
    data=json.loads(p.read_text(encoding='utf-8-sig'))
    return '\n题材代表词：'+','.join(x['name'] for x in data['themes'])+'；设定代表词：'+','.join(x['name'] for x in data['settings'])+'。优先独立标准概念，缺匹配可用明确新词但每维不超过3项；人物名、单一事件、具体地名留内容说明。'
SYSTEM+= '\n'+FACT_SYSTEM+facet_vocabulary()
def normalize_model_facets(product):
    path=pathlib.Path(__file__).resolve().parent.parent/'lib'/'facet-taxonomy.json'
    if not path.exists():return
    taxonomy=json.loads(path.read_text(encoding='utf-8-sig'));result={'themes':[],'settings':[]}
    for source in ('themes','settings'):
        for label in product[source]:
            matched=False
            for dimension in ('themes','settings'):
                for group in taxonomy[dimension]:
                    if any(term.lower() in label.lower() for term in group['terms']):
                        result[dimension].append(group['name']);matched=True
            if not matched:result[source].append(label)
    for dimension,values in result.items():
        values=list(dict.fromkeys(values))
        if len(values)>3:raise ValueError('Too many independent facets after normalization: '+dimension)
        product[dimension]=values

def normalize_evidence(text):return re.sub(r'\s+',' ',text).strip()
def contains_evidence(source,quote):return isinstance(quote,str) and bool(normalize_evidence(quote)) and normalize_evidence(quote) in normalize_evidence(source)

def compact(d,max_chars=6500):
    text=text_of(d)
    if len(text)<=max_chars:return text.strip()
    # Preserve short intro + mechanics-bearing sentences + ending, instead of blindly
    # keeping only the beginning, which is often plot synopsis.
    parts=re.split(r'(?<=[.!?。])\s+|\n',text)
    pat=r'gameplay|mechanic|feature|choice|puzzle|dice|resource|management|combat|system|craft|mix|explor|玩法|系统|选项|解谜|经营|战斗'
    chosen=[]
    for s in parts:
        if re.search(pat,s,re.I) and s.strip() and s not in chosen:chosen.append(s)
    focused='\n[节选分隔]\n'.join(chosen)
    short=d.get('short_description','')
    raw=short+'\n'+focused
    if len(raw)<max_chars:raw+='\n'+d.get('about_the_game','')[:max_chars-len(raw)]
    return raw[:max_chars]

def request_record(d):
    return {'appid':d['appid'],'name':d['name'],'tags':[t['name'].strip() for t in d.get('tags',[])],'text':compact(d)}

def cache_key(records,profile):
    payload={'prompt':PROMPT_VERSION,'profile':profile,'records':[request_record(d) for d in records]}
    return hashlib.sha256(json.dumps(payload,ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def input_sources(record):
    """Source links are attached by code, never accepted from model output."""
    sources=record.get('_input_sources')
    if sources is None:
        sources=[]
        url=record.get('store_url') or record.get('details_source_url')
        if url:sources.append({'label':'Steam商店资料','url':url})
        extra=record.get('supplemental') or {}
        if extra.get('source_url'):sources.append({'label':extra.get('source_type') or '补充资料','url':extra['source_url']})
    clean=[];seen=set()
    for source in sources:
        if not isinstance(source,dict):continue
        url=source.get('url')
        if not isinstance(url,str) or not url.startswith(('https://','http://')) or url in seen:continue
        seen.add(url);clean.append({'label':str(source.get('label','参考资料')),'url':url})
    return clean

def attach_input_context(product,record):
    text=record.get('_validation_text')
    if text is None:text=request_record(record)['text']
    product['input_context']={'text':text,'sources':input_sources(record),'source_hash':record.get('source_hash'),'association':'program_attached_input','classification_verified':False}
    return product

def validate(output,records):
    """Validate schema and IDs only; semantic decisions are model annotations."""
    if not isinstance(output,dict) or not isinstance(output.get('products'),list):raise ValueError('Missing products array')
    expected={d['appid'] for d in records};byid={d['appid']:d for d in records};seen=set()
    for p in output['products']:
        if not isinstance(p,dict):raise ValueError('Invalid product object')
        aid=p.get('appid')
        if isinstance(aid,bool) or not isinstance(aid,int) or aid not in expected or aid in seen:raise ValueError('Unknown/duplicate appid')
        seen.add(aid);record=byid[aid]
        allowed_primary=PRIMARY_CLASSES if record.get('_three_class_classification') else PRIMARY_CLASSES+('待判断','范围外候选')
        if p.get('primary') not in allowed_primary:raise ValueError('Invalid primary class')
        if not isinstance(p.get('mechanisms'),list):raise ValueError('Invalid mechanisms')
        for m in p['mechanisms']:
            if not isinstance(m,dict) or not isinstance(m.get('name'),str) or not m['name'].strip() or len(m['name'].strip())>80:raise ValueError('Invalid mechanism object')
            m['name']=m['name'].strip()
            if 'directions' in m:
                if not isinstance(m['directions'],list) or any(not isinstance(x,str) or x not in DIRECTIONS for x in m['directions']):raise ValueError('Invalid mechanism directions')
                m['directions']=list(dict.fromkeys(m['directions']))
                if not isinstance(m.get('operation'),str) or not m['operation'].strip():raise ValueError('Missing operation for direction annotation')
            if m.get('role') not in ['改变分支','信息推进','行动限制','补充系统','待判断']:raise ValueError('Invalid role')
            if 'prominence' in m and m['prominence'] not in ['核心','辅助','未知']:raise ValueError('Invalid prominence')
            if 'operation' in m and not isinstance(m['operation'],str):raise ValueError('Invalid operation')
            # Legacy quotations must not appear as verified source excerpts.
            for key in ('quote','context','source_url'):m.pop(key,None)
        for key in ('structure_quote','other_core_quote','input_context'):p.pop(key,None)
        if any(not isinstance(p.get(k),list) or len(p[k])>8 or any(not isinstance(x,str) for x in p[k]) for k in ['themes','settings']):raise ValueError('Invalid facets')
        if not isinstance(p.get('uncertain'),bool) or not isinstance(p.get('summary'),str):raise ValueError('Missing status/summary')
        if 'classification_reason' in p and not isinstance(p['classification_reason'],str):raise ValueError('Invalid classification reason')
        p.setdefault('classification_reason',p.get('summary',''))
        record=byid[aid];required=bool(record.get('_require_interaction_facts'));review=bool(record.get('_require_quality_review'))
        if required:
            for key in ('themes','settings'):
                values=list(dict.fromkeys(x.strip() for x in p[key] if x.strip()))
                if len(values)>3:raise ValueError('Too many representative facets: '+key)
                p[key]=values
            normalize_model_facets(p)
        decisive=bool(record.get('_decisive_classification'))
        if decisive:
            for m in p['mechanisms']:
                if m.get('structure_role')=='support' and m['name'] in ('线性阅读','视觉小说阅读','阅读推进'):
                    m['structure_role']='reading'
        issues=validate_facts(p,require=required,require_review=review,decisive=decisive)
        apply_quality(p,issues,require_review=review,decisive=decisive)
        if p.get('quality_checks') is not None:
            p['quality_checks']['review_mode']=record.get('_quality_review_mode','independent' if review else 'none')
    if seen!=expected:raise ValueError('Batch omitted products')
    return output['products']
