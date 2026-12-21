# medPAstation

medPAstation 是一款面向医生个人的本地优先临床复盘工作站，首个目标平台为 Windows x64。它希望让医生在下班前用五分钟回顾当天的诊疗记录，循着引用找到原话、核对疑点，把需要跟进的事项整理成待办和学习记录。

## 当前原型

桌面样机默认打开本地演示工作区，界面标有「演示数据 / 模拟处理」。桌面和命令行共用 [合成夹具](fixtures/lines.tsv)。R04 会保存当前文档、所选行和模拟任务状态。独立子进程演示任务执行与取消，真实音频、数据库、模型与导出功能留待后续阶段。

## 试用 R04 桌面样机

在 [GitHub Actions](https://github.com/BevalZ/medPAstation/actions/workflows/ci.yml) 选择通过的 CI 运行，从 Artifacts 下载对应压缩包并解压。

| 系统 | 产物 | 打开方式 |
| --- | --- | --- |
| Windows x64 | `medPAstation-desktop-windows-latest` | 运行 `bundle/nsis/` 下的安装器。已安装 WebView2 时也可直接启动 `medpastation-desktop.exe` |
| Linux x64 | `medPAstation-desktop-ubuntu-latest` | 兼容系统使用 `bundle/deb/` 下的安装包。已有 GTK 3 和 WebKitGTK 4.1 的系统可给 `medpastation-desktop` 添加执行权限后直接运行 |

Windows 启动先检测 WebView2。检测失败时，系统对话框会提示重新运行随附离线运行时的安装包。演示工作区无需 DSH、账号或模型密钥。

1. 点击普通文档第 2 行，右侧应显示同一行的原话和毫秒区间。
2. 按 ↓ 切到特别录音，确认原话来自特别录音第 1 行。按 ↑ 返回，焦点和原话应一起切回普通文档。
3. 选择「打开演示书签」，打开仓库的 [bookmark.json](fixtures/bookmark.json)，确认回到普通文档第 2 行。书签限 1 KiB 以内的 JSON，日期、文档 ID、修订和行号须与内置夹具一致。
4. 等待「位置已保存」，关闭后重新打开，核对文档和所选行。另开窗口时，应看到工作区占用提示。
5. 点击「运行模拟转写」，可在约 6 秒内取消。任务运行时关闭应用，再次打开应看到「已中断」。点击「重试模拟转写」，核对新任务编号及父任务编号。

## 本地演示数据

Windows 默认目录为 `%LOCALAPPDATA%\com.medpastation.desktop\demo-v1`。Linux 使用 `$XDG_DATA_HOME/com.medpastation.desktop/demo-v1`，默认在 `~/.local/share` 下。R03 首次升级会从内置普通文档第 1 行开始。

应用通过 `writer.lock` 的操作系统文件锁限制写入者。锁文件可在退出后保留，进程关闭会释放锁。位置和任务事件共同保存在 `manifest.json`，每次先同步同目录暂存文件再原子替换。遇到写入失败时，界面会显示错误并允许重试。清单损坏或版本未知时，应用保留原文件并停止加载。

需要回退演示工作区时，先关闭应用，保留当前目录副本，再从已知有效的备份还原整个 `demo-v1` 目录。任务日志仅包含演示标识、修订、任务关系和状态事件。桌面依赖支持标准库文件锁的 Rust 1.89+。

## 命令行与核心验收

同一天的两份合成文档都有第 1 行，只有特别录音的第 1 行包含「记录完成」。普通文档引用这句话时，应留在待核对列表。修订号改变后，旧引用需要重新核对。

GitHub Actions 使用 Rust stable（核心要求 1.88+）和 Node.js 22，按仓库锁文件安装依赖并构建桌面包。本地仅下载产物验证。以下为 Actions 的核心验收命令。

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

推送 main 后，CI 执行核心、前端和宿主测试，远程构建 Windows NSIS 与 Linux DEB。独立 Windows 任务重新下载产物，启动应用并验证界面和宿主通信。针对已有 tag 的打包工作流由所有者手动触发。

## 文档

- [产品范围](docs/01-product.md) · [架构与迁移](docs/02-architecture.md) · [数据与任务契约](docs/03-contracts.md)
- [开发计划与验收清单](docs/04-backlog.md) · [开源与发行要求](docs/05-release.md)
- [开发交接](START_HERE.md) · [协作规则](AGENTS.md) · [当前状态](STATUS.md)

## 许可与数据

项目源码和文档采用 [MIT 许可](LICENSE)。公开 issue、测试、日志和截图只使用人工合成数据。请勿提交患者资料。
