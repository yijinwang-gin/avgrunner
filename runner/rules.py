"""Evidence-first inexpensive extraction. Rule output remains provisional."""
import hashlib,json,re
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

PROMPT_VERSION='taxonomy-2026-12-08-v5'
SYSTEM='仅依据正文提取具体操作、作用和原句；标签只辅助题材/设定。基础=明确以阅读/常规剧情选项为主要或全部交互；替代=其他核心交互取代常规剧情选项；复合=常规选项与其他持续核心玩法并存。仅提到选择不能确定基础；未提其他玩法不代表没有，other_core_status填不明，大类待判断。偶发小游戏不直接判复合；枪械题材不等于射击玩法，悬疑不等于推理，手机/妄想选择不等于社会博弈。每条quote为一条连续短原句，不跨节选拼接；other_core_quote须支持其他核心玩法存在、明确缺席或阅读/选项为主要交互。资料不明保留待判断及uncertain=true。常规剧情选项标剧情选择；纯阅读标线性阅读。仅输出JSON，覆盖全部AppID，每作最多6条机制、各8项题材/设定、60字摘要，不输出思考或Markdown。格式：{"products":[{"appid":整数,"primary":"基础玩法|替代玩法|复合玩法|待判断|范围外候选","choice_status":"常规选项|明确无常规选项|不明","structure_quote":"选项/结构原句或空串","other_core_status":"明确没有|明确存在|不明","other_core_quote":"支持其他核心玩法状态的原句或空串","mechanisms":[{"name":"给定词表","role":"改变分支|信息推进|行动限制|补充系统|待判断","prominence":"核心|辅助|未知","operation":"具体操作","quote":"原句"}],"themes":["题材"],"settings":["设定"],"uncertain":布尔,"summary":"摘要"}]}。'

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

def validate(output,records):
    if not isinstance(output,dict) or not isinstance(output.get('products'),list):raise ValueError('Missing products array')
    expected={d['appid']:d.get('_validation_text',request_record(d)['text']) for d in records};record_map={d['appid']:d for d in records};seen=set()
    for p in output['products']:
        if not isinstance(p,dict):raise ValueError('Invalid product object')
        aid=p.get('appid')
        if isinstance(aid,bool) or not isinstance(aid,int):raise ValueError('Invalid appid type')
        if aid not in expected or aid in seen:raise ValueError('Unknown/duplicate appid')
        seen.add(aid)
        if p.get('primary') not in ['基础玩法','替代玩法','复合玩法','待判断','范围外候选']:raise ValueError('Invalid primary class')
        if record_map[aid].get('_require_structure') or 'choice_status' in p or 'structure_quote' in p:
            status=p.get('choice_status');quote=p.get('structure_quote')
            if status not in ['常规选项','明确无常规选项','不明'] or not isinstance(quote,str):raise ValueError('Missing/invalid structure evidence')
            if p['primary'] in ['基础玩法','替代玩法','复合玩法']:
                if not contains_evidence(expected[aid],quote):raise ValueError('Structure quote is not a supplied substring')
                if status=='不明':raise ValueError('Known class requires confirmed choice status')
                if p['primary']=='替代玩法' and status!='明确无常规选项':raise ValueError('Replacement requires explicit absence of conventional choices')
                if p['primary']=='复合玩法' and status!='常规选项':raise ValueError('Compound requires evidence of conventional choices')
        if record_map[aid].get('_require_core_scope'):
            scope=p.get('other_core_status','不明');scope_quote=p.get('other_core_quote','')
            if scope not in ['明确没有','明确存在','不明'] or not isinstance(scope_quote,str):raise ValueError('Invalid other core status')
            if scope!='不明' and not contains_evidence(expected[aid],scope_quote):raise ValueError('Other core quote is not supplied evidence')
            if p['primary']=='基础玩法' and scope=='明确没有':
                explicit_base=re.search(r'kinetic novel|(?:only|pure(?:ly)?|primarily|mainly|focus|centred|centered|traditional).{0,80}(?:read|visual novel|dialogue|choice)|(?:read|visual novel|dialogue|choice).{0,80}(?:only|focus)|纯.{0,8}(?:阅读|视觉小说)|主要.{0,20}(?:阅读|剧情选项)|没有.{0,12}(?:其他玩法|额外操作)',scope_quote,re.I)
                tag_names={t.get('name_en',t.get('name','')).strip() for t in record_map[aid].get('tags',[])}
                conflicts=tag_names&{'Action','Quick-Time Events','QTE','Shooter','FPS','Third-Person Shooter','Combat','Puzzle','RPG','Simulation','Strategy','Management','Exploration'}
                if not explicit_base or conflicts:scope='不明';p['other_core_status']='不明'
            consistent=(p['primary']=='基础玩法' and scope=='明确没有') or (p['primary'] in ['替代玩法','复合玩法'] and scope=='明确存在')
            if p['primary'] in ['基础玩法','替代玩法','复合玩法'] and not consistent:
                p['primary']='待判断';p['uncertain']=True;p['classification_note']='简介不足以确认其他核心玩法范围，保留待判断'
        original=record_map[aid].get('_original_text')
        if original is None and '_validation_text' not in record_map[aid]:original=text_of(record_map[aid])
        if original is not None:
            for quote in [p.get('structure_quote',''),p.get('other_core_quote','')]+[m.get('quote','') for m in p.get('mechanisms',[]) if isinstance(m,dict)]:
                if quote and not contains_evidence(original,quote):raise ValueError('Quote joins non-adjacent excerpts or is not in the original source')
        if not isinstance(p.get('mechanisms'),list) or len(p['mechanisms'])>6:raise ValueError('Invalid mechanisms')
        for m in p['mechanisms']:
            if not isinstance(m,dict) or not isinstance(m.get('name'),str):raise ValueError('Invalid mechanism object')
            q=m.get('quote','')
            if not contains_evidence(expected[aid],q):raise ValueError('Evidence quote is not a supplied substring')
            if m.get('role') not in ['改变分支','信息推进','行动限制','补充系统','待判断']:raise ValueError('Invalid role')
        if p['primary'] in ['替代玩法','复合玩法'] and not p['mechanisms']:raise ValueError('Non-base category needs evidence')
        if record_map[aid].get('_require_core_scope'):
            other_core=[m for m in p['mechanisms'] if m.get('prominence')=='核心' and m['name'] not in ['剧情选择','线性阅读']]
            if (p['primary']=='基础玩法' and other_core) or (p['primary'] in ['替代玩法','复合玩法'] and not other_core):
                p['primary']='待判断';p['uncertain']=True;p['classification_note']='未充分确认其他核心玩法地位，保留待判断'
        if 'structure_features' in p and (not isinstance(p['structure_features'],list) or any(x not in ['基础玩法','替代玩法','复合玩法'] for x in p['structure_features'])):raise ValueError('Invalid structure features')
        for m in p['mechanisms']:
            if 'prominence' in m and m['prominence'] not in ['核心','辅助','未知']:raise ValueError('Invalid prominence')
            if 'operation' in m and not isinstance(m['operation'],str):raise ValueError('Invalid operation')
        if any(not isinstance(p.get(k),list) or len(p[k])>8 or any(not isinstance(x,str) for x in p[k]) for k in ['themes','settings']):raise ValueError('Invalid facets')
        if not isinstance(p.get('uncertain'),bool) or not isinstance(p.get('summary'),str):raise ValueError('Missing status/summary')
    if seen!=set(expected):raise ValueError('Batch omitted products')
    return output['products']
