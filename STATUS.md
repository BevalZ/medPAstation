# 交接状态 · 2026-12-22

验收状态：R01 和 R02 已由 GitHub Actions 远程编译、测试和演示验收。构建与打包均在 Actions runner 执行，开发机只下载产物并做行为验证。远程公开仓库已创建并推送。
已完成：新建纯 Rust、无第三方 crate 的演示工作区，项目名为 `medPAstation`，许可证为 MIT。R01 已加入来源、日期、文档键、修订号、行号、时间区间、受限标点与空白归一化、跨文档和过期引用校验。R02 已加入 `clinical-app` 内存任务队列、去重、事件序号、取消、终态保护、快照恢复和显式重试。CLI 继续只读取合成夹具，并演示 `Running -> Interrupted` 恢复。模拟原话校验不是临床验证。

下一步入口：R03。已知局限：当前任务快照只在内存中，未覆盖真实落盘、崩溃恢复、进程终止、真实音频对齐、桌面 UI、模型和数据库。fixtures 中的 TSV 是演示格式，不是原数据库导出。CI 只验证 Rust CLI 原型，尚未验证 Windows 桌面应用。真实项目的旧库模式尚未在本仓验证。

所有者已确定：项目名为 medPAstation，使用 MIT，保持独立软件并向 Rust 演进。未决定：二进制签名、模型供应商、是否直接迁移历史库。

## 下轮开发者填写

- 日期 / 任务 ID：2026-12-22 / R01, R02
- 实现与主要文件：`crates/clinical-core/src/lib.rs`、`crates/clinical-core/tests/contracts.rs`、`crates/clinical-app/src/lib.rs`、`crates/clinical-app/tests/jobs.rs`、`crates/clinical-demo/src/main.rs`、`README.md`、`LICENSE`
- 验收命令与结果：GitHub Actions run 50862037190 已通过格式检查、工作区测试、合成 CLI 演示、Linux x64 打包和 Windows x64 打包。本地没有执行 Cargo。
- 模拟能力、未验证风险：夹具、预览和任务恢复均为内存模拟；未验证 Windows 桌面应用、真实音频和持久化。Linux Actions 产物已启动验证，Windows 压缩包已检查内容。
- 下一轮指令：进入 R03，继续只在 GitHub Actions 构建和打包。公开仓库地址为 https://github.com/BevalZ/medPAstation。

## 远程构建记录

- Actions run：50862037190
- 结果：CI、Linux x64 打包、Windows x64 打包全部通过
- 下载产物：medPAstation-cli-linux-x64.tar.gz、medPAstation-cli-windows-x64.zip、clinical-demo-output
- SHA-256：Linux 891878b4be9feef492846f95d3ede3e07b2cc6c8e2f300c0d53efedf4a96dd78；Windows 2ad59d16f57458f194a0317e37b1cd38b13176e9c98b189f150b0f761c7e9dad
- 本地验证：Linux 远程产物解压后运行通过；Windows 远程压缩包目录内容检查通过。未执行本地构建和打包。
