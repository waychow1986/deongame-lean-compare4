# DeonGame 对战游戏大厅（V1）技术方案

> 依据：已确认意图第 2 版（含 G1 问答）、规格 `spec.md`（含 PQ-001、PQ-002 的人工答案）、需求原文 `request.json`、仓库现状。
> 项目还没有系统现状（`.ai-delivery/system-current.md` 不存在），仓库中除交付文档外没有任何代码、构建、CI 或部署脚本，本方案是从零开始的全部架构决定。本版为 G2 第 1 轮退回后的修订：按 `g2Decisions` I6（界面不显示“电脑思考中”，`aiThinking`/`botThinking` 只作测试观察点）、I5（登录失败次数限制不纳入）、I8（H-1 不成立时按后备做法）修订，并按 G2 意见改正“加注超过每手 1000 上限”的处理（超过即按全下，不报错）与随机种子的作用范围（按房间各自起随机源）。修订处见文末“本轮修订”。
> 证据写法：“文档：…”指平台参考文档或第三方官方文档；“规格 FR-xxx”指规格条目。本方案没有做限时实验（理由见“技术上下文”）。

## 技术上下文（Technical Context）

### 已由文档写明的事实（直接引用，不做实验）

| 事实 | 出处 |
|---|---|
| 执行环境预装 Node 22、Playwright 与 Chromium；可在 Pod 内 `localhost` 启动应用并用 Playwright 驱动 Chromium | `runtime/agent-pod.md` |
| 部署：每个服务一个 Dockerfile，镜像必须以非 root 数值 UID 运行；对外服务经平台 HTTPS 网关访问，TLS 在网关终止，以 HTTP 转发到服务端口 | `runtime/candidate.md` |
| 服务容器得到 `AIDH_SERVICE_{N}_URL` 与依赖 `test` 实例的 `AIDH_DEP_*`；出站只允许访问已声明依赖 | `runtime/candidate.md` |
| 开发者命令按 `staticAnalysis → build → developerTests → integrationTests` 顺序执行，执行时注入依赖 `dev` 实例；`functionalTests` 在部署后对着测试环境执行，注入 `AIDH_SERVICE_{N}_URL`、`AIDH_DEP_*` 与项目机密 `test` 值 | `runtime/candidate.md`、`runtime/catalog-facts.md` |
| 应用机密声明在 `docs/dependencies.json` 的 `secrets` 中，按环境注入为 `AIDH_SECRET_{NAME}`（编码得到 dev 值、独立测试得到 test 值） | `runtime/catalog-facts.md`、`runtime/dependency-declaration.md` |
| 部署声明中没有副本数字段，服务按单实例运行 | `runtime/candidate.md`（部署声明字段表） |
| Socket.IO 默认先建立 HTTP 长轮询连接，再尝试升级到 WebSocket；升级失败时继续使用长轮询，客户端不感知 | 文档：Socket.IO v4 “How it works / Upgrade mechanism”（socket.io/docs/v4/how-it-works） |
| Socket.IO 多实例部署需要粘性会话；单实例无需 | 文档：Socket.IO v4 “Using multiple nodes” |
| Node 内置 `crypto.scrypt`、`crypto.randomBytes`、`crypto.timingSafeEqual` 可用于口令散列与令牌生成 | 文档：Node.js 22 `crypto` API |
| 官方 `postgres` 镜像（Debian 版）内置 `postgres` 用户 UID/GID 为 999；以任意非 root 用户运行时，数据目录须可写，推荐把 `PGDATA` 设在挂载点下的子目录 | 文档：Docker Hub `postgres` 镜像说明 “Arbitrary --user Notes” 与 “PGDATA” 两节 |
| pino（Fastify 内置日志）输出 JSON 行，`formatters.level` 可把级别输出为字符串标签，`redact` 可屏蔽指定字段 | 文档：pino API（`formatters`、`redact`） |
| 平台对 `@playwright/test` 的浏览器版本：本执行环境 `/ms-playwright` 中为 chromium-1255，对应 Playwright 1.65.x | 本会话查看执行环境目录（`npx playwright --version` 输出 1.65.1） |

### 不确定项（会改变决定的、文档没有写明的事实）

| 编号 | 不确定项 | 影响的决定 | 结论 |
|---|---|---|---|
| U-1 | 平台 HTTPS 网关是否转发 WebSocket 升级请求（`runtime/candidate.md` 只写了“以 HTTP 转发”） | 实时推送通道（TD-004） | 无法在本会话验证（Agent 不能访问网关）。决定选用不依赖该事实的方案：Socket.IO 先长轮询、能升级则升级（见上表文档），两种情况都满足 NFR-001 的 5 秒。因此不影响决定，不需实验。 |
| U-2 | 平台是否把应用机密 `AIDH_SECRET_*` 注入到测试环境的**服务容器**（文档只写明注入到编码会话、`functionalTests` 与 G3 会话） | 测试造数入口的开关（TD-012） | 待验证假设 H-1（见“开放决策”），附后备做法；Agent 不能部署，本会话无法验证。 |

没有为其他事项做实验：所选的库都按官方文档的常规用法使用，揭棋规则、德州扑克牌型与分池全部由本项目自己的代码实现（单元测试覆盖），不依赖第三方组件未写明的行为；探测脚本的正确性由平台运行探测验证。

## 治理与技术约束

| 约束 | 出处 | 设计响应 |
|---|---|---|
| 保持已批准的业务意图与范围；最简单架构 | 宪章“产品与架构” | 单个服务（后端 + 打包后的前端静态文件）+ 一个 PostgreSQL；不引入消息队列、缓存或多服务 |
| 凭据留在服务端；不记录 secret 与客户内容 | 宪章“安全与隐私”、规格 FR-008、NFR-003 | 口令只存 scrypt 散列；会话令牌只存 SHA-256 散列；日志 `redact` 屏蔽口令、Cookie、令牌头；请求体不入日志 |
| 验证输入、最小权限 | 宪章“安全与隐私” | 每个接口用 JSON Schema 校验；服务端权威判定所有走子与下注；玩家只能看到按自己视角投影后的状态 |
| 每项用户可见能力有可独立执行的验收场景；真实服务上的 integration 与 end-to-end 测试 | 宪章“测试与质量” | 集成测试连依赖 `dev` 实例的真实 PostgreSQL；端到端用例对着测试环境运行；不用 Mock 代替 |
| 已有 CI、部署脚本、IaC 保持原样 | 本步骤规则 | 仓库中没有这些内容，无需处理；本方案只新增部署声明 |
| 仓库内连接信息与凭据不得使用 | 本步骤规则 | 仓库中没有；连接信息一律从 `AIDH_DEP_POSTGRES_*` 读取 |

## 架构概览（Architecture）

```
浏览器（React SPA）
   │  HTTPS（平台网关，TLS 终止）
   ▼
deongame 服务（Node 22 / TypeScript / Fastify，单实例，端口 8080）
   ├─ REST  /api/**          所有命令与查询（注册、登录、房间、走子、下注）
   ├─ Socket.IO /socket.io/  只做服务端 → 浏览器的状态推送
   ├─ 静态文件 /**            打包后的前端（SPA，未知路径回退 index.html）
   ├─ 房间运行时（内存）       每个未关闭房间一个状态机；同一房间的命令串行执行
   │     ├─ 揭棋引擎（纯函数）  + 象棋电脑（只读公开视图）
   │     └─ 德州扑克引擎（纯函数）+ 电脑玩家（只读公开视图 + 自己的底牌）
   └─ 持久化（PostgreSQL，依赖 postgres）
         账号、会话、房间成员、房间状态快照、对局与牌局结算记录
```

- **服务端权威**：所有规则判定在服务端；浏览器只提交意图（走哪一步、什么动作），收到按自己视角投影后的状态。
- **命令走 REST，推送走 Socket.IO**：任何命令的 HTTP 响应直接带回投影后的最新房间状态；随后服务端向房间内每个用户推送各自的投影。浏览器断开推送通道也能通过 `GET /api/rooms/{id}` 拿到最新状态。
- **状态写透**：每个被接受的命令在同一个数据库事务中写入房间状态快照（以及需要时的积分/筹码变化），事务提交后才更新内存并推送；服务重启时从快照恢复所有未关闭的房间。这让“断线不限时、重新登录回到对局/牌桌”（FR-041、FR-042、FR-047、FR-069）在服务重启后依然成立。

## 技术决策与替代方案

| 决策 ID | 选择 | 理由 | 已考虑替代方案 | 证据 | 来源 |
|---|---|---|---|---|---|
| TD-001 | 语言与运行时：TypeScript（严格模式）+ Node 22 LTS，前后端同一仓库、同一 `package.json` | 执行环境预装 Node 22；前后端共享类型（房间视图、错误码）减少契约漂移 | Java/Spring + 独立前端（两套工具链，更重）；.NET（同理） | `runtime/agent-pod.md` | 全部 FR |
| TD-002 | 后端框架 Fastify 5（内置 pino 日志、JSON Schema 校验），静态文件用 `@fastify/static` | 内置输入校验与结构化日志，满足宪章“验证输入”“不记录 secret”的成本最低 | Express（需另配校验与日志）；NestJS（结构偏重） | 文档：Fastify v5 Validation、Logging | NFR-003、FR-003 |
| TD-003 | 前端 React 19 + Vite + React Router，SPA，打包后由同一服务托管 | 只需一个对外服务，同源免 CORS，Cookie 会话直接可用 | 服务端渲染（实时棋盘/牌桌交互仍需客户端代码，不更简单）；独立前端服务（多一个部署单元） | 文档：Vite 构建产物为静态文件 | LF-001、NFR-002 |
| TD-004 | 实时推送：Socket.IO 4（服务端 `socket.io`，客户端 `socket.io-client`），保持默认传输顺序（长轮询起步、可升级 WebSocket）；只用于服务端→浏览器推送 | 网关是否支持 WebSocket 未知（U-1）；Socket.IO 在两种情况下都可用，并自带断线重连与断线检测（用于 FR-041、FR-069 的“已断线”状态） | 原生 WebSocket（网关不支持时完全失效）；SSE（网关缓冲行为未知，且需自写重连与在线检测）；客户端轮询（5 秒内同步可做到，但断线检测需另做心跳） | 文档：Socket.IO v4 How it works / Upgrade mechanism；U-1 | NFR-001、FR-040、FR-041、FR-055、FR-069 |
| TD-005 | 命令一律走 REST（`POST`），响应带回投影后的房间状态；Socket.IO 不接收命令 | 命令有明确的 HTTP 状态与错误码，便于独立测试与端到端用例直接调用接口造数与判定；推送丢失时可用 `GET` 补齐 | 命令也走 Socket.IO（错误码与重试语义需自定，测试要额外建立 socket） | — | FR-024、FR-058 |
| TD-006 | 数据存储 PostgreSQL 16（依赖 `postgres`，平台以容器运行）；驱动 `pg`；迁移为仓库内顺序编号的 SQL 文件，服务启动时在事务中执行未执行过的迁移（`schema_migrations` 表记录） | 积分、筹码需要事务与长期保留；服务容器没有持久卷，必须用外部数据库；启动时迁移无需额外部署步骤 | SQLite（服务容器无持久存储，重启即丢）；MongoDB（事务与约束较弱，无收益）；ORM（Prisma 等引入代码生成步骤，本项目表少，直接 SQL 更简单） | `runtime/candidate.md`（部署声明无存储字段）；文档：Docker Hub `postgres` | FR-007、FR-038、FR-065、FR-067 |
| TD-007 | 房间运行时在内存中，每个房间一个串行命令队列（同一房间的命令按到达顺序逐个执行）；每个被接受的命令与房间状态快照（`rooms.state`，JSONB）、积分/筹码变化在同一事务中提交，提交成功后再替换内存状态并推送；启动时加载所有未关闭房间 | 单实例下串行队列天然消除同房间并发竞争；写透快照使断线不限时、服务重启后仍可回到对局；事务保证“筹码不凭空产生或消失” | 纯内存（服务重启即丢对局，违背 FR-042、FR-069 的不限时保留）；每步只存走子日志再重放（实现与恢复更复杂） | `runtime/candidate.md`（单实例）；规格“业务不变量” | FR-041、FR-042、FR-047、FR-065、FR-069 |
| TD-008 | 认证：服务端会话。登录成功生成 32 字节随机令牌，放在 Cookie `sid`（`HttpOnly`、`SameSite=Lax`、`Path=/`、无 `Max-Age` 即浏览器会话 Cookie；请求经 HTTPS 到达时（`X-Forwarded-Proto: https`，Fastify `trustProxy`）加 `Secure`）；数据库只存令牌的 SHA-256；服务端空闲 30 天失效 | 满足 A-02“浏览器关闭前保持”；令牌泄露面最小；不需要签名密钥，因而不需要应用机密 | JWT（需签名密钥与吊销机制）；`Secure` 恒开（本机 `http://localhost` 的 API 测试客户端可能不回传，增加测试差异） | 文档：Fastify `trustProxy`；规格 A-02 | FR-001、FR-005、FR-006、FR-008 |
| TD-009 | 口令散列：Node `crypto.scrypt`（N=16384, r=8, p=1, 64 字节，16 字节随机盐），存为 `scrypt$N$r$p$salt$hash`；比较用 `timingSafeEqual` | 内置、无原生依赖；满足“口令以安全方式保存” | bcrypt/argon2（需原生编译依赖，镜像构建更复杂） | 文档：Node.js `crypto.scrypt` | FR-008、NFR-003 |
| TD-010 | 揭棋规则引擎、象棋电脑、德州扑克引擎（发牌、下注轮、分池、牌型比较）、扑克电脑全部自写为纯函数模块，随机数通过注入的伪随机源（种子可设）获得；每个房间创建时各自起一个伪随机源（种子取自全局种子设定或 `crypto.randomInt`），该房间的洗牌与电脑选择只消耗本房间的随机源，不与其他房间共用随机流 | 揭棋的“位置身份走法”“翻开后象士可过河”没有现成库支持；扑克的“每手投入上限 1000、余额可负”也与现成库不符；纯函数便于单元测试穷举规则 | 现成象棋库 + 改造（揭棋与过河规则需深改，不如自写）；`pokersolver` 等牌型库（只解决比牌，且本项目需完全掌控平分与零头分配） | 规格 FR-025～FR-036、FR-056～FR-066 | FR-022～FR-036、FR-056～FR-066 |
| TD-011 | 信息隐藏：引擎内部状态含全部真实身份；对外一律经“视角投影”输出（暗子 `type: null`；底牌只给本人，摊牌后给参与摊牌者）；象棋电脑与扑克电脑的决策函数**只接收投影后的公开视图**（扑克电脑另加自己的底牌），类型上拿不到完整状态 | 从结构上保证 FR-022、FR-045、FR-057、FR-066：真实身份既不会出现在接口与推送中，也不会被电脑利用 | 在完整状态上由电脑“自觉不看”（无法审查与测试） | 规格 FR-022、FR-045、FR-057 | FR-022、FR-033、FR-045、FR-057、FR-066 |
| TD-012 | 测试造数入口：`/api/test/**`，仅当环境变量 `AIDH_SECRET_TEST_HOOKS_TOKEN` 非空时注册路由，且每个请求的 `X-Test-Hooks-Token` 头必须与之相等（`timingSafeEqual`）；否则这些路径返回 404。该机密在依赖声明中只声明 `dev`、`test` 两个环境 | 揭棋的将死、困毙、300 步判和、积分扣到 0、扑克平分与负余额等状态靠自然对局难以稳定造出；入口只在配置了测试机密的环境出现，正式运行不配置即不存在 | 无造数入口（上述验收只能靠单元测试，变成测试缺口）；环境变量布尔开关（任何能访问服务的人都能用，正式环境误开风险大） | `runtime/catalog-facts.md`（项目机密）；H-1 | AC-6～AC-9、AC-12、AC-14～AC-16 的可测性 |
| TD-013 | 日志：pino JSON 行输出到 stdout，级别输出为字符串标签（`"level":"error"`），消息字段 `msg`；`redact` 屏蔽 `req.headers.cookie`、`req.headers["x-test-hooks-token"]`、`*.password`、`res.headers["set-cookie"]`；不记录请求体；未捕获异常与 5xx 以 `error` 级别记录，启动失败以 `fatal` 记录 | 平台只按声明的规则识别错误日志（`operations.errorLogRules`）；字符串标签便于逐字比较 | 文本日志 + 正则规则（易误报） | `runtime/candidate.md`；文档：pino `formatters`、`redact` | NFR-003、运维 |
| TD-014 | 象棋电脑：在公开视图上生成全部合法着法（暗子按位置身份），做 2 层极小极大搜索；评估用子力分，暗子按“该方尚未亮明的身份的平均子力”估值；同分时用伪随机选择；轮到电脑后延迟 600 毫秒再走 | 只用公开信息即可完成（FR-045）；2 层搜索在单核上毫秒级完成，不阻塞服务；延迟让玩家看清对方走子 | 纯随机合法着法（可下完，但几乎不吃子，体验差）；更深搜索（无棋力指标要求，FR-046） | 规格 FR-044～FR-046 | FR-044、FR-045、FR-046 |
| TD-015 | 扑克电脑：基于自己底牌与公共牌的简单强度分（翻前按对子/高牌/同花连张分档，翻后按当前成牌等级）决定弃牌/过牌/跟注/最小加注；所有动作取自引擎给出的“当前允许动作”；行动前延迟 700 毫秒 | 满足“只做合法的简单决策”；不看他人底牌（TD-011） | 恒跟注（牌局总进入摊牌，测试弃牌路径不便） | 规格 FR-066 | FR-066 |
| TD-016 | 测试工具：单元与集成测试 Vitest；端到端 `@playwright/test` 固定 1.65.1（与执行环境已装的 Chromium 版本一致，不下载浏览器）；静态检查 ESLint + `tsc --noEmit` | 与 TypeScript/Vite 一致；Playwright 版本与预装浏览器匹配 | Jest（需额外 TS 转译配置） | 本会话查看执行环境（`/ms-playwright/chromium-1255`、`npx playwright --version` = 1.65.1） | 宪章“测试与质量” |
| TD-017 | 部署：一个对外服务 `deongame`（端口 8080，健康检查 `/healthz`）；Dockerfile 两阶段构建（`node:22-bookworm-slim` 构建 → 同镜像运行），运行用户 `USER 10001` | 最简单的单服务部署；健康检查同时检测数据库连通（`SELECT 1`） | 前后端分为两个服务（多一个部署单元，无收益） | `runtime/candidate.md` | 全部 |
| TD-018 | 一个用户同时只属于一个房间：`room_members.user_id` 唯一约束；离开房间删除该行 | 用数据库约束保证 FR-015，并发创建/加入时不会出现一人两房 | 只在内存检查（重启或并发下可能失守） | 规格 FR-015、A-03 | FR-015 |

## 技术先后依赖

- **共享契约类型（房间视图、错误码、坐标与牌面编码）先于前端页面与后端路由**：两边都按这些类型编译，类型未定前任何一边写出的字段都可能与契约不一致。
- **数据库迁移（`users`、`sessions` 表）先于注册、登录与会话校验**：会话中间件与所有需登录的接口都读这两张表；`rooms`、`room_members` 迁移先于任何房间接口。
- **揭棋引擎（含视角投影）先于象棋电脑、象棋接口与棋盘页面**：电脑只接收引擎产生的公开视图，接口与页面展示的字段也来自投影；德州扑克引擎（含投影与分池）同理先于扑克电脑、扑克接口与牌桌页面。
- **房间运行时的串行队列与快照写透先于两个游戏的命令接口**：命令接口通过它执行并持久化，先写接口后补队列会留下并发与恢复缺口。
- **Socket.IO 推送与在线状态跟踪先于“已断线”显示与断线恢复（FR-041、FR-042、FR-069）**：断线状态由推送连接的建立与断开产生。
- **测试造数入口（TD-012）先于依赖它的端到端用例**：这些用例通过它布置局面与牌序。
- **`docs/dependencies.json` 中的 `postgres` 依赖与 `TEST_HOOKS_TOKEN` 机密须经平台绑定与提供后，集成测试与端到端用例才能运行**：二者从 `AIDH_DEP_POSTGRES_*` 与 `AIDH_SECRET_TEST_HOOKS_TOKEN` 读取。

## 领域与数据模型

### 持久化表（PostgreSQL，字段级）

**users**（账号）

| 字段 | 类型 | 约束 / 说明 |
|---|---|---|
| id | bigint identity | 主键 |
| username | text | 唯一；去掉首尾空白后存储，区分大小写（A-01）；长度 1～32（见“开放决策”D-1） |
| password_hash | text | `scrypt$N$r$p$salt$hash`（TD-009），不出现在任何接口或日志 |
| xiangqi_rating | integer | 默认 1000，`CHECK (xiangqi_rating >= 0)`（FR-007、FR-038） |
| chips | bigint | 默认 1000，可为负（FR-007、FR-065） |
| created_at | timestamptz | 默认 now() |

**sessions**（登录会话）

| 字段 | 类型 | 约束 / 说明 |
|---|---|---|
| token_hash | bytea | 主键，令牌的 SHA-256 |
| user_id | bigint | 外键 → users(id)，`ON DELETE CASCADE` |
| created_at、last_seen_at | timestamptz | `last_seen_at` 超过 30 天视为失效（TD-008） |

**rooms**（房间与其运行状态快照）

| 字段 | 类型 | 约束 / 说明 |
|---|---|---|
| id | uuid | 主键 |
| game | text | `xiangqi` / `poker` |
| mode | text | 象棋 `pvp` / `ai`；扑克 `table` |
| status | text | 象棋 `waiting` / `playing` / `finished`；扑克 `waiting` / `in_hand` / `between_hands`；两者关闭后为 `closed` |
| owner_user_id | bigint | 外键 → users(id)；扑克房主（A-20 交接时更新），象棋为创建者 |
| state | jsonb | 引擎完整状态快照（含暗子真实身份、牌堆、底牌）；只在服务端使用，从不原样输出 |
| version | integer | 每个被接受的命令 +1；投影视图带出，便于客户端丢弃过期推送 |
| created_at、updated_at、closed_at | timestamptz | `closed_at` 非空即已关闭 |

**room_members**（当前在房间中的真人）

| 字段 | 类型 | 约束 / 说明 |
|---|---|---|
| room_id | uuid | 外键 → rooms(id) `ON DELETE CASCADE` |
| user_id | bigint | 外键 → users(id) `ON DELETE CASCADE`；**唯一**（TD-018，FR-015） |
| seat | integer | 象棋 0=红、1=黑；扑克 0～8 |
| joined_at | timestamptz | |

主键 (room_id, user_id)。玩家离开、对局结束后回到大厅时删除该行。对局结束但玩家尚未离开结果画面时行仍在（可从大厅回到结果画面）；象棋断线方在对局作废（FR-041A）后行被删除，重新登录看到的“对局已结束（对方离开）”来自 `xiangqi_games`（见下文 `GET /api/me` 的 `lastNotice`）。

**xiangqi_games**（象棋对局结算记录）

| 字段 | 类型 | 约束 / 说明 |
|---|---|---|
| id | uuid | 主键 |
| room_id | uuid | 对应房间 |
| mode | text | `pvp` / `ai` |
| red_user_id | bigint | 真人红方 |
| black_user_id | bigint null | 人机对局为 null |
| outcome | text | `red_win` / `black_win` / `draw` / `void` |
| reason | text | `checkmate` / `stalemate` / `resign` / `left` / `repetition` / `move_limit` / `opponent_left` |
| red_rating_delta、black_rating_delta | integer null | 实际变化（扣到 0 时为更小的负数）；电脑一方为 null |
| ply_count | integer | |
| started_at、ended_at | timestamptz | |
| notice_pending_user_id | bigint null | 作废对局中断线方的 id；该用户下次 `GET /api/me` 读到通知后置空 |

积分变化与本表插入在同一事务：胜方 `xiangqi_rating + 10`，负方 `GREATEST(xiangqi_rating - 10, 0)`，记录实际差值（FR-038、A-14）。

**poker_hands**（扑克每手结算记录）

| 字段 | 类型 | 约束 / 说明 |
|---|---|---|
| id | bigint identity | 主键 |
| room_id | uuid | |
| hand_no | integer | 房间内从 1 起 |
| settlement | jsonb | `{pots:[{amount, eligibleSeats, winnerSeats, handName}], deltas:[{seat, userId|null, committed, won, delta}]}` |
| ended_at | timestamptz | |

真人账号 `chips = chips - committed + won` 与本表插入在同一事务（FR-065）；电脑玩家的筹码只在房间快照中（A-23）。

### 引擎内部状态（快照 `rooms.state` 的关键内容）

- **揭棋**：90 个点位的棋子 `{side, type, hidden, originType}`（`originType` 为暗子所在开局位置的位置身份）；`turn`；`plyCount`；局面出现次数表（键 = 每点位的“方 + 明暗 + 明子身份” + 轮到方，A-13）；被吃列表；`lastMove`；`result`；`players` 与 `lastSeen`。开局时每方 15 个暗子身份由伪随机源洗牌，只在本方 15 个开局点位之间分配（FR-022、FR-023）。
- **德州扑克**：座位 0～8（真人 userId 或电脑 `{botId, name, chips}`、状态）、`handNo`、`dealerSeat`、牌堆、每座位底牌、公共牌、`phase`、`toActSeat`、本轮 `currentBet` / `lastRaiseSize`、每座位 `committedThisHand` / `betThisStreet` / `actedThisStreet`、`lastResult`。每手投入上限常量 `HAND_CAP = 1000`，盲注 10/20（FR-056、FR-061）。

### 坐标与牌面编码（契约中使用）

- **棋盘坐标**：`{列}{行}`，列 `a`～`i` 从红方左手到右手，行 `0`～`9` 从红方底线到黑方底线；例如红帅 `e0`，黑将 `e9`，红方左马 `b0`，红方左炮 `b2`，红方兵 `a3 c3 e3 g3 i3`。
- **棋子类型**：`king`（帅/将）`advisor`（仕/士）`elephant`（相/象）`horse`（马）`rook`（车）`cannon`（炮）`pawn`（兵/卒）。
- **牌面**：两字符 `{点数}{花色}`，点数 `2-9 T J Q K A`，花色 `s h d c`，例如 `As`、`Td`。

## Component 边界与项目结构

单个 npm 项目（仓库根目录），目录一级结构如下；目录内的文件与模块接口由编码决定。

| 目录 | 职责 | 边界 |
|---|---|---|
| `shared/` | 前后端共享的契约类型：房间视图、错误码、坐标/牌面编码、请求体 | 只放类型与常量，无运行逻辑 |
| `server/engine/xiangqi/` | 揭棋规则：开局洗牌、合法着法（暗子按位置身份、明子按真实身份、象士翻开后不受河界九宫限制）、将军/照面判定、将死/困毙/重复/300 步判定、视角投影 | 纯函数，无 I/O；随机源由调用方注入 |
| `server/engine/poker/` | 德州扑克：洗牌发牌、庄位与盲注轮转（含单挑规则）、下注轮与最小加注、每手 1000 上限与全下、主池/边池、7 选 5 牌型比较、平分与零头分配、视角投影 | 纯函数，无 I/O |
| `server/bots/` | 象棋电脑（TD-014）、扑克电脑（TD-015） | 只接收公开视图（TD-011） |
| `server/rooms/` | 房间运行时：内存房间表、每房间串行命令队列、快照写透、启动恢复、电脑定时行动、在线状态 | 唯一可修改房间状态的组件 |
| `server/http/` | Fastify 路由、JSON Schema 校验、会话中间件、错误映射、测试造数路由（TD-012） | 只调用房间运行时与账户存储 |
| `server/realtime/` | Socket.IO：握手时按 Cookie 认证、`user:{id}` 频道推送投影、`lobby` 频道、连接/断开 → 在线状态 | 不接收命令 |
| `server/db/` | 连接池（读取 `AIDH_DEP_POSTGRES_*`）、迁移 SQL 与执行器、账户/会话/记录的 SQL | |
| `web/` | React SPA：登录/注册页、大厅、象棋房间（棋盘）、扑克牌桌 | 只通过 `/api/**` 与 Socket.IO 与服务交互 |
| `tests/unit/` | 引擎、电脑、投影的单元测试 | 不连数据库 |
| `tests/integration/` | 接口 + 真实 PostgreSQL 的集成测试 | 连 `dev` 实例，见“可测性约定” |
| `e2e/` | Playwright 端到端用例 | 只经公开地址访问 |
| `deploy/probes/` | 依赖探测脚本（平台执行） | 属于技术方案，编码不改 |
| 根目录 | `Dockerfile`、`package.json`、`tsconfig*.json`、`vite.config.ts`、`playwright.config.ts`、`vitest*.config.ts`、ESLint 配置 | |

## 数据流、状态、并发与生命周期

### 命令处理（所有改变房间状态的请求）

1. 会话中间件按 Cookie 找到用户；未登录返回 401 `UNAUTHENTICATED`。
2. 路由校验请求体（JSON Schema），把命令放入该房间的串行队列。
3. 轮到该命令时：用引擎对**当前内存状态的副本**求新状态；规则不允许则返回对应错误码，状态不变（FR-024、FR-025、FR-028、FR-032、FR-058）。
4. 开启事务：`UPDATE rooms SET state=$new, version=version+1, status=…`；若产生结算，同事务更新 `users` 积分/筹码并插入 `xiangqi_games` / `poker_hands`；需要时增删 `room_members`。提交。
5. 提交成功后替换内存状态；向房间内每个真人的 `user:{id}` 频道推送其投影（事件 `room:state`）；房间列表可见信息变化时向 `lobby` 频道推送 `lobby:changed`。
6. HTTP 响应返回该用户的投影。事务失败时内存不变、返回 500 `INTERNAL`，并以 `error` 级别记录。

电脑行动（象棋电脑、扑克电脑）由房间运行时在轮到电脑时设定定时器（600 / 700 毫秒），到时把“电脑行动”作为一条命令放入同一队列，走同样的步骤 3～5。投影中的 `aiThinking` / `botThinking` 在定时器设定到电脑行动提交之间为 `true`。这两个字段只作测试观察点，界面不据此显示任何文字（G2 I6）。

### 在线状态与断线

- 用户的任一 Socket.IO 连接存在即为“在线”；最后一个连接断开（Socket.IO 心跳超时默认约 45 秒以内，或页面关闭时立即）即为“断线”，推送 `connected: false` 给房间其他人（FR-041、FR-069、LF-008）。在线状态只在内存中；服务重启后所有人先视为断线，重新连接即恢复。
- 断线不触发任何计时或自动动作（R2、R4）：象棋对局保持，扑克轮到断线玩家时牌桌等待。
- 重新登录：`GET /api/me` 返回 `currentRoom`，前端登录成功后若其非空则直接进入该房间页面（FR-006、FR-042、FR-047、FR-069）。

### 象棋房间生命周期

- `pvp`：创建 → `waiting`（创建者执红，A-05）→ 第二人加入 → `playing`（红先）→ 将死/困毙/认输/离开/判和/作废 → `finished`（双方看到结果）→ 玩家点击“返回大厅”或离开即删除其成员行 → 无真人成员时 `closed`。
  - 已结束（`finished`）房间中的成员行不阻止创建或加入新房间：创建/加入时若用户当前只在已结束的象棋房间中，先自动离开该房间（FR-015 只针对进行中的房间或对局）。
  - 等待中创建者离开：房间 `closed`，不产生对局记录（A-04）。
  - 对局中离开：对手在线 → 离开者认输（`reason: left`，计分，FR-039）；对手断线 → 对局作废（`outcome: void`, `reason: opponent_left`，积分不变，断线方成员行删除并记 `notice_pending_user_id`，FR-041A）。
- `ai`：创建即 `playing`，玩家执红（A-12）；结束后同上；对局中离开按认输计分（FR-039）。

### 扑克房间生命周期

- 创建者入座 0 号并成为房主 → `waiting`；他人加入坐入最小空座号；房主在两手之间可添加/移除电脑。
- 任一入座真人调用“开始”（A-21）且入座 ≥2、真人 ≥1 → `in_hand`；庄位从上一手庄位向后找下一个入座者（第一手为座号最小者）。
- 一手牌结束（只剩一人或摊牌）→ 同事务结算账号筹码 → `between_hands`，`lastResult` 保留至下一手开始。
- 一手进行中加入的玩家状态 `waiting`，下一手参与（FR-054）。
- 一手进行中离开：若该座位仍在本手中则按弃牌处理，成员行删除，座位标记“已离开”保留到本手结算（其投入在结算时照常从其账号扣除，FR-068），结算后释放座位；两手之间离开直接释放座位。
- 房主离开：房主交给座位顺序上的下一名真人（A-20）。无真人时房间 `closed`，电脑随之消失（FR-016、A-23）。

### 下注规则要点（引擎）

- 可行动作：`fold`（任何时候）、`check`（本轮需跟注额为 0）、`call`（需跟注额 > 0，跟注额被 1000 上限截断，截断即全下）、`raise`（`amount` = 本轮下注到的总额；记本座位的上限下注额 `capTo = betThisStreet + (1000 − committedThisHand)`：`amount ≥ capTo` 时**接受并按全下处理**，本轮下注到 `capTo`、本手投入补到恰好 1000，不返回错误（Q2 “超过即视为全下”、A-25）；`amount < capTo` 时须 ≥ `minRaiseTo`，否则 422 `INVALID_AMOUNT`）、`allin`（把本手投入补到 1000，FR-062；若不足一个完整加注量，不重新开放已行动者的加注权，按标准规则）。
- `minRaiseTo = currentBet + max(lastRaiseSize, 20)`；本轮所有未弃牌、未全下者都已行动且投入相等时进入下一阶段；未弃牌者中只剩一人未全下且其已跟齐时直接发完剩余公共牌并摊牌。
- 分池：按未弃牌者的 `committedThisHand` 分层，弃牌者投入计入其所达各层；每层由达到该层的未弃牌者比牌，平分时零头按“庄位之后最先的获胜者”逐一分配（FR-060、FR-063、A-24）。

## Interface 与契约（Contract）

### 通用约定

- 基础路径 `/api`；请求与响应均为 `application/json; charset=utf-8`；`POST` 请求必须带该内容类型（否则 415 `UNSUPPORTED_MEDIA_TYPE`），配合 `SameSite=Lax` Cookie 防跨站请求。
- 认证：Cookie `sid`（TD-008）。除注册、登录、`/healthz` 外的接口未登录返回 401 `UNAUTHENTICATED`。
- 错误响应体：`{"error": {"code": "<错误码>", "message": "<中文说明>", "field"?: "<出错字段>", "currentRoom"?: {"id","game","mode"}}}`。前端按 `code` 显示提示，`message` 可直接展示。
- 契约的类型定义放在 `shared/`（TD-001），是本节的代码形式；二者不一致时以本节为准并修正代码。

### 错误码总表

| HTTP | code | 触发 |
|---|---|---|
| 400 | `VALIDATION_FAILED` | 请求体不符合 Schema；用户名/密码为空或超长（`field` 指出哪一项，FR-003） |
| 401 | `UNAUTHENTICATED` | 未登录或会话失效（FR-005） |
| 401 | `INVALID_CREDENTIALS` | 用户名不存在或密码错误（同一错误码，不区分，FR-004） |
| 403 | `NOT_A_MEMBER` | 读取或操作自己不在其中的房间 |
| 403 | `NOT_OWNER` | 非房主添加/移除电脑（A-20） |
| 404 | `ROOM_NOT_FOUND` | 房间不存在或已关闭（A-04） |
| 404 | `NOT_FOUND` | 未知路径；测试造数入口未开启时的 `/api/test/**` |
| 409 | `USERNAME_TAKEN` | 注册用户名已被占用（FR-002） |
| 409 | `ALREADY_IN_ROOM` | 已在某房间时创建/加入其他房间；带 `currentRoom`（FR-015） |
| 409 | `ROOM_FULL` | 象棋房间已有 2 人 / 牌桌 9 座已满（FR-021、FR-051）；添加电脑时座位已满 |
| 409 | `GAME_NOT_ACTIVE` | 象棋对局未开始或已结束时走子/认输 |
| 409 | `NOT_YOUR_TURN` | 不轮到自己时走子或下注（FR-024、FR-058） |
| 409 | `HAND_IN_PROGRESS` | 一手进行中调用开始、添加/移除电脑 |
| 409 | `NOT_ENOUGH_PLAYERS` | 入座不足 2 名或无真人时开始（FR-053） |
| 409 | `NO_HAND_IN_PROGRESS` | 没有进行中的一手牌时下注 |
| 422 | `ILLEGAL_MOVE` | 不符合揭棋规则的走子（含走后本方被将军、将帅照面）（FR-025、FR-028、FR-031、FR-032） |
| 422 | `ILLEGAL_ACTION` | 当前不允许的扑克动作（如需跟注时过牌） |
| 422 | `INVALID_AMOUNT` | `raise` 缺少 `amount`、`amount` 不是正整数，或 `amount` 小于 `minRaiseTo` 且小于本座位上限下注额 `capTo`（见“下注规则要点”）。`amount` 超过每手 1000 上限**不是**错误：按全下处理（本手投入补到 1000），返回 200 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 见上 |
| 500 | `INTERNAL` | 未预期错误（以 `error` 级别记录日志） |

### 健康检查

- `GET /healthz` → 200 `{"status":"ok"}`（数据库 `SELECT 1` 成功）；数据库不可达 → 503 `{"status":"unavailable"}`。不需登录。

### 账号

| 方法与路径 | 请求体 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/auth/register` | `{username: string, password: string}`；用户名去首尾空白后 1～32 字符，密码 1～128 字符 | 201 `{user: Me}`（不登录、不设 Cookie；前端提示“注册成功，请登录”） | 400 `VALIDATION_FAILED`；409 `USERNAME_TAKEN` |
| `POST /api/auth/login` | `{username, password}` | 200 `{user: Me}` + `Set-Cookie: sid=…` | 400 `VALIDATION_FAILED`；401 `INVALID_CREDENTIALS` |
| `POST /api/auth/logout` | `{}` | 204（删除会话；当前界面不提供按钮，见规格 A-02，供测试清理会话） | — |
| `GET /api/me` | — | 200 `Me` | 401 `UNAUTHENTICATED` |

`Me` = `{id: number, username: string, xiangqiRating: number, chips: number, currentRoom: {id: string, game: "xiangqi"|"poker", mode: "pvp"|"ai"|"table", status: string} | null, lastNotice: {kind: "xiangqi_void_opponent_left", roomId: string} | null}`。`lastNotice` 只返回一次（读取后清除，FR-041A、FR-042）。

### 大厅与房间

| 方法与路径 | 请求体 | 成功响应 | 错误 |
|---|---|---|---|
| `GET /api/rooms?game=xiangqi|poker` | — | 200 `{rooms: RoomSummary[]}`；只列未关闭的象棋 `pvp` 房间或扑克房间，按创建时间倒序 | 400 `VALIDATION_FAILED` |
| `POST /api/rooms` | `{game: "xiangqi", mode: "pvp"|"ai"}` 或 `{game: "poker"}` | 201 `{room: RoomView}` | 409 `ALREADY_IN_ROOM` |
| `POST /api/rooms/{id}/join` | `{}` | 200 `{room: RoomView}`（象棋：第二人加入即开局；扑克：入座最小空座号） | 404 `ROOM_NOT_FOUND`；409 `ROOM_FULL`、`ALREADY_IN_ROOM` |
| `GET /api/rooms/{id}` | — | 200 `{room: RoomView}`（按调用者视角投影） | 403 `NOT_A_MEMBER`；404 `ROOM_NOT_FOUND` |
| `POST /api/rooms/{id}/leave` | `{}` | 200 `{room: RoomView | null}`（离开后仍需展示结果时返回结果视图，否则 null） | 403 `NOT_A_MEMBER`；404 |

`RoomSummary` = `{id, game, mode, ownerUsername, playerCount: number（象棋为真人数；扑克为入座人数含电脑）, capacity: 2|9, status: "waiting"|"playing"}`（大厅显示“等待中/对局中”，FR-014：象棋 `waiting`→`waiting`、`playing`→`playing`；扑克 `in_hand`→`playing`，`waiting`/`between_hands`→`waiting`）。

`RoomView` 公共字段 = `{id, game, mode, status, version: number, ownerUsername, me: {userId, seat}, xiangqi?: XiangqiView, poker?: PokerView}`。

### 象棋（揭棋）

| 方法与路径 | 请求体 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/rooms/{id}/xiangqi/move` | `{from: "b0", to: "c2"}` | 200 `{room: RoomView}` | 403、404；409 `GAME_NOT_ACTIVE`、`NOT_YOUR_TURN`；422 `ILLEGAL_MOVE`；400 坐标格式错误 |
| `POST /api/rooms/{id}/xiangqi/resign` | `{}` | 200 `{room: RoomView}` | 403、404；409 `GAME_NOT_ACTIVE` |

`XiangqiView` =

```
{
  mySide: "red" | "black",
  players: [{side, username: string | null, isAi: boolean, connected: boolean}],
  turn: "red" | "black",
  plyCount: number,                 // 双方合计已走步数（FR-036 的 300 步）
  inCheck: "red" | "black" | null,
  board: [{pos: "e0", side: "red"|"black", hidden: boolean,
           type: PieceType | null,            // 暗子恒为 null（FR-022）
           positionType: PieceType | null}],  // 暗子的位置身份；明子为 null
  captured: [{side, type: PieceType, wasHidden: boolean}],  // 被吃暗子也给出真实身份（FR-033）
  lastMove: {from, to, side, revealed: PieceType | null, captured: PieceType | null} | null,
  aiThinking: boolean,
  result: null | {
    outcome: "red_win" | "black_win" | "draw" | "void",
    reason: "checkmate" | "stalemate" | "resign" | "left" | "repetition" | "move_limit" | "opponent_left",
    ratingChanges: {red: number | null, black: number | null}   // 电脑一方为 null；作废/和棋为 0
  }
}
```

### 德州扑克

| 方法与路径 | 请求体 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/rooms/{id}/poker/start` | `{}` | 200 `{room}` | 403、404；409 `HAND_IN_PROGRESS`、`NOT_ENOUGH_PLAYERS` |
| `POST /api/rooms/{id}/poker/action` | `{action: "fold"|"check"|"call"|"raise"|"allin", amount?: integer}`（`amount` 仅 `raise` 必填，含义为“本轮下注到”的总额） | 200 `{room}` | 409 `NO_HAND_IN_PROGRESS`、`NOT_YOUR_TURN`；422 `ILLEGAL_ACTION`、`INVALID_AMOUNT` |
| `POST /api/rooms/{id}/poker/bots` | `{}` | 201 `{room}`（电脑坐入最小空座，名称“电脑 N”） | 403 `NOT_OWNER`；409 `HAND_IN_PROGRESS`、`ROOM_FULL` |
| `DELETE /api/rooms/{id}/poker/bots/{seat}` | — | 200 `{room}` | 403 `NOT_OWNER`；409 `HAND_IN_PROGRESS`；404 `NOT_FOUND`（该座位不是电脑） |

`PokerView` =

```
{
  handNo: number,
  phase: "idle" | "preflop" | "flop" | "turn" | "river" | "showdown" | "settled",
  dealerSeat: number | null, smallBlindSeat: number | null, bigBlindSeat: number | null,
  toActSeat: number | null,
  community: string[],                    // 0/3/4/5 张
  currentBet: number,                     // 本轮最高下注
  pots: [{amount: number, eligibleSeats: number[]}],
  handCap: 1000, smallBlind: 10, bigBlind: 20,
  seats: [{seat: 0..8, username: string, isBot: boolean, isOwner: boolean, connected: boolean,
           chips: number,                 // 真人为账号余额（本手结算前不扣），电脑为房内筹码；可为负
           committedThisHand: number, betThisStreet: number,
           status: "waiting" | "active" | "folded" | "allin" | "left",
           holeCards: string[] | null}],  // 本人两张；摊牌后参与摊牌者公开；其他情况 null
  myOptions: null | {canFold, canCheck, canCall, callAmount, canRaise, minRaiseTo, maxRaiseTo, canAllIn},  // maxRaiseTo = capTo；raise 的 amount 超过它时按全下处理
  botThinking: boolean,
  lastResult: null | {handNo, pots: [{amount, winnerSeats: number[], handName: string | null}],
                      deltas: [{seat, username, delta: number}], showdown: [{seat, holeCards: string[], handName}]}
}
```

空座位不出现在 `seats` 中。`handName` 取值：`royal_flush` `straight_flush` `four_of_a_kind` `full_house` `flush` `straight` `three_of_a_kind` `two_pair` `one_pair` `high_card`；只剩一人时为 null。

### 实时推送（Socket.IO，路径 `/socket.io/`）

- 握手时按 Cookie `sid` 认证，未登录拒绝连接（`connect_error`，`message: "UNAUTHENTICATED"`）。
- 服务端 → 浏览器事件：
  - `room:state`：`RoomView`（已按接收者投影；客户端丢弃 `version` 小于当前的推送）。
  - `lobby:changed`：`{game: "xiangqi"|"poker"}`，大厅收到后重新拉取 `GET /api/rooms`。
  - `me:changed`：`Me`（积分或筹码结算后推送给相关用户，FR-011）。
- 浏览器不向服务端发送业务事件。

### 测试造数入口（仅测试环境，TD-012）

开启条件：服务进程环境变量 `AIDH_SECRET_TEST_HOOKS_TOKEN` 非空；每个请求带头 `X-Test-Hooks-Token: <该值>`。未开启或头不匹配时一律 404 `NOT_FOUND`。这些入口不需要登录 Cookie，也不在任何界面出现。

| 方法与路径 | 请求体 | 作用 | 成功 |
|---|---|---|---|
| `PUT /api/test/users/{username}/balances` | `{xiangqiRating?: integer ≥ 0, chips?: integer}` | 设定积分/筹码（造“积分不足 10”“余额为负”） | 200 `Me`（不含 currentRoom） |
| `PUT /api/test/rooms/{id}/xiangqi/position` | `{turn: "red"|"black", plyCount?: integer, pieces: [{pos, side, type: PieceType, hidden: boolean}]}` | 替换进行中对局的局面（暗子须位于本方开局点位，其位置身份由点位决定；每方恰有一个将/帅且为明子）；清空重复局面计数；不允许时 422 `VALIDATION_FAILED` | 200 `{room}`（按红方视角投影） |
| `PUT /api/test/rooms/{id}/poker/next-deck` | `{cards: string[]}`（不重复的牌，前缀即可） | 下一手按此顺序发牌：从庄位后第一个参与者起按座号递增每人第一张，再每人第二张，然后翻牌 3、转牌 1、河牌 1（不烧牌）；不足部分随机 | 204 |
| `PUT /api/test/rng-seed` | `{seed: integer}` 或 `{seed: null}` | 设定全局种子：此后**每个新创建的房间**各自以该种子起一个独立的伪随机源（象棋开局洗牌、象棋电脑、扑克洗牌与扑克电脑都只用本房间的随机源）；其他房间的进行不消耗它，因此同样操作序列的两个房间得到相同的随机结果，与环境中同时进行的其他对局无关。已存在的房间不受影响。传 `{seed: null}` 恢复为每房间随机种子 | 204 |
| `DELETE /api/test/users?prefix=e2e_xxx` | — | 删除用户名以该前缀开头（前缀至少 6 字符）的用户及其会话、房间成员；其所在房间无真人后关闭 | 200 `{deleted: number}` |

理由（为可测性增加的能力）：将死、困毙、300 步判和、积分扣到 0、牌力相同平分、全下后的分池等验收状态无法靠自然对局稳定出现（暗子与牌序随机）；这些入口只在配置了测试机密的环境存在，正式运行不配置该机密即不存在。

### 不需要外部接口契约的依赖

本方案唯一的外部依赖是 PostgreSQL（标准协议），没有第三方 HTTP 服务；`realInstance` 的 dev、test 都为 true，不需要模拟服务。

## 可测性约定

### 接口契约的位置

本文件“Interface 与契约”一节（字段级）；代码形式在 `shared/`。独立测试与端到端用例可以直接调用 `/api/**` 造数与判定（例如用接口注册、登录、建房，再在浏览器中检查画面）。

### 关键控件的无障碍角色与可见名称

前端必须提供以下角色与名称（用 `getByRole(角色, {name})` 定位；名称为可见文字或 `aria-label`）。不按样式、类名或页面结构定位。

| 页面 | 控件 | 角色 | 名称 |
|---|---|---|---|
| 登录/注册 | 用户名、密码输入框 | `textbox`；密码框为 `<input type=password>`（用 `getByLabel("密码")`） | “用户名”、“密码” |
| 登录/注册 | 提交按钮 | `button` | “登录”、“注册” |
| 登录/注册 | 错误与成功提示 | `alert` | 文本含错误说明（如“用户名已被占用”“用户名或密码错误”“请输入用户名”）或“注册成功，请登录” |
| 大厅 | 页面标题 | `heading` | “游戏大厅” |
| 大厅 | 当前用户信息 | `region` | “我的资料”；内含文本“用户名：{name}”“象棋积分：{n}”“筹码余额：{n}”（负数带“-”） |
| 大厅 | 游戏入口 | `button` | “中国象棋（盲棋）”、“德州扑克” |
| 大厅 | 象棋操作 | `button` | “创建象棋房间”、“与电脑对战” |
| 大厅 | 扑克操作 | `button` | “创建德州扑克房间” |
| 大厅 | 房间列表 | `table` | “房间列表”；每行含创建者、“{人数}/{上限}”、“等待中/对局中”，行内 `button` “加入” |
| 大厅 | 回到当前房间入口（有当前房间时） | `link` | “回到当前房间” |
| 全局 | 提示（房间已满、已在房间中、房间已不存在等） | `alert` | 文本含提示内容 |
| 象棋 | 棋盘 | `grid` | “棋盘” |
| 象棋 | 每个点位 | `gridcell` | “{坐标} {内容}”，内容为“空”/“红方暗子”/“黑方暗子”/“红帅”“红仕”“红相”“红马”“红车”“红炮”“红兵”/“黑将”“黑士”“黑象”“黑马”“黑车”“黑炮”“黑卒”，例如 “b0 红方暗子”；点击起点再点击终点完成走子；选中的点位 `aria-selected=true` |
| 象棋 | 对局状态 | `status` | “对局状态”；文本含“你执红方/你执黑方”“轮到红方/轮到黑方”“对手已断线”“将军”（不显示“电脑思考中”，G2 I6） |
| 象棋 | 被吃棋子区 | `region` | “被吃棋子”；每枚为 `listitem`，名称同上（如“黑车”） |
| 象棋 | 认输、离开、返回大厅 | `button` | “认输”、“离开房间”、“返回大厅” |
| 象棋 | 结果 | `dialog` | “对局结果”；文本含“红方胜/黑方胜/和棋/对局作废”、原因（“将死”“困毙”“认输”“离开房间”“同一局面出现三次”“走满 300 步”“对方离开”）与“积分 +10 / -10 / -n / 不变” |
| 扑克 | 座位 | `group` | “座位 {n} {用户名}”（电脑为“座位 {n} 电脑 {k}（电脑）”）；内含筹码、本手投入、状态文本（“已弃牌”“全下”“已断线”“等待下一手”“庄”“小盲”“大盲”） |
| 扑克 | 公共牌、我的底牌 | `list` | “公共牌”、“我的底牌”；每张 `listitem`，名称如“黑桃A”“红桃10”；背面牌名称“背面” |
| 扑克 | 底池 | `status` | “底池”；文本含各池金额 |
| 扑克 | 行动按钮 | `button` | “弃牌”、“过牌”、“跟注 {n}”、“加注”、“全下”、“开始下一手”（首手也用此名）、“添加电脑”、“移除电脑”（在电脑座位内）、“离开房间” |
| 扑克 | 加注额输入 | `spinbutton` | “加注到” |
| 扑克 | 牌局状态 | `status` | “牌局状态”；文本含阶段（“等待开始/翻牌前/翻牌/转牌/河牌/摊牌/本手结束”）与“轮到 {用户名}”（不显示“电脑思考中”，G2 I6） |
| 扑克 | 本手结果 | `region` | “本手结果”；文本含每个池的金额与赢家、牌型、每人输赢 |

### 有意改变行为的阶段（公开观察点）

| 阶段 | 期间产品行为 | 从哪里读 | 取值 |
|---|---|---|---|
| 象棋等待对手 | 不能走子 | `RoomView.status`；界面“对局状态” | `waiting` / 文本“等待对手加入” |
| 象棋不轮到自己 | 走子被拒绝 | `XiangqiView.turn` 与 `mySide`；界面“对局状态” | `red`/`black`；“轮到红方/轮到黑方” |
| 象棋电脑思考中 | 玩家不能走子，电脑即将走子 | `XiangqiView.aiThinking`（仅接口字段，界面不显示，G2 I6）；界面上可观察到的是“对局状态”中的“轮到红方/轮到黑方” | `true`/`false` |
| 象棋对局结束 | 不接受走子与认输 | `RoomView.status`、`XiangqiView.result` | `finished`；`result` 非空 |
| 对手断线 | 对局保留、等待 | `XiangqiView.players[].connected`；扑克 `seats[].connected`；界面“对手已断线”/“已断线” | `true`/`false` |
| 扑克等待开始/两手之间 | 不接受下注，可开始、可增删电脑 | `RoomView.status`、`PokerView.phase` | `waiting`/`between_hands`；`idle`/`settled` |
| 扑克轮到谁 | 只有该座位可行动 | `PokerView.toActSeat`、`myOptions`（不轮到为 null） | 座号 / null |
| 扑克电脑思考中 | 等待电脑行动 | `PokerView.botThinking`（仅接口字段，界面不显示，G2 I6）；界面上可观察到的是“牌局状态”中的“轮到 {电脑名}” | `true`/`false` |
| 扑克中途加入 | 本手不参与 | `seats[].status` | `waiting` |

判定“已同步”时直接读这些字段或状态区文本，不用固定等待时间推断。

### 造数与清理

- 默认通过公开接口造数：注册（`POST /api/auth/register`）、登录、建房、加入、走子、下注。
- 需要特定状态时使用测试造数入口（见契约一节），带 `X-Test-Hooks-Token: $AIDH_SECRET_TEST_HOOKS_TOKEN`：
  - 揭棋特定局面（将死前一步、象/士翻开后过河、暗子位置身份走法、300 步边界 `plyCount: 299`）：先正常开局，再 `PUT /api/test/rooms/{id}/xiangqi/position`。
  - 暗子真实身份可控：用 `position` 把某点位设为 `hidden: true` 且 `type` 为想要的真实身份（例如在 `c0`（相位）放一枚真实身份为相的暗子），走一步后即翻开为该身份。
  - 积分扣到 0：`PUT /api/test/users/{u}/balances {xiangqiRating: 5}`；负余额：`{chips: -500}`。
  - 平分底池、特定牌型、全下分池：`PUT /api/test/rooms/{id}/poker/next-deck` 后再开始下一手。
  - 人机对局可重复：先 `PUT /api/test/rng-seed`，再创建房间；种子按房间生效（见契约），两次对照对局不必串行，也不受环境中其他对局影响。
- 清理：每个用例的用户名使用前缀 `e2e_{运行编号}_{用例序号}_`（运行编号取 `AIDH_RUN_ID` 环境变量，没有则用时间戳 + 随机数）；用例结束时离开所在房间，并调用 `DELETE /api/test/users?prefix=…` 删除本用例创建的用户。造数入口未开启（本机未配置机密）时，清理改为离开房间并 `POST /api/auth/logout`，数据留在本机开发库。
- 不允许测试直接改库：本方案不开放任何表给测试直接写入。

### 时间与随机性

- 没有依赖时钟的业务规则（断线不限时，R2、R4）；电脑行动延迟 600/700 毫秒是固定值，测试按观察点 `aiThinking`/`botThinking` 变为 `false` 判断完成，不调时钟。
- 随机性：象棋开局洗牌、扑克洗牌、电脑选择都来自可设种子的伪随机源；每个房间创建时各自起一个随机源，正式运行的种子由 `crypto.randomInt` 产生；房间之间不共用随机流。测试用 `rng-seed`、`position`、`next-deck` 控制。AC-5 的“10 局不完全相同”不设种子，直接开 10 局比较。

### 开发者命令（写入 `.ai-delivery/features/001-v1/runtime/deployment.json`）

仓库中原来没有测试说明，下列用时均为**估计**。

| 类别 | 命令 | 内容 | 全量用时（估计） |
|---|---|---|---|
| `developerSetupCommands` | `npm ci` | 安装依赖 | 约 1～2 分钟 |
| `staticAnalysis` | `npm run lint` | ESLint + `tsc --noEmit`（服务端、前端、测试） | 约 1 分钟 |
| `build` | `npm run build` | Vite 打包前端 + `tsc` 编译服务端到 `dist/` | 约 1 分钟 |
| `developerTests` | `npm test` | Vitest 单元测试（`tests/unit/`：揭棋规则、扑克规则与分池、牌型、投影、电脑只读公开视图），不连数据库 | 约 1 分钟（约 200 个用例，毫秒级） |
| `integrationTests` | `npm run test:integration` | Vitest 集成测试（`tests/integration/`）：在进程内以随机端口启动服务，连依赖 `dev` 实例的真实 PostgreSQL，经 HTTP 与 Socket.IO 客户端验证接口契约、事务结算、断线与恢复 | 约 3 分钟（约 60 个用例，每个约 1～3 秒） |
| `functionalTests` | `npm ci --no-audit --no-fund && npm run test:e2e` | 先安装依赖（平台对着测试环境执行时的工作区不保证已安装），再运行 Playwright 端到端（`e2e/`），见下 | 约 10 分钟（约 20 个用例） |

**集成测试的隔离**：每个 Vitest 工作进程启动时在 `dev` 实例中创建独立 schema `it_{运行编号}_{工作进程号}`，以 `search_path` 指向该 schema 执行迁移，测试结束后 `DROP SCHEMA … CASCADE`；服务进程监听 `localhost` 的随机端口（端口 0）。几个进程可同时运行，与其他人共用 `dev` 实例时也互不干扰。服务端的连接池因此支持可选的 schema 设置（环境变量 `DB_SCHEMA`，缺省 `public`；只影响 `search_path`）。

**端到端用例**：

- 三条约定：①访问地址取 `AIDH_SERVICE_DEONGAME_URL`；未设置时为 `http://localhost:8080`，`playwright.config.ts` 用 `webServer` 先 `npm run build && npm start` 再运行（本机需 `AIDH_DEP_POSTGRES_*`）。②数据自造自清（见“造数与清理”）。③用例互不依赖、可重复执行：每个用例自己注册用户、自己建房，不共享状态；`fullyParallel: true`，用户名前缀保证并行不冲突。
- 单独运行一个用例：`npx playwright test e2e/<文件>.spec.ts -g "<用例标题>"`。
- 单个用例约 15～40 秒（多浏览器上下文的联机用例较慢），约 20 个用例（估计）。
- 造数入口依赖 `AIDH_SECRET_TEST_HOOKS_TOKEN`：未注入时，依赖造数入口的用例以 `test.skip` 跳过并在输出中写明原因（不判通过）；不依赖造数入口的用例照常运行。

## 安全、隐私、身份与 Secret

- **口令**：只存 scrypt 散列（TD-009）；登录失败不区分“用户不存在”与“密码错误”（同一错误码与提示）。口令从不写入日志、响应或推送（`redact`，TD-013）。
- **会话**：随机令牌只在 Cookie 中，数据库只存 SHA-256；`HttpOnly`、`SameSite=Lax`、HTTPS 下 `Secure`（TD-008）。前端未登录（`GET /api/me` 401）时跳转 `/login`（FR-005）。
- **信息隐藏**：暗子身份、牌堆与他人底牌只在服务端完整状态中；接口与推送只输出视角投影（TD-011）。快照列 `rooms.state` 不经任何接口原样输出。
- **授权**：房间读取与操作要求调用者是该房间成员；扑克电脑增删要求房主；积分与筹码没有任何可写接口（只在结算事务中变化）。
- **输入校验**：所有请求体用 JSON Schema（`additionalProperties: false`），坐标、牌面、金额用正则或整数范围校验；违反返回 400。
- **数据库凭据**：只从 `AIDH_DEP_POSTGRES_*` 读取，不写入代码、配置文件或日志；`AIDH_DEP_POSTGRES_AUTH_MODE` 只支持 `credential`（PostgreSQL 容器只有口令认证）。
- **应用机密**：只有 `TEST_HOOKS_TOKEN`（仅 dev、test 环境，TD-012）；不出现在日志中。
- **日志中的客户内容**：不记录请求体；日志中只用用户 id 标识用户，不写用户名。

## 配置、可观测性与运维

| 环境变量 | 来源 | 用途 |
|---|---|---|
| `PORT` | 缺省 8080 | 监听端口（部署声明 `port: 8080`） |
| `AIDH_DEP_POSTGRES_ADDRESS`、`_DATABASE`、`_USERNAME`、`_PASSWORD`、`_AUTH_MODE` | 平台注入 | 数据库连接 |
| `DB_SCHEMA` | 只在集成测试中设置 | 见“可测性约定” |
| `AIDH_SECRET_TEST_HOOKS_TOKEN` | 平台注入（dev、test） | 开启测试造数入口（TD-012） |
| `LOG_LEVEL` | 缺省 `info` | 日志级别 |

- 日志：pino JSON 行写 stdout，字段 `level`（字符串标签 `info`/`warn`/`error`/`fatal`）、`time`、`msg`、`reqId`、`roomId`（有时）。房间命令被拒（规则错误、4xx）为 `info`，不是错误。
- 错误日志识别规则（`docs/deployment.json` 的 `operations.errorLogRules`）：
  - `app-error`：`kind: "structured"`，`field: "level"`，`values: ["error"]`，`messageField: "msg"`，`severity: high`。
  - `app-fatal`：`kind: "structured"`，`field: "level"`，`values: ["fatal"]`，`messageField: "msg"`，`severity: high`。
  - `node-uncaught`：`kind: "pattern"`，`pattern` 匹配 Node 未被 pino 捕获而直接打印到 stderr 的崩溃行 `^(?<message>(?:TypeError|ReferenceError|RangeError|SyntaxError|Error): .+)$`（pino 的 JSON 行以 `{` 开头，不会被误配），`severity: high`。
- 健康：`/healthz`（含数据库连通）。

## SLO、限制、扩缩容、重试与恢复

- 同步时延：命令提交后立即推送；长轮询模式下推送延迟通常小于 1 秒，满足 NFR-001 的 5 秒。
- 单实例：部署只有一个副本；内存房间运行时与 Socket.IO 都依赖这一点（TD-004、TD-007）。不做横向扩展（无容量要求，规格“性能”一节）。若将来需要多副本，需改为共享状态与粘性会话，属于新的方案。
- 数据库连接池上限 10；连接失败时健康检查返回 503，命令返回 500 并记 `error` 日志；不在服务端自动重试命令（客户端可重新提交，过期命令按规则被拒）。
- 恢复：服务启动时执行迁移，再从 `rooms`（`closed_at IS NULL`）加载全部房间；如轮到电脑，重新设定电脑定时器。
- 前端：Socket.IO 自动重连；重连成功后调用 `GET /api/rooms/{id}` 补齐状态。

## 部署拓扑、迁移、Rollout 与 Rollback

- 服务：`deongame`（`build.context: "."`，`build.file: "Dockerfile"`，`port: 8080`，`healthPath: "/healthz"`，`exposed: true`）。镜像两阶段：构建阶段 `npm ci && npm run build`，运行阶段只含 `dist/`、生产依赖与迁移 SQL，`USER 10001`，`CMD ["node", "dist/server/main.js"]`。
- 依赖：`postgres`（容器，见 `docs/dependencies.json`）。
- 本次写出的声明（属于本方案，编码不改）：部署声明 `docs/deployment.json`（服务与 `operations.errorLogRules`）；依赖声明 `docs/dependencies.json`（`postgres` 依赖与应用机密 `TEST_HOOKS_TOKEN`）；探测脚本 `deploy/probes/postgres.sh`（按 PostgreSQL 协议登录并执行 `SELECT 1`，只用 `bash` 与 `python3` 标准库）；开发者命令 `.ai-delivery/features/001-v1/runtime/deployment.json`。
- 迁移：启动时在事务中按编号执行，只做增量；本次是初始迁移（创建上述 6 张表与 `schema_migrations`）。
- 回滚：本次为首个版本，没有旧版本可回；后续版本的迁移只做向后兼容的增量变更。

## 验证环境责任矩阵（Verification Environment）

| 验证类型 | 责任阶段 | 环境来源 | 依赖/凭据 | Coding 证据 | 下游结果 |
|---|---|---|---|---|---|
| 静态检查、构建、单元测试 | 编码自测；部署前验证 | Agent Pod | 无 | 命令输出 | 部署前验证结果 |
| 集成测试（真实 PostgreSQL） | 编码自测；部署前验证 | Agent Pod + `postgres` 的 `dev` 实例 | `AIDH_DEP_POSTGRES_*`（dev） | 命令输出 | 部署前验证结果 |
| 端到端（本机） | 编码自测 | Agent Pod `localhost` + `dev` 实例 | `AIDH_DEP_POSTGRES_*`、`AIDH_SECRET_TEST_HOOKS_TOKEN`（dev） | Playwright 输出与截图 | — |
| 端到端（测试环境） | 准备测试环境（平台执行 `functionalTests`） | 测试环境 `AIDH_SERVICE_DEONGAME_URL` + `test` 实例 | `AIDH_SECRET_TEST_HOOKS_TOKEN`（test） | — | 平台证据 |
| 独立验收（G3） | 独立测试 | 测试环境 | 同上 | — | `reports/test-report.md` 与 `evidence/` |

## 快速验证指南（Quickstart）

本方案没有做限时实验，因此没有实验复现步骤。编码完成后的本机验证：

1. `npm ci && npm run lint && npm run build && npm test`：全部通过。
2. `npm run test:integration`（需 `AIDH_DEP_POSTGRES_*`）：全部通过，结束后 `dev` 实例中没有残留的 `it_` schema。
3. `npm start` 后 `curl -s localhost:8080/healthz` → `{"status":"ok"}`。
4. `curl -s -X POST localhost:8080/api/auth/register -H 'content-type: application/json' -d '{"username":"qs_demo","password":"x1"}'` → 201；重复一次 → 409 `USERNAME_TAKEN`。
5. `npm run test:e2e`：全部通过（或依赖造数入口的用例因未配置机密而显示 skipped 及原因）。

## 支持 Runbook

| 现象 | 检查 | 处理 |
|---|---|---|
| `/healthz` 返回 503 | 日志中 `error` 级别的数据库连接错误 | 检查 `postgres` 依赖实例与 `AIDH_DEP_POSTGRES_*` 注入 |
| 页面不实时更新 | 浏览器开发者工具中 `/socket.io/` 请求是否持续 200 | 长轮询可用即可；若被网关拒绝，记录 H-1 以外的新问题交技术负责人 |
| 对局在服务重启后丢失 | `rooms.state` 是否随命令更新（`version` 递增） | 属缺陷：快照写透失效 |
| 积分或筹码异常 | `xiangqi_games`、`poker_hands.settlement` 与 `users` 对照 | 结算记录即审计依据 |

## 开放决策

### 待验证假设

- **H-1（U-2）平台是否把应用机密 `AIDH_SECRET_TEST_HOOKS_TOKEN` 注入测试环境的服务容器。**
  - 已做的尝试：查阅 `runtime/catalog-facts.md`、`runtime/candidate.md`、`runtime/dependency-declaration.md`、`runtime/independent-test.md`。文档写明项目机密注入编码与缺陷修复会话（dev）、`functionalTests` 与 G3 会话（test）；服务容器部分只写了 `AIDH_SERVICE_*_URL` 与 `AIDH_DEP_*`，没有提到 `AIDH_SECRET_*`。
  - 还缺什么：测试环境部署后服务容器中是否有该变量。本会话不能部署，无法验证。
  - 验证步骤：首次测试环境部署后，`functionalTests` 中依赖造数入口的第一个用例先调用 `PUT /api/test/rng-seed`：返回 204 即假设成立；返回 404 即服务容器没有该变量。
  - 后备做法（验证失败时）：服务端代码不变（入口保持关闭，正式运行同样安全）；依赖造数入口的端到端用例自动跳过（见“可测性约定”）。这些验收状态（将死、困毙、300 步判和、积分扣到 0、平分底池、全下分池）改由单元测试与集成测试（编码与部署前验证中造数入口可用，因为编码会话有 dev 值）证明，G3 中按测试缺口（`test-gap`）交 G4 的人确认；能靠自然对局验证的验收（暗子按位置身份走、翻开、负余额等）照常在测试环境验证。G2 已决定（I8）：假设不成立时按上述后备做法执行，并在准备测试环境时首次部署后立即验证本假设。

### 本阶段自行决定、需评审知悉的技术细节

- **D-1 用户名 1～32 字符、密码 1～128 字符**：宪章“验证输入”要求有上限；规格没有给出长度，上限足够宽松，不改变已确认的注册行为。超出时返回 400 `VALIDATION_FAILED` 并提示长度范围。
- **D-2 注册成功不自动登录**：规格 FR-001 写“注册成功，之后可以用这组用户名和密码登录”，按字面实现；界面提示“注册成功，请登录”。
- **D-3 电脑行动延迟 600/700 毫秒**：让玩家看清对方动作；不影响任何验收的时限。

### 建议，未纳入，待 G2 决定

- 登录接口的失败次数限制（防口令猜测）：G2 已决定不纳入（I5），本方案不实现。
- 本轮没有新增的“建议，未纳入”事项。

## 本轮修订（G2 第 1 轮退回）

| 修订 | 依据 | 位置 |
|---|---|---|
| `raise` 的 `amount` 超过每手 1000 上限时接受并按全下处理（本手投入补到 1000），不返回 `INVALID_AMOUNT`；错误码说明改为只覆盖缺少/非正整数/低于最小加注且未达上限 | 意图 Q2 人工答案“超过即视为全下”、规格 A-25、G2 意见 | “下注规则要点”、错误码总表、`PokerView.myOptions` |
| 界面“对局状态”“牌局状态”不显示“电脑思考中”；`aiThinking`/`botThinking` 只作测试观察点 | `g2Decisions` I6 | 无障碍名称表、公开观察点表、命令处理 |
| 随机种子按房间生效：每个新房间各自起随机源，不共用随机流 | G2 参考意见 | TD-010、测试造数入口、造数与清理、时间与随机性 |
| H-1 后备做法与登录失败次数限制按 G2 决定记录 | `g2Decisions` I8、I5 | 开放决策 |

