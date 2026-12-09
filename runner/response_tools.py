"""Response decoding and schema validation shared by online execution and offline recovery."""
import json,re
from rules import validate,attach_input_context

NORMAL_FINISH={'stop','eos','eos_token','end_turn','stop_sequence','complete','completed','finished'}
BAD_FINISH={'length','max_tokens','max_output_tokens','content_filter','tool_calls','function_call','error','cancelled','canceled'}

def unwrap(response):
    if not isinstance(response,dict):raise ValueError('Response is not an object')
    if 'choices' not in response and isinstance(response.get('data'),dict):return response['data']
    return response

def content_text(value):
    if isinstance(value,str):return value
    if isinstance(value,list):return ''.join(x.get('text','') for x in value if isinstance(x,dict) and isinstance(x.get('text'),str))
    return ''

def usage_of(response):
    try:usage=unwrap(response).get('usage') or response.get('usage') or {}
    except ValueError:return {}
    if not isinstance(usage,dict):return {}
    out={}
    for key,aliases in [('prompt_tokens',['prompt_tokens','input_tokens']),('completion_tokens',['completion_tokens','output_tokens'])]:
        value=next((usage[k] for k in aliases if isinstance(usage.get(k),int) and not isinstance(usage.get(k),bool) and usage[k]>=0),None)
        if value is not None:out[key]=value
    if len(out)==2:out['total_tokens']=sum(out.values())
    return out

def response_info(response):
    try:
        body=unwrap(response);choice=(body.get('choices') or [{}])[0];message=choice.get('message') or {}
        return {'finish_reason':str(choice.get('finish_reason'))[:80],'content_chars':len(content_text(message.get('content'))),'reasoning_chars':len(content_text(message.get('reasoning_content'))),'usage':usage_of(response)}
    except (ValueError,AttributeError,TypeError):return {'finish_reason':'invalid_response','content_chars':0,'reasoning_chars':0,'usage':{}}

def decode_json(text):
    repairs=[]
    for _ in range(9):
        try:return json.loads(text),repairs
        except json.JSONDecodeError as exc:
            if len(repairs)>=8:break
            # Only remove a syntactically orphaned key repeated immediately with a colon.
            if exc.msg=="Expecting ':' delimiter" and text[exc.pos:exc.pos+1]==',':
                before=re.search(r'([,{])\s*("(?:[^"\\]|\\.)*")\s*$',text[:exc.pos])
                after=re.match(r',\s*("(?:[^"\\]|\\.)*")\s*:',text[exc.pos:])
                if before and after and json.loads(before[2])==json.loads(after[1]):
                    text=text[:before.start(2)]+text[exc.pos+1:];repairs.append('removed orphaned duplicate key');continue
            # Tokenize strings first so text inside a quotation is never rewritten.
            tokens=list(re.finditer(r'"(?:[^"\\]|\\.)*"|[^\s]',text))
            trailing=next((a for a,b in zip(tokens,tokens[1:]) if a[0]==',' and b[0] in ('}',']')),None)
            if trailing:
                text=text[:trailing.start()]+text[trailing.end():];repairs.append('removed trailing comma');continue
            raise ValueError('INVALID_JSON: line '+str(exc.lineno)+' column '+str(exc.colno)) from exc
    raise ValueError('INVALID_JSON: repair limit exceeded')

def parse_response(response,records,allowed):
    body=unwrap(response)
    if body.get('error'):raise ValueError('API_ERROR: response contains an error object')
    choices=body.get('choices')
    if not isinstance(choices,list) or not choices or not isinstance(choices[0],dict):raise ValueError('INVALID_RESPONSE: choices missing')
    choice=choices[0];reason=choice.get('finish_reason');normalized=str(reason).lower() if reason is not None else ''
    if normalized in BAD_FINISH:raise ValueError('INCOMPLETE_RESPONSE: finish_reason='+normalized)
    if normalized and normalized not in NORMAL_FINISH:raise ValueError('UNKNOWN_FINISH_REASON: '+normalized[:80])
    message=choice.get('message') or {}
    if not isinstance(message,dict):raise ValueError('INVALID_RESPONSE: message is not an object')
    text=content_text(message.get('content')).strip()
    if not text:raise ValueError('EMPTY_CONTENT: inspect reasoning_chars and finish_reason')
    if text.startswith('```'):
        match=re.fullmatch(r'```(?:json)?\s*([\s\S]*?)\s*```',text,re.I)
        if not match:raise ValueError('INVALID_JSON: incomplete code fence')
        text=match[1]
    payload,repairs=decode_json(text)
    if not isinstance(payload,dict) or not isinstance(payload.get('products'),list):raise ValueError('INVALID_JSON_SCHEMA: products missing')
    expected={d['appid']:d for d in records};grouped={};errors={};valid={}
    for p in payload['products']:
        if not isinstance(p,dict) or not isinstance(p.get('appid'),int) or p['appid'] not in expected:raise ValueError('UNKNOWN_APPID: batch contains an unexpected product')
        grouped.setdefault(p['appid'],[]).append(p)
    for aid,d in expected.items():
        try:
            items=grouped.get(aid,[])
            if len(items)!=1:raise ValueError('MISSING_OR_DUPLICATE_APPID')
            p=validate({'products':items},[d])[0]
            if any(m['name'] not in allowed for m in p['mechanisms']):raise ValueError('Mechanism name outside codebook')
            valid[aid]=attach_input_context(p,d)
        except (ValueError,TypeError,KeyError) as exc:errors[aid]=str(exc)
    warnings=(['finish_reason missing; complete JSON and schema validated'] if not normalized else [])
    if repairs:warnings.append('JSON_SYNTAX_REPAIRED: '+'; '.join(repairs))
    return valid,errors,('; '.join(warnings) or None)
