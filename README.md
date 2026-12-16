<p align="center">
  <img src="./build/icon.png" width="112" height="112" alt="DNF 蚊子腿领奖助手图标" />
</p>

# DNF 蚊子腿领奖助手 (DNF Helper)

[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc-sa/4.0/)
[![Build Windows EXE](https://github.com/TimeEternal/dnf-helper/actions/workflows/build-windows.yml/badge.svg)](https://github.com/TimeEternal/dnf-helper/actions/workflows/build-windows.yml)
[![Electron](https://img.shields.io/badge/Electron-35-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

一款基于 **Electron + React + TypeScript** 构建的 Windows 桌面端 DNF（地下城与勇士）网页活动与 DNF 助手日常福利自动领取工具。  
所有 QQ 登录凭据与 Cookie **仅保存在本机 Electron 隔离分区**，纯本地直连腾讯官方接口，不经过任何第三方服务器。

---

## 核心特性

- **QQ 一码双登**：扫一次官方 QQ 二维码，同时完成 **DNF 官网活动（AMS / IDE）** 与 **DNF 助手（App）** 双端登录，自动持久化 Cookie，免去每次重启重复扫码。
- **区服与角色智能绑定**：自动同步官方全大区列表，支持级联下拉选区选角色及「全服自动找角色」；执行需要绑角的网页活动时自动检测并绑定你保存的默认角色（`ide_bind`）。
- **DNF 助手 · 编年有礼 4.0 全自动**：
  - 自动解析助手 10 位 `uniqueRoleId`；
  - 自动完成并上报未完成的非游戏内日常/周常行为任务（查看地区排行榜、分享周报、浏览资讯/动态、访问圈子等）；
  - 自动领取个人与搭档任务经验；
  - 自动完成「DNF 助手签到」、领取当日签到礼包与月累签奖励；
  - 调用 4.0 `/peak/batchSend/basic` 一键领取「领奖励」界面全部已解锁等级奖励。
- **内置多协议通用领奖引擎**：支持腾讯 `AMS`、`IDE (x6m5/comm)`、`ide_bind`、`心悦 Ceiba`、`编年有礼 4.0 (dzhu.qq.com)` 以及通用自定义 HTTP 请求，自动计算动态 `g_tk` 与 HMAC 签名，支持智能退避重试与结果归类。
- **内置活动抓包采集器**：可直接在软件内打开任意新活动页面，自动拦截捕获 `iActivityId` / `iFlowId` / `iChartId` / `sIdeToken`，一键生成可复用的领奖步骤，无需手动抓包。
- **本地实时日志与战报**：实时展示执行日志与本次战报，同时落盘到 `logs/app.log` 与 `logs/latest-run.log` 便于排查。

---

## 快速使用（Windows 绿色免安装版）

1. 前往本仓库右侧 **[Releases](https://github.com/TimeEternal/dnf-helper/releases)**（或在 **[Actions](https://github.com/TimeEternal/dnf-helper/actions/workflows/build-windows.yml)** 最新一次成功构建的 Artifacts 中）下载 `DNF-Helper-*-win-x64-portable.exe`。
2. 双击直接运行（单文件绿色免安装，配置文件默认保存在 `%APPDATA%\dnf-helper\dnf-helper-data.json`）。
3. 首次启动流程：
   - 进入 **「QQ 账号」** 页 → 点击 **「QQ 一码双登（官网+助手）」** 并使用手机 QQ 扫码确认；
   - 选择你的 **大区 / 服务器 / 领奖角色** 并保存；
   - 回到 **「一键领奖」** 页，勾选需要执行的活动，点击 **「一键全部执行」** 或单个活动右侧的 **▶** 即可！

> **提示**：DNF 助手采用单端登录机制，若你在手机或模拟器上重新登录了 DNF 助手，桌面端助手 `token` 会失效，在「QQ 账号」页重新点一次「QQ 一码双登」即可刷新。

---

## 技术栈与项目结构

- **框架**：Electron 35 + electron-vite 3 + React 19 + Tailwind CSS 4 + TypeScript 5.8
- **测试**：Vitest 3
- **打包**：electron-builder（Windows x64 Portable 单文件 `.exe`）

```text
dnfhelper/
├── .github/workflows/
│   └── build-windows.yml      # GitHub Actions 自动测试并打包 Windows 绿色版 .exe
├── src/
│   ├── main/
│   │   ├── auth/              # QQ 一码双登、Cookie 持久化与多域同步、Node 原生网络请求
│   │   ├── capture/           # 内置活动页面抓包采集器
│   │   ├── dnf/               # 官方区服/角色查询、编年有礼 4.0 自动化引擎
│   │   ├── engine/            # 通用 AMS / IDE / ide_bind / Ceiba / HTTP 执行引擎与响应解析器
│   │   ├── ipc/               # Electron 主进程 IPC 路由
│   │   ├── logger/            # 本地文件日志 (app.log / latest-run.log)
│   │   └── store/             # 本地持久化配置与内置活动清单
│   ├── preload/               # 安全的 ContextBridge API 暴露
│   ├── renderer/              # React + Tailwind 前端界面（一键领奖 / 活动采集器 / QQ 账号）
│   └── shared/                # 主进程与渲染进程共享类型与 g_tk 算法
└── tests/                     # Vitest 单元测试
```

---

## 本地开发与自行打包

环境要求：Node.js >= 20、pnpm >= 9。

```bash
# 1. 安装依赖
pnpm install

# 2. 启动开发模式
pnpm dev

# 3. 类型检查与单元测试
pnpm typecheck
pnpm test

# 4. 构建生产产物
pnpm build

# 5. 打包 Windows 免安装绿色版 .exe（输出到 release/ 目录）
pnpm dist:win
```

---

## 自动构建与发布（GitHub Actions）

仓库已内置 [build-windows.yml](.github/workflows/build-windows.yml)：

- **每次推送到 `main` 分支** 或在 Actions 页面点击 **Run workflow**：自动在 `windows-latest` 执行 `typecheck → test → build → electron-builder`，并将生成的 `DNF-Helper-*-win-x64-portable.exe` **自动发布/覆盖更新到 `latest` GitHub Release**（同时也会上传一份到 Workflow Artifact）。
- **推送正式版本标签（如 `v0.1.0`）**：自动构建并创建对应的永久版本 **GitHub Release**，附上可直接运行的 `.exe` 文件与自动生成的更新日志：
  ```bash
  git tag v0.1.0
  git push origin v0.1.0
  ```

---

## 开源协议（禁止商用）

本项目采用 **[知识共享 署名-非商业性使用-相同方式共享 4.0 国际许可协议 (CC BY-NC-SA 4.0)](./LICENSE)** 开源：

- **允许**：个人免费下载、使用、学习、修改与非商业性质的分享；
- **必须**：保留原作者署名，任何基于本项目的修改或衍生作品必须以相同的 **CC BY-NC-SA 4.0** 协议继续开源；
- **严禁**：**任何形式的商业用途**（包括但不限于打包售卖、收费代领、加壳引流变现、闭源商业集成等）。

---

## 免责声明

- 本工具仅模拟用户正常访问腾讯官方活动页面的 HTTP 请求，不修改任何游戏客户端内存或本地游戏文件，不涉及任何游戏内挂机或破坏平衡功能。
- 本项目仅供个人学习 Electron、TypeScript 与网络协议调试之用，严禁用于批量黑产、恶意刷取或其他违反游戏用户协议的行为；使用本工具产生的一切后果由使用者自行承担。
