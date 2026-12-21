# 交接状态 · 2026-12-22

## R03 桌面骨架

R03 已通过验收。Windows x64 可在无 DSH 的环境中启动，离线浏览同日两份合成文档，切换时隔离异步响应。下一步为 R04。公开仓库为 [BevalZ/medPAstation](https://github.com/BevalZ/medPAstation)，许可证为 MIT。构建、图标生成、依赖解析和打包均在 GitHub Actions 执行。

- [桌面前端](apps/desktop/src/App.tsx) 使用 React 和 TypeScript。方向键同步切换文档与焦点，点击行更新原话及毫秒区间。每次切换均创建独立视图状态，切回原文档也丢弃先前请求的成功及失败结果。原文相符、证据方向、医生确认分开显示。
- [Tauri 宿主](apps/desktop/src-tauri/src/lib.rs) 只提供加载演示工作区、查询运行状态、发起模拟转写三个命令。桌面与 CLI 共用 [Rust 夹具解析](crates/clinical-demo/src/lib.rs)。宿主失败显示错误，空工作区显示暂无文档，前端测试夹具仅用于测试。
- [Windows 入口](apps/desktop/src-tauri/src/main.rs) 在创建窗口前检查 WebView2，缺失时弹出中文修复提示。NSIS 包内含 WebView2 离线安装器。
- [CI](.github/workflows/ci.yml) 使用 npm 和 Cargo 锁文件构建。独立 Windows runner 下载 NSIS、静默安装、校验包内程序和已安装程序，再用 [界面测试](tools/smoke-windows.ps1) 检查真实窗口中的工作区、方向键和模拟命令。测试使用 Windows UI Automation 读取应用控件。

### 验收记录

[GitHub Actions 50890689243](https://github.com/BevalZ/medPAstation/actions/runs/50890689243) 对应提交 `874c74a`。安装包和独立程序按各自的 SHA-256 核验。Tauri 会向安装包内程序写入包类型标记，因此 Windows 安装结果与 NSIS 内部文件比对。

- [回归用例基线](https://github.com/BevalZ/medPAstation/actions/runs/50875669341) 的 5 个前端用例均失败，修复后全部通过。覆盖焦点与同行号隔离、切走又切回后的迟到成功和失败、空数据、宿主失败。
- 远程命令包括 `cargo test --workspace --offline --locked`（14 项）、`cargo run --offline --locked -p clinical-demo`（main 1/1、special-demo 1/0、Running → Interrupted）、`npm test`（5 项）、`npm audit --audit-level=moderate`（0 个漏洞）、`npm run build` 以及宿主 `cargo test --locked`（Linux 3 项、Windows 4 项）。
- [Windows 安装与运行](https://github.com/BevalZ/medPAstation/actions/runs/50890689243/job/157092575251) 通过。Windows runner 下载 NSIS 并静默安装，校验已安装程序与包内文件一致。运行安装后的程序，检查普通文档加载，发送方向键后核对特别录音原话，触发模拟转写并验证返回的文档编号，关闭窗口后退出码 0。
- 本地使用 Manjaro Linux x64，在 Xvfb 隔离显示下分别运行下载的独立程序和 DEB 解出的程序。按 ↓ 后显示特别录音第 1 行，模拟命令返回 `mock-special-demo`，按 ↑ 后选中普通文档第 2 行，区间 800–1600 ms。收到关窗事件后两者退出码均为 0。虚拟显示报告 DRI3 硬件加速不可用。未在系统中安装 DEB。

### 已下载产物的 SHA-256

通过 `gh run download 50890689243` 下载 [Windows x64](https://github.com/BevalZ/medPAstation/actions/runs/50890689243/artifacts/17476807565) 和 [Linux x64](https://github.com/BevalZ/medPAstation/actions/runs/50890689243/artifacts/17477840568)。本机 `7z t` 检查 NSIS 的 8 项内容通过，安装包的 SHA-256 与 Windows runner 记录一致。下表为解压 Actions 产物后各文件的校验值。

| 产物 | SHA-256 |
| --- | --- |
| medPAstation_0.1.0_x64-setup.exe | `5a4052213778efc24e02112f7dfc6fc0f68bb5c48a3e12cff5387739f9a332e7` |
| medpastation-desktop.exe | `c6fc94e90acdbefbbbe684f55d80c3f921eb63a382dd7ffff61cfa0366193fe2` |
| medPAstation_0.1.0_amd64.deb | `bf69aa005067203a680558bac58bf5082e3dddecf67e14c0ffb5810c9508d4e5` |
| medpastation-desktop | `8afd2fdbfb8b1a0691bfbd4b6d9f9d6dad63215d42480a9551f5d64582edc665` |

### 边界与后续

- 界面始终标明「演示数据 / 模拟处理」。模拟转写仅返回编号。R02 快照在内存中，桌面选择退出后清空。真实音频、持久化、模型、旧库和外部分享尚未接入。缺 WebView2 的提示逻辑由 Windows 单元测试覆盖，未在移除运行时的实体机上验证弹窗。干净 Windows 离线验收安排在 R05。
- 本次产物仅用于测试。签名、正式发行、模型供应商和历史库迁移由所有者另行决定。
- 回滚可关闭样机，在 Windows 的「已安装的应用」中卸载 medPAstation。源码回查使用 R02 验收提交 `34c8626` 的独立检出。合成夹具随程序内置。
- 下一轮指令：先读 STATUS、AGENTS 和 docs/04，按 R04 先补重启、重复、磁盘满、无权限、中断与回滚测试，再实现独立演示目录、单写者、原子清单、任务日志和受控文件与进程管理。构建和打包只在 GitHub Actions 执行，下载成品后验证退出无遗留 worker。

## R01 / R02 历史基线

R01 完成来源、日期、修订、行号、时间、受限标点和引用范围校验。R02 完成内存队列、去重、事件序号、取消、终态保护、快照恢复与显式重试。核心保持无第三方 crate 依赖。

- Actions run：50862037190
- 结果：CI、Linux x64 打包、Windows x64 打包全部通过
- 下载产物：medPAstation-cli-linux-x64.tar.gz、medPAstation-cli-windows-x64.zip、clinical-demo-output
- SHA-256：Linux 891878b4be9feef492846f95d3ede3e07b2cc6c8e2f300c0d53efedf4a96dd78；Windows 2ad59d16f57458f194a0317e37b1cd38b13176e9c98b189f150b0f761c7e9dad
- 本地验证：Linux 远程产物解压后运行通过；Windows 远程压缩包目录内容检查通过。未执行本地构建和打包。
