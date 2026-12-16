# 扫码签到（studio-checkin-vue）

独立扫码签到项目：Vue 3 + Element Plus 管理端 + 手机签到页 + Node 原生 http 零依赖后端。
视觉与「会议物料」管理端一致（网关控制台风登录页只输密钥、亮蓝顶栏 + 白色左菜单选中蓝药丸 + 浅蓝渐变粉彩卡片），
但**密钥由服务端校验**，前端包里不含密钥。

## 功能

- **管理端**：密钥登录（服务端签发会话令牌，默认保留 7 天）；活动列表 / 新建 / 编辑 / 开启关闭 / 删除；
  每场活动一个不可猜 token 的签到链接 + 二维码（前端 qrcode 库生成，可下载 PNG、可打印大屏版）；
  签到记录实时列表（3 秒自动刷新、新记录高亮）/ 搜索 / 导出 CSV / 删除记录；
  统计（已签到、名单人数、签到率）；预导入名单（姓名/单位/手机号粘贴导入，支持 Excel 三列粘贴、重复跳过、错误行报告）；
  名单内签到与自由签到两种模式；防重复（同手机号 / 同名单人）；更换签到链接使旧二维码失效。
- **手机签到页**：`#/s/:token`（也支持 `/s/:token` 短链自动跳转），填姓名 / 单位 / 手机号签到，
  成功页、重复签到友好提示、未开启 / 链接失效提示；记住上次填写信息方便下次。
- **后端**：Node 原生 http，零第三方依赖；JSON 文件持久化（原子写 + 备份轮转）；
  管理 API 鉴权、输入校验、简单限流（登录 10 次/5 分钟/IP、签到 30 次/分钟/IP）；
  同时托管前端 `dist/` 静态文件。

## 本地运行

```bash
npm install
npm run build
ACCESS_KEY=<管理员密钥> npm start          # 默认 http://127.0.0.1:8102/
# 直连测试（非反代）可加 HOST=0.0.0.0
```

开发模式（前端热更新，接口自动代理到 8102）：

```bash
ACCESS_KEY=<管理员密钥> npm run dev:server   # 终端 1：后端
npm run dev                                  # 终端 2：前端 http://127.0.0.1:5174/
```

> 未设置 `ACCESS_KEY` 时服务端会随机生成密钥并打印到日志（重启即变），仅适合临时试用；
> 正式部署必须注入固定密钥。密钥不要写进代码、不要提交到仓库。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `8102` | 监听端口 |
| `HOST` | `127.0.0.1` | 监听地址；反代场景保持本机即可 |
| `ACCESS_KEY` | 随机生成并打印 | 管理密钥（服务端校验） |
| `DATA_FILE` | `<项目根>/data/db.json` | JSON 数据文件路径 |
| `BASE_PATH` | 空 | 部署子路径，如 `/checkin`。反代已剥前缀时可不设；设了则带不带前缀都能访问 |
| `SESSION_DAYS` | `7` | 登录会话有效天数 |

## 部署（子路径反代示例）

目标形态：`https://studio.jevious.top/checkin/` 反代到本机 8102。
前端路由是 hash 模式、API 是相对路径、静态资源是相对 base，所以子路径部署不需要改构建配置。

1. 服务器上放项目目录，构建并启动（systemd 示例）：

```ini
# /etc/systemd/system/studio-checkin.service
[Unit]
Description=Studio Checkin
After=network.target

[Service]
WorkingDirectory=/var/www/studio-checkin-vue
ExecStart=/usr/bin/node server/index.js
Environment=PORT=8102
Environment=HOST=127.0.0.1
Environment=ACCESS_KEY=<部署时注入的密钥>
Environment=DATA_FILE=/var/www/studio-checkin-vue/data/db.json
Restart=on-failure
User=www-data

[Install]
WantedBy=multi-user.target
```

```bash
cd /var/www/studio-checkin-vue && npm install && npm run build
sudo systemctl daemon-reload && sudo systemctl enable --now studio-checkin
curl http://127.0.0.1:8102/api/health
```

2. Nginx 反代（注意 `location /checkin/` 与 `proxy_pass` 结尾斜杠，剥掉前缀）：

```nginx
location /checkin/ {
    proxy_pass http://127.0.0.1:8102/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

3. 更新版本：拉新代码 → `npm install && npm run build` → `systemctl restart studio-checkin`。
   数据在 `data/db.json`，更新代码不影响数据；更新前建议先备份数据文件（见下）。

官网只需放一个入口链接指向 `https://studio.jevious.top/checkin/`。

## 数据、备份与恢复

- 数据文件：`DATA_FILE`（默认 `data/db.json`），包含全部活动、名单与签到记录。
- 每次写入都是「写临时文件 + fsync + 原子 rename」，不会写出半截文件。
- 备份轮转：写入时（最多每 10 秒一次）把旧文件轮转为 `db.json.bak.1` … `db.json.bak.5`。
- 启动时若主文件损坏，会把损坏文件改名保留为 `db.json.corrupt-<时间>`，并自动从最新可用备份恢复。
- **手动备份**：直接拷贝数据文件即可（服务运行中也可拷，原子写保证拷到的是完整文件）：

```bash
cp data/db.json /var/backups/checkin-db-$(date +%F-%H%M).json
```

- **恢复**：停服务 → 用备份覆盖数据文件 → 启服务：

```bash
sudo systemctl stop studio-checkin
cp /var/backups/checkin-db-xxxx.json data/db.json
sudo systemctl start studio-checkin
```

- 登录会话只存在内存里，重启服务后管理员需重新输入密钥（签到数据不受影响）。

## API 一览

公开（无需登录）：

- `GET  /api/health`
- `GET  /api/public/events/:token` —— 活动公开信息
- `POST /api/public/events/:token/checkin` —— `{name, org, phone}` 签到；重复返回 409 `ALREADY_CHECKED_IN`

管理（`Authorization: Bearer <会话令牌>`）：

- `POST /api/admin/login` `{key}` / `POST /api/admin/logout` / `GET /api/admin/me`
- `GET|POST /api/admin/events`
- `GET|PUT|DELETE /api/admin/events/:id`
- `POST /api/admin/events/:id/regenerate-token`
- `GET  /api/admin/events/:id/checkins?q=` / `DELETE /api/admin/events/:id/checkins/:cid`
- `GET  /api/admin/events/:id/export.csv?q=`
- `GET|DELETE /api/admin/events/:id/roster` / `POST /api/admin/events/:id/roster/import` `{text}` / `DELETE /api/admin/events/:id/roster/:rid`

## 目录结构

```
studio-checkin-vue/
├── index.html
├── package.json
├── vite.config.js          # base './'，开发代理 /api → 8102
├── server/index.js         # Node 零依赖后端（API + 静态托管）
├── data/db.json            # 运行时数据（不进 git）
└── src/
    ├── main.js / App.vue   # hash 路由
    ├── api.js              # 相对路径接口封装、会话令牌
    ├── layout/             # 亮蓝顶栏 + 白色左菜单
    ├── components/         # QrCard（二维码/下载/大屏打印）、EventFormDialog
    ├── styles/             # admin-theme.css（与会议物料同款）、app.css
    └── views/              # Login / Events / Overview / Records / Roster / Sign（手机页）
```

## 安全说明

- 密钥只在服务端环境变量里，前端包不含密钥；登录接口限流 + 常量时间比较。
- 签到 token 为 144 bit 随机串，不可猜；泄露时在活动概览里「更换链接」即可失效旧码。
- 后端默认只监听 `127.0.0.1`，对外只走 HTTPS 反代；不要把 8102 直接暴露公网。
- 签到记录含姓名/单位/手机号，数据文件与导出 CSV 请按个人信息妥善保管，备份文件同理。
