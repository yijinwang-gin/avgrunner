# 本地运行（v10三类直出，兼容v5—v9）

新任务允许具体新机制名，不强塞固定词表或“其他机制”；每机制输出玩家操作、核心/辅助/未知地位和 `directions` 多选建议。方向只能为阅读与选择、探索与解谜、模拟与经营、养成与策略、战斗与操作；无法归入用 `[]`，网页显示待归类。没有最多六条的截断目标，但须去重，不把菜单/存档当玩法，不凭题材推断。

既有500款v6结果继续复用，不因提示词升级重跑；旧结果缺方向时网页兼容原映射，未映射机制也可见。旧“其他机制”要通过定向复核才能取得更具体的新名称，不从操作文字中伪造已验证标签。HY输出不要求逐字引用，程序关联真实输入和来源。格式与方向校验通过不等于语义正确；新任务资料不足只标低置信并保留最可能大类，旧“待判断”数据继续兼容。

## v10判断过程与题材限制

默认一次请求完成主要操作识别、三类综合分类与自检。结合简介、正文、标签和补充资料做有依据的语义推断，直接说明主要玩法，不要求逐项证明其他玩法不存在；局部unknown不自动否决类别。每款必须在基础、替代、复合中选择最合理的一类，多种结构并存时按主要推进和分支操作判断，普通选项仅仅出现不等于核心。

四事实仍为研究范围、普通剧情选项、替代操作、持续核心玩法，每项yes/no/unknown和简短依据。机制结构角色增加reading，阅读可以是核心，不再与support冲突；百科和偶发小游戏保持辅助。final结果直接发布，程序只做JSON、AppID、字段和三类枚举校验，不再用固定事实表重新推导或覆盖HY大类，也不自动追加语义复核。每次请求独立缓存、清单和记账，恢复支持final与旧review并继续跳过旧draft。

题材和设定每产品分别0—3个主要独立概念，不填满、不拼接。共用`lib/facet-taxonomy.json`做同义归一与复合拆分，网页各维最多14个代表筛选，原始旧标签在详情折叠保留，现有500款不被自动改写。

要明确审查指定旧产品，可在根目录运行`python runner/automate.py --review-appids 412830 447530 914800 --limit 3 --no-sync`；加`--prepare-only`只准备任务。只有明确指定的产品才强制复核同源有效结果，不整库重跑。

## 先恢复现有缓存：不调用HY

在仓库根目录执行：

```powershell
$env:PYTHONUTF8 = '1'
python runner/automate.py --recover-only --no-sync
```

保留原model_cache、jobs_*.jsonl、job_history、model_results.json和usage.jsonl。恢复会备份结果，重读完整原响应；仅因引用不匹配而失败的结果可恢复，截断/无正文/错误字段仍不能作为成功结果。当前来源与原请求不一致时不套用旧分类。请查看recovery_report.json的valid_results_total和failed_results_total，run_report.json仍是上次在线运行报告。atlas_payload.json才是网站导入文件；有效结果保留，不因零星失败丢弃。

## 继续处理其余产品

```powershell
python runner/automate.py --limit 500 --include-calibration --retry-failed --group-size 3 --continue-on-server-error --no-sync
```

免费内部HY默认不设累计token或金额上限；`usage.jsonl`只记录历史，默认不会因累计用量停工。同源有效分类自动跳过，不因提示词更新重跑。只有显式提供`--max-total-tokens`或金额预算才会限制；服务端限制及私有配置中明确设置的输出上限仍生效。

重复孤立键和字符串外尾逗号会有限修复，原响应不改，结果记录`JSON_SYNTAX_REPAIRED`并保留警告。不可安全修复的整批JSON/截断响应最多追加两次重试，每次独立缓存、请求清单和用量记录；耗尽后记失败继续。连续3批无有效结果才暂停。v10单款试跑一次完成三类分类与自检，不因语义矛盾追加复核，也不自动重试坏响应；鉴权失败和超时等未知请求状态不无限重试。`completed_with_failures`表示执行至末批但仍有失败，`interrupted`表示中途停止。

需主动切换Flash并取消私有配置中的客户端输出上限时，可运行`python runner/configure_model.py --model hy4-flash`；不改Key，不调用模型。不要与运行中的任务并行修改配置。

## 仅补齐真实好评数

先运行`python runner/backfill_reviews.py`查看计划；再运行`python runner/backfill_reviews.py --run`补齐全部缺失项。可用`--limit 20`分批，重启时跳过成功项；`--refresh`主动刷新已有真实计数。只采集全语言评价摘要，不调用HY，也不改变正文、图片、来源哈希与模型结果。

旧`/appreviews`接口已被Steam官方弃用，实测会302跳转商店首页；现已迁移匿名`IUserReviewsService/GetAppReviews/v1/`，通过`input_json`传参，读取`response.query_summary`，不要求旧`success`字段。

HY正在运行时可先执行`python runner/backfill_reviews.py --fetch-only`，只抓摘要到`review_cache/`，不写产品文件。`review_fetch_report.json`记录缓存覆盖和失败；断点续跑跳过成功项。

等HY和恢复任务结束，再执行`python runner/backfill_reviews.py --apply-cache-only --include-seed`，不联网，只应用已缓存摘要；自动备份并更新产品、已有导出和内置种子，分类与来源哈希不变。缓存缺失会明确失败，不伪造好评数。

常规`--run`模式仍可直接采集并回填，但不能与HY或恢复并行。完成后由所有者导入`atlas_payload.json`更新线上；网站新版也有“补齐已有产品真实好评数”入口，改动仍需另行验证和发布。

## 配置与导入

新安装需要Python依赖：python -m pip install -r runner/requirements.txt。从runner/model_profiles.example.json复制为runner/model_profiles.json，在本机填写内部接口与模型；配置被Git忽略。python runner/setup_runner.py私密保存Key到系统凭据管理器，Key不能上传网站或Git。

网页以所有者账号登录后，在数据与自动化页导入runner/atlas_payload.json才会更新线上。导入按AppID合并并保留图片；本地生成JSON不会直接改线上。网页显示模型分类和参考资料，不再用逐字引用匹配决定模型标签是否进入统计。自动联网搜索未接入；本轮用户选择按已有资料试跑。

恢复清单如有损坏行，程序会跳过并继续其他完整记录，原文件不修改；recovery_report.json的manifest_errors提供文件名、行号及原因，invalid_manifest_lines提供条数。损坏记录对应的结果未必能恢复，不将跳过等同于恢复成功。新请求清单采用临时文件完整写入后替换，降低中断导致半行文件的风险。
