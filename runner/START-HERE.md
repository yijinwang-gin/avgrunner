# 在公司电脑接入内部HY

## 1. 准备

解压运行器，在目录内打开PowerShell（Windows）或终端（macOS）。需要Python 3.10及以上。安装依赖：

```text
python -m pip install -r requirements.txt
```

## 2. Key放在哪里

```text
python setup_runner.py
```

程序以不回显方式询问HY token，保存到当前用户的Windows凭据管理器、macOS钥匙串或受支持的Linux系统密钥管理器。不写进Python、JSON、网页、Git仓库和日志。不要把token发在聊天里。

站点同步服务凭证为可选项，没有就回车。没有该凭证时，模型运行结果仍会生成，可在站点上传。无人值守同步另外需要该私密站点支持的服务访问凭证；HY token本身不能用于登录Sites。

也支持由本机安全配置提供环境变量HY_API_KEY和SITES_ACCESS_TOKEN。不要把它们写进上传或版本管理的文件。

## 3. 先跑20款

```text
python automate.py --limit 20 --max-total-tokens 150000
```

用用户提供的内部地址和已知模型hy4。尚未验证内部开放哪些低成本模型，不能直接改成公开TokenHub的模型名。内部不支持某个兼容字段时，需要按内部接口文档适配。计费单价留空，只记录usage和调用次数。

生成结果为atlas_payload.json。若配置站点服务访问凭证，脚本会先拉取最新目录，处理后自动同步；未配置则在网站“数据与自动化”页导入。

如果暂时没有token，可以先检查流程和生成请求清单：

```text
python automate.py --prepare-only --no-sync
```

这不会调用模型。

## 4. 扩大处理

```text
python automate.py --limit 500 --max-total-tokens 2000000
```

token上限跨重复运行累计，不是每次重新归零。看到TOKEN_CAP_STOP属于达到预留上限。先查看usage.jsonl，再决定是否提高上限。看到UNRESOLVED_PRIOR_REQUEST_STOP需要先核查内部服务端的实际用量，避免重复调用。

规则与标签聚类只是候选分析，模型标注仍需抽查原句和分类。结果中保留引擎、模型、来源和不确定标记。

## 5. 以后需要定时再启用

当前用户选择手动更新，未创建任何计划任务。

以后在Windows任务计划程序新建任务：程序指向python.exe；参数为automate.py的绝对路径及所需参数；起始目录为本运行器目录。运行账户需与配置密钥时一致，执行时电脑要能访问公司内部HY。macOS可使用launchd。

云端Sites的“检查最新作品”只处理公网Steam资料，不调用内部HY。公司电脑负责内部模型；两边可独立运行。新增作品进入待标注队列，聚类在本地重算后同步，不会假装自动更新了旧的统计快照。

## 图片和中文标签

封面与截图来自Steam商店API，中文标签按Steam标签ID匹配官方中文名称。在线目录按需缓存图片至站点存储，避免把所有截图一次性下载。本地结果保留图片URL和来源。

## 文件

- model_profiles.json：内部地址、模型名、认证字段及可选单价，没有token。
- products.json：当前数据。
- model_jobs.py / rules.py：分组调用、证据校验、token预算、缓存和规则。
- analyze.py：统计与真实标签聚类。
- enrich_media_tags.py：图片和中文标签。
- usage.jsonl：真实模型调用后才生成的用量日志。
- model_cache/、model_results.json：模型执行后的缓存与结果。

不要上传系统凭据、环境变量文件或token。站点导入的应当只是atlas_payload.json。

## 图片缓存

初始500款已预先缓存封面及每款前三张截图（另有缩略图）；全部4301张截图的源索引仍保留。网站画廊优先展示前三张，完整截图可到Steam商店查看。配置站点服务访问凭证后，automate.py会同步数据并为新作品缓存图片；没有该凭证时可导入数据，图片批量同步需另行配置。

## Windows编码修复（2026-12-07）

此版本已为全部文本数据读写显式指定UTF-8，读取时兼容UTF-8 BOM。旧版本遇到gbk解码错误时，可先在PowerShell执行 `$env:PYTHONUTF8 = "1"` 再运行原命令。替换脚本即可，不需要重新配置HY凭证；保留已有数据、model_cache与usage.jsonl。
