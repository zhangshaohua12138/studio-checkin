# 扫码签到

会议报到用的双端签到：参会人手机打开链接填姓名，投屏大屏实时跳数。纯前端、零依赖，可离线。

- 官网入口：<https://studio.jevious.top/>
- 在线使用：<https://zhangshaohua12138.github.io/studio-checkin/>
- 大屏：`/index.html#screen`　签到：`/index.html#sign`

## 功能

- **双端同页**：同一个 `index.html`，`#screen` 是大屏看板，`#sign` 是手机签到表单；不带 hash 打开时，窄屏自动进签到、宽屏进大屏。
- **实时看板**：已签到 / 应到 / 签到率三个数加进度条，最新签到滚动显示，按单位统计条，未签到名单实时减少。
- **签到去重**：同名或同手机号后四位重复提交，提示「你已经签到过了」，不重复计数，并显示原签到编号与时间。
- **签到链接**：自动生成 `当前地址 + #sign` 的大字号可复制文本，直接投屏让大家扫；本机地址会额外提示换成局域网 IP。
- **应到名单**：预置名单（姓名,单位）+ CSV 导入（逗号/制表符/分号、表头识别、GBK 转码）；单位下拉与按单位统计都由它生成。
- **现场新增**：签到页单位可选「其他单位（现场填写）」，名单外的人也能签。
- **导出**：签到名单 CSV（时间、姓名、单位、手机号后四位、编号），应到名单 CSV（含是否签到）。
- **本地持久化**：会议信息、应到名单、签到记录都存下来，刷新不丢，可清空签到或恢复默认。
- **离线可用**：`manifest.json` + `sw.js`。

## 同步机制（重要）

签到数据统一走 `assets/store-checkin.js`（`window.CheckinStore`），两套实现：

- **local（离线兜底）**：`localStorage`，多标签/多窗口用 `BroadcastChannel` 即时同步。**只能同一浏览器**，手机和投屏电脑之间不通。
- **remote**：走后端 REST，大屏每 1.5 秒 `list('signins')` 轮询，手机与大屏跨设备真正联动；接口不通自动退回 local，并把数据留在本地不丢。

现场要「手机扫码 + 投屏电脑」真联动，必须用 remote 模式（自己起一个满足下面契约的小服务即可）：

```
GET    /api/checkin/items?collection=signins   -> { "items": [ ... ] }
POST   /api/checkin/items                       { "collection":"signins", "item": {...} } -> { "item": {...} }
DELETE /api/checkin/items/<id>?collection=signins
GET    /api/checkin/state?key=config            -> { "value": {...} }
PUT    /api/checkin/state                       { "key":"config", "value": {...} }
```

开启方式（在 `index.html` 里、`store-checkin.js` 之前插入）：

```html
<script>window.STUDIO_STORE_MODE = 'remote'; window.STUDIO_API = 'https://your-api.example.com/api';</script>
```

页面顶部小字会显示「本地模式」或「已连接」。

## 场景

会议报到、培训开班、活动入场。门口一块屏做看板，参会人扫屏幕上的地址签到，工作人员随时导出名单。

## 技术

- 原生 HTML / CSS / JavaScript，无构建、无框架、无 CDN、无外部字体。
- hash 路由切换两端；`data-view` 挂在 `<html>` 上供样式使用。
- 共享样式 `assets/style.css`、`assets/tool.css`，共享脚本 `assets/main.js`；本工具样式 `assets/tool-checkin.css`，逻辑 `assets/tool-checkin.js`，数据层 `assets/store-checkin.js`。

## 本地运行

```bash
cd studio-checkin
python -m http.server 8000
# 大屏：http://localhost:8000/#screen
# 签到：http://localhost:8000/#sign
```

手机上测试要把 `localhost` 换成电脑的局域网 IP（如 `http://192.168.1.8:8000/#sign`），并保证同一 Wi-Fi。local 模式下手机和电脑依旧不共享数据（各自浏览器独立），这是浏览器限制，不是 bug。

## 部署

- GitHub Pages：`main` 分支根目录。
- 任何静态托管（Cloudflare Pages / Netlify / 内网 nginx）都行，改 `assets/` 后记得同步 bump `?v=` 与 `sw.js` 里的 `VER`。

## 更新日志

### 2026-12-14 · v20261214b
- 重做为双端同页：`#screen` 大屏 / `#sign` 签到，按屏宽自动选择入口。
- 新增数据层适配器 `assets/store-checkin.js`（`window.CheckinStore`），local（BroadcastChannel）与 remote（REST 轮询 1.5s）双实现，失败自动回退。
- 签到去重（同名 / 同手机号后四位），重复提交显示原编号与时间。
- 大屏新增签到率进度条、按单位统计、未签到名单。
- 新增签到链接大字号展示、一键复制、全屏投屏；本机地址给出局域网提示。
- 应到名单支持 CSV 导入导出；签到页支持现场填写单位。
- 新增使用说明、localStorage 持久化、manifest 与 Service Worker。

### 2026-12-04 · v20261204a
- 初始版本：手机签到表单 + 大屏看板 + 演示数据。
