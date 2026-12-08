# HY试跑、缓存恢复与批量处理

## 先恢复旧缓存，不花模型tokens

```powershell
git pull
python runner/automate.py --recover-only --no-sync
```

v6不要求逐字引用；旧回答中quote/structure_quote改写或缺失不再造成分类失败。完整JSON按ID、词表与字段格式重新校验；实际输入文本和来源由程序自动关联。旧回答保留原提示词版本并记录本次重验版本，之后付费刷新会跳过恢复有效的同源结果。不要删除缓存、请求清单、历史清单或用量账本。

recovery_report.json记录本次离线恢复，api_calls_this_run=0；run_report.json保留上次在线运行，不代表恢复又收费。导出metadata.last_operation用于区分二者。截断响应、空正文、源资料变更等情况不能保证恢复。模型解释不等于已核实事实，资料可追溯也不代表分类一定正确。

## 继续剩余产品

```powershell
python runner/automate.py --limit 500 --include-calibration --refresh-classification --retry-failed --group-size 3 --max-total-tokens 20000000 --no-sync
```

纳入原人工校准50款，跳过已有效的同源v6/已按v6重验结果。每3款一组，单款格式校验失败继续；接口错误、整体JSON异常/截断或缺少usage停止；连续3组全失败暂停。不自动循环重试付费请求。已处理完但有失败标completed_with_failures，尚有未处理产品标interrupted。输出为runner/atlas_payload.json，在网站所有者登录后导入。

## 本机模型配置

如需切换Flash、撤销no_think并取消客户端输出上限：

```powershell
python runner/configure_model.py --model hy4-flash
```

此工具只修改本机cheap层，备份配置，保留接口和Key；不调用API。max_output_tokens=null时不发送max_tokens，仍受服务端本身限制。默认等待600秒。output_tokens_reservation=65536仅用于发送前预算预留，不传给API，不会中途截断回答。20,000,000也是全程累计预留预算，不是预计实际消耗。单款试跑可用python runner/automate.py --smoke-test --max-total-tokens 100000 --no-sync。

## 当前边界

当前仅依据本地简介与已保存的补充资料，不自动联网，不把模型记忆标为联网核验。用户已选择先按当前能力试验。提示词定义基础/替代/复合，网页五方向由程序聚合；引用不再是分类成功门槛。
