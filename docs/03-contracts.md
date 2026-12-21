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

## 现有夹具

`fixtures/lines.tsv` 首行列名，其余为制表符分隔，文本不含换行与制表符。纯合成场景，不对应任何临床主体。demo 仅解析内置夹具，不应用于任意用户输入。合成 WAV 不含这些话语；未来演示用假转写应在界面中标明来源。
