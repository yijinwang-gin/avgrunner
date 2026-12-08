# 本地运行与故障修复

如需保留思考并切换Flash：在仓库根目录运行 `python runner/configure_model.py --model hy4-flash`，再执行下方单款试跑。工具备份本机配置，撤销之前的关闭思考参数，不发送输出token上限，等待最多600秒；不改接口和Key，不调用API。详见docs/HY-SMOKE-TEST.md。

## 已配置HY且保存了旧运行数据

不要删除旧目录、model_cache、jobs_*.jsonl、model_results.json或usage.jsonl。补丁只覆盖Python脚本，不覆盖配置、数据或缓存。正在运行的任务结束后再替换脚本。

旧版已确认失败时，先按下方单款试跑，无需反复恢复旧报告。若希望检查旧缓存，可离线恢复，不需要Key、不联网、不调用模型：

```powershell
python automate.py --recover-only --no-sync
```

程序保留旧结果备份，读取原请求清单与响应缓存，检查结束状态、完整JSON、逐款引用和机制词表。正常结束别名会兼容；显式length等截断响应不会伪装成成功。完整JSON但缺少结束状态的结果标记为待复核。

查看输出里的finish_reasons、有效分类数和失败数。recovery_report.json是诊断报告，atlas_payload.json才是网站导入文件。恢复零款会以退出码2结束，网站也会拒绝作为分类更新导入。部分成功可检查后手动导入，网页会显示失败数并保留线上其他产品。

暂时无法恢复时，提供recovery_report.json即可分析，无需发送Key或内部模型配置。不要直接重跑500款。

## 需要新调用时

确保公司网络可达、沿用已有model_profiles.json，Key仍保存于系统凭据管理器。先测试少量单产品批次：

```powershell
python automate.py --smoke-test --max-total-tokens 100000 --no-sync
```

这是会产生真实用量的新调用。单款证据校验失败继续后面的产品；接口/响应整体异常或连续3组全部失败时才停止。只有确认响应完整、分类可用后再扩大。默认跳过既有失败项；--retry-failed明确允许重试。已有有效标注不会仅因提示词版本变化被重跑。普通批量遇未决旧请求会停止；单款试跑仅允许一次独立诊断，保留旧预留账本。详见仓库docs/HY-SMOKE-TEST.md。

每批显示成功/失败数、实际输入/输出tokens。run_report.json记录失败原因和用量；usage.jsonl是累计日志，普通批量的token预留上限不会因重跑归零；单款模式上限只约束本次诊断，历史账本仍保留。分组不代表享有Batch价格折扣，内部单价未知时不估金额。

## 首次从GitHub使用

Python 3.10+：python -m pip install -r requirements.txt。复制model_profiles.example.json为model_profiles.json，在本机填写内部接口及模型信息，勿提交此文件。运行python setup_runner.py，私密输入Key。已有同一Windows账户的Key可复用。

## 网站与数据

网站导入会合并资料、保留其他线上产品并备份上次目录；分类成功、失败和版本冲突会分开报告。采集按钮只发现目录中未收录的产品，不执行HY分类。当前不做新入库追踪入口、不扩量、不创建定时任务。新增产品的图片采集能力保留。
