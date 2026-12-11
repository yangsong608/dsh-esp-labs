# esp-labs-web 项目分析

> 分析对象：`agharsallah/esp-labs-web`，commit `f645045`（2026-12-02），MIT。
> 配套固件仓库：`agharsallah/esp-labs`，commit `72f1fc1`（2026-10-30），MIT。
> 分析目的：判断它能否、以及如何变成一个 DSH 插件——结论是"能，且属于少见的天生适配"。

## 1. 它是什么

一个把 ESP32-S3 入门实验台从"固件仓库 + 博客"重做成"可交互教学站点"的项目。核心内容四块：

| 板块 | 内容 | 交互形态 |
|---|---|---|
| 引脚图 | ESP32-S3-DevKitC-1 的引脚、复用、上电默认状态 | 活的高亮/筛选，按功能与风险着色 |
| 课程 | 7 组实验（intro / display / sound / wifi / ble / rfid / shared），共 12 个语言各一套文案 | 每课带模拟器（three.js 渲染） |
| 代码阅读器 | 直接读固件仓库的 PlatformIO 工程源码 | 语法高亮 + 逐环境导航 |
| 数据手册 | Espressif 参考手册的 Markdown + 配图 | 站内引用跳转 |
| 实验日志 | 焊接/上电/翻车记录 | 时间线 |

不是玩具：1213 star，6 天前还在推代码，构建 9.5 秒，`src` 约 **70 000 行**，**64 个测试文件**（vitest + jsdom），eslint 挂了 i18next 与 a11y 插件。

## 2. 架构

单 Vite SPA，无后端、无数据库、无 SSR。分层清晰：

```
src/
  app/        路由、布局、错误边界、启动装配（createHashRouter）
  content/    内容即数据：lessons / chip / code / tracks / catalogues
  domain/     纯逻辑：引脚模型、课程进度、实验状态机
  features/   横向功能：离线提示、搜索、分享、主题
  labs/       7 组实验各自的内容与模拟器
  widgets/    懒加载组件注册表（模拟器挂这里）
  ui/         无业务的设计系统组件
  i18n/       12 个 locale 目录 × 15 个命名空间
  styles/     设计令牌 + 基础样式
```

三个值得注意的设计决定：

1. **内容与代码分离**。课程正文、引脚表、数据手册都是**数据对象**（`src/content/**`），组件只负责渲染。所以能跑 `catalogues.test.ts --update` 自动抽取 i18n key，也能让 12 种语言共用一套渲染逻辑。
2. **hash 路由**（`createHashRouter`）。注释写得很直白："静态包必须能在任意静态主机的任意子目录、以及 claude.ai artifact 里工作，那些地方都没法把深路径重写到 index.html"。**这条决定了它能被塞进 DSH 而不需要任何服务端重写规则。**
3. **`base: "./"`**。所有资源相对寻址。同一份 `dist` 可以挂在 `/esp-labs/`、`/foo/bar/` 或本地文件系统下。

## 3. 构建链

`pnpm build` = `tsc -b` + `vite build`，插件按顺序做四件构建期的事：

| 插件 | 作用 | 产物 |
|---|---|---|
| `tools/firmware` | 读同级 `../esp-labs` 的 PlatformIO 工程 | `dist/firmware/index.json` + 每环境一个 JSON |
| `tools/reference` | 把 Espressif 参考 Markdown 切成章节 | `dist/reference/sections/*.json` + `images/` |
| `tools/seo` | 生成 title/OG/hreflang/sitemap/robots | `index.html` 头部 + `sitemap.xml` |
| `tools/contributors` | 构建时拉 GitHub 贡献者名单（致谢弹窗） | 内联数据 |
| `vite-plugin-pwa` | Workbox 预缓存全站 | `sw.js` + `workbox-*.js` |

两个硬依赖值得记住：

- **固件目录是构建期依赖**。`FIRMWARE_DIR` 缺省 `../esp-labs`；不存在时构建**不报错**，只是 `dist/firmware/index.json` 变成 `{"envs":[]}`——代码阅读器静默变空壳。这是本项目最容易踩的坑，我在同步脚本里加了断言（`assertFirmware()`）。
- **PWA 的 service worker 注册在同源根下**。`injectRegister: false`，改由 `features/offline/OfflineNotice.tsx` 用 `useRegisterSW` 在运行时注册。放进 DSH 后它和宿主共享 `127.0.0.1:<port>` 这个源，属于必须处理的宿主污染面（见第 5 节）。

## 4. 产物画像（实测）

| 项 | 值 |
|---|---|
| `dist` 原始 | **51 MiB** |
| 其中 `assets` | 32 MiB（**21 MiB 是 `.map`**，498 个） |
| 其中 `reference` | 18 MiB（数据手册配图 PNG，功能必需） |
| 其中固件 JSON | ~1 MiB（34 个环境） |
| `three.js` 单 chunk | 736 KiB（gzip 187 KiB） |
| 裁剪后 | **28.2 MiB** |

结论：**源码映射占产物四成，必须裁**；数据手册图占三分之一但属于功能本体，留着；固件 JSON 换来的代码阅读器值这 1 MiB。

## 5. 改造成 DSH 插件的四个接缝

### 5.1 静态托管：宿主路由而不是 iframe 外链

线上站点 `ionloft.com/esp-labs/` 带 `x-frame-options: SAMEORIGIN`，官方 Vercel 域名已 402 停用。**外链 iframe 这条路是死的**。

可行路径是 DSH 自己的 web server：`ctx.webServer.register({ kind: 'prefix', path: '/esp-labs', handler })`，从插件包内的 `app/` 目录读文件返回。同源、无 CORS、无需网络、断网可用。`dsh-portal` 用同一套 API 发静态图，属于已验证用法。

要点：
- `base: "./"` 让 `/esp-labs/index.html` 的资产自然落在 `/esp-labs/assets/**`，无需改写。
- 目录穿越必须挡：`resolve()` 归一化后做前缀校验，且拒绝 `%00`。
- 缓存策略按文件名分三档：`index.html` 不缓存、`assets/**`（带 hash）一年 immutable、其余一小时。

### 5.2 界面位置：`main` 全页 + `sidebar.panellist` 入口

内容是"宽表格 + 3D 模拟器 + 代码阅读"，右侧栏（约 400px）会把它压废。`main` 槽位占满主区，`sidebar.panellist` 提供入口——这是本机 `dsh-prompt-studio` 已在用的组合（`src/client/index.ts:498`），"门户""短剧"同座位。

客户端只需一个 20 行的容器：顶栏（标题 + 来源署名 + 新窗口打开）+ 铺满的 iframe。**上游 UI 一行不改**，11 种语言、模拟器、代码阅读器全部原样可用。

### 5.3 PWA 与 source map：构建产物后处理，不动上游源码

要处理三样：21 MiB 的 `.map`、`sw.js`、`workbox-*.js`。全部在**复制产物之后删除**，不 patch 上游源码：

- 好处：上游更新时零冲突，`git clone` 一份干净 checkout 即可重建。
- 代价：`useRegisterSW` 会尝试注册一个 404 的 worker。实测该 hook 有 `onRegisterError` 兜底，只进日志不发可见错误——属于可接受的行为。

### 5.4 语料形态：整包 vs 收敛成工具

这次选的是**整包托管**（把站点原样搬进来）。另一种更"Agent 原生"的做法是把 `src/content/**` 的数据抽成 DSH 工具（`esp_labs_pinout`、`esp_labs_lesson`），让模型直接回答引脚问题。两者不冲突：现在这份 `app/` 里的 JSON 就是现成语料源，二期可以做。

## 6. 风险清单

| 风险 | 影响 | 处置 |
|---|---|---|
| 上游日更（6 天前推过） | 内容/接口漂移 | `UPSTREAM.json` 钉死 commit，`--latest` 显式升级 |
| 固件目录缺失 | 代码阅读器静默空壳 | 同步脚本断言 `envs.length > 0`，否则构建失败 |
| Google Fonts 外链 | 内网/断网时字体回退 | 可接受；字体仅影响观感，不影响功能 |
| 同源 service worker | 可能污染宿主源 | 构建产物里删除 `sw.js` / `workbox-*` |
| `dist` 体积 28 MiB | 插件包偏大 | 已裁 maps；数据手册图是功能本体，保留 |
| 上游 MIT 署名 | 合规 | `LICENSE` + `NOTICE` + 界面底栏署名，三层都在 |

## 7. 结论

这个项目之所以适合做成"壳"插件而不是移植：**它把内容、逻辑、渲染都收敛进了可静态托管的产物里，而且刻意为了"任意子目录 + 无重写"设计过（hash 路由 + 相对 base）**。DSH 只需要提供两样它自己没有的东西——一个同源静态路由、一个够宽的位置——剩下 70 000 行全部原样复用。

反过来，如果它是一个依赖服务端路由重写、依赖 cookie 会话、或带私有后端的应用，这套"壳"方案就会立刻失效，只剩"移植"一条重路。
