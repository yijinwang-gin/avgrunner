"""Adjust an existing private profile without reading, replacing or printing API keys."""
import argparse,json,pathlib,time
ROOT=pathlib.Path(__file__).resolve().parent

def configure(path,model,tier='cheap',timeout=600,output_reservation=65536):
    if not path.exists():raise ValueError('缺少model_profiles.json，请先从example复制并在本机填写接口地址；此工具不会猜测内部接口。')
    data=json.loads(path.read_text(encoding='utf-8-sig'))
    profile=data[tier]
    if not profile.get('endpoint'):raise ValueError('先在本机配置endpoint；尚未修改文件。')
    options=profile.get('body_options') or {}
    if not isinstance(options,dict):raise ValueError('body_options必须为对象；尚未修改文件。')
    options=dict(options)
    # Remove the previous no_think override and defer to provider defaults.
    for key in ('reasoning_effort','thinking','enable_thinking'):options.pop(key,None)
    profile.update(model=model,max_output_tokens=None,output_tokens_reservation=output_reservation,timeout_seconds=timeout,body_options=options)
    backups=path.parent/'backups';backups.mkdir(exist_ok=True)
    (backups/f'model_profiles-{time.time_ns()}.json').write_bytes(path.read_bytes())
    tmp=path.with_suffix('.json.tmp');tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');tmp.replace(path)
    return profile

def main():
    ap=argparse.ArgumentParser(description='只修改本地配置，不调用模型、不修改Key。取消客户端输出上限，恢复服务端默认思考设置。')
    ap.add_argument('--model',required=True);ap.add_argument('--tier',choices=['cheap','review'],default='cheap')
    ap.add_argument('--timeout',type=int,default=600);ap.add_argument('--output-reservation',type=int,default=65536)
    a=ap.parse_args()
    if a.timeout<1 or a.output_reservation<1:ap.error('timeout and reservation must be positive')
    try:configure(ROOT/'model_profiles.json',a.model,a.tier,a.timeout,a.output_reservation)
    except (ValueError,KeyError) as exc:raise SystemExit(str(exc))
    print(f'已更新{a.tier}模型为{a.model}；不发送max_tokens；沿用服务端默认思考；等待上限{a.timeout}秒。')
    print('已备份旧配置，接口和Key保持原样。输出预留仅用于请求前预算检查，不是输出截断参数。尚未调用API。')
if __name__=='__main__':main()
