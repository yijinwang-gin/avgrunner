# AVG 产品观察库 / avgrunner

以 Steam **Visual Novel（视觉小说，标签 ID 3799）** 为主要采集入口，按照玩家的核心交互整理产品，辅助寻找值得研究的玩法与案例。流程是：公开资料采集 → 公司内部 HY 标注 → 分类统计 → 网站浏览。

## 这个站点能看什么？

- **产品目录**：按核心交互、具体机制、题材／设定、Steam 标签、发售年份和标注状态交叉筛选；支持年份新旧排序、好评数降序、名称排序，以及卡片／列表视图。
- **产品详情**：查看简介、封面与截图、具体操作、分类理由、标注状态、参考资料、评价摘要和 Steam 来源。中文标题优先使用有来源译名，原名保留用于检索；没有核实的译名不硬翻。
- **分类洞察**：查看五个常见玩法方向及具体机制的产品分布、题材组合和年份分布。方向与机制都可以展开好评代表，再进入对应产品详情或筛选目录。
- **辅助探索**：查看 Steam 标签共现组合，例如玩法与题材、表现形式的组合。点击组合进入对应产品列表；组合链接可以分享，刷新后仍保留组合筛选。

这是库内样本的观察工具，不是销量榜、质量评审，也不能据此推算 Steam 整体市场份额。年份指 Steam 发售年份，不一定是原作问世年份。

## 核心交互如何分类？

| 分类 | 含义 |
| --- | --- |
| 基础类 | 以阅读、点击推进与普通剧情选择为主要交互；包含纯阅读产品。 |
| 替代类 | 其他核心交互取代普通剧情选项，例如通过信息检索或职业操作推进。 |
| 复合类 | 普通剧情选项与另一种持续核心玩法并存，例如剧情选择加探索、解谜、经营或战斗。 |
| 待确认 | 资料不足、标注不确定或仍只有规则线索，暂不强行归类。 |

偶发小游戏不直接认定为核心复合玩法。具体机制与题材、设定分别记录；一款产品可以具有多种机制。

洞察中的“阅读与选择、探索与解谜、模拟与经营、养成与策略、战斗与操作”是具体交互的固定展示汇总，不是额外一次 HY 分类，同一产品可以跨方向。基础阅读产品即使没有额外机制，也有独立的可浏览入口。

HY 当前按 v6 输出理解后的分类、标签和理由，不要求逐字引用。输入文本与来源由程序自动关联；**模型标注不等于人工核实**。规则候选、人工初分、有效模型标注和待复核项在页面上分别显示。

## 好评数是否已经采集？如何选代表？

总评价数、好评数和好评率是不同指标：

- 有 `review_summary.total_positive` 时，使用已采集的**真实好评数**。
- 旧全语言摘要只有总评价数和好评率时，用“总评价数 × 好评率”估算好评数，页面标“约”。好评率本身经过取整，估算存在误差。
- 英语总评价数不能乘全语言好评率；缺少英语真实好评数时，不进入英语好评排名。
- 不同评价口径不混排。目录中口径不符或缺失的数据排最后；年份缺失也始终排最后。

仓库初始 500 款快照中，397 款有评价摘要：280 款全语言摘要可以估算好评数，117 款只有英语总评价数；该快照没有真实好评数字段。其余记录为评价不足或暂无评价，不能当成已采集完整好评数。当前本地／线上数据可能已更新，不以这个快照代替实际状态。

网站与本地采集已迁移到 Steam 官方匿名接口 `https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/`。旧 `/appreviews/<appid>?json=1` 已被官方标记弃用，实测302重定向至商店首页，不能继续使用，也不是普通JSON解析错误。

新服务通过 `input_json` 传参，使用 `languages:["all"]`、`review_type:0`、`purchase_type:1`、第一页游标，读取 `response.query_summary`；新响应没有旧的 `success` 字段。保存真实好评、差评、总评价数、查询口径、来源和时间，不使用模型、不保存评论正文。查询使用全语言、全部获取来源，并过滤异常评价活动；不保证与商店默认显示口径完全一致。

### 补齐已有产品评价

- 网站所有者在“数据与自动化”点击“补齐已有产品真实好评数”，自动分批处理缺失项，成功项下次跳过。只改评价，不刷新正文或HY分类。功能需要发布新版网页后使用。
- 本地先运行 `python runner/backfill_reviews.py` 生成离线计划，再运行 `python runner/backfill_reviews.py --run` 回填。默认补所有缺失真实计数的产品；`--limit 20` 可分批，`--refresh` 明确刷新已有真实计数，`--include-seed` 将成功计数同步到网站内置种子。
- HY正在运行时，可用 `python runner/backfill_reviews.py --fetch-only` 先抓摘要缓存，不写产品文件；中断后继续同一命令，会跳过已成功缓存的产品。查看 `review_fetch_report.json` 的 `cached_products_total`，不要把缓存完成当作已回填线上。
- 等HY任务结束后运行 `python runner/backfill_reviews.py --apply-cache-only --include-seed`，严格离线应用缓存，更新本地 `products.json`、已有 `catalog.json`、`atlas_payload.json`及内置种子，只改评价字段并自动备份。缓存缺失不会偷偷联网。常规 `--run` 模式也会逐款保存和备份，结果见 `review_backfill_report.json`。不调用HY、不改用量账本。
- 失败保留旧评价并记录 `review_attempt`，不伪造好评数；返回首页HTML或重定向会明确报告。若当前网络无法访问Steam评价接口，应先解决访问问题再续补，不要把失败当作已完成回填。
- 本地回填后仍需导入 `atlas_payload.json` 才能更新线上；导入中的评价独立按质量与时间合并，旧文件或失败记录不会覆盖已有真实计数，即使正文冲突也能补入有效评价。

**代表规则统一为当前方向或具体机制内的好评数前三款：**

1. 仅已发售游戏本体，具有对应玩法的模型或人工标注；规则线索及待复核项不作为正式代表。
2. 默认按全语言好评数降序，允许切换英语或自动选择可排名数据覆盖最多的口径。
3. 免费与付费产品均可入选，不再分别按总评价量、机制地位、近期组合各选一款。
4. 估算好评数明确标注；好评数并列按 AppID 稳定排序。不足三款就少显示，不补造代表。

“好评代表”表示库内获得较多好评、值得进一步拆解的案例，不能仅凭排名认定历史经典或玩法创新。标签组合独立于 HY 分类：组合定义来自聚类结果，匹配产品与数量按当前标签重算，至少命中组内两个标签。

## 当前进度与下一步

- 初始 500 款是跨时间混合样本，另有补充案例，不是 VN 标签历史全量。
- 当前工作重点是完成初始样本 HY 批量标注；真实进度看使用者电脑上的 `model_results.json`、`run_report.json` 与 `usage.jsonl`，不把请求数量当成分类成功数量。
- 下一步继续爬虫扩大样本、统一评价摘要口径、抽查 HY 分类质量，然后对新增或玩法依据变化的产品继续标注和导入。
- 本发行版尚未整合历史分页批量爬虫；网站入口仅扫描最新页 50 条候选，每次补充 5 款。`runner/automate.py` 处理现有本地资料，不是全量爬虫。
- 扩样本时应保留发现条件、时间及排除记录；先筛候选和评价，再补完整资料并调用 HY，避免无差别消耗标注预算。

更详细的待确认方案见 [NEXT-ITERATION.md](docs/NEXT-ITERATION.md)。其中机制分组、研究池门槛等仍需试标验证，不代表全部已经实现。

## HY 本地运行

**正在进行的任务继续使用原目录；不要中途拉取更新、切换代码、运行恢复或启动第二个任务。** 本轮网站展示修改不需要重新标注已有产品。

首次使用需要 Git、Python 3.10+，以及能够访问内部 HY 的公司网络。在仓库根目录执行：

```powershell
git clone https://github.com/yijinwang-gin/avgrunner.git
cd avgrunner/runner
$env:PYTHONUTF8 = '1'
python -m pip install -r requirements.txt
if (!(Test-Path model_profiles.json)) { Copy-Item model_profiles.example.json model_profiles.json }
python setup_runner.py
python automate.py --smoke-test --no-sync
```

在本机 `model_profiles.json` 填写原有内部接口及模型配置；不要提交此文件。`setup_runner.py` 将 HY token 保存到系统凭据管理器，同一 Windows 账户已有凭据可复用。不要将 token、私有配置或环境文件上传网站或提交 Git。

内部HY按免费工作流运行：**默认不设累计token或金额上限，也不为未配置的请求添加客户端输出上限**。只有显式提供 `--max-total-tokens` 或 `--budget-cny` 才进行预算限制；旧 `usage.jsonl` 保留作为用量和请求记录，不会在默认模式下因历史累计值停工。已有私有配置中显式的输出上限仍按配置生效，服务端也有自身限制。

单款通过后可在仓库根目录运行 `python runner/automate.py --limit 500 --include-calibration --retry-failed --group-size 3 --continue-on-server-error --no-sync`。同源有效结果自动跳过，不因提示词更新整库重跑。不要与回填或恢复任务并行。

坏JSON先做有限、可审计的语法修复：仅删除紧邻且同名的多余键、字符串外的尾逗号，不补造内容；修复后仍做完整ID、字段和机制校验，并标记待复核。无法安全修复的整批响应最多追加两次重试，每次有独立原缓存、请求清单和用量记录；重试耗尽则记录失败、继续下一批，连续三批无有效结果才暂停。单款试跑仍最多一次请求，超时、鉴权失败和未知请求状态不无限重试。

任务结束后如需恢复已有缓存，可在原目录运行 `python automate.py --recover-only --no-sync`。恢复不联网、不调用 HY，但会更新本地结果和导出文件；先保留原文件，不与在线任务并行。历史失败尝试与当前有效产品数分开看。详见 [START-HERE.md](runner/START-HERE.md) 与 [HY-SMOKE-TEST.md](docs/HY-SMOKE-TEST.md)。

## 源码、本地结果与在线数据

这三套状态互相独立：

- Git 更新源码；`git pull` 不更新 Sites 数据，`git push` 也不自动发布网站。
- HY 在本地生成 `runner/atlas_payload.json`；当前默认只导出 JSON，`--no-sync` 保留为兼容参数。
- 网站所有者登录“数据与自动化”后导入结果，才会更新在线目录。按 AppID 合并，保留线上其他产品；有效分类、失败记录和资料版本冲突会分别报告。
- 网站导入、资料采集和图片上传仅限所有者；所有者身份由托管环境配置，旧服务访问凭证本身不授予公开站点写权限。

当前运行仍会修改 Git 跟踪的 `runner/products.json` 与 `runner/atlas_payload.json`。任务结束后先备份这些文件，以及 `model_cache/`、`job_history/`、模型结果和用量日志，再检查 `git status` 并处理合并，最后 `git pull --ff-only`。不要使用 `reset --hard` 丢弃结果。

从旧目录迁移时，不覆盖或删除旧目录；在新目录克隆并迁移完整运行数据，保留原始备份。分离运行数据与只读种子仍是后续工程事项。

## 网站开发与检查

网站使用 React、Vinext/Vite 与 Cloudflare Worker，目录和图片存储在 R2；`db/` 与 Drizzle 目前仅预留，尚未用于业务。主要源码在 `app/`、`lib/`、`worker/`，本地运行器在 `runner/`。

需要 Node.js ≥22.13。仅运行器使用者不需要安装网站依赖：

```powershell
npm ci
npm run dev
```

本地默认预览端口为 5173。无 R2 绑定时读取 `lib/seed.json`；在线写入需要 R2 和可信的所有者身份注入。公开源码不包含托管工具内部的会话脚手架与私有服务配置。

离线检查不连接真实 HY，也不产生模型费用：

```powershell
node scripts/test-insights.mjs
node --experimental-vm-modules scripts/test-atlas.mjs
node scripts/test-titles.mjs
npx tsc --noEmit --incremental false
npm run build
```

仅需检查运行器时，建议显式开启 Windows UTF-8；如果当前有 HY 任务，等任务结束后再检查：

```powershell
$env:PYTHONUTF8 = '1'
$env:PYTHONDONTWRITEBYTECODE = '1'
python -B -m unittest discover -s runner -p 'test_*.py'
```

测试使用模拟接口／临时目录；不要设置测试用的 `ATLAS_TEST_EXPORT` 指向真实运行文件。网页代码发布与分类结果导入分别执行，完成本地构建不代表已经更新线上站点。
