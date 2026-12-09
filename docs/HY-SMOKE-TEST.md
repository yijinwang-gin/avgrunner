# HY试跑、缓存恢复与批量处理

## 先恢复旧缓存，不花模型tokens

```powershell
$env:PYTHONUTF8 = '1'
python runner/automate.py --recover-only --no-sync
```

v8保留无需逐字引用和开放机制，旧合法回答仍可重验恢复，保留原提示词版本，不自动重跑同源有效结果。新工作流先提取交互事实，再独立请求模型复核；恢复跳过草稿，只接受最终复核缓存，不把未复核草稿变成成功分类。资料和来源由程序关联，矛盾或缺证据保留待判断。不要删除缓存、清单或用量账本。

recovery_report.json记录本次离线恢复，api_calls_this_run=0；run_report.json保留上次在线运行，不代表恢复又收费。导出metadata.last_operation用于区分二者。截断响应、空正文、源资料变更等情况不能保证恢复。模型解释不等于已核实事实，资料可追溯也不代表分类一定正确。

## 继续剩余产品

```powershell
python runner/automate.py --limit 500 --include-calibration --retry-failed --group-size 3 --continue-on-server-error --no-sync
```

纳入原校准样本，默认跳过有效同源结果。每批事实初分＋独立复核通常两次调用，各自缓存和记账；单款试跑每阶段最多一次，不自动重试。普通批量遇到无法安全修复的JSON最多追加两次重试，耗尽后记失败继续，连续三批无有效结果暂停。免费HY默认没有累计预算上限，未知请求状态仍保留账本，不无限重试。输出atlas_payload.json需由所有者导入线上。

明确只复核指定产品可运行`python runner/automate.py --review-appids 412830 447530 914800 --limit 3 --no-sync`。每产品先记录普通选项、替代操作、持续核心循环与范围的事实依据，再主动找错复核；程序检查分类一致性，未解决的问题保持待判断。

## 本机模型配置

如需切换Flash、撤销no_think并取消客户端输出上限：

```powershell
python runner/configure_model.py --model hy4-flash
```

此工具只修改本机cheap层，备份配置，保留接口和Key；不调用API。max_output_tokens=null时不发送max_tokens，仍受服务端本身限制。默认等待600秒。output_tokens_reservation=65536仅用于发送前预算预留，不传给API，不会中途截断回答。默认不设累计限制；显式--max-total-tokens才按预留限制。单款试跑可用python runner/automate.py --smoke-test --no-sync，通常事实提取和复核共两次调用。

## 当前边界

当前仅依据本地简介与已保存的补充资料，不自动联网，不把模型记忆标为联网核验。用户已选择先按当前能力试验。提示词定义基础/替代/复合，网页五方向由程序聚合；引用不再是分类成功门槛。
