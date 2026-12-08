"""Save private credentials to the OS keychain, never to the project."""
import getpass,sys
SERVICE='AVG-Product-Atlas'
def main():
    try:import keyring
    except ImportError:raise SystemExit('请先运行 python -m pip install -r requirements.txt')
    backend=keyring.get_keyring();module=type(backend).__module__
    if not any(x in module for x in ['Windows','macOS','SecretService','kwallet']):
        raise SystemExit('未找到受支持的系统密钥管理器，未保存凭证。可改用私密环境变量 HY_API_KEY。')
    token=getpass.getpass('公司内部 HY token（不回显）: ').strip()
    if not token:raise SystemExit('未输入token，未修改配置。')
    keyring.set_password(SERVICE,'hy-token',token)
    print('HY凭证已保存到当前用户的系统密钥管理器。')
    print('接下来先运行 python automate.py --smoke-test --max-total-tokens 100000 --no-sync。分类结果需登录网站导入。')
if __name__=='__main__':main()
