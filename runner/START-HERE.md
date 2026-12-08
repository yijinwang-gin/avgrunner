# 本地运行（v6）

已取消逐字引用要求。HY负责理解并输出分类、玩法标签和简短理由；程序自动保存输入文本与来源链接。模型结果未经人工核验，资料不足可保留待判断。

## 先恢复现有缓存：不调用HY

在仓库根目录执行：

```powershell
git pull
python runner/automate.py --recover-only --no-sync
```

保留原model_cache、jobs_*.jsonl、job_history、model_results.json和usage.jsonl。恢复会备份结果，重读完整原响应；仅因引用不匹配而失败的结果可恢复，截断/无正文/错误字段仍不能作为成功结果。当前来源与原请求不一致时不套用旧分类。请查看recovery_report.json的valid_results_total和failed_results_total，run_report.json仍是上次在线运行报告。atlas_payload.json才是网站导入文件；有效结果保留，不因零星失败丢弃。

## 继续处理其余产品

```powershell
python runner/automate.py --limit 500 --include-calibration --refresh-classification --retry-failed --group-size 3 --max-total-tokens 20000000 --no-sync
```

恢复后有效且同源的结果会跳过，即使最初来自旧提示词，也不重复收费。单款格式/标签校验失败记录后继续，整体接口异常/截断/JSON错误停止；连续3组全部失败暂停。completed_with_failures表示已经处理完但有个别失败；interrupted表示中途停止。

20,000,000是累计保守预留预算，不是实际消耗或每次输出上限。接口超时、输出上限和思考模式以本机model_profiles.json为准。需切换Flash并取消客户端输出上限时，可先运行python runner/configure_model.py --model hy4-flash；不改Key，不调用模型。

## 配置与导入

新安装需要Python依赖：python -m pip install -r runner/requirements.txt。从runner/model_profiles.example.json复制为runner/model_profiles.json，在本机填写内部接口与模型；配置被Git忽略。python runner/setup_runner.py私密保存Key到系统凭据管理器，Key不能上传网站或Git。

网页以所有者账号登录后，在数据与自动化页导入runner/atlas_payload.json才会更新线上。导入按AppID合并并保留图片；本地生成JSON不会直接改线上。网页显示模型分类和参考资料，不再用逐字引用匹配决定模型标签是否进入统计。自动联网搜索未接入；本轮用户选择按已有资料试跑。

恢复清单如有损坏行，程序会跳过并继续其他完整记录，原文件不修改；recovery_report.json的manifest_errors提供文件名、行号及原因，invalid_manifest_lines提供条数。损坏记录对应的结果未必能恢复，不将跳过等同于恢复成功。新请求清单采用临时文件完整写入后替换，降低中断导致半行文件的风险。
