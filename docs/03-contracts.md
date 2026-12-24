# 03 接口草案 v1（目标，不代表均已实现）

## 数据

- `DocumentKey = date + doc`，date 为本地业务日期 YYYY-MM-DD，doc 为 main 或应用分配的稳定 ID，不用患者资料或文件名。旧版特别录音可能按文件名标识，导入时保留私有映射。跨工作区另带 workspace_id。UI 只有一个选中范围，操作绑定不可变快照。行号仅在文档和修订内有效。
- `Source = DocumentKey + revision`。`Line = id + start_ms + end_ms + text + speaker?`。时间为相对原始录音的整毫秒，区间左闭右开；多音频加入 recording_id，派生音频另存双向分段映射。重叠说话合法。编辑产生新版本；旧引用不可自动嫁接新行。
- `Citation = Source + line_id + quote`。先核对文档与版本，再核对指定行的非空连续片段。待核对不删除。MVP 用逐字匹配；R01 可忽略空白和明确列出的语句标点，不得去掉小数点、正负号、单位、百分号和否定词。不要跨行拼接。结果只表示文本匹配，另存医师核对与证据状态。
- `ExportPlan = selected_sources + sections + include_audio + include_raw + mode`。仅一文档为默认，音频、原话、完整转写、原始 JSON 默认全关。整日必须逐项展开后明确选择。缺少修订或来源改变则重新预览。未完成去标识复核前，禁止生成“可对外分享”的文件。

## 应用与 worker 协议示意

应用内优先使用 Rust 类型，跨进程才用有版本的 UTF-8 JSON Lines。每行一条，stdout 只传协议，stderr 只许脱敏诊断；不要把原音塞入 JSON。示例为新协议，不是旧 CLI 已有接口。

```json
{"v":1,"kind":"request","job":"demo-001","operation":"transcribe","source":{"date":"2030-01-02","doc":"main","revision":1},"artifact":"demo-input-1","mode":"mock"}
{"v":1,"kind":"progress","job":"demo-001","seq":1,"stage":"decode","done":1,"total":2}
{"v":1,"kind":"completed","job":"demo-001","seq":2,"artifact":"demo-transcript-1","revision":1}
```

应用层维护 artifact → 本工作区内受控对象的映射。进程仅接收指定输入与临时输出位置。工作进程不自行开启联网、改写主库或选择其他病例。未知协议版本、任务号不符、迟到结果、产物缺失均不提交。错误分类示例：NoInput / ModelUnavailable / Offline / StaleSource / Busy / InvalidArtifact / Interrupted。无输入优先于缺密钥，失败不等于阴性。

## R02 状态契约

`Queued → Running → Succeeded | Failed | Cancelled | Interrupted`，排队时允许取消。终态不可被迟到事件覆盖。恢复快照时 Running 转 Interrupted，Queued 保持排队，不自动重试外部付费调用。重试显式生成新 ID，关联原任务。活跃任务去重键为工作区、操作、文档、修订、选项指纹，所有字段必须相同才合并。R02 只需模拟存取快照并重建内存队列；真实落盘、崩溃恢复和进程终止是 R03 之后的独立验收项。

## R04 本地演示工作区

桌面宿主从应用本地数据目录打开 `demo-v1`。操作系统独占锁 `writer.lock` 覆盖读取、恢复、写入和退出清理。遇到第二个写入者时返回 `Busy`。首次打开创建版本 1 清单，旧版 R03 只有内存选择。已有清单损坏、版本不兼容、引用失效或日志无法重放时返回 `InvalidManifest`，保留原件。

- `manifest.json` 同时存放版本、当前选择和任务事件日志。选择按业务日期、文档 ID、修订和行号与合成夹具核对。选择器只接受用户选取的最多 1024 字节的 JSON 书签，页面只向宿主传这四个字段，格式见 [bookmark.json](../fixtures/bookmark.json)。
- `Start` 记录任务编号、文档 ID、修订与可选父任务号。固定工作区、单日合成数据、操作和模拟选项由宿主提供。`Finish` 记录成功、失败或取消。`Recover` 对当前运行中的任务执行 R02 恢复规则。重放时沿用同一队列，跨文档重试和迟到终态会被拒绝。
- 每次提交将新状态写入同目录的 `manifest.next`，执行 `sync_all` 后原子替换清单。替换之前失败会撤回内存变更。下次启动取得锁后清理残留暂存文件。清单上限 8 MiB，最后 1 KiB 留给已有任务的终态、恢复和位置变化。达到上限时拒绝启动新任务并提示用户。
- 模拟进程只运行当前应用的固定 `--demo-worker` 入口。正常关闭会回收子进程，主进程异常终止后子进程检测到管道关闭即退出。中断后只允许手动重试。

## 桌面模拟任务的范围与进程协议 v2

- `current_job`、`start_mock_transcription` 和 `cancel_mock_transcription` 传入完整 `selection`。宿主在同一会话锁内先核对已保存的日期、文档 ID、修订及行号，再读写任务。位置未保存时界面暂停操作。保存成功后重新查询，旧响应随旧视图丢弃。
- 任务按文档修订运行。同篇换行仍能找到原任务，切换文档后原任务可在后台结束。重复启动复用运行中的任务。显式重试只有父编号相同时才能复用该任务。任务日志继续使用既有清单格式。
- 内置模拟进程通过标准输入接收一条请求，约 6 秒后通过标准输出返回一条完成消息。每条 UTF-8 JSON 对象以换行结束，含换行最多 1024 字节。进程只接受有非空演示文本的合成来源。宿主要求退出码为 0、来源与启动快照一致，并核对序号和事件。版本错误、重复字段、额外字段及截断消息均会失败。

```json
{"version":2,"job":3,"date":"2030-01-02","document":"main","revision":1}
{"version":2,"job":3,"date":"2030-01-02","document":"main","revision":1,"sequence":2,"event":"completed"}
```

此协议仅用于同一桌面程序内的模拟任务。完成消息表示模拟计时结束。旧 CLI 的版本、输入和输出留待 O02 对照。

## R05 合成音频与预览

- Actions 用 [make_wav.py](../tools/make_wav.py) 生成并随应用编入两段 2 秒的单声道 PCM16 提示音，采样率 16 kHz，每份 64044 字节。普通文档用 440 Hz，特别录音用 660 Hz。虚构转写独立于音频，界面明确标注演示来源。
- `import_demo_wav` 仅接收选择和字节。选择须与已保存的日期、文档 ID、修订和行号一致。宿主逐字节比较对应参考音，内容不符返回 `InvalidWav`。重复导入同一绑定成功且不重写清单，写入失败撤回绑定。
- 清单可选字段 `tones_v1` 存放唯一的 `{date, document, revision}` 关联。R04 清单缺少此字段时按空列表读取。重复或失效关联使清单无效。演示音版本与内置参考音固定对应。清单和任务日志均排除路径、文件名和音频字节。
- `load_demo_audio` 对尚未导入的当前来源返回空值，已绑定时返回内置参考音。Web Audio 按音频时钟从所选行起点或行内进度播放至区间终点。切换来源时终止回听并丢弃旧响应。普通文档两行为 [0, 800)、[800, 1600) ms，特别录音为 [0, 900) ms。
- `preview_document` 核对已保存的选择后，复用 CLI 的合成引用和核心匹配规则。只返回当前文档的 `confirmed` 和 `review` 两项计数。前者表示原文相符，证据方向和医生确认独立记录。切换来源需重新预览。R05 只在界面显示计数。

## 逐行复盘

- `load_demo_workspace` 按行返回原话、演示引用与各自的 `matched`，以及独立的人工复盘字段。CLI、桌面预览和逐行核对使用同一组引用与核心匹配逻辑。
- `save_review(selection, review)` 在单写者锁内核对完整已保存选择。复盘包含证据方向 `Unassessed / Supports / Against / Unclear`、医生确认与待办两个布尔值、最多 500 个 UTF-16 码元的批注。清单可选数组 `reviews_v1` 按完整选择唯一，恢复时拒绝重复、超长和失效记录。恢复默认值时移除该项。提交失败回滚，任务日志只含原有任务事件。
- 检索在当前窗口按行对标题、原话、已保存批注做忽略大小写的子串匹配。列表计数按当日行数统计。草稿仅存于内存，选择和复盘串行写入。新增 `follow-up` 为纯文字夹具，禁止绑定提示音。

## 现有夹具

`fixtures/lines.tsv` 首行列名，其余为制表符分隔，文本不含换行与制表符。纯合成场景，不对应任何临床主体。demo 仅解析内置夹具，不应用于任意用户输入。
