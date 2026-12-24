# 交接状态 · 2026-12-22

## 开发版逐行复盘验收 · 2026-12-25

- 用户反馈旧包仍近似空壳后，增加了三文档合成工作区。新增 `follow-up` 门诊复诊 / 血压随访样例，共 12 行纯文字演示，继续明确标识“演示数据 / 模拟处理”。普通文档和特别录音的 R05 合成音流程保持可用。
- 桌面端新增跨文档全文检索，支持标题、演示原话和已保存批注的大小写不敏感子串查询。结果点击后按日期、文档、修订和行号精确定位。新增待办、引用疑点、已确认、有批注、草稿筛选。输入框内方向键不再切换文档。
- 右栏新增逐行复盘编辑器。原文匹配、证据方向、医生确认、人工批注、待办均为独立字段。待核对引用仍保持待核对，即便医生已确认，避免把人工判断改写成文本匹配。
- Rust 清单新增可选 `reviews_v1`，完整选择作为键，批注最多 500 个 UTF-16 码元。重复、失效、超长、过期选择拒绝。提交失败回滚，默认复盘移除记录。重启恢复已保存复盘。
- GitHub Actions 运行 `51617656562` 已通过 Rust、前端 22 项测试、Linux、Windows、macOS Universal、Arch 构建与 Windows 下载验收。Arch 包 artifact `17782306064`，摘要 `sha256:c1bc77ed09f410b0f0ed464ebf1e03d7ac2a10e6dad0cbc02db8cc6fc89847ab`。macOS Intel 远程验收完成，Universal 切片仍包含 arm64 与 x86_64。
- 本机 Manjaro 已用用户级 Arch 根安装 `medpastation 0.1.0-2`。包主文件 SHA-256 为 `23ab2cfe057b15af644d71dc9e48e88c6b5559ea749caa1ccc64587aa3475158`。在隔离 Xvfb 窗口验证搜索、选择、批注、证据方向、医生确认、待办、重启恢复和待办跳回。窗口截图确认非空白并显示实际功能。
- 本机真实用户演示清单未被测试改写。验收使用隔离 `XDG_DATA_HOME`，另将用户清单备份为 `~/.local/opt/medPAstation/0.1.0/manifest-before-1fab2e6.json`。当前菜单启动器通过 `systemd-run --user gio launch` 可持续运行。
- 未验证事项仍是 Apple Silicon 原生执行、签名、公证和干净 Mac 安装。GitHub Actions 在 Intel runner 已完成 Universal 切片检查与 Intel 运行。真实临床数据、旧 Python/O02 接入、模型推理和分享文件继续未启用。

## Arch Linux x86_64 包与 Linux 白屏修复

- 本机 Manjaro Linux x86_64 之前的 Linux 裸二进制出现空白窗口，日志为 `Failed to create GBM buffer`。已在 Linux 主入口默认设置 `WEBKIT_DISABLE_DMABUF_RENDERER=1`，保留用户显式环境变量。
- 提交 `9a203b1` 的远程 Linux 构建在本机 12 秒启动测试中不再输出 GBM 错误，演示工作区 manifest 正常生成。
- 提交 `b540425` 增加 `packaging/arch/PKGBUILD` 和 Actions `Package Arch Linux x86_64` 任务。运行 `51373826423` 的 Arch 任务成功，生成 `medpastation-0.1.0-1-x86_64.pkg.tar.zst`。
- 由于当前 sudo 需要交互密码，不能代替用户写入系统 `/usr`。已用 pacman 用户 root 加 fakeroot 登记并安装到 `~/.local/arch-root`，`pacman -Q` 返回 `medpastation 0.1.0-1`。桌面启动器已指向该包内程序，当前进程正在运行，启动日志为空，演示 manifest 正常。包 SHA-256 为 `5cbf99d0e71f2b2a41a6b6f3f1b05461673fa99a5f4e5c550f79096cf9efd510`。
- 要进行系统级安装，用户可运行 `sudo pacman -U /tmp/tmp.srW6KlJyy9/medpastation-0.1.0-1-x86_64.pkg.tar.zst`。

## macOS Universal 发布跟进

- 目标是为 Apple Silicon（M 系列）和 Intel Mac 提供 GitHub Actions 构建的 Universal DMG 与 CLI，并把 Mac 附件添加到公开 Release。
- 最新提交 6f2e30e 的 macOS 打包成功，lipo 已检查 CLI 与 app 同时包含 arm64、x86_64。下载后验收因 Intel runner 尝试用 arch -arm64 执行而失败。已将运行时验收调整为 Intel 原生 x86_64，并保留双架构切片检查。
- 之前失败运行：[Actions 51083481783](https://github.com/BevalZ/medPAstation/actions/runs/51083481783)。DMG 校验、挂载和复制 app 成功，失败点为 Intel runner 不支持执行 arm64。尚未有 Apple Silicon 原生运行结果。
- Release v0.1.0 目前有九个 Windows/Linux/合成音附件，没有 macOS 附件。Mac universal 打包已存在于当前 main，但 v0.1.0 标签仍指向较早提交 45a4395。发布工作流需要在 Actions 中以准确的构建提交打包，并将 Mac 文件追加到现有 Release，不能用旧标签源码声称构建出这些 Mac 包。
- 已在 [Package release artifacts](.github/workflows/release.yml) 加入 `publish_macos_to_existing` 模式。它使用手动运行所选提交的 CI 产物，只追加 Universal DMG、Universal CLI 和 `SHA256SUMS-macOS` 到已有 Release。文档已说明该路径。
- 主分支提交 `55491f4` 的完整 CI [运行 51097543116](https://github.com/BevalZ/medPAstation/actions/runs/51097543116) 已通过。Rust、前端、Linux、Windows、macOS Universal 打包，Windows 安装验收，macOS DMG 校验、Universal 切片检查、Intel 原生 CLI/worker/桌面启动验收，以及总 SHA-256 清单均通过。
- 首次发布运行 [51102147626](https://github.com/BevalZ/medPAstation/actions/runs/51102147626) 的 Mac 验收通过，但 Windows UI 自动化一次性等待控件失败，汇总任务因此跳过发布。使用同一提交重试后，[运行 51108410173](https://github.com/BevalZ/medPAstation/actions/runs/51108410173) 全部通过，并成功将 Mac 附件追加到 `v0.1.0`。
- 公开 Release [v0.1.0](https://github.com/BevalZ/medPAstation/releases/tag/v0.1.0) 现有 12 个附件，新增 `medPAstation_0.1.0_universal.dmg`（5,722,723 bytes）、`medPAstation-cli-macos-universal.tar.gz`（403,086 bytes）和 `SHA256SUMS-macOS`。从公开地址下载这三个文件后执行 `shasum -a 256 --check --strict SHA256SUMS-macOS`，两个包均返回 `OK`。Release API digest 分别为 DMG `a785a4a09f48f138a6cb113345780ad4fe5b64e3004f7c6d5c176d2252a91a75`，CLI `cb572028e14dccf249240bbd01bf955167509dea04f7560635efbbafa4e15b4b`。
- Mac 包为未签名、未公证的演示发行包。当前 GitHub 托管 runner 是 Intel，已验证 Universal 中包含 `arm64` 和 `x86_64`，并在 Intel 上运行 `x86_64`。Apple Silicon 原生运行、签名、公证和干净 Mac 安装仍未验证。
- 2026-12-23 完整远程验证 [CI 51115411781](https://github.com/BevalZ/medPAstation/actions/runs/51115411781) 通过全部 10 个任务。Windows 下载后验收确认初始文档预览、合成 WAV 未被修改，macOS 下载后验收确认 Intel CLI、worker 和桌面工作区初始化。
- 从公开 Release 下载 12 个附件到临时目录后，主清单 SHA256SUMS 的 8 个文件全部返回 OK，SHA256SUMS-macOS 的 DMG 与 Universal CLI 也全部返回 OK。Linux 和 macOS CLI tar.gz、Windows ZIP、NSIS 安装器、DEB ar 结构、WAV PCM 格式均已检查。当前 Linux 验收机没有 dpkg-deb 和 macOS hdiutil，因此 DEB 元数据和 DMG 挂载以远程 Actions 验收结果为准。
- 下载的 Linux CLI 直接运行，输出 main 为 1 confirmed / 1 review、special-demo 为 1 confirmed / 0 review，并显示 Running -> Interrupted。独立 CLI 不实现 `--demo-worker` 参数，worker 行为以远程桌面 smoke 任务为准。

## R05 后续 · 任务范围与离线验收工具

目标为阻止位置未保存时误操作其他文档的任务，核对模拟进程来源，并让干净 Windows 离线回听验收可以直接使用 Actions 下载包。先读本节，再看下方 R05 实测记录。

### 变更与测试

- [任务面板](apps/desktop/src/TaskPanel.tsx) 在位置保存后按完整选择恢复查询。日期、文档、修订或行号与已保存选择不符时，[宿主](apps/desktop/src-tauri/src/lib.rs) 会拒绝查询、启动、取消及重试。运行中任务只有在指定父编号吻合时才能复用显式重试。后台回收以原任务为准，允许用户切换文档或行。
- [模拟进程](apps/desktop/src-tauri/src/worker.rs) 使用 [本项目的 v2 管道协议](docs/03-contracts.md)，请求和完成消息绑定任务号、日期、文档和修订。拒绝未知来源、旧版本、额外或重复字段、截断和超长消息。持久化格式兼容原 R05。
- [先行用例](https://github.com/BevalZ/medPAstation/actions/runs/50972872799) 在旧实现上复现 7 项前端失败。更新后 `npm test` 通过 18 项，`npm audit --audit-level=moderate` 报告 0 个漏洞，`npm run build` 成功。远程 `cargo test --workspace --offline --locked` 通过 14 项，CLI 的两份预览及中断恢复基线通过。
- 在 Manjaro Linux x64 通过 `gh run download 50976750655` 获取 [独立程序](https://github.com/BevalZ/medPAstation/actions/runs/50976750655/artifacts/17511989353)，SHA-256 为 `6b0a0e4a27d1157f359f822da2a91709283b6aca4a2cba2d882adf2d3df6c0c7`。直接运行 `--demo-worker` 管道入口。两份合法请求各返回一条与来源一致的完成消息，退出码 0。6 组错误输入及提前关闭管道均无输出，退出码 1。该次运行的 Windows 安装与重试成功，新增沙箱配置测试在路径比较处失败。

- [Actions 50979468408](https://github.com/BevalZ/medPAstation/actions/runs/50979468408) 对应提交 `649a014`。修正路径断言后 7 个任务全部通过。宿主 `cargo test --locked` 在 Linux 通过 16 项、Windows 通过 17 项。[Windows 安装验收](https://github.com/BevalZ/medPAstation/actions/runs/50979468408/job/157387493859) 通过合成音导入、两篇预览、关窗回收、重启及重试。Windows PowerShell 5.1 验证了沙箱只读映射、特殊路径、环境预检、哈希和重启状态的正反例。

### 离线验收包与下一步

[Windows 沙箱验收包](https://github.com/BevalZ/medPAstation/actions/runs/50979468408/artifacts/17513643539) 内含同一次安装测试使用的 NSIS。Actions 记录的 ZIP SHA-256 为 `9547929669dc21e59cf4c829fdcdda69a810a93bcfe64a846f052fd7de690f43`，Windows 任务记录的 `setup.exe` SHA-256 为 `d40a554d392b3d30c1864cdc0ac3957e4a5e62f0e355f3adb3727f01f9a9b861`。

- [沙箱启动器](tools/start-sandbox.ps1) 只读映射验收包的六个文件。[来宾脚本](tools/offline-check.ps1) 检查环境和 SHA-256，在来宾内安装并使用可写的合成音副本，分两次确认回听和重启。脚本验收与人工实听步骤见 [README](README.md)。
- 当前开发环境为 Linux。干净 Windows 沙箱内的离线安装、音频输出及人工核对仍待执行。回退时关闭工作站并备份 `demo-v1`，可使用下方原 R05 完整程序。沙箱验收结束后关闭沙箱即可清除来宾数据。
- 下一轮在启用了 Windows 沙箱的 x64 电脑完成 README 的离线验收并记录结果。原始启动包只含新项目合成数据。O02 等所有者另行提供已清理的旧接口、授权源码或带版本和期望输出的合成样例。当前模拟协议仅验证新项目的任务行为。

## R05 音频与预览 · 功能通过，待干净 Windows 离线验收

本轮目标为合成 WAV 导入、按行回听、源文件保护及当前文档预览。提交 `82858f2` 的 [Actions 50953865213](https://github.com/BevalZ/medPAstation/actions/runs/50953865213) 全部 7 项任务通过。构建和打包均在 GitHub Actions 上完成。试用步骤见 [README](README.md)。

### 变更

- [桌面宿主](apps/desktop/src-tauri/src/store.rs) 逐字节核对 Actions 生成的两份参考音。清单只增加按日期、文档和修订保存的绑定。重复导入、错误来源、旧修订、截断、篡改和磁盘满均有测试。兼容 R04 工作区，详见 [R05 契约](docs/03-contracts.md)。
- [时间轴](apps/desktop/src/AudioTimeline.tsx) 标明虚构转写与提示音的关系。[播放器](apps/desktop/src/LinePlayer.ts) 支持按行回听、暂停、定位和继续。切换来源会终止播放，音频设备延迟就绪时也会丢弃过期请求。
- [预览](apps/desktop/src/Preview.tsx) 与 CLI 复用同一套合成引用和 Rust 判断规则。仅显示本篇原文相符和待核对计数。无模型可浏览，界面标有「演示数据 / 模拟处理」。

### 命令与验收

- 先行测试分别复现了 [4 项功能缺失](https://github.com/BevalZ/medPAstation/actions/runs/50939428941) 和 [设备就绪前取消播放的错误](https://github.com/BevalZ/medPAstation/actions/runs/50944031448)。修复后 `npm test` 通过 16 项，`npm audit --audit-level=moderate` 为 0 个漏洞，`npm run build` 成功。
- `cargo test --workspace --offline --locked` 通过 14 项。CLI 普通文档 1 相符 / 1 待核对，特别录音 1 / 0，恢复为 Interrupted。宿主 `cargo test --locked` 在 Linux 通过 12 项、Windows 通过 13 项。
- [独立 Windows x64 runner](https://github.com/BevalZ/medPAstation/actions/runs/50953865213/job/157305192384) 下载并静默安装 NSIS，已安装程序与包内文件哈希一致。通过系统选择器导入普通文档提示音，原文件哈希一致。验证两篇预览、切换后尚未导入、模拟任务、关窗退出码 0、子进程退出、重启恢复和手动重试。
- 本机 Manjaro Linux x64 用 `gh run download 50953865213` 下载 Linux 包和 WAV。Xvfb 下分别运行独立程序和 DEB 解出的程序。两者均拒绝跨文档导入，正确导入后可按行回听并恢复，重启前后正常退出码均为 0。两份 WAV 测试前后 SHA-256 一致。
- 独立 PipeWire 虚拟输出通过 `parecord` 采集 48 kHz 单声道合成音。普通第 2 行实测约 0.800 秒，暂停定位至 1200 ms 后续播约 0.400 秒，特别录音第 1 行及重启后约 0.900 秒。整行过零估频分别约 439–440 Hz 和 659–660 Hz。起点由前端测试校验，等频提示音本身只能验证频率和时长。虚拟显示环境有 DRI3、桌面门户和实时调度服务警告。

### 验收产物与 SHA-256

[Windows x64](https://github.com/BevalZ/medPAstation/actions/runs/50953865213/artifacts/17503538235) · [Linux x64](https://github.com/BevalZ/medPAstation/actions/runs/50953865213/artifacts/17503746225) · [合成 WAV](https://github.com/BevalZ/medPAstation/actions/runs/50953865213/artifacts/17503162404)

Windows 包首次下载中断，改用 `gh api` 重新下载，ZIP 的 SHA-256 与 Actions 元数据一致。解压后 `7z t` 检查 NSIS 的 8 项文件通过，包内含 WebView2 离线安装器。安装器 SHA-256 与 Windows 验收任务一致。

| 文件 | SHA-256 |
| --- | --- |
| medPAstation_0.1.0_x64-setup.exe | `fa1f9c5e5f97d3253f43329c0bf6ad4f2e2c746c75b698345a21c5022d786048` |
| medpastation-desktop.exe | `f14567f259436bc6e5786c0f0cd391a495e553c678c73475e0ae101a19bc0e6b` |
| medPAstation_0.1.0_amd64.deb | `8616d40cb51d8d0e4020096f537c1760b502b284b5c1cdfe1372e6b721691653` |
| medpastation-desktop | `de778d79f7d2073988a6e0a8f0e574046ec46944e7baf382eaf8593c3ca593a4` |
| main.wav | `b489726ad88528a82a3fb2b5cb54d54e3a1c6d2b58d07d769a17ebdcdd53ec92` |
| special-demo.wav | `086a88dd3852ec1017e0ff351ecd655f0bb21bcff706985456c12cddd4272f46` |

### 验证范围、回退与下一步

- Windows 验收使用一次性 GitHub 托管镜像。安装器和应用只继承系统环境白名单，进程搜索路径排除开发 Python 和 DSH。测试期间临时移走系统 Python 启动器并在结束时恢复。镜像仍预装开发工具且有网络。Windows 实际音频输出、干净系统断网安装和 Linux 系统级 DEB 安装尚未验证。
- 回退时关闭应用，备份当前 `demo-v1`，恢复升级前的整目录副本，再运行 R04。R04 会拒绝含 `tones_v1` 的清单。
- 下一轮先读 STATUS、AGENTS 和 docs/04。在无密钥、无开发 Python、无 DSH 的干净 Windows x64 系统断网安装本轮 NSIS，按 README 验证两段音频、预览、原文件哈希和重启，记录系统与结果后再勾选 R05。O02 等所有者另行提供获授权的已清理接口、源码或合成样例。当前仅有演示数据和模拟任务。

## R04 本地持久化 · 历史验收

目标为恢复上次选择、限制并发写入、持久化模拟任务并管理子进程。下一步为 R05。所有编译、依赖锁更新和打包均由 GitHub Actions 执行。以下记录对应提交 `2bd1bb7` 和 [Actions 50929631716](https://github.com/BevalZ/medPAstation/actions/runs/50929631716)。

### 变更

- [工作区存储](apps/desktop/src-tauri/src/store.rs) 在应用本地数据目录下创建 `demo-v1`。文件锁限制单写者，选择与任务日志共同提交。日志重放复用 R02 队列，失败写入撤回内存变更，损坏清单保留原件。格式见 [R04 契约](docs/03-contracts.md)。
- [桌面界面](apps/desktop/src/App.tsx) 支持保存文档和行号，读取 [演示书签](fixtures/bookmark.json)，显示保存失败并提供重试。宿主只接收定位字段。使用 [任务面板](apps/desktop/src/TaskPanel.tsx) 查看当前文档的最后一项任务、取消或显式重试。
- [模拟进程](apps/desktop/src-tauri/src/worker.rs) 使用内置程序的固定入口和受限管道协议。桌面退出时终止并回收子进程。重启时将运行中任务标为已中断，保留重试关系。
- 测试依赖 jsdom 更新为 31.3.0，parse5 更新为 8.1.1，解决前端依赖审计阻塞。

### 命令与验收

- 7 个远程任务全部通过。`cargo test --workspace --offline --locked` 通过 14 项，CLI 的两份文档计数和中断恢复输出符合 R01/R02 基线。`npm test` 通过 11 项，`npm run build` 成功，`npm audit --audit-level=moderate` 报告 0 个漏洞。
- 宿主 `cargo test --locked` 在 Linux 通过 9 项，在 Windows 通过 10 项。覆盖双开、重复提交、重启、过期或错误书签、残留暂存文件、损坏清单、迟到终态、日志容量及协议校验。通过注入 StorageFull 和 PermissionDenied 验证替换清单前失败的回滚。
- [Windows x64 安装及重启](https://github.com/BevalZ/medPAstation/actions/runs/50929631716/job/157224005842) 在独立 runner 下载并静默安装 NSIS，校验安装后的程序与包内文件一致。切至特别录音并启动模拟任务，关窗后程序以 0 退出，子进程已退出。重开后恢复特别录音和已中断状态，手动重试成功。
- 本机 Manjaro Linux x64 使用 `gh run download 50929631716` 下载两平台产物。Xvfb 隔离显示中分别运行独立程序和 DEB 解出的程序，验证中文目录、双开拦截、恢复第 2 行、强制终止主进程后子进程退出、重试、取消、成功状态恢复、只读目录下原清单保持完整。正常关闭退出码 0，强制终止为 SIGKILL。虚拟显示报告 DRI3 硬件加速不可用。通过系统文件选择器打开书签并重启，确认选择已恢复且书签字节一致。

### 验收产物与 SHA-256

[Windows x64](https://github.com/BevalZ/medPAstation/actions/runs/50929631716/artifacts/17493631698) · [Linux x64](https://github.com/BevalZ/medPAstation/actions/runs/50929631716/artifacts/17494051774)

Windows 安装包经本机 `7z t` 校验 8 个文件通过，含离线 WebView2 安装器，SHA-256 与 Windows runner 一致。

| 文件 | SHA-256 |
| --- | --- |
| medPAstation_0.1.0_x64-setup.exe | `3a46526ac2252799af7f913efdc05b60fcbf2c204e8a01e054a01e58e29cb666` |
| medpastation-desktop.exe | `71c1d49522596ded953c6fb5ca341921d7a53886af61bb939e40022f73f611af` |
| medPAstation_0.1.0_amd64.deb | `c0b69a181cccd543de5100b496e8ab335921ab8f92544b453720922959cc8027` |
| medpastation-desktop | `ea7ff1d85166019809eae7b1e24d7bbbffa7da31719e93d2614b4ddbee75d39e` |

### 验证范围与下一步

- 全程使用合成记录，界面标注「演示数据 / 模拟处理」。磁盘满采用故障注入。物理断电、Windows 强制杀进程、干净系统离线安装、实际音频、真实模型和旧库迁移尚未验证。Linux 直接运行解出的程序，未做系统级 DEB 安装。
- 回滚时关闭桌面应用，备份 `demo-v1`，按 [README](README.md) 还原上次有效的目录副本。可使用 R03 验收产物或单独检出 `53cfe49` 回查旧版本。
- 下一轮指令：先读 STATUS、AGENTS 与 docs/04，按 R05 先补合成 WAV 导入、原音不变、同行号跨文档隔离和当前范围预览测试，再接入回听与预览。在无密钥、无开发 Python、无 DSH 的干净 Windows 上验证。构建和打包继续只用 GitHub Actions，下载产物后验证。

## R03 桌面骨架 · 历史验收

R03 已通过验收。Windows x64 可在无 DSH 的环境中启动，离线浏览同日两份合成文档，切换时隔离异步响应。公开仓库为 [BevalZ/medPAstation](https://github.com/BevalZ/medPAstation)，许可证为 MIT。构建、图标生成、依赖解析和打包均在 GitHub Actions 执行。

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

## R01 / R02 历史基线

R01 完成来源、日期、修订、行号、时间、受限标点和引用范围校验。R02 完成内存队列、去重、事件序号、取消、终态保护、快照恢复与显式重试。核心保持无第三方 crate 依赖。

- Actions run：50862037190
- 结果：CI、Linux x64 打包、Windows x64 打包全部通过
- 下载产物：medPAstation-cli-linux-x64.tar.gz、medPAstation-cli-windows-x64.zip、clinical-demo-output
- SHA-256：Linux 891878b4be9feef492846f95d3ede3e07b2cc6c8e2f300c0d53efedf4a96dd78；Windows 2ad59d16f57458f194a0317e37b1cd38b13176e9c98b189f150b0f761c7e9dad
- 本地验证：Linux 远程产物解压后运行通过；Windows 远程压缩包目录内容检查通过。未执行本地构建和打包。
