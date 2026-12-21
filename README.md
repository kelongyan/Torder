# Torder（今序）

Torder 是一款本地优先的 Windows 桌面待办应用，数据默认保存在本机 SQLite 数据库中。应用提供多视图任务管理、桌面便签、迷你速记、桌面时钟、备份恢复和加密 WebDAV 同步。

当前版本：`2.8.31`。目前仅维护 Windows 桌面端，Android 端暂停。

## 功能

- 任务字段：标题、备注、优先级、清单、标签、计划日期、截止时间、提醒、子任务、附件和任务关联。
- 9 个系统视图：全部、今天、计划中、已逾期、无日期、重要、已完成、归档、回收站。
- 5 种布局：列表、看板、日历、月历、周视图。
- 常用交互：双击正文打开详情、原位二次删除确认、批量编辑、命令面板和可保存视图。
- 循环任务：支持按天、周、月、季度重复，并提供“每个工作日”的周预设。
- 快速记录：自然语言速记、全局快捷键、迷你速记窗和桌面便签。
- 桌面增强：系统托盘、单实例、静默启动、桌面时钟（含整点报时）和两种任务列表密度。
- 通知与提醒：Windows 原生通知、每日回顾提醒、逾期自动顺延和专注免打扰。
- 数据管理：SQLite 本地存储、JSON/Markdown/CSV 导出、本地备份与迁移包。
- 数据同步：加密 WebDAV 同步，设置按白名单同步，设备相关的窗口位置不会上传。
- 更新与分发：应用内更新检查按 Gitee、GitHub 顺序回退。

## 安装

从以下发布页下载 `Torder_<版本>_x64-setup.exe`：

- [GitHub Releases](https://github.com/kelongyan/Torder/releases)
- [Gitee Releases](https://gitee.com/yankelong/Torder/releases)

每个安装包旁都提供同名 `.sha256` 文件，可用于校验下载内容。

## 数据位置

默认数据库路径：

```text
%APPDATA%\com.zhaxideler.torder\order.sqlite
```

附件、备份和同步缓存也位于该应用数据目录下。

## 本地开发

环境要求：

- Windows PowerShell 7+
- Node.js
- pnpm `11.1.3`
- Rust MSVC toolchain
- 安装完整桌面端时还需要 WebView2
- 构建 NSIS 安装包时需要 NSIS，并确保 `makensis.exe` 在 `PATH`

安装依赖并启动：

```powershell
pnpm install
pnpm dev          # 浏览器 mock 模式
pnpm tauri dev    # 完整桌面端
```

常用检查：

```powershell
pnpm test
pnpm lint
pnpm build
pnpm check:design

Set-Location src-tauri
cargo +stable-x86_64-pc-windows-msvc test
```

构建 Windows 安装包并复制到桌面：

```powershell
pwsh scripts/build-windows.ps1 -CopyToDesktop
```

版本升级时必须让以下文件保持一致：

- `package.json`
- `src-tauri/Cargo.toml`
- `src-tauri/Cargo.lock`
- `src-tauri/tauri.conf.json`

Android 暂停期间，不更新 `src-tauri/tauri.android.conf.json`，也不构建 APK。

## 反馈

欢迎通过 GitHub Issues 提交问题或建议：

<https://github.com/kelongyan/Torder/issues>

联系邮箱：<kelongyan@yeah.net>

## License

本项目采用 MIT 许可证开源，详情见 [LICENSE](./LICENSE)。
