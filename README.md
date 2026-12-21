# medPAstation

medPAstation 是一款面向医生个人的本地优先临床复盘工作站，首个目标平台为 Windows x64。它希望让医生在下班前用五分钟回顾当天的诊疗记录，循着引用找到原话、核对疑点，把需要跟进的事项整理成待办和学习记录。

## 当前原型

当前交付包括 Rust 核心、命令行演示和 R03 桌面骨架。桌面界面展示同一天两份合成文档，支持鼠标和方向键切换文档、点击转写行定位原话，并演示迟到任务结果的丢弃。桌面任务只返回 mock ID，不写入真实数据。R03 暂未包含真实音频、数据库、持久化和模型。

同一天的两份合成文档都有第 1 行，只有特别录音的第 1 行包含「记录完成」。普通文档引用这句话时，应留在待核对列表。修订号改变后，旧引用需要重新核对。

Rust 核心需要 Rust 和 Cargo 1.88+。桌面包另需 Node.js 22 和 npm。所有正式测试、构建和打包由 GitHub Actions 执行，本地只下载 Actions 产物并验证。

~~~sh
cargo test --workspace --offline --locked
cargo run --offline --locked -p clinical-demo
~~~

预期输出节选，实际验收记录见 [STATUS](STATUS.md)。

~~~text
main: 1 confirmed, 1 review
special-demo: 1 confirmed, 0 review
模拟内存快照恢复: Running -> Interrupted
~~~

confirmed 只统计原话片段匹配。医生确认和证据判断需要单独记录。任务恢复在同一进程中模拟，预览只返回计数。演示使用[合成文本](fixtures/lines.tsv)，仅供开发验证。

## 开发路线

| 阶段 | 交付目标 | 验收重点 |
| --- | --- | --- |
| M0 公开源码 | MIT 许可的独立仓库 | 首次提交仅含审过的源码、文档和合成样例 |
| M1 Rust 核心 | 可复核的引用和可恢复的任务 | 文档隔离、编辑后失效、取消和中断恢复 |
| M2 Windows 样机 | 从选择文档到定位原话、回听与预览 | 干净系统离线启动，重启恢复，原音保持完整 |
| M3 业务迁移 | 转写、检索、修订、待办和复盘 | 使用获授权样例逐项对照，保留人工修改 |
| M4 发行和学习 | 安装包、可选本地推理、病例随访和复习 | 验证升级与回退，跨日关联须由医生确认 |

业务规则由 [clinical-core](crates/clinical-core/src/lib.rs) 提供，[clinical-app](crates/clinical-app/src/lib.rs) 管理任务，[clinical-demo](crates/clinical-demo/src/main.rs) 串联合成用例。桌面样机位于 apps/desktop，使用 Tauri 2、React 和 TypeScript。

推送 main 后，CI 会测试桌面交互和构建 Windows、Linux 桌面产物。通过 [GitHub Actions](https://github.com/BevalZ/medPAstation/actions) 下载产物后再做本机安装和运行验证。正式 tag 的安装包由 Package release artifacts workflow 远程生成。

## 文档

- [产品范围](docs/01-product.md) · [架构与迁移](docs/02-architecture.md) · [数据与任务契约](docs/03-contracts.md)
- [开发计划与验收清单](docs/04-backlog.md) · [开源与发行要求](docs/05-release.md)
- [开发交接](START_HERE.md) · [协作规则](AGENTS.md) · [当前状态](STATUS.md)

## 许可与数据

项目源码和文档采用 [MIT 许可](LICENSE)。公开 issue、测试、日志和截图只使用人工合成数据。请勿提交患者资料。
