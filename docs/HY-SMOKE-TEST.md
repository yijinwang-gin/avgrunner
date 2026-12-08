# 本地更新与单款试跑

## v5修复与500款准备

本轮修复引用空白兼容、原文连续性校验和“只有选项就判基础”的误判。已补入Walking Dead官方手册；新增--include-calibration纳入原人工校准50款，--refresh-classification显式刷新旧提示词结果并跳过已完成的同源v5结果。

普通HY聊天API尚未接入自动搜索；提示词写联网不会产生搜索能力。静态补充资料不等于全库联网确认。用户已选择先按现有简介和已保存的补充资料进行500款试验，联网不作为本轮前置条件；结果不是联网核验。

仅准备500款请求、不调用模型：

```powershell
python runner/automate.py --prepare-only --limit 500 --include-calibration --refresh-classification --retry-failed --group-size 3
```

准备报告中的products是实际可处理数，requests是分组数。正文和补充资料都空的产品跳过。过去默认跳过50款人工初分，因此--limit500不代表500款全部交给HY。日后完成联网补证后才开始正式运行；若每组预留65536输出，500款/3每组的预留已超过1000万，原200万总预算不够覆盖，须按准备报告设置整体预算。预留不是实际消耗，也不作为max_tokens发送。已完成v5的产品不重复扣费。


## 保留思考并使用Flash（最新可选配置）

在仓库根目录，先git pull，再运行：

```powershell
python runner/configure_model.py --model hy4-flash
python runner/automate.py --smoke-test --max-total-tokens 100000 --no-sync
```

配置工具只修改本机cheap层，备份旧配置，保留接口、认证设置和系统中的Key；移除reasoning_effort/thinking/enable_thinking覆盖以恢复服务端默认思考，不调用API。设max_output_tokens为null时不发送max_tokens，服务端仍有自身默认和模型最大输出限制，不能保证无限生成。超时为600秒。

output_tokens_reservation=65536只用于请求前的总预算预留，不会传给API或中途打断回答；100000也是请求前预算检查，不是单次输出限制。Hy4/Hy4-flash公开文档最大输出为64k；公司内部路由若不同，应按内部文档调整该预留。非流式调用只能在结束后获得真实usage，等待期间无逐token进度。

当前脚本仍兼容旧配置的8192上限；必须运行上面的配置命令才能取消。也可使用同一工具切回其他本机有权调用的模型。公开文档：https://cloud.tencent.com/document/product/1823/132252 。

## 原有操作与说明

先在仓库根目录 `git pull`。不覆盖本机未提交的数据；如Git提示冲突先保留本地文件，勿执行reset。已配置的 `runner/model_profiles.json` 和系统凭据继续使用，不能上传Key。

在仓库根目录运行：

```powershell
python runner/automate.py --smoke-test --max-total-tokens 100000 --no-sync
```

如已进入runner目录，去掉命令中的 `runner/`。单款模式明确允许从失败产品中选一款重试，最多一次新API请求，不是重跑500款。不删除历史结果、缓存或用量账本。若有旧请求计费状态未知，只允许这一次独立诊断，旧预留仍保留。100000是本次诊断的保守预留上限，不是预计实际消耗；正常模式的上限仍累计使用账本。

请求默认不强制 `response_format`，与最初提供的聊天接口调用形式一致。默认输出上限8192（包括供应商可能计入的思考tokens）、超时180秒；本机配置的 `max_output_tokens` 会优先使用。`body_options` 不可覆盖model/messages/stream/token上限；旧配置如在此放过max_tokens，移至同级的max_output_tokens。不加未经验证的关闭思考参数。供应商不支持某字段时首批停止，不会自动付费重试。

终端显示本批有效/失败、大类确定/待复核、累计输入/输出tokens和耗时；`run_report.json`记录本次调用数、停止原因、finish_reason、内容/思考长度。有效JSON不等于大类已确定；资料不足保留待判断是正常结果。HTTP错误显示状态码，Key不进入报告。单款证据校验失败只记入报告，继续后续批次；截断、JSON/协议异常、缺少usage及接口错误停止。连续3组全部无有效结果时暂停检查。单款smoke试跑失败仍停止。

确认首款返回正常，再运行：

```powershell
python runner/automate.py --limit 20 --group-size 3 --retry-failed --max-total-tokens 2000000 --no-sync
```

批量是分组API请求、顺序执行，单款校验失败继续、整体响应异常停止；不是供应商Batch折扣接口。旧有效结果跳过，失败需显式retry。历史失败不再让本批成功被误报为失败，但全库剩余失败仍会显示。续跑会跳过已通过的同源v5结果，不必重复支付这些产品。

输出为 `runner/atlas_payload.json`。在网站以所有者账号登录，在“数据与自动化”导入该文件：服务端按AppID合并，更新已有产品，不因分类新增产品；保留其他线上作品与已缓存图片。导入成功后当前页重新读取，目录/筛选/洞察即时重算，其他设备刷新可见。只有本地生成JSON不会改线上。

默认不自动拉取或推送网站，`--no-sync`保留兼容。公网读取与所有者写入权限不同，旧Sites bypass token不能用于公网站点的所有者写入。网站不接收HY Key。

这些检查尚未代替公司电脑真实HY调用；先看这次单款结果，再决定扩大。

## 继续500款试验

```powershell
git pull
python runner/automate.py --limit 500 --include-calibration --refresh-classification --retry-failed --group-size 3 --max-total-tokens 20000000 --no-sync
```

completed_with_failures表示本轮已全部处理但存在单款失败，unprocessed应为0；interrupted表示中途停止，应查看stopped和unprocessed。二者都会以退出码2提示存在问题，但不丢弃有效结果。--retry-failed明确允许重新调用失败产品，不会一直重放同一失败缓存；本轮不会自动循环重试。单款失败不再阻塞后面的产品。
