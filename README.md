# AVG 产品观察库 / avgrunner

Steam视觉小说与叙事产品研究工具：公开资料采集、公司内部HY标注、机制统计和Sites图片目录。

## 当前状态

- 初始500款是确定性混合样本，不是历史全量。简介、标签、图片和评价摘要已采集；不采集评论正文。
- 网站：app/、lib/、worker/；本地Python运行器：runner/。
- Sites上的数据库独立于GitHub。git pull更新源码，不更新在线数据；git push也不会自动发布Sites。
- 本地HY实际完成情况由使用者电脑上的model_results.json与usage.jsonl决定，仓库初始快照不包含用户本地最新结果。
- 现有历史批量采集脚本尚未整合到此发行版；网站仅有最新页的小批量发现入口。不要把当前automate.py当作全量爬虫。

## Windows首次使用

在有Git和Python 3.10+的公司电脑执行：

```powershell
git clone https://github.com/yijinwang-gin/avgrunner.git
cd avgrunner/runner
python -m pip install -r requirements.txt
if (!(Test-Path model_profiles.json)) { Copy-Item model_profiles.example.json model_profiles.json }
# 在本机model_profiles.json填写你已有的内部接口和模型配置；不要提交此文件。
python setup_runner.py
python automate.py --smoke-test --max-total-tokens 100000 --no-sync
```

setup_runner.py把HY令牌保存到系统凭据管理器；不要提交令牌或环境文件。已有同一Windows账户凭据可直接复用。公司网络需要能够访问内部HY。

没有站点同步凭证时，在Sites“数据与自动化”导入runner/atlas_payload.json。导入按AppID合并、保留线上其他记录，并拒绝有HY调用却零有效模型分类的文件。分类失败与资料版本冲突会明确提示。

## 后续同步

运行任务结束后再更新源码。在仓库根目录运行git status和git pull --ff-only；如果有本地修改，先保留并处理，不用reset --hard。现版本运行会修改已跟踪的products.json及atlas_payload.json，先复制备份这些文件及模型结果、usage日志，再合并更新。后续将分离运行数据与种子数据，解决这一限制。

从旧的D:/avgrunner迁移时，不要覆盖或删除旧目录。先clone到新目录；迁移model_cache/、model_results.json、usage.jsonl和最新products.json，保留原始备份。正在进行的HY任务继续使用原目录，不要中途替换代码。

## 检查

```powershell
python -m unittest discover -s runner -p 'test_*.py'
```

测试不连接内部HY、不产生模型费用。运行器已显式使用UTF-8读写，兼容Windows默认GBK环境。

## 后续约束

见[补全范围与分类方案](docs/NEXT-ITERATION.md)。该文件是待确认的研究与工程方案，不代表已经实现。

## 公开源码范围

公开版本包含网站业务源码及本地运行器，不包含托管工具内部的connector-preview会话/RPC脚手架。本项目不使用外部connector调用；公开版本Vite配置仅保留应用、Sites和Cloudflare插件。线上Sites仍使用其原有托管构建配置。

公开仓库仅保留业务代码与普通Vinext/Cloudflare配置，内部安装和会话脚本均已排除。内部接口配置请从你原有运行器保留并在本机复用，示例配置不含公司服务地址。公开源码的网页预览未在此次上传中验证；线上网站未改动。

## 本次修复后的第一步

旧缓存可选在原运行目录执行 `python automate.py --recover-only --no-sync`。这不联网、不调用HY，输出recovery_report.json；不要先重跑500款。详见runner/START-HERE.md。

## 中文标题显示

目录、详情与案例优先使用lib/titles-zh.json中的有来源中文标题，或数据内提供的name_zh；原名保留用于显示与搜索。来源区分Steam中文标题、官方公告、发行方用名和常用中文译名。当前索引27款，尚未覆盖全库；没有核实的名称保留原名，不使用模型硬译。标题显示不修改原始产品名称和分类source_hash，不触发HY重跑。

公开站点的导入、资料采集和图片上传仅允许所有者登录后执行。所有者身份通过托管环境变量配置，不写入源码；旧的dispatch服务访问凭证本身不再授予公开站点的写权限。

本轮修复与最新单款试跑步骤见 [HY-SMOKE-TEST.md](docs/HY-SMOKE-TEST.md)。默认只在本地导出JSON，网站所有者登录后导入才会更新线上。

最新v6：模型只输出理解后的分类、标签和理由，来源由程序自动关联，不要求逐字引用。请先运行 `python runner/automate.py --recover-only --no-sync` 恢复旧完整缓存，再继续批量；详见 [本地运行说明](runner/START-HERE.md)。
