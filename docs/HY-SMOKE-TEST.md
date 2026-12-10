# HY试跑、缓存恢复与批量处理

## 先恢复旧缓存，不花模型tokens

```powershell
$env:PYTHONUTF8 = '1'
python runner/automate.py --recover-only --no-sync
```

v10保留无需逐字引用和开放机制，旧合法回答继续复用，不自动重跑同源有效结果。默认一次完成主要操作识别、三类综合分类和自检，局部unknown不自动否决类别；资料不足只标低置信，不再追加独立语义复核或由程序覆盖大类。恢复支持final与旧review，跳过旧draft。保留缓存、清单和用量账本。

recovery_report.json记录本次离线恢复，api_calls_this_run=0；run_report.json保留上次在线运行，不代表恢复又收费。导出metadata.last_operation用于区分二者。截断响应、空正文、源资料变更等情况不能保证恢复。模型解释不等于已核实事实，资料可追溯也不代表分类一定正确。

## 继续剩余产品

```powershell
python runner/automate.py --limit 500 --include-calibration --retry-failed --group-size 3 --continue-on-server-error --no-sync
```

纳入原校准样本，默认跳过有效同源结果。每批一次完成三类分类与自检，直接导出有效结果，不再因实际矛盾追加独立复核；单款试跑不自动重试坏响应。普通批量遇到无法安全修复的JSON最多追加两次重试，耗尽后记失败继续，连续三批无有效结果暂停。免费HY默认没有累计预算上限，未知请求状态仍保留账本，不无限重试。输出atlas_payload.json需由所有者导入线上。

明确只复核指定产品可运行`python runner/automate.py --review-appids 412830 447530 914800 --limit 3 --no-sync`。每产品记录普通选项、替代操作、持续核心循环与范围的事实依据，并在同次回答内自检；程序只校验响应结构和三类枚举，资料不足或矛盾未解决时保留最可能大类并标低置信。

## 本机模型配置

如需切换Flash、撤销no_think并取消客户端输出上限：

```powershell
python runner/configure_model.py --model hy4-flash
```

此工具只修改本机cheap层，备份配置，保留接口和Key；不调用API。max_output_tokens=null时不发送max_tokens，仍受服务端本身限制。默认等待600秒。output_tokens_reservation=65536仅用于发送前预算预留，不传给API，不会中途截断回答。默认不设累计限制；显式--max-total-tokens才按预留限制。单款试跑可用python runner/automate.py --smoke-test --no-sync，一次完成三类分类和自检，实际矛盾也只标低置信，不追加复核。

## 当前边界

当前仅依据本地简介与已保存的补充资料，不自动联网，不把模型记忆标为联网核验。用户已选择先按当前能力试验。提示词定义基础/替代/复合，网页五方向由程序聚合；引用不再是分类成功门槛。
