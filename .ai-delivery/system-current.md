# 系统现状：DeonGame 对战游戏大厅

本文只记录仓库代码中已有的事实，每条注明出处（仓库相对路径）。对应交付：DLV-20261129-E73D50A19656 V1（出处：`.ai-delivery/context.json`）。

## 1. 概述

- 产品：网页形式的对战游戏大厅，提供账号注册/登录、大厅、房间，以及两个游戏：中国象棋揭棋（联机对战与人机对战）和无限注德州扑克（真人 + 电脑补位）。（出处：`server/http/app.ts`、`web/src/main.tsx`、`server/engine/xiangqi/index.ts`、`server/engine/poker/index.ts`）
- 形态：单个 Node.js 服务进程，Fastify 提供 REST `/api/**`、Socket.IO 推送，并托管 Vite 打包后的 React 单页前端；唯一的数据存储为 PostgreSQL。（出处：`server/main.ts`、`server/http/app.ts`、`docs/deployment.json`、`docs/dependencies.json`）
- 房间运行状态在进程内存中维护，每次状态变化写透到数据库快照；部署为单实例（服务说明写明“单实例”）。（出处：`server/rooms/runtime.ts`、`docs/deployment.json`）

## 2. 技术栈与版本

| 层 | 技术与版本约束 | 出处 |
|---|---|---|
| 运行时 | Node.js `>=22`；镜像 `node:22-bookworm-slim` | `package.json`（`engines`）、`Dockerfile` |
| 语言 | TypeScript `^5.9.3`，ES 模块（`"type": "module"`），`strict` | `package.json`、`tsconfig.base.json` |
| 服务端框架 | `fastify` `^5.12.8`、`@fastify/static` `^8.3.0` | `package.json` |
| 实时推送 | `socket.io` `^4.8.4`（服务端）、`socket.io-client` `^4.8.4`（前端） | `package.json` |
| 数据库驱动 | `pg` `^8.23.1` | `package.json` |
| 前端 | `react` / `react-dom` `^19.3.1`、`react-router-dom` `^7.18.7` | `package.json` |
| 前端构建 | `vite` `^6.4.6`、`@vitejs/plugin-react` `^4.7.0` | `package.json`、`vite.config.ts` |
| 测试 | `vitest` `^3.2.7`（单元、集成）、`@playwright/test` `1.65.1`（端到端） | `package.json` |
| 静态检查 | `eslint` `^9.39.5`、`typescript-eslint` `^8.74.0`、`@eslint/js`、`globals` | `package.json`、`eslint.config.js` |
| 数据库 | PostgreSQL，依赖声明推荐镜像 `postgres:16-bookworm` | `docs/dependencies.json` |

说明：前端相关包（react、vite、socket.io-client 等）都列在 `devDependencies`，只在构建时使用；生产镜像执行 `npm prune --omit=dev`。（出处：`package.json`、`Dockerfile`）

## 3. 仓库结构与模块

| 路径 | 职责 | 出处 |
|---|---|---|
| `server/main.ts` | 服务入口：执行迁移 → 构建应用 → `runtime.load()` 恢复房间 → 监听 `0.0.0.0:$PORT`（缺省 8080）；收到 SIGTERM/SIGINT 时关闭应用与连接池 | `server/main.ts` |
| `server/http/app.ts` | Fastify 应用：会话、错误映射、REST 路由、静态前端、Socket.IO 连接与推送发射器 | `server/http/app.ts` |
| `server/http/testHooks.ts` | 测试造数入口 `/api/test/**`（仅配置了测试令牌时注册） | `server/http/testHooks.ts`、`server/http/app.ts` |
| `server/db/pool.ts` | 连接池创建（读 `AIDH_DEP_POSTGRES_*`、可选 `DB_SCHEMA`）与启动迁移 | `server/db/pool.ts` |
| `server/db/auth.ts` | 口令散列（scrypt）与会话令牌生成/散列（SHA-256） | `server/db/auth.ts` |
| `server/db/migrations/*.sql` | 按文件名顺序执行的 SQL 迁移（当前只有 `001_init.sql`） | `server/db/migrations/001_init.sql` |
| `server/rooms/runtime.ts` | 房间运行时：内存房间表、每房间串行命令队列、事务写透、启动恢复、电脑定时行动、结算入库 | `server/rooms/runtime.ts` |
| `server/rooms/types.ts` | 房间内部类型与 `AppError`（status、code、message、extra） | `server/rooms/types.ts` |
| `server/rooms/views.ts` | 视角投影：引擎完整状态 → `RoomView`/`RoomSummary`（不输出暗子身份与他人底牌） | `server/rooms/views.ts` |
| `server/engine/xiangqi/index.ts` | 揭棋规则引擎（纯函数） | `server/engine/xiangqi/index.ts` |
| `server/engine/poker/index.ts`、`cards.ts` | 德州扑克规则引擎（纯函数）与牌型评估 | `server/engine/poker/` |
| `server/engine/rng.ts` | 可设种子的伪随机源（mulberry32），状态可序列化进快照 | `server/engine/rng.ts` |
| `server/bots/xiangqi.ts`、`poker.ts` | 象棋电脑、扑克电脑 | `server/bots/` |
| `shared/types.ts` | 前后端共享的契约类型与常量 | `shared/types.ts` |
| `web/src/` | React 前端：`main.tsx`（路由与登录守卫）、`api.ts`（REST 与 Socket.IO 客户端）、`pages/`（登录、大厅、房间、象棋、扑克）、`components/TopBar.tsx`、`pieces.ts`（棋子/牌面文字）、`styles.css` | `web/src/` |
| `tests/unit/` | Vitest 单元测试：`xiangqi.test.ts`、`poker.test.ts`、`bots.test.ts` | `tests/unit/` |
| `tests/integration/` | Vitest 集成测试：`auth`、`logging`、`poker`、`recovery`、`xiangqi`，夹具 `harness.ts` | `tests/integration/` |
| `e2e/` | Playwright 端到端：`auth.spec.ts`、`xiangqi.spec.ts`、`poker.spec.ts`，辅助 `helpers.ts` | `e2e/` |
| `docs/dependencies.json` | 外部依赖与机密声明 | `docs/dependencies.json` |
| `docs/deployment.json` | 服务部署声明与错误日志识别规则 | `docs/deployment.json` |
| `deploy/probes/postgres.sh` | 依赖 postgres 的探测脚本 | `deploy/probes/postgres.sh` |

## 4. 命令

| 用途 | 命令 | 内容 | 出处 |
|---|---|---|---|
| 安装 | `npm ci` | 安装依赖 | `.ai-delivery/features/001-v1/runtime/deployment.json` |
| 静态检查 | `npm run lint` | `eslint .` 加 `tsc --noEmit`（`tsconfig.server.json`、`tsconfig.web.json`、`tsconfig.json`） | `package.json` |
| 构建 | `npm run build` | `vite build`（前端输出到 `dist/web`）后 `tsc -p tsconfig.server.json`（服务端输出到 `dist/`） | `package.json`、`vite.config.ts`、`tsconfig.server.json` |
| 启动 | `npm start` | `node dist/server/main.js` | `package.json` |
| 前端开发 | `npm run dev` | Vite 开发服务器，把 `/api` 与 `/socket.io`（含 WebSocket）代理到 `http://localhost:8080` | `package.json`、`vite.config.ts` |
| 单元测试 | `npm test` | `vitest run --config vitest.unit.config.ts`（`tests/unit/**/*.test.ts`，不连数据库） | `package.json`、`vitest.unit.config.ts` |
| 集成测试 | `npm run test:integration` | `vitest run --config vitest.integration.config.ts`（`tests/integration/**/*.test.ts`，单用例超时 30 秒、钩子 60 秒） | `package.json`、`vitest.integration.config.ts` |
| 端到端 | `npm ci --no-audit --no-fund && npm run test:e2e` | `playwright test`（`e2e/`） | `.ai-delivery/features/001-v1/runtime/deployment.json`、`package.json` |

- 集成测试夹具：在依赖实例中新建 `it_` 开头的独立 schema，以 `DB_SCHEMA` 方式（`search_path`）执行迁移，进程内以 `127.0.0.1` 随机端口启动服务并开启测试造数入口（随机令牌），结束时 `DROP SCHEMA … CASCADE`。（出处：`tests/integration/harness.ts`）
- 端到端配置：访问地址取 `AIDH_SERVICE_DEONGAME_URL`，未设置时为 `http://localhost:8080` 并通过 `webServer` 执行 `npm run build && npm start`（等待 `/healthz`）；`fullyParallel: true`、`workers: 4`、单用例超时 90 秒、`retries: 0`、视口 1366×900（Desktop Chrome）。（出处：`playwright.config.ts`）

## 5. 外部依赖与配置

### 外部依赖

- `postgres`（`kind: postgresql`）：唯一的数据存储；`realInstance` 的 dev、test 均为 `true`；推荐形态为容器（`postgres:16-bookworm`，端口 5432，2Gi 存储，以 uid/gid 999 运行，口令由平台生成的机密 `PG_PASSWORD` 提供）；探测脚本 `deploy/probes/postgres.sh`（只用 bash 与 python3 标准库，以 PostgreSQL 协议登录后执行 `SELECT 1`，支持 SCRAM-SHA-256、MD5、明文口令，结果写入 `$AIDH_PROBE_RESULT`，不输出口令）。接入字段为 `ADDRESS`（主机名:端口）、`DATABASE`、`USERNAME`、`PASSWORD`（secret）。复用已有实例时须为本项目单独建库与只对该库有权限的用户。（出处：`docs/dependencies.json`、`deploy/probes/postgres.sh`）

### 应用机密

- `TEST_HOOKS_TOKEN`：只用于 dev 与 test 环境（`required: true`），开启测试造数入口；正式运行不提供。（出处：`docs/dependencies.json`）

### 环境变量（代码中读取的）

| 变量 | 用途与缺省 | 出处 |
|---|---|---|
| `PORT` | 监听端口，缺省 8080；镜像中设为 8080 | `server/main.ts`、`Dockerfile` |
| `AIDH_DEP_POSTGRES_ADDRESS` | 数据库地址 `主机:端口`，按最后一个 `:` 拆分；无端口时端口为 5432，为空时主机为 `localhost` | `server/db/pool.ts` |
| `AIDH_DEP_POSTGRES_DATABASE`、`_USERNAME`、`_PASSWORD` | 数据库名、用户名、口令 | `server/db/pool.ts` |
| `DB_SCHEMA` | 可选，缺省 `public`；非 `public` 时只设置连接的 `search_path`；须匹配 `^[a-z_][a-z0-9_]*$` | `server/db/pool.ts` |
| `AIDH_SECRET_TEST_HOOKS_TOKEN` | 有值时注册 `/api/test/**` | `server/main.ts`、`server/http/app.ts` |
| `LOG_LEVEL` | 日志级别，缺省 `info` | `server/http/app.ts` |
| `NODE_ENV` | 镜像中设为 `production` | `Dockerfile` |
| `AIDH_SERVICE_DEONGAME_URL` | 只由端到端测试读取（被测地址） | `playwright.config.ts` |

- 代码没有读取 `AIDH_DEP_POSTGRES_AUTH_MODE`；连接池固定使用用户名/口令连接。（出处：`server/db/pool.ts`）
- 连接池上限 `max: 10`。（出处：`server/db/pool.ts`）

### 代码中的固定参数

| 常量 | 值 | 出处 |
|---|---|---|
| `INITIAL_RATING` / `users.xiangqi_rating` 缺省 | 1000 | `shared/types.ts`、`server/db/migrations/001_init.sql` |
| `INITIAL_CHIPS` / `users.chips` 缺省 | 1000 | `shared/types.ts`、`server/db/migrations/001_init.sql` |
| `RATING_STEP`（象棋胜负加减分） | 10 | `shared/types.ts`、`server/rooms/runtime.ts` |
| `MOVE_LIMIT`（象棋判和步数） | 300 | `shared/types.ts`、`server/engine/xiangqi/index.ts` |
| `SMALL_BLIND` / `BIG_BLIND` | 10 / 20 | `shared/types.ts` |
| `HAND_CAP`（每人每手最多投入） | 1000 | `shared/types.ts`、`server/engine/poker/index.ts` |
| 电脑行动延迟 | 象棋 600 毫秒、扑克 700 毫秒 | `server/rooms/runtime.ts`（`XQ_AI_DELAY`、`POKER_BOT_DELAY`） |
| 电脑行动失败重试 | 1 秒起指数退避，上限 15 秒 | `server/rooms/runtime.ts`（`BOT_RETRY_BASE`、`BOT_RETRY_MAX`） |
| 会话有效期 | 最后一次使用后 30 天 | `server/http/app.ts`（`SESSION_DAYS`） |
| 电脑座位初始房内筹码 | 1000 | `server/engine/poker/index.ts`（`blankSeat`） |

## 6. 部署

- 服务 `deongame`：用仓库根目录 `Dockerfile` 构建，端口 8080，健康检查 `/healthz`，对外暴露（`exposed: true`），描述为单实例并依赖 postgres。（出处：`docs/deployment.json`）
- 镜像：两阶段构建（`node:22-bookworm-slim`）；构建阶段 `npm ci --no-audit --no-fund`、`npm run build`、`npm prune --omit=dev`；运行阶段复制 `package.json`、`node_modules`、`dist`、`server/db/migrations`，以用户 10001 运行 `node dist/server/main.js`。（出处：`Dockerfile`）
- `.dockerignore` 排除 `node_modules`、`dist`、`.git`、`test-results`、`playwright-report`、`.ai-delivery`。（出处：`.dockerignore`）
- 迁移：服务启动时自动执行。在 `pg_advisory_lock(727001)` 下建 `schema_migrations` 表，按文件名排序逐个执行未执行过的 `.sql`，每个文件一个事务。迁移目录依次查找源码旁的 `migrations` 与编译后对应的 `server/db/migrations`。（出处：`server/db/pool.ts`）
- 启动恢复：`runtime.load()` 从 `rooms`（`closed_at IS NULL`）与 `room_members` 加载全部房间、加载成员筹码，并为轮到电脑的房间重新设定电脑定时器。（出处：`server/rooms/runtime.ts`）
- 错误日志识别规则：`app-error`（结构化字段 `level` = `error`）、`app-fatal`（`level` = `fatal`）、`node-uncaught`（正则匹配以 `TypeError|ReferenceError|RangeError|SyntaxError|Error: ` 开头的行），均为 `high`，消息字段 `msg`。（出处：`docs/deployment.json`）

## 7. 接口

### 通用约定

- 所有 `POST /api/**` 请求须带 `content-type: application/json`，否则 415 `UNSUPPORTED_MEDIA_TYPE`（无请求体的 POST 也须带，前端统一发送 `{}`）。（出处：`server/http/app.ts` 的 `preValidation` 钩子、`web/src/api.ts`）
- 请求体用 JSON Schema 校验（多数为 `additionalProperties: false`），校验失败返回 400 `VALIDATION_FAILED`，并在能识别时给出 `field`。（出处：`server/http/app.ts`）
- 错误响应格式：`{ error: { code, message, ...extra } }`；`AppError` 以 `info` 级别记日志（`request rejected`），未处理异常返回 500 `INTERNAL`（“服务暂时出错，请稍后重试”）并记 `error` 日志。（出处：`server/http/app.ts`、`server/rooms/types.ts`）
- 认证：Cookie `sid`（随机 32 字节 base64url 令牌）；数据库只存其 SHA-256；Cookie 属性 `HttpOnly; SameSite=Lax; Path=/`，请求为 HTTPS 时加 `Secure`（Fastify `trustProxy: true`）。未登录或会话过期返回 401 `UNAUTHENTICATED`。每次使用会话更新 `last_seen_at`。（出处：`server/http/app.ts`、`server/db/auth.ts`）
- 坐标：象棋点位为 `列[a-i] + 行[0-9]`，红方在行 0～4、黑方在行 5～9；牌面为 `点数[2-9TJQKA] + 花色[shdc]`。（出处：`server/engine/xiangqi/index.ts`、`server/engine/poker/cards.ts`）
- 未匹配路由：`/api/**`、`/socket.io**` 与非 GET 请求返回 404 `NOT_FOUND`；其余 GET 返回前端 `index.html`（单页路由）。（出处：`server/http/app.ts`）

### 路由

| 方法与路径 | 说明 | 成功响应 | 主要错误 | 出处 |
|---|---|---|---|---|
| `GET /healthz` | 执行 `SELECT 1` | `{status:'ok'}`；数据库不可用时 503 `{status:'unavailable'}` | — | `server/http/app.ts` |
| `POST /api/auth/register` | `{username, password}`；用户名去首尾空白后 1～32 字符，密码 1～128 字符 | 201 `{user: Me}`（不设置 Cookie） | 400 `VALIDATION_FAILED`；409 `USERNAME_TAKEN`（“用户名已被占用”） | `server/http/app.ts` |
| `POST /api/auth/login` | 同上校验；用户不存在与密码错误返回同一错误 | `{user: Me}` 并设置 `sid` Cookie；此响应不读取（不清除）待显示通知 | 401 `INVALID_CREDENTIALS`（“用户名或密码错误”） | `server/http/app.ts` |
| `POST /api/auth/logout` | 删除当前会话 | 204，清除 Cookie | — | `server/http/app.ts` |
| `GET /api/me` | 当前用户 | `Me`；同时读取并清除一条最新的待显示对局作废通知（`lastNotice`） | 401 | `server/http/app.ts` |
| `GET /api/rooms?game=xiangqi\|poker` | 房间列表：象棋只列 `pvp` 房间，扑克全部列出；排除已关闭；按创建时间倒序 | `{rooms: RoomSummary[]}` | 401、400 | `server/http/app.ts`、`server/rooms/runtime.ts` |
| `POST /api/rooms` | `{game, mode?}`；象棋须带 `mode: pvp\|ai`，扑克的 mode 固定为 `table` | 201 `{room: RoomView}` | 400（象棋缺 mode）；409 `ALREADY_IN_ROOM`（带 `currentRoom`） | `server/http/app.ts`、`server/rooms/runtime.ts` |
| `POST /api/rooms/:id/join` | 加入；已是成员时直接返回 | `{room}` | 404 `ROOM_NOT_FOUND`；409 `ROOM_FULL`（象棋“房间已满”，扑克“牌桌已满（9 人）”）；409 `ALREADY_IN_ROOM` | 同上 |
| `GET /api/rooms/:id` | 读取房间（须为成员） | `{room}` | 403 `NOT_A_MEMBER`；404 | 同上 |
| `POST /api/rooms/:id/leave` | 离开 | `{room: RoomView\|null}`（象棋对局中离开时返回结果房间，其余为 null） | 403、404 | 同上 |
| `POST /api/rooms/:id/xiangqi/move` | `{from, to}` | `{room}` | 409 `NOT_YOUR_TURN`、`GAME_NOT_ACTIVE`；422 `ILLEGAL_MOVE`（“这步不符合揭棋规则”） | `server/http/app.ts`、`server/rooms/runtime.ts` |
| `POST /api/rooms/:id/xiangqi/resign` | 认输 | `{room}` | 409 `GAME_NOT_ACTIVE` | 同上 |
| `POST /api/rooms/:id/poker/start` | 开始一手（任一成员可调用） | `{room}` | 409 `NOT_ENOUGH_PLAYERS`、`HAND_IN_PROGRESS` | 同上 |
| `POST /api/rooms/:id/poker/action` | `{action: fold\|check\|call\|raise\|allin, amount?}`；`raise` 须带正整数 `amount`（加注到的金额） | `{room}` | 409 `NOT_YOUR_TURN`、`NO_HAND_IN_PROGRESS`；422 `ILLEGAL_ACTION`、`INVALID_AMOUNT` | 同上 |
| `POST /api/rooms/:id/poker/bots` | 房主添加电脑（一手进行中不可添加） | 201 `{room}` | 403 `NOT_OWNER`；409 `ROOM_FULL`、`HAND_IN_PROGRESS` | 同上 |
| `DELETE /api/rooms/:id/poker/bots/:seat` | 房主移除电脑（座位 0～8，一手进行中不可移除） | `{room}` | 403 `NOT_OWNER`；404 `NOT_FOUND`（该座位不是电脑）；409 `HAND_IN_PROGRESS` | 同上 |

- `raise` 的 `amount` 大于等于可加注上限时按上限（全下）处理；小于最小加注额返回 `INVALID_AMOUNT`。（出处：`server/engine/poker/index.ts` 的 `act`）

### 测试造数入口（`/api/test/**`）

只在服务进程配置了 `AIDH_SECRET_TEST_HOOKS_TOKEN` 时注册；请求头 `X-Test-Hooks-Token` 须与之相等（定长比较），否则返回 404。（出处：`server/http/app.ts`、`server/http/testHooks.ts`）

| 方法与路径 | 作用 |
|---|---|
| `PUT /api/test/users/:username/balances` | `{xiangqiRating?(>=0), chips?}` 直接设定积分/筹码 |
| `PUT /api/test/rooms/:id/xiangqi/position` | `{turn, plyCount?(0～299), pieces[]}` 设定进行中象棋对局的局面；暗子须位于本方开局点位、将帅须为明子且每方恰一个 |
| `PUT /api/test/rooms/:id/poker/next-deck` | `{cards[]}` 指定下一手牌堆前缀（牌面须有效且不重复） |
| `PUT /api/test/rng-seed` | `{seed: integer\|null}` 设定之后新建房间的随机种子（null 恢复随机） |
| `DELETE /api/test/users?prefix=` | 删除用户名以该前缀（至少 6 字符）开头的用户，先让其离开所在房间 |

（出处：`server/http/testHooks.ts`、`server/rooms/runtime.ts`）

### 实时推送（Socket.IO）

- 路径 `/socket.io/`，不提供客户端脚本（`serveClient: false`）；握手时用 Cookie `sid` 认证，失败以 `UNAUTHENTICATED` 拒绝连接。连接后加入频道 `user:{id}` 与 `lobby`，连接数计入在线状态（同一用户多连接计数，归零即离线）。（出处：`server/http/app.ts`、`server/rooms/runtime.ts`）
- 事件：
  - `room:state`：每次房间状态提交后，向每个成员推送其视角的 `RoomView`；被移出的成员也收到一次；成员在线状态变化时也推送。（出处：`server/rooms/runtime.ts` 的 `commit`、`push`、`setOnline`）
  - `lobby:changed`：`{game}`，房间创建或状态提交后向 `lobby` 频道广播。（出处：`server/rooms/runtime.ts`）
  - `me:changed`：积分/筹码因结算变化时，推送该用户最新的 `Me`（不读取通知）。（出处：`server/http/app.ts`、`server/rooms/runtime.ts`）
- 推送的数据都是视角投影，不包含暗子真实身份、牌堆、他人底牌（摊牌参与者的底牌在本手结束后公开）。（出处：`server/rooms/views.ts`）

### 共享契约类型

`Me`、`RoomSummary`、`RoomView`、`XiangqiView`（含 `board`、`captured`、`lastMove`、`aiThinking`、`result`）、`PokerView`（含 `seats`、`pots`、`myOptions`、`handCap`、`botThinking`、`lastResult`）、`ApiError` 等定义在 `shared/types.ts`，前后端共用。房间状态 `status` 取值：象棋 `waiting`/`playing`/`finished`/`closed`，扑克 `waiting`/`in_hand`/`between_hands`/`closed`。（出处：`shared/types.ts`、`server/rooms/runtime.ts`）

## 8. 数据模型（PostgreSQL，`server/db/migrations/001_init.sql`）

| 表 | 字段要点 | 用途 |
|---|---|---|
| `users` | `id` identity 主键；`username` 唯一；`password_hash`；`xiangqi_rating` int 缺省 1000，`CHECK (>= 0)`；`chips` bigint 缺省 1000（无下限）；`created_at` | 账号、象棋积分、扑克筹码余额 |
| `sessions` | `token_hash` bytea 主键（SHA-256）；`user_id` → users（级联删除）；`created_at`、`last_seen_at` | 登录会话 |
| `rooms` | `id` uuid；`game`；`mode`；`status`；`owner_user_id` → users（置空）；`state` jsonb（完整房间状态快照，含引擎状态与随机源状态）；`version`；`created_at`、`updated_at`、`closed_at` | 房间与运行状态快照 |
| `room_members` | 主键 (`room_id`, `user_id`)；`user_id` 唯一（一个用户同时只在一个房间）；`seat`；级联删除 | 房间成员 |
| `xiangqi_games` | `id` uuid；`room_id`；`mode`；红黑用户 id；`outcome`；`reason`；红黑积分变化；`ply_count`；`started_at`、`ended_at`；`notice_pending_user_id`（待向该用户显示“对方离开、对局作废”的通知） | 象棋对局结算记录 |
| `poker_hands` | `id` identity；`room_id`；`hand_no`；`settlement` jsonb；`ended_at` | 扑克每手结算记录 |

- `schema_migrations(name, applied_at)` 由迁移程序创建。（出处：`server/db/pool.ts`）
- 口令散列格式：`scrypt$N$r$p$salt(base64)$hash(base64)`，参数 N=16384、r=8、p=1、长度 64，盐 16 字节；校验用定长比较。（出处：`server/db/auth.ts`）

## 9. 运行时行为与业务规则

### 房间运行时

- 每个房间一个串行命令队列；每条改变状态的命令在草稿上修改，然后在一个数据库事务中执行附带的结算写入、更新 `rooms`（`state`、`version+1`、`status`、`owner_user_id`、关闭时 `closed_at`）与增删 `room_members`；提交成功后才更新内存并推送。`room_members.user_id` 唯一冲突（23505）映射为 409 `ALREADY_IN_ROOM`。（出处：`server/rooms/runtime.ts` 的 `enqueue`、`commit`）
- 用户同时只能在一个房间；创建或加入时若已在其他房间返回 409 `ALREADY_IN_ROOM`，例外是所在象棋房间已结束（`finished`）时自动离开它。（出处：`server/rooms/runtime.ts` 的 `ensureFree`）
- 每个房间创建时各自生成随机源，种子为 `crypto.randomInt`，或测试设定的全局种子。（出处：`server/rooms/runtime.ts` 的 `newRng`）
- 断线不限时：断线只改变在线状态（视图中的 `connected`），不影响对局与座位。（出处：`server/rooms/runtime.ts`、`server/rooms/views.ts`）

### 中国象棋（揭棋）

- 开局：每方 15 枚非将帅棋子的真实身份在本方 15 个开局点位之间随机打乱，均为暗子；将帅为明子在 `e0`/`e9`。红方先走。（出处：`server/engine/xiangqi/index.ts` 的 `newGame`）
- 暗子按所在开局点位的位置身份（`originType`）走，且暗子士受九宫、暗子相受本方半场限制，暗子兵按未过河兵走；明子按真实身份走，明子士、象不受九宫与河界限制（仍走斜一格、田字并受塞象眼）；马受蹩马腿限制；将帅只在九宫内；走后本方被将军或将帅照面的着法不合法。（出处：`server/engine/xiangqi/index.ts` 的 `pseudoMoves`、`legalMovesFrom`、`isInCheck`）
- 被移动的棋子走后即翻开；被吃的暗子身份记入被吃棋子区并对双方公开（`wasHidden` 标记）。（出处：`server/engine/xiangqi/index.ts` 的 `applyMove`、`server/rooms/views.ts`）
- 结束条件：对方无合法着法时本方胜（被将军为 `checkmate`，否则 `stalemate`）；同一局面（含轮到哪方）出现 3 次判和 `repetition`；合计走满 300 步判和 `move_limit`；认输 `resign`；对局中离开按认输 `left`。（出处：`server/engine/xiangqi/index.ts`、`server/rooms/runtime.ts`）
- 对局中离开时，若对手是真人且当前离线，对局作废（`void`/`opponent_left`），双方积分不变，离线方被移出房间并在 `xiangqi_games.notice_pending_user_id` 留下通知，供其下次 `GET /api/me` 读取。（出处：`server/rooms/runtime.ts` 的 `leave`、`finishXq`，`server/http/app.ts` 的 `meOf`）
- 积分：联机与人机都计分；有胜负时，真人胜方 +10，真人负方 −10 但不低于 0（实际扣减值记入结果）；和棋与作废不变；电脑一方的积分变化为 null。结算与对局记录在同一事务中写入。（出处：`server/rooms/runtime.ts` 的 `finishXq`）
- 人机房间创建时即开始（玩家执红，电脑执黑），不出现在房间列表中；联机房间第二人加入后开始，创建者执红、加入者执黑。（出处：`server/rooms/runtime.ts` 的 `create`、`join`、`listRooms`）
- 象棋电脑：只接收公开视图（暗子无真实身份），暗子按本方剩余未知身份的平均子力估值，做 2 层极小极大，同分着法随机选；轮到电脑时延迟 600 毫秒行动。（出处：`server/bots/xiangqi.ts`、`server/rooms/runtime.ts`）

### 德州扑克（无限注）

- 每桌 9 个座位；真人按空位入座；一手进行中加入的玩家状态为 `waiting`，下一手才参与。至少 2 名入座且至少 1 名真人才能开始一手。（出处：`server/engine/poker/index.ts` 的 `seatUser`、`startHand`）
- 庄位在参与者间轮转；两人时庄家为小盲；盲注 10/20；翻牌前从大盲后第一位行动，之后各轮从庄位后第一位行动；依次发翻牌 3 张、转牌 1 张、河牌 1 张。（出处：`server/engine/poker/index.ts`）
- 下注上限：每人每手最多投入 1000（`HAND_CAP`），不论余额正负；投入达到上限即为全下。最小加注额为当前注加上一次完整加注额（至少大盲）；不足一次完整加注的全下不重新开放已行动玩家的加注权。（出处：`server/engine/poker/index.ts` 的 `put`、`options`、`raiseTo`）
- 结算：只剩一名未弃牌者时直接赢得全部；否则按投入层级分主池与边池，各池在有资格者中比最大牌型，平分时零头从庄位之后最先的获胜者起逐一分配。每人输赢 = 赢得 − 投入。（出处：`server/engine/poker/index.ts` 的 `settle`、`server/engine/poker/cards.ts`）
- 余额：真人的输赢在同一事务中累加到 `users.chips`（可为负，无下限）并写入 `poker_hands`；余额长期保留在账号上，不随离开房间变化。电脑的筹码只保存在房间状态中（初始 1000）。（出处：`server/rooms/runtime.ts` 的 `pokerAfter`、`server/engine/poker/index.ts`）
- 一手进行中离开按弃牌处理，座位保留到结算后释放；最后一名真人离开时房间关闭；房主离开时房主转给座号更大的下一位真人（没有则座号最小的真人）。（出处：`server/engine/poker/index.ts` 的 `leaveDuringHand`、`server/rooms/runtime.ts` 的 `leave`）
- 扑克电脑：只看自己的底牌与公共牌，按简单牌力分级在当前允许的动作中选择（强牌一半概率最小加注，可过牌则过牌，否则视牌力与跟注额跟注或弃牌）；选出的动作不合法时弃牌；轮到电脑时延迟 700 毫秒行动。（出处：`server/bots/poker.ts`、`server/rooms/runtime.ts`）

## 10. 前端

- 路由（`react-router-dom`，`BrowserRouter`）：`/login`（登录/注册）、`/lobby`（大厅）、`/room/:id`（房间，按 `game` 渲染 `XiangqiRoom` 或 `PokerRoom`）；其他路径重定向到 `/lobby`。`/lobby` 与 `/room/:id` 由 `RequireAuth` 守卫：`GET /api/me` 失败时跳转 `/login`。（出处：`web/src/main.tsx`）
- 请求封装：`fetch` 同源带 Cookie；401 `UNAUTHENTICATED` 时跳转 `/login`。（出处：`web/src/api.ts`）
- 登录成功后，有当前房间时进入该房间，否则进入大厅。（出处：`web/src/pages/LoginPage.tsx`）
- 大厅：显示 `GET /api/me` 返回的 `lastNotice`（“上一局象棋对局已结束（对方离开房间），对局作废，积分不变。”）；有当前房间时显示“回到当前房间”链接；收到 `lobby:changed` 或重连时刷新房间列表。（出处：`web/src/pages/LobbyPage.tsx`）
- 房间页：收到 `room:state` 时按 `version` 丢弃旧状态；Socket.IO 重连（`connect`）后调用 `GET /api/rooms/:id` 补齐。（出处：`web/src/pages/RoomPage.tsx`）
- 顶栏显示用户名、象棋积分与筹码（负数时加 `neg` 样式），收到 `me:changed` 时更新。（出处：`web/src/components/TopBar.tsx`、`web/src/main.tsx`）
- 棋子与牌面中文名称：红方帅仕相马车炮兵、黑方将士象马车炮卒；花色黑桃/红桃/方块/梅花；牌型中文名。（出处：`web/src/pieces.ts`）
- 构建产物 `dist/web` 由服务端用 `@fastify/static` 托管（查找 `web` 或 `dist/web` 下存在 `index.html` 的目录）。（出处：`vite.config.ts`、`server/http/app.ts`）

## 11. 约定

- 日志：Fastify 内置 pino，JSON 行写标准输出，`level` 输出为字符串标签；脱敏 `req.headers.cookie`、`req.headers["x-test-hooks-token"]`、`res.headers["set-cookie"]`、`*.password`。启动失败时以 `level: fatal` 的 JSON 行输出并退出。电脑行动失败记 `error`（`bot action failed`）。（出处：`server/http/app.ts`、`server/main.ts`）
- 授权：房间读取与操作要求调用者为该房间成员；扑克电脑增删要求房主；积分与筹码没有对外可写接口，只在结算事务中变化（测试造数入口除外）。（出处：`server/http/app.ts`、`server/rooms/runtime.ts`、`server/http/testHooks.ts`）
- 引擎为纯函数、无 I/O；规则错误以字符串错误码返回，由房间运行时映射为 HTTP 状态与中文提示。（出处：`server/engine/xiangqi/index.ts`、`server/engine/poker/index.ts`、`server/rooms/runtime.ts`）
- 服务端 TypeScript 使用 `NodeNext` 模块解析，相对导入带 `.js` 后缀；前端使用 `Bundler` 解析与 `react-jsx`。（出处：`tsconfig.server.json`、`tsconfig.web.json`、`server/**/*.ts`）
- ESLint：未使用变量以 `_` 开头可忽略；测试与端到端文件允许 `any`。（出处：`eslint.config.js`）
- 测试数据：端到端用例通过公开接口与测试造数入口造数，用户名带运行前缀（取 `AIDH_RUN_ID` 或时间戳加随机数），结束时在造数入口开启的情况下用 `DELETE /api/test/users?prefix=` 清理；集成测试在独立 schema 中运行，结束时删除该 schema。（出处：`e2e/helpers.ts`、`server/http/testHooks.ts`、`tests/integration/harness.ts`）
