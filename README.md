<p align="center">
  <img src="./assets/icon.png" width="112" height="112" alt="DNF 蚊子腿领奖助手图标" />
</p>

# DNF 蚊子腿领奖助手 (DNF Helper)

[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by-nc-sa/4.0/)
[![Build Windows & Android](https://github.com/TimeEternal/dnf-helper/actions/workflows/build.yml/badge.svg)](https://github.com/TimeEternal/dnf-helper/actions/workflows/build.yml)
[![Flutter](https://img.shields.io/badge/Flutter-Windows%20%2B%20Android-02569B?logo=flutter&logoColor=white)](https://flutter.dev/)

一款基于 **Flutter（Windows + Android 双端共用一套代码）** 构建的 DNF（地下城与勇士）网页活动与 DNF 助手日常福利自动领取工具。  
所有 QQ 登录凭据与 Cookie **仅保存在本机应用私有目录**，纯本地直连腾讯官方接口，不经过任何第三方服务器。

---

## 核心特性

- **Windows & Android 响应式双端 UI**：
  - **Windows 桌面端**：左侧精简导航栏 + 活动列表与实时执行日志左右分栏，支持窗口自适应；
  - **Android 移动端**：底部导航栏 + 活动分类筛选 + 可展开实时战报底栏，单手即可一键领取；
  - 支持 **暗黑 / 浅色 / 跟随系统** 三种主题切换。
- **QQ 一码双登**：通过内置 WebView 扫一次官方 QQ 二维码（手机端亦可切换账号密码/快捷授权），同时完成 **DNF 官网活动（AMS / IDE）** 与 **DNF 助手（App）** 双端登录与本地 Cookie 持久化。
- **区服与角色智能绑定**：自动同步官方全大区列表，支持级联选区选角及 **6 并发全服自动找角色**；执行需要绑角的网页活动时自动检测并绑定默认角色（`ide_bind`）。
- **DNF 助手 · 编年有礼 4.0 全自动**：
  - 自动解析助手 10 位 `uniqueRoleId`；
  - 自动上报未完成的非游戏内日常/周常行为任务（排行、圈子、分享、浏览等）；
  - 自动领取个人与搭档任务经验、助手每日签到礼包与月累签奖励；
  - 调用 `/peak/batchSend/basic` 一键领取全部已解锁等级奖励。
- **多协议通用领奖引擎**：支持 `AMS`、`IDE (x6m5/comm)`、`ide_bind`、`心悦 Ceiba`、`编年有礼 4.0 (dzhu.qq.com)` 以及自定义 `HTTP` 请求，自动计算动态 `g_tk` 与 HMAC-SHA1 签名，支持随机延迟与频控退避重试。
- **跨端内置活动采集器**：在 Windows（WebView2）与 Android（Android WebView）中均可直接打开任意 DNF 活动页，通过注入拦截器自动捕获 `iActivityId` / `iFlowId` / `iChartId` / `sIdeToken` / `Ceiba`，一键保存为可复用规则。

---

## 快速开始（本地开发与构建）

环境要求：Flutter >= 3.38（Dart >= 3.10）、JDK 17、Android SDK（构建 Android）、Visual Studio C++ 桌面开发工具与 Windows 开发者模式（构建 Windows）。

```bash
# 1. 拉取依赖
flutter pub get

# 2. 静态检查与单元测试
flutter analyze
flutter test

# 3. 运行（Windows 或已连接的 Android 设备）
flutter run -d windows
flutter run -d android

# 4. 打包双端发布版本
flutter build apk --release
flutter build windows --release
```

---

## 项目结构

```text
lib/
├── main.dart                         # 应用入口与主题切换
├── domain/models/                    # 账号、活动、步骤、执行结果领域模型
├── data/services/
│   ├── gtk_utils.dart                # Times33 g_tk / hash33 / 模板变量插值
│   ├── cookie_jar_store.dart         # 本地持久化 CookieJar 与多域镜像同步
│   ├── direct_http_client.dart       # 直连 HttpClient（支持 UTF-8 / GBK 解码）
│   ├── auth_service.dart             # QQ 一码双登、OpenSDK 签名、pt4 静默换票
│   ├── server_role_service.dart      # 官方区服树解析、ACI 查角与全服并发扫描
│   ├── chronicle_engine.dart         # DNF 助手 · 编年有礼 4.0 全自动协议引擎
│   ├── ams_engine.dart               # 通用 AMS / IDE / ide_bind / Ceiba / HTTP 引擎
│   ├── activity_runner.dart          # 批量任务调度器（随机延迟、重试、中止）
│   ├── response_parser.dart          # 腾讯多网关响应归类与道具战报提取
│   ├── request_analyzer.dart         # 活动接口抓包规则识别器
│   ├── builtin_activities.dart       # 内置活动规则与常用官方入口
│   ├── config_store.dart             # 本地 JSON 配置与历史战报持久化
│   └── file_logger.dart              # 本地日志文件落盘
└── ui/
    ├── app_controller.dart           # 统一状态管理（ChangeNotifier）
    ├── core/                         # 设计系统主题、WebView Cookie 同步与抓包脚本
    └── features/
        ├── shell/                    # 响应式双端导航壳层
        ├── dashboard/                # 一键领奖大厅、实时日志与活动编辑器
        ├── sniffer/                  # 内置活动抓包采集器
        ├── account/                  # QQ 账号、角色绑定、主题与高级诊断
        └── auth/                     # 内置 QQ 登录 WebView 页
```

---

## 开源协议（禁止商用）

本项目采用 **[知识共享 署名-非商业性使用-相同方式共享 4.0 国际许可协议 (CC BY-NC-SA 4.0)](./LICENSE)** 开源：
- 允许个人免费下载、使用、学习、修改与非商业性质分享；
- 严禁任何形式的商业用途（打包售卖、收费代领、闭源商业集成等）。
