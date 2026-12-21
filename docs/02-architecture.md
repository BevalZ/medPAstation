# 02 决策与迁移地图

## 已决策

1. 新项目，不 fork 通用编程 Agent。Rust stable edition 2024，首选 Windows x64。纯 Rust 领域层 → Rust 应用层（端口、作业、权限、版本）→ Tauri 2 适配器 → React/TS UI。用例同样能从 CLI 测试。UI 不直连旧库或调用 shell。先只拆 core、app、demo，等边界稳定再拆其他 crate。
2. 原有 Python 业务可在日后授权提供后作为黑箱过渡，不能假定外部 Agent 已得到它。默认演示实现完全自足。Rust 先接管文档、引用、任务和出网策略，再迁移编辑、待办、证据、导出和数据读写。Python 最终只负责可替换推理。去 Python 与脱离 DSH 分别验收。
3. 旧主库是 DuckDB（旧代码 schema 3），不是 SQLite。旧实现对已存在文件即使传 read_only 也可能写建表或升级；严禁以旧连接器预览原库。首版使用合成仓储，后续仅在经授权的停写副本验证，迁移前后做表行数、时间轴、引用、人工历史对账和恢复。每阶段只有一个写者。不同时换库、改推理和重写业务。
4. 操作系统用户数据、模型、缓存、系统凭据、日志、安装资源分开。原音不可变；剪辑、索引、导出按版本生成，最后切换清单指针。支持故障恢复，不以“重跑全部”作为恢复。基础查看器和 CPU/GPU/增强/模型包分发分离。

## 旧系统能力索引（仅供日后对照，不含旧代码）

| 旧模块/命令 | 新边界 | 迁移验收 |
|---|---|---|
| DSH client、connection、jobs、subprocess、工作区文件、ffplay | 桌面适配、Rust 任务服务、播放器 | 关掉 DSH 后可使用，播放与转写时间对应 |
| cli、batch_workflow、pipeline，import/run | JobService、ImportPlan | 重复导入、双开、中断、取消、恢复 |
| db、library、search、tracking、edits、lexicon | Repository、Revision、Todo | 多文档、撤销、日期边界、旧输出失效 |
| memo、medical、evidence、growth、recap、exporter | 结构化输出验证、证据状态、范围与导出策略 | 固定假回复；引用必须落在指定文档修订和行；未经确认不进入长期知识 |
| trim、cut、nvad、asr、speaker、enhance | AudioWorker 与时间映射 | 原音不覆盖、短应答和否定词不消失、数字剂量另测 |

既往本地评估：非 DSH Python 借助已装依赖可导入合成 WAV；没有证明可在干净系统运行。旧版在空转写情形先初始化密钥，独立版必须先检查输入。旧版导出可能按整天打包全文与特别录音，不能沿用为默认。以上是迁移背景，不是本仓测试成绩。

参考而不依赖：[RuAgent 固定快照](https://github.com/Yaoylx/ruagent/tree/48647cbbc854dd15ba6dedb08f7b03612cb4737a)。参考运行时分层、记忆隔离和定期整理，不直接复用 UnixStream、macOS 服务、通用编程工具或全局永久对话记忆。若以后摘取代码，逐项审查其 MIT 署名和依赖许可。
