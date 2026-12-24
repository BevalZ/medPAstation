# medPAstation

medPAstation 是一款面向医生个人的本地优先临床复盘工作站，首个桌面目标平台为 Windows x64，同时提供 Linux x64 和 macOS Universal（Apple Silicon 与 Intel）构建。它希望让医生在下班前用五分钟回顾当天的诊疗记录，循着引用找到原话、核对疑点，把需要跟进的事项整理成待办和学习记录。

## 当前原型

桌面样机默认打开本地演示工作区，界面标有「演示数据 / 模拟处理」。R05 支持导入配套的合成 WAV、按转写行回听和预览当前文档的引用计数。转写内容来自[虚构文本](fixtures/lines.tsv)，音频只含提示音。模拟任务由独立子进程执行。真实转写、旧库迁移和分享文件生成留待后续阶段。

### 试用逐行复盘（开发版）

点击「打开门诊复诊样例」或左侧「门诊复诊 · 血压随访」。这份 12 行合成对话可直接复盘，仅含文字。所有批注请使用虚构内容。

1. 搜索「头晕」，点击第 6 行。对照「这周没有头晕」和待核对引用「这周有头晕」。
2. 选择证据方向，按需勾选「医生确认」「加入待办」，填写人工批注，点击「保存复盘」。原文匹配由核心按引用逐条判断，人工选择按行保存。
3. 清空搜索，点击「待办」回查。搜索可匹配当日文档标题、原话和已保存的批注。取消「加入待办」并保存即可移出列表。
4. 切换文档时可通过「草稿」找回未保存的编辑。草稿只在当前窗口保留，退出前逐行保存。重启可恢复已保存的选择和复盘内容。

## 试用 R05 桌面样机

在 [GitHub Actions](https://github.com/BevalZ/medPAstation/actions/workflows/ci.yml) 选择通过的 CI 运行，从同一次运行的 Artifacts 下载对应系统的桌面包和 `medPAstation-demo-wav`，分别解压。升级前关闭应用，备份下文的 `demo-v1` 目录。

| 系统 | 产物 | 打开方式 |
| --- | --- | --- |
| Windows x64 | `medPAstation-desktop-windows-latest` | 运行 `bundle/nsis/` 下的安装器。已安装 WebView2 时也可直接启动 `medpastation-desktop.exe` |
| Linux x64 | `medPAstation-desktop-ubuntu-latest` | 兼容系统使用 `bundle/deb/` 下的安装包。已有 GTK 3 和 WebKitGTK 4.1 的系统可给 `medpastation-desktop` 添加执行权限后直接运行 |
| Arch Linux x86_64 | `medPAstation-arch-x86_64` | 解压后使用 `sudo pacman -U ./medpastation-0.1.0-2-x86_64.pkg.tar.zst` 安装主包。包依赖 `gtk3`、`webkit2gtk-4.1` 和 `libayatana-appindicator` |
| macOS Universal | `medPAstation-desktop-macos-universal` | 在 Apple Silicon（M 系列）或 Intel Mac 上打开 DMG，将 `medPAstation.app` 拖入 Applications。包内同时包含 `arm64` 和 `x86_64` |

Windows 启动先检测 WebView2。检测失败时，系统对话框会提示重新运行随附离线运行时的安装包。演示工作区无需 DSH、账号或模型密钥。

1. 选择普通文档，点击「导入合成 WAV」，打开 `main.wav`。点击第 2 行，核对右侧原话和 800–1600 ms 区间，回听 440 Hz 提示音。可暂停、拖动进度并继续回听。
2. 点击「导出预览」，应显示原文相符 1 条、待核对 1 条。预览仅统计当前文档，排除音频、原话、全文和原始 JSON。
3. 切到特别录音，导入 `special-demo.wav`。第 1 行应播放 0–900 ms 的 660 Hz 提示音。再次预览，应显示原文相符 1 条、待核对 0 条。选错 WAV 时会提示不匹配，仍可浏览和预览。
4. 选择「打开演示书签」，打开仓库的 [bookmark.json](fixtures/bookmark.json)，确认回到普通文档第 2 行。书签限 1 KiB 以内的 JSON，日期、文档 ID、修订和行号须与内置夹具一致。
5. 等待「位置已保存」，关闭后重新打开，核对文档、所选行和回听按钮。焦点在文档列表时用 ↑ ↓ 切换。另开窗口时，应看到工作区占用提示。
6. 点击「运行模拟转写」，可在约 6 秒内取消。任务运行时关闭应用，再次打开应看到「已中断」。点击「重试模拟转写」，核对新任务编号及父任务编号。

位置保存期间，任务面板会等待同步。若保存失败，先点击「重新保存」。切换文档时原任务会继续运行，回到原文档任意一行均可查看状态。

### 在 Windows 沙箱中离线验收

使用已启用 Windows 沙箱的 Windows x64 电脑。从同一次 CI 运行下载 `medPAstation-windows-offline-check`，解压至独立的本地空目录。在该目录打开 PowerShell 并执行以下命令。

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start-sandbox.ps1
~~~

启动器在当前目录生成 `medPAstation.wsb`。沙箱禁用网络、麦克风、摄像头、剪贴板和打印机重定向，只读映射 `payload` 目录。安装和测试均在临时来宾系统中进行。脚本先检查来宾环境及安装器和两份 WAV 的 SHA-256，再启动桌面样机。

1. 依据沙箱内 PowerShell 窗口的步骤，从来宾桌面 `R05-WAV` 导入可写副本。确认两种音高、暂停与继续、文档切换和预览计数。停留在特别录音，等待位置保存后关窗。
2. 核对通过后在来宾控制台输入 `YES`。脚本会重启样机。核对恢复及两篇回听，再次停留在特别录音并关窗，按提示确认。
3. 脚本检查退出码、保存的文档及两份绑定、网络状态、源文件和副本哈希。在关闭沙箱前记录系统版本、安装器哈希和各项结果。关闭沙箱会删除来宾内的数据。

## 本地演示数据

Windows 默认目录为 `%LOCALAPPDATA%\com.medpastation.desktop\demo-v1`。Linux 使用 `$XDG_DATA_HOME/com.medpastation.desktop/demo-v1`，默认在 `~/.local/share` 下。R03 首次升级会从内置普通文档第 1 行开始。

应用通过 `writer.lock` 的操作系统文件锁限制写入者。锁文件可在退出后保留，进程关闭会释放锁。位置和任务事件共同保存在 `manifest.json`，每次先同步同目录暂存文件再原子替换。遇到写入失败时，界面会显示错误并允许重试。清单损坏或版本未知时，应用保留原文件并停止加载。

R05 可读取 R04 清单。导入时宿主逐字节核对配套提示音，只在清单中保存日期、文档 ID 和修订的关联。重启时使用对应的内置音频。R04 无法读取带 `tones_v1` 的清单。回退前关闭应用，保留当前目录副本，再从升级前备份还原整个 `demo-v1` 目录。桌面依赖支持标准库文件锁的 Rust 1.89+。

逐行复盘版可读取 R04、R05 的清单。保存的人工批注以明文写入本地清单。旧版遇到含 `reviews_v1` 的清单或新增门诊文档的选择和任务时会拒绝加载，回退时请使用升级前备份。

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

推送 main、提交 PR 或在 GitHub Actions 手动运行 CI，均会远程测试并打包 Windows、Linux 和 macOS Universal 版本。独立 Windows 与 macOS 任务下载产物，验证安装、界面、宿主通信和两个 CPU 架构。每次运行的 `medPAstation-checksums` 提供桌面程序、安装器、CLI 包及合成 WAV 的 SHA-256。正式发布由所有者在 GitHub Actions 针对已有标签手动触发。[打包与发布步骤](docs/05-release.md#构建和打包策略)

## 文档

- [产品范围](docs/01-product.md) · [架构与迁移](docs/02-architecture.md) · [数据与任务契约](docs/03-contracts.md)
- [开发计划与验收清单](docs/04-backlog.md) · [开源与发行要求](docs/05-release.md)
- [开发交接](START_HERE.md) · [协作规则](AGENTS.md) · [当前状态](STATUS.md)

## 许可与数据

项目源码和文档采用 [MIT 许可](LICENSE)。公开 issue、测试、日志和截图只使用人工合成数据。请勿提交患者资料。
