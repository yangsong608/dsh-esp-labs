# dsh-esp-labs

把 [ESP32-S3 实验指南](https://github.com/agharsallah/esp-labs-web) 搬进 [DeepSeek Harness](https://github.com/deepseek-ai/dsh)：侧栏一个入口，主区一整套可交互的硬件教学站——动态引脚图、带模拟器的课程、固件代码阅读器、数据手册、12 种语言。

原项目是 React + Vite 的纯静态 SPA（MIT，1200+ star）。这个仓库**不重写它一行代码**，只解决它自己解决不了的两件事：

1. 一个**同源静态路由**（`/esp-labs/`），从插件包内直接发文件，断网可用；
2. 一个**够宽的位置**（`main` 全页槽位 + 侧栏入口），而不是把它塞进 400px 的右栏。

## 安装

DSH → **插件** → **添加插件** → 选这个目录；或者在带 `plugin_manager` 工具的环境里：

```
plugin_manager { action: "install_bundle", target: "<本仓库绝对路径>" }
```

装完侧栏面板列表出现 **ESP 实验台**。入口 id 是 `esp-labs`，插件行 id 也叫 `esp-labs`。

## 截图

指南由本插件的 `/esp-labs/` 路由提供，以下是用无头 Chrome 打开该路由的实拍：

| 首页（实验台） | 引脚图 | 代码阅读器 |
|---|---|---|
| ![实验台首页](docs/media/guide-home.png) | ![引脚与供电](docs/media/guide-pins.png) | ![读取固件源码](docs/media/guide-code.png) |

## 结构

```
index.js              宿主半侧：/esp-labs 静态路由（含穿越防护、按名缓存策略）
client.js             浏览器半侧：main 槽位面板 + sidebar.panellist 入口
cordis.patch.yml      bundle patch：插入 esp-labs 行
app/                  上游构建产物（28 MiB，已裁 source map 与 service worker）
locale/{en,zh}.json   Plugin Manager 的标题/描述/详情页
icon.svg              原创图标（开发板 + 引脚阵列，跟随主题色）
docs/ANALYSIS.md      项目分析：架构、构建链、产物画像、改造接缝、风险
docs/DETAIL.md        插件详情页（功能、用法、限制）
scripts/sync-upstream.mjs   重建 app/：拉上游 → 构建 → 裁剪 → 写 UPSTREAM.json
scripts/verify-route.mjs    对运行中的 DSH 做 8 项路由检查
scripts/verify-client.mjs   不用浏览器：校验槽位注册与面板契约
UPSTREAM.json         钉死的上游 commit
```

## 同步上游

`app/` 是快照，不是软链。上游动了两件事之一就要重建：

```bash
node scripts/sync-upstream.mjs            # 按 UPSTREAM.json 里的 commit 重建（可复现）
node scripts/sync-upstream.mjs --latest   # 把两个钉点移到上游 main，再重建
```

脚本会克隆两个仓库到 `.upstream/`（已在 `.gitignore` 里）：

- `agharsallah/esp-labs-web` —— 站点本体
- `agharsallah/esp-labs` —— PlatformIO 固件；**不克隆它，代码阅读器会是空壳**，所以脚本里有一条硬断言：`firmware/index.json` 的 `envs` 为空就构建失败。

构建后自动删除：498 个 `.map`、`sw.js`、`workbox-*.js`。理由见 `docs/ANALYSIS.md` 第 5 节——service worker 会和宿主同源，缓存污染风险大于收益。

## 验证

两个脚本，一个查浏览器半侧的契约，一个查运行中的路由：

```bash
node scripts/verify-client.mjs            # 不依赖浏览器：模块 id、槽位注册、面板 key、iframe 指向
node scripts/verify-route.mjs http://127.0.0.1:65522   # 对运行中的 web server：8 项路由检查
```

路由检查覆盖：文档可读、内容类型是 html、带 hash 的资产可读且 `immutable`、固件载荷非空、数据手册索引可读、`..` 穿越被挡、非 GET 被拒。

## 许可

本仓库的集成代码与上游产物同为 **MIT**。上游版权归 Abderrehmen Gharsallah，见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。

上游项目的名字与视觉识别属于原作者；这里只做本地托管与呈现，不代表原作者对 DSH 集成的背书。
