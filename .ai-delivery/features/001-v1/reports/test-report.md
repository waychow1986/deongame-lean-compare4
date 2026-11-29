# DeonGame V1 独立测试报告（G3 第 1 轮）

- 测试环境：`AIDH_SERVICE_DEONGAME_URL`（https://cand-e73d50a19656.eastus2.cloudapp.azure.com），候选 `be27aa6238a522a60add25e48aad18e667dd445f`
- 依据：锁定测试计划 `tasks-qa.md`（sha256:3ce4d540…）、`spec.md` 观感检查点 LF-001～LF-009、`design.md` 接口契约与可测性约定、`reports/implementation.md`。
- 轮次：第 1 轮（recheck 为空，全部条目均验）。
- 工具：Playwright（Chromium 无界面）临时脚本放在仓库外 `/tmp/qa`，不保留；接口调用经公开 HTTPS 接口。测试用户名前缀 `g3r1_`。
- 造数入口检查（0.2）：会话中有 `AIDH_SECRET_TEST_HOOKS_TOKEN`；带该头调用 `PUT /api/test/rng-seed {"seed":null}` 返回 204 → 造数入口在测试环境开启，依赖造数的场景照常验证（不适用 G2 I8 的后备做法）。证据：`evidence/00-hooks-check.txt`。

## 进度

- 当前轮次：第 3 轮（recheck：LF-009）
- 已验（第 3 轮）：LF-009（TC-LF-09）
- 剩余（第 3 轮）：无
- 下一步：提交结果信封（done）

## 判定条目清单

场景：TC-01-01～04、TC-02-01～02、TC-03-01～02、TC-04-01～05、TC-05-01～02、TC-06-01～03、TC-07-01～03、TC-08-01～02、TC-09-01～06、TC-10-01～06、TC-11-01～05、TC-12-01～06、TC-13-01～06、TC-14-01～10、TC-15-01～03、TC-16-01～05、TC-LF-01、TC-LF-09。
结果信封按验收标准 AC-1～AC-16 与观感检查点 LF-001～LF-009 各一项汇总（某标准下任一场景不达标即该标准不达标）。

## 逐条结论

### AC-1（高风险，全部亲手验证）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-01-01 | 注册→登录→大厅，初始值，重新登录 | 达标 | 界面注册 U 后 `alert` 显示“注册成功，请登录”（`evidence/TC-01-01-a-register-ok.png`）；登录进入 `/lobby`，“我的资料”显示用户名、象棋积分 1000、筹码余额 1000，与 `/api/me`（xiangqiRating 1000、chips 1000）一致（`evidence/TC-01-01-b-lobby-desktop.png`、`evidence/TC-01-ui-results.json` 的 `profile`/`me`）；新上下文（390 宽）用 U/P 再登录，数值相同（`evidence/TC-01-01-c-relogin-mobile390-lobby.png`，`profile2`）。 |
| TC-01-02 | 用户名已占用（原样、首尾空格、大小写） | 达标 | 原样与带首尾空格注册均提示“用户名已被占用”（`evidence/TC-01-02-same.png`、`evidence/TC-01-02-spaces.png`）；之后 U/P1 登录 200、U/P2 登录 401（`loginP1`/`loginP2`）；全大写用户名注册 201，登录后为另一账号 id 16、积分/筹码 1000（`regUpper`/`meUpper`）。 |
| TC-01-03 | 必填项为空（4 类 × 注册/登录） | 达标 | 8 次提交均停留在 `/login`，提示“请输入用户名”或“请输入密码”（两者都空时提示用户名）；仅空格用户名按空处理（接口返回 400 `VALIDATION_FAILED` field=username）；空口令的用户名登录 400，未生成账号（`evidence/TC-01-03-both-empty-reg.png`、`evidence/TC-01-03-u-spaces-login.png`、`TC-01-ui-results.json` 的 `empty_*`、`apiSpacesReg`、`loginZZ`）。 |
| TC-01-04 | 口令不以明文出现（页面与接口部分） | 达标（页面与接口部分） | 口令框 `type=password`，截图中为圆点掩码（`evidence/TC-01-02-same.png`）；注册、失败登录、成功登录、`/api/me` 与 Socket 推送全部抓取，未出现口令特征串（`pwInNet:false`、`pageHasPw:false`；原始抓包 `evidence/TC-01-04-network-capture.json`）。日志部分见 AC-1 汇总的测试缺口说明。 |

AC-1 汇总：达标。说明：FR-008/NFR-003 的“日志中不含口令”属测试计划第 4 节写明公开入口验证不了的部分，本轮未验证，作为测试缺口在 AC-1 的 note 中列出交 G4 确认（不影响 AC-1 的达标结论所依据的场景）。

### AC-2（高风险，亲手验证）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-02-01 | 错误凭据登录失败（错口令、口令大小写不同、用户不存在） | 达标 | 三类均提示“用户名或密码错误”，停留在 `/login`（`evidence/TC-02-01-a-wrong-pw.png`；`evidence/TC-01-ui-results.json` 的 `failAlert`、`fail_case`、`fail_nouser`）；随后直接打开 `/lobby` 被引导回 `/login`（`evidence/TC-02-01-b-lobby-redirect.png`，`lobbyAfterFail`）。 |
| TC-02-02 | 未登录打开大厅、象棋房间、牌桌；接口拒绝 | 达标 | 无登录上下文打开 `/lobby`、`/room/{象棋房间}`、`/room/{牌桌}` 都落到 `/login`，页面无棋盘/牌桌（`evidence/TC-02-02-unauth-lobby.png`、`evidence/TC-02-02-unauth-xiangqi.png`、`evidence/TC-02-02-unauth-poker.png`）；`/api/me`、`/api/rooms?game=xiangqi`、两个房间接口均返回 401 `UNAUTHENTICATED`，无房间数据（`evidence/TC-02-02-04-ui-results.json` 的 `unauth`；房间地址的页面检查见 `evidence/TC-02-03-04-ui4-results.json` 的 `unauth`）；对照：登录后可进大厅（TC-01-01）。 |

AC-2 汇总：达标。

### AC-3（中风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-03-01 | 大厅入口、积分、筹码（含 0 与 -500，LF-002、LF-007） | 达标 | 大厅同时可见两个游戏入口、用户名、象棋积分、筹码余额（`evidence/TC-01-01-b-lobby-desktop.png`）；造数设为积分 0、筹码 0 后显示 0/0，筹码 -500 后显示红色“-500”，顶栏“筹码 -500”，与 `/api/me` 一致（`evidence/TC-03-01-b-lobby-zero.png`、`evidence/TC-03-01-b-lobby-neg500.png`、`evidence/TC-03-01-results.json`）；点象棋入口可见“创建象棋房间”“与电脑对战”与房间列表，点德州扑克入口可见“创建德州扑克房间”与牌桌列表（`evidence/TC-03-01-a-poker-entry.png`、`evidence/TC-02-03-04-ui4-results.json` 的 `xqOps`/`pkOps`）。 |

### AC-4（高风险，亲手验证）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-04-01 | 创建、列表、加入、开局 | 达标 | A 界面创建后“对局状态”为“你执红方 · 等待对手加入”，只有“离开房间”（`evidence/TC-04-01-a-A-waiting.png`）；此时 A 走子返回 409 `GAME_NOT_ACTIVE`；B 列表显示 A、1/2、等待中（`evidence/TC-04-01-b-B-list.png`）；B 点“加入”后双方进入棋盘，A“你执红方 · 轮到红方”、B“你执黑方 · 轮到红方”（`evidence/TC-04-01-c-A-red-board.png`、`evidence/TC-04-01-d-B-black-board.png`）；C 刷新后该房间 2/2、对局中（`evidence/TC-04-01-e-C-list-full.png`）。数据：`evidence/TC-02-02-04-ui-results.json`。 |
| TC-04-02 | 第三人加入被拒 | 达标 | C 点“加入”后留在大厅，顶部提示“房间已满”（`evidence/TC-04-02-C-rejected.png`）；接口再试 409 `ROOM_FULL`；C 的 currentRoom 为 null；A/B 房间视图前后一致（`unchanged:true`，`evidence/TC-02-02-04-ui-results.json`）。 |
| TC-04-03 | 两人并发加入 | 达标 | B、C 并发 join：B 200、C 409 `ROOM_FULL`；房间 playerCount 2/2、playing；C 无当前房间（`evidence/TC-02-03-04-ui4-results.json` 的 `concurrent`、`concurrentList`、`loserMe`）。 |
| TC-04-04 | 已在房间时不能再创建/加入（3×5 判定表） | 达标 | 三种当前房间（等待中联机、进行中人机、牌桌）下 5 种尝试全部 409 `ALREADY_IN_ROOM`“你已在其他房间中，请先回到或离开当前房间”，当前房间不变，被尝试加入的房间人数仍为 1（`evidence/TC-02-03-04-ui4-results.json` 的 `matrix`）；界面上点“与电脑对战”显示同一提示（`evidence/TC-04-04-ui-reject.png`）。观察：大厅有“回到当前房间”链接（`uiLink:1`）。 |
| TC-04-05 | 创建者在对手加入前离开 | 达标 | F 离开后，G 在未刷新的旧列表上点该房间“加入”，提示“房间已不存在”、留在大厅（`evidence/TC-04-05-stale-join.png`）；刷新后列表中无该房间；F 积分 1000、无当前房间（`evidence/TC-02-03-04-ui4-results.json` 的 `Galert`、`afterRefreshHasRow:0`、`Fme`）。 |

AC-4 汇总：达标（TC-LF-01 另见观感部分）。

### 象棋规则场景的共同证据说明

规则类检查点（纯数据规则）经公开接口 `POST /api/rooms/{id}/xiangqi/move` 走子，局面经测试计划写明的造数入口 `xiangqi/position` 设定；每条“拒绝”都在拒绝后重新读取房间视图，比较棋盘、轮到哪方、已走步数是否不变（日志中的 `stateUnchanged`）。每个 `evidence/xq-*.json` 逐步记录：着法、预期（accept/reject/filler）、实际返回、翻开身份（`revealed`）、被吃（`captured`）、走后状态与 `PASS`。`filler` 为测试自选的黑方垫着（只为把轮次交回红方，不是检查点）。画面相关检查在界面上亲手操作并截图。

### AC-5（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-05-01 | 开局摆放、暗子不可辨认、视图不泄露、棋盘（LF-003） | 达标 | 红方视角与黑方视角截图：帅 e0、将 e9 为明子，30 枚暗子外观一致、只能分红/黑边框，九宫与“楚河 汉界”可见（`evidence/TC-04-01-c-A-red-board.png`、`evidence/TC-04-01-d-B-black-board.png`）；双方房间视图：仅两枚明子（帅/将），30 枚暗子 `type` 全为 null，位置恰为 30 个开局点位，无其他身份字段（`evidence/xq-TC-05-01-api.json`、`evidence/TC-05-01-roomview-red.json`、`evidence/TC-05-01-roomview-black.json`）。 |
| TC-05-02 | 连续 10 局排布不完全相同 | 达标 | 先 `rng-seed {seed:null}`；10 局按计划着法翻开 6 枚，记录 10 组各不相同，均无帅/将，红翻红、黑翻黑（`evidence/xq-TC-05-02.json` 的 `records`）。 |

AC-5 汇总：达标。

### AC-6（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-06-01 | 各位置身份第一步（自然开局） | 达标 | 车位 a0→b1/a0→a3 拒、a0→a2 接受；马位 b0→d1（蹩腿）/b0→b1 拒、b0→c2 接受；相位 c0→c1/c0→d1 拒、c0→e2 接受；仕位 d0→d1/d0→c1 拒、d0→e1 接受；炮位 b2→c3/b2→b7（无架）拒、b2→b9（隔 b7）吃子接受；另局 b2→e2 接受；兵位 a3→b3/a3→a5/a3→a2 拒、a3→a4 接受；黑方 h9→f8（蹩腿）拒、h9→g7 接受，i6→i7 拒、i6→i5 接受。所有拒绝 422 `ILLEGAL_MOVE` 且状态不变（`evidence/xq-TC-06-01.json`）。 |
| TC-06-02 | 第一步只看位置身份 | 达标 | b0（真身车）b0→b1 拒、b0→c2 接受翻开为车；b2（真身车）b2→b7 拒、b2→b9 接受翻开为车并吃子；a0（真身马）a0→a2 接受翻开为马；c0（真身仕）c0→d1 拒、c0→e2 接受翻开为仕；d0（真身相）d0→e1 接受翻开为相（`evidence/xq-TC-06-02.json`）。注：首次执行时测试自选的黑方垫着被合法的将军拦住，改为自动选取合法垫着后重做，原始记录已被重做结果覆盖。 |
| TC-06-03 | 走后被将军、照面、出九宫、暗子按位置身份计算攻击 | 达标 | 第 1～5 项：e2→d2 拒、e2→e5 接受；e0→d0 拒、e0→e1 接受；e4→c5（照面）拒；d0→e0（照面）拒；d0→c0、e2→e3（出九宫）拒；被将军时 a1→a2 拒、a1→e1（垫将）接受。第 6 项：e6 黑方暗子（真身车）时 a1→a2 接受、e0→e1 接受；e6 换为明子黑车时 a1→a2 拒（`evidence/xq-TC-06-03.json`）。 |

AC-6 汇总：达标。

### AC-7（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-07-01 | 走后翻开双方可见、未动暗子盖着、被吃暗子亮明（LF-003、LF-004） | 达标 | 界面亲手操作：红 a3→a4 后双方 a4 都显示“红兵”，红方暗子剩 14 枚、视图无身份（`evidence/TC-07-01-a-A-after-a3a4.png`、`evidence/TC-07-01-b-B-after-a3a4.png`）；红 b2→b9 吃黑方暗子后 b9 显示“红车”，双方“被吃棋子”区黑方显示“炮”，接口 `captured` 为 `{black,cannon,wasHidden:true}`（`evidence/TC-07-01-c-A-after-capture.png`、`evidence/TC-07-01-d-B-after-capture.png`）；棋盘界面显示执方与轮到哪方；结束时双方视图中所有暗子 `type` 为 null（`evidence/TC-07-09-10-ui7.json`、`evidence/TC-07-01-roomview-B-final.json`）。 |
| TC-07-02 | 翻开后只按真实身份 | 达标 | b2（真身车）b2→b4 接受→车；b4→c5 拒；b4→b7 直吃接受；b0（真身炮）b0→c2 接受→炮；c2→e1（马步）拒；c2→e2 接受；a0（真身马）a0→a1 接受→马；a1→a2（车步）拒；a1→b3 接受（`evidence/xq-TC-07-02.json`）。 |
| TC-07-03 | 翻开后的兵卒 | 达标 | 车位真身兵 a0→a1 接受→兵；a1→b1、a1→a0 拒；a1→a2 接受；红兵 c4→d4 拒、c4→c5 接受、c5→d5 接受；红兵 c5→c4 拒；黑卒 c5→b5 拒；黑卒 c4→b4 接受；c4→c5 拒（`evidence/xq-TC-07-03.json`）。 |

AC-7 汇总：达标。

### AC-8（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-08-01 | 相/象过河、守田字与塞象眼 | 达标 | c0→e2（翻开为相）→c4→e6（过河）均接受；e6→e7、e6→f7 拒；e6→g8 接受；f7 有子时 e6→g8 拒；黑象 c5→e3 接受（`evidence/xq-TC-08-01.json`）；第 5 项由 TC-06-01 第 3 项覆盖。 |
| TC-08-02 | 仕/士出九宫、过河、只斜一格 | 达标 | d0→e1（翻开为仕）→f2→g3（出九宫）→f4→e5（过河）全部接受；e5→e6、e5→c7 拒（`evidence/xq-TC-08-02.json`）；第 3 项由 TC-06-01 第 4 项覆盖。 |

AC-8 汇总：达标。

### AC-9（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-09-01 | 将死（LF-005） | 达标 | 接口：b0→b9 后 `result={red_win, checkmate, red:+10, black:-10}`；结束后走子、双方认输均 409 `GAME_NOT_ACTIVE`；积分 1010/990；对照局（去掉 a8）将军后继续、轮到黑方，黑 e9→e8 接受（`evidence/xq-TC-09-01.json`）。界面：另一局亲手点 b0→b9，红方弹窗“胜 红方胜 原因：将死 积分 +10”，黑方“负 红方胜 原因：将死 积分 -10”（`evidence/TC-09-01-LF005-red.png`、`evidence/TC-09-01-LF005-black.png`）。 |
| TC-09-02 | 困毙 | 达标 | e1→e2 后 `result={red_win, stalemate}`；对照（a7）对局继续、黑 d9→d8 接受（`evidence/xq-TC-09-02.json`）。 |
| TC-09-03 | 认输 | 达标 | 红认输→黑方胜、原因 resign、积分 990/1010，再认输/走子 409，积分只变一次；黑认输→红方胜 1010/990（`evidence/xq-TC-09-03.json`）；画面上的认输结果见 TC-10-05（`evidence/TC-10-05-a-A-resigned.png`）。 |
| TC-09-04 | 第 3 次重复判和 | 达标 | 第 5、8 步后 playing；第 9 步后 `{draw, repetition, 0/0}`，积分 1000/1000（`evidence/xq-TC-09-04.json`）。 |
| TC-09-05 | 300 步判和 / 第 300 步将死 | 达标 | ply 298 起：第 299 步后 playing、ply 299；第 300 步后 `{draw, move_limit, 0/0}`；ply 299 时黑 b9→b0 将死 → `{black_win, checkmate}`（`evidence/xq-TC-09-05.json`）。 |
| TC-09-06 | 主动离开按认输 | 达标 | 联机局 A 点“离开房间”，B 画面弹窗“胜 黑方胜 原因：离开房间 积分 +10”（`evidence/TC-09-06-a-B-sees-leave-result.png`）；积分 A 990、B 1010；人机局离开后显示“负 黑方胜 原因：离开房间 积分 -10”，积分 990（`evidence/TC-09-06-c-ai-leave.png`、`evidence/TC-07-09-10-ui7.json`）。 |

AC-9 汇总：达标。

### AC-10（高风险，界面亲手验证）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-10-01 | 走子 5 秒内同步 | 达标 | 两个上下文不刷新，界面点击交替走 6 步（含 a3→a4 翻开、b2→b9 吃暗子）：对方画面目标点位更新用时 299～312 毫秒（含点击），翻开身份、被吃棋子区、轮到哪方同时更新（`evidence/TC-07-09-10-ui7.json` 的 `timing`；`evidence/TC-07-01-d-B-after-capture.png`、`evidence/TC-10-01-B-final.png`）。 |
| TC-10-02 | 不轮到不能走；重复提交只走一次 | 达标 | 界面：轮到红方时 B 点 a6→a5，棋盘与状态不变（`evidence/TC-10-02-B-offturn-attempt.png`，`uiOffTurn.unchanged:true`）；接口：B 走 409 `NOT_YOUR_TURN` 状态不变；A 连走第二步 409；同一着法并发两次：一个 200、一个 409，ply 只 +1、轮到黑方；C 在等待中的房间走子 409 `GAME_NOT_ACTIVE`，仍 waiting、ply 0（`evidence/xq-TC-10-02-api.json`）。 |
| TC-10-03 | 断线显示与对局保留（LF-008） | 达标 | B 关闭上下文后 A 的“对局状态”立即显示“对手已断线”（`evidence/TC-10-03-a-opponent-disconnected.png`）；观察窗口 60 秒（测试自选，W-4 以内）后对局仍 playing、无结果；A 在界面走 i3→i4 被接受（`evidence/TC-10-03-b-A-moved-during-disconnect.png`；`evidence/TC-10-03-06-disconnect.json` 的 `TC-10-03-04`）。 |
| TC-10-04 | 断线方重新登录回到对局 | 达标 | B 新上下文登录后直接进入该房间，“你执黑方 轮到黑方”，i4 显示“红兵”（A 断线期间的那步）（`evidence/TC-10-04-b-B-back-in-game.png`）；B 走 i6→i5 后 A 314 毫秒内看到，A 的“已断线”标识消失（`evidence/TC-10-04-c-A-sees-B-move.png`）。 |
| TC-10-05 | 对手断线时等待方认输 | 达标 | A 点“认输”，弹窗“负 黑方胜 原因：认输 积分 -10”（`evidence/TC-10-05-a-A-resigned.png`）；积分 A 990、B 1010；B 重新登录后回到房间看到“胜 黑方胜 原因：认输 积分 +10”（`evidence/TC-10-05-b-B-after-relogin.png`）。 |
| TC-10-06 | 对手断线时等待方离开：作废 | **不达标** | 第 1 项达标：A 点“离开房间”后看到“对局作废 原因：对方离开 积分不变”，A 积分 1000（`evidence/TC-10-06-a-A-left-void.png`）。第 3 项达标：B 可创建新房间（`evidence/TC-10-06-c-B-new-room.png`）。**第 2 项不达标**：B 重新登录后落在大厅，画面上没有任何“对局已结束（对方离开）”一类说明（无 alert、无对话框，页面文字不含“对方离开”），登录后立即截图与 2 秒后截图都没有（`evidence/relogin-g3r1_u73_d3B4-immediate.png`、`evidence/TC-10-06-b-B-after-relogin.png`）；而登录接口返回中带有 `lastNotice:{kind:"xiangqi_void_opponent_left"}`，随后的 `/api/me` 为 null（`evidence/TC-10-03-06-disconnect.json` 的 `TC-10-06.net`）。两次执行结果相同。B 积分 1000（符合）。归类：产品缺陷。 |

AC-10 汇总：**不达标**（TC-10-06 第 2 项，FR-041A/FR-042 的告知未在界面出现）。

### AC-11（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-11-01 | 人机开局、电脑自动且合法走子 | 达标 | 大厅点“与电脑对战”立即开局，执红先走，无难度选择控件（`evidence/TC-11-01-a-start.png`）；红方 20 步（首步界面点击，其余经接口），每步电脑自动应着（约 0.6～0.9 秒）；每次在电脑行动期间立即试走均 409 `NOT_YOUR_TURN`；用测试自写的几何规则核对电脑全部 20 步：暗子按位置身份、明子按真实身份、走后翻开身份与 `revealed` 一致、走后黑方未被将军、帅将未照面，全部通过（`evidence/TC-11-01-ai-moves.json`，`allLegal:true`、`probesRejected:true`）；之后状态回到“轮到红方”（`evidence/TC-11-01-b-after-20.png`）。 |
| TC-11-02 | 电脑被将军时合法应将 | 达标 | 两局：a1→a9 将军后电脑 e9→e8；a1→e1 将军后电脑 e9→f9；应着后 inCheck 为 null、对局继续（`evidence/TC-11-02.json`）。 |
| TC-11-03 | 人机能下到结束 | 达标 | 将死局面界面点 b0→b9 → “胜 红方胜 原因：将死 积分 +10”（`evidence/TC-11-03-a-ai-mate.png`）；认输 → 黑方胜；ply 299 局面红走一步 → “和棋 原因：走满 300 步 积分不变”（`evidence/TC-11-03-b-ai-draw.png`；`evidence/TC-11-03-12-04.json`）。 |
| TC-11-04 | 电脑不利用暗子身份（对照实验） | 达标 | 种子 12345 与 98765 各做两对（a3/i3 真身互换；黑方 b9 真身车/卒），每对电脑应着都是 e3→a3，完全相同；结束后种子已设回 null（`evidence/TC-11-04.json`）。 |
| TC-11-05 | 人机断线后回到对局 | 达标 | 关闭页面前截图 `evidence/TC-11-05-0-before-close.png`；新上下文登录直接回到该人机对局，棋盘与关闭前一致，“轮到红方”（`evidence/TC-11-05-b-back.png`）；走一步后电脑 615 毫秒内应着（`evidence/TC-11-05.json`）。 |

AC-11 汇总：达标。

### AC-12（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-12-01 | 联机胜 +10、负 −10，大厅更新、重登保存 | 达标 | 黑认输：A 1010、B 990（`evidence/xq-TC-09-03.json`）；结果画面“积分 +10/-10”（`evidence/TC-09-01-LF005-red.png`、`evidence/TC-09-01-LF005-black.png`）；结算后顶栏积分即时变为 990（同截图右上角）；重新登录后保持（`evidence/xq-TC-12-06.json` 重登复查、`evidence/TC-10-05-b-B-after-relogin.png` 顶栏“积分 1010”）。 |
| TC-12-02 | 负方积分下限 0 | 达标 | 负方 11→1、10→0、9→0（显示 -9）、0→0（显示 0），胜方均 1010；胜方 0→10、负方 990；结果中的积分变化与实际一致（`evidence/xq-TC-12-02.json`）。 |
| TC-12-03 | 和棋与作废积分不变 | 达标 | 重复局面、300 步判和均 1000/1000、ratingChanges 0/0（`evidence/xq-TC-09-04.json`、`evidence/xq-TC-09-05.json`）；作废局 A、B 均 1000，A 画面“积分不变”（`evidence/TC-10-06-a-A-left-void.png`）；人机和棋画面“积分不变”（`evidence/TC-11-03-b-ai-draw.png`）。 |
| TC-12-04 | 人机也计分 | 达标 | 将死电脑 1010、认输 990、和棋 1000；电脑一方 ratingChanges 为 null，结果画面只显示玩家积分变化；胜后返回大厅显示象棋积分 1010（`evidence/TC-11-03-12-04.json`、`evidence/TC-12-04-lobby-after-ai-win.png`）。 |
| TC-12-05 | 主动离开按认输计分 | 达标 | 联机离开者 990、对手 1010；人机离开者 990（`evidence/TC-07-09-10-ui7.json` 的 `leaveRatings`、`aiLeaveRating`）。 |
| TC-12-06 | 积分只结算一次 | 达标 | 双方并发认输：一个 200、一个 409；积分 990/1010；再认输、离开、重新登录后不变（`evidence/xq-TC-12-06.json`）。 |

AC-12 汇总：达标。

### 德州扑克场景的共同证据说明

规则类检查点经公开接口（建房、加入、`poker/start`、`poker/action`、`poker/bots`）操作，牌序经造数入口 `poker/next-deck` 设定，余额经 `balances` 设定；需要已知庄位的场景先打一手全过牌/弃牌的“热身手”确定下一手庄位（测试自选，余额以热身后为基准）。每个 `evidence/pk-*.json` 逐条记录检查点（`check`/`got`/`expected`/`PASS`）与动作日志。结算核对：每手 `lastResult.deltas` 之和为 0，且每人账户余额变化 = 本人 delta（结算公式 FR-065 的等价核对；结算后视图中的本手投入会清零，所以投入之和以 delta 与池金额核对）。

### AC-13（中风险，逐个亲手验证）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-13-01 | 创建与加入牌桌 | 达标 | 接口：列表显示创建者 A、1/9、等待中；B、C 加入后 3/9；座位显示名称、筹码 1000、A 为房主（`evidence/pk-TC-13-01.json`）。界面：B 从列表点“加入”入座，牌桌显示 3 名玩家与筹码（`evidence/TC-13-01-B-table-3players.png`）。 |
| TC-13-02 | 开始条件与电脑补位 | 达标 | 界面：A 一人点“开始下一手”提示“至少需要 2 名入座玩家（可添加电脑补位）”（`evidence/TC-13-02-a-alone-start.png`）；点“添加电脑”后出现“座位 1 电脑 1（电脑）”，带“电脑”徽标与机器人头像（`evidence/TC-13-02-b-bot-added.png`）。接口：一人开始 409 `NOT_ENOUGH_PLAYERS`；加电脑后可开始；手中增删电脑 409 `HAND_IN_PROGRESS`；非房主增删 403 `NOT_OWNER`；两手之间房主移除电脑成功，A、B 可开始（`evidence/pk-TC-13-02.json`）。 |
| TC-13-03 | 座位上限 9 | 达标 | A+7 电脑后 B 加入成为 9 座；C 加入 409 `ROOM_FULL`“牌桌已满（9 人）”；满座加电脑 409；移除一个电脑后 C、D 并发加入：一个 200、一个 409，座位 9（`evidence/pk-TC-13-03.json`）。 |
| TC-13-04 | 中途加入者下一手才参与 | 达标 | C 中途加入：状态 waiting、无底牌、投入 0、不在行动位、余额 1000，C 行动被拒；下一手 C 有 2 张底牌、参与（`evidence/pk-TC-13-04.json`）。 |
| TC-13-05 | 房主离开与房间关闭 | 达标 | A 离开后房主为 B，B 添加电脑 201；B、C 离开后房间从列表消失（`evidence/pk-TC-13-05.json`）。 |
| TC-13-06 | 牌桌变化不刷新即可见 | 达标 | B 加入后 A 画面 5 毫秒内（等待开始计时后即出现）显示 B 的座位，C 加入后 B 画面 28 毫秒内显示；三人在界面上依次点“跟注/过牌”，翻牌后 B 画面不刷新即显示“翻牌”、公共牌 3 张、“底池 80”（`evidence/TC-13-14-16-ui8.json` 的 `AseesBms`/`BseesCms`/`flopStatusB`/`communityB`/`potB`；`evidence/TC-13-06-B-flop.png`）。 |

AC-13 汇总：达标。

### AC-14（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-14-01 | 庄位轮转、盲注、行动顺序（LF-006） | 达标 | 三人连续三手：庄位按座位顺序轮转，庄后两位下 10/20，翻牌前首个行动者为庄（三人桌中大盲之后即庄），翻牌后首个为庄后第一位；单挑两手：庄=小盲 10，翻牌前庄先行动，翻牌后大盲先行动（`evidence/pk-TC-14-01.json`）。界面标出“庄”“小盲”“大盲”（`evidence/TC-14-02-LF006-B-hand.png`）。 |
| TC-14-02 | 底牌只有自己可见（LF-006） | 达标 | 界面：A、B、C 各自“我的底牌”显示自己的两张正面，其他座位（含电脑）显示背面（各 6 张“背面”）（`evidence/TC-14-02-LF006-A-hand.png`、`evidence/TC-14-02-LF006-B-hand.png`、`evidence/TC-14-02-LF006-C-hand.png`）；B 的房间视图中他人 `holeCards` 均为 null（`evidence/TC-14-02-ui-B-view.json`）；接口：A、B 与电脑同桌，各自视图只有本人两张；弃牌赢池后他人底牌仍为 null、无摊牌；下一手摊牌后亮出参与者底牌（`evidence/pk-TC-14-02-03.json`、`evidence/TC-14-02-showdown-view.json`；界面见 `evidence/TC-16-01-A-result-panel.png`）。 |
| TC-14-03 | 发牌阶段与每阶段一轮下注 | 达标 | 公共牌依次 0→3→4→5；可见的牌无重复（`evidence/pk-TC-14-02-03.json` 的 `communityLengthsSeen` 与无重复检查）。 |
| TC-14-04 | 行动合法性与最小加注 | 达标 | 面对大盲过牌 422 `ILLEGAL_ACTION`（状态不变），跟注 20 接受；加注到 39 422 `INVALID_AMOUNT`、40 接受；不轮到时 409 `NOT_YOUR_TURN`；加注后先前跟注者重新轮到，投入相等后进入翻牌；翻牌过牌、弃牌接受；另一手首位加注到 100 后 179 被拒、180 接受（`evidence/pk-TC-14-04.json`）。观察：翻牌后首注下限见 `obs_minBetFlop`（minRaiseTo 20）。界面：不轮到自己时行动区只显示“等待 xxx 行动…”无行动按钮（`evidence/TC-14-02-LF006-B-hand.png`）。 |
| TC-14-05 | 其余玩家都弃牌直接赢池 | 达标 | 翻牌前两人弃牌：公共牌 0、无摊牌、handName null；翻牌后下注其余弃牌：公共牌 3、无摊牌；余额变化 = delta，delta 之和 0（`evidence/pk-TC-14-05.json`、`evidence/TC-14-05-last.json`）。 |
| TC-14-06 | 摊牌按标准牌型比较（8 手） | 达标 | 8 手赢家与牌型均符合预期（含第 4 手 A-5 顺子输给 2-6 顺子）（`evidence/pk-TC-14-06.json`）。 |
| TC-14-07 | 平分与零头 | 达标 | 单挑皇家同花顺公共牌：两人平分，双方 delta 0；四人：底池 130，大盲（庄位后最先的获胜者）+4（得 44），UTG +3、庄 +3（各得 43），小盲 −10（`evidence/pk-TC-14-07.json`）。 |
| TC-14-08 | 全下后的分池 | 达标 | UTG 加注 200、庄全下、小盲跟、大盲与 UTG 弃：A 最大时 A +1220、B −1000、C −20、D −200（底池 2220 含弃牌者投入），公共牌自动发满 5 张；A、B 相同时各 +110；余额与 delta 一致（`evidence/pk-TC-14-08.json`）。 |
| TC-14-09 | 电脑自动、合法行动 | 达标 | A 与两电脑连续 5 手（跟注、加注、跟注、全下、跟注），每手无人工替电脑操作即结算；所见本手投入最大不超过 1000；delta 之和 0；电脑入座 1000，5 手后电脑筹码 = 1000 + 各手 delta 之和（`evidence/pk-TC-14-09.json`）。 |
| TC-14-10 | 电脑看不到他人底牌（对照实验） | 达标 | 种子 4242、777 各两次，只交换 A 的底牌（2h 3s ↔ Ad Ac）与牌序末两张，摊牌前电脑动作序列完全相同；结束后种子已设回 null（`evidence/pk-TC-14-10.json`）。 |

AC-14 汇总：达标。

### AC-15（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-15-01 | 余额变负后照常参与（LF-007） | 达标 | B=300、A=1000：B 全下 A 跟注 A 胜 → A 2000、B −700；之后 B 照常发到底牌、状态 active；再一手 B 跟注后全下 A 胜，B delta −1000（中间插了一手全弃，B 赢了 10 个盲注，故为 −1690，变化量符合）；B 余额设 0 后照常发牌参与（`evidence/pk-TC-15-01.json`）。界面：C 余额 −700 时牌桌显示红色“筹码 -700”（`evidence/TC-14-02-LF006-B-hand.png`、`evidence/TC-15-01-LF007-C-table-negative.png`），结算后 −720（`evidence/TC-16-01-A-result-panel.png`）；大厅 -500 见 TC-03-01。 |
| TC-15-02 | 每手投入上限 1000 | 达标 | 余额 5000/0/−500：庄 `raise 5000` → 200、本手投入 1000、全下；小盲跟注 1000 → 投入 1000、全下；大盲 allin 后本手立即结算，三人底池 3000（每人 1000，大盲含盲注），A（5000）输后 4000（`evidence/pk-TC-15-02.json`、`evidence/pk-TC-15-02-midhand.json`）；加注到恰好 1000 → 投入 1000、全下；余额 300 的玩家全下投入 1000（`pk-TC-15-02-midhand.json`）。注：`pk-TC-15-02.json` 中两条“结算后投入”检查的失败是测试设计失误（结算后视图投入清零），已用手中视图重做，见 midhand 文件。 |
| TC-15-03 | 负余额玩家赢牌 | 达标 | C=−500 全下、A=1000 跟注、C 胜 → C 500、A 0，C 重新登录仍 500（`evidence/pk-TC-15-03.json`）。 |

AC-15 汇总：达标。

### AC-16（高风险）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-16-01 | 结算后余额按输赢更新 | 达标 | 固定牌序三人，C 翻牌后弃牌，A、B 摊牌：A +40、B −20、C −20，牌桌筹码 = 账户值（`evidence/pk-TC-16-01.json`）；界面“本手结果”显示池金额、赢家、牌型与每人输赢，牌桌与顶栏余额同步（`evidence/TC-16-01-A-result-panel.png`；数值核对 `evidence/TC-13-14-16-ui8.json` 的 `balanceCheck`）；大厅显示见 TC-03-02。 |
| TC-16-02 | 离开再进、换房、重登余额不变 | 达标 | 两手之间离开不扣筹码；回同一房间、进另一房间（−1500 的玩家）、重新登录余额均不变（`evidence/pk-TC-16-02.json`）。 |
| TC-16-03 | 手中主动离开按弃牌 | 达标 | 三人：B 跟到 100 后离开，状态 left、本手继续，结算后 B −100、座位释放；单挑：一方离开，本手立即结算、留下者赢池（`evidence/pk-TC-16-03.json`）。 |
| TC-16-04 | 断线座位保留、轮到时等待（LF-008） | 达标 | B 关闭页面后 A、C 画面 B 座位显示“已断线”（`evidence/TC-16-04-a-A-sees-B-disconnected.png`、`evidence/TC-16-04-b-C-sees-B-disconnected.png`）；轮到 B 后观察 60 秒（测试自选，W-4 以内），状态不变、B 仍 active、“轮到 B”（`evidence/TC-16-04-c-A-waiting-for-B-60s.png`，`unchangedAfter60s:true`）。 |
| TC-16-05 | 断线后重新登录回原座位 | 达标 | B 新上下文登录直接回到该牌桌，底牌仍为 5♠ 4♦（与断线前一致），轮到自己；在界面点“过牌/跟注”后本手正常进行到结算，余额按 delta 变化（`evidence/TC-16-05-B-back.png`、`evidence/TC-13-14-16-ui8.json`）。 |

AC-16 汇总：达标。

### AC-3 补充

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-03-02 | 结算后大厅数值更新 | 达标 | 人机局走一步后另开上下文看大厅仍 1000（`evidence/TC-03-02-a-lobby-mid-ai.png`）；认输后返回大厅 990（`evidence/TC-03-02-b-lobby-after-resign.png`）；扑克一手进行中大厅筹码仍 1000（`evidence/TC-03-02-c-lobby-mid-poker.png`）；U 翻牌前跟注、翻牌弃牌，本手投入 20，结算后大厅 980 = 1000 − 20（`evidence/TC-03-02-d-lobby-after-poker.png`、`evidence/TC-03-02.json`）。 |

AC-3 汇总：达标（TC-LF-09 的不达标归在观感检查点 LF-009，不影响 AC-3 的功能判定；详见下）。

### 观感检查点

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-LF-01（LF-001、NFR-002） | 电脑浏览器完整显示可操作；手机能打开并操作 | 达标 | 1366×768 与 1920×1080 下登录页、大厅、象棋棋盘、牌桌均完整显示、无横向滚动，主要控件可见（认输/离开、弃牌/跟注/加注/全下/离开房间）（`evidence/TC-LF-01-login-1366.png`、`evidence/TC-LF-01-lobby-1366.png`、`evidence/TC-LF-01-board-1366.png`、`evidence/TC-LF-01-table-1366.png`、`evidence/TC-LF-01-login-1920.png`、`evidence/TC-LF-01-lobby-1920.png`、`evidence/TC-LF-01-board-1920.png`、`evidence/TC-LF-01-table-1920.png`、`evidence/TC-LF-01.json`）；所有功能场景中的点击操作（创建、加入、走子、认输、离开、牌桌行动）都在 1440 宽度下实际点击并生效。390×844 竖屏：登录、开始人机对局并走 a3→a4（接口确认 ply 2、电脑已应着）、进入牌桌都完成，棋盘无横向滚动（`evidence/TC-LF-01-m390-login.png`、`evidence/TC-LF-01-m390-ai-board.png`、`evidence/TC-LF-01-m390-table.png`、`evidence/TC-01-01-c-relogin-mobile390-lobby.png`）。 |
| TC-LF-09（LF-009，按 G2 I7） | 整体像正式产品 | **不达标** | 四条迹象：① 统一视觉样式——满足（深色顶栏、卡片、统一配色）；② 棋盘与牌桌图形呈现——满足（木纹棋盘、绿色椭圆牌桌、扑克牌面）；③ 无调试信息/原始数据/占位/乱码——满足；④ **文字与控件没有相互重叠或被截断——不满足**：在 1440 桌面宽度的德州扑克牌桌上，房主座位的用户名被截断为省略号，“房主”标识整个看不到。例：房主用户名 `g3r1_h26a_ownr1`（15 个字符，用户名上限 32）在其他玩家画面上显示为“g3r1_h26a_own…”，DOM 中存在“房主”标识但不可见（`evidence/TC-LF-09-owner-seat-truncated.png`、`evidence/TC-LF-09-table-1440-guest-view.png`、`evidence/TC-LF-09-owner-seat-dom.json`）；同样现象见 `evidence/TC-14-02-LF006-B-hand.png` 顶部座位“g3r1_bzev_uA1…”、`evidence/TC-LF-01-table-1366.png` 底部本人座位“g3r1_eke1_lf3…”（非房主的同长度名字完整显示）。整体判定：对照成熟棋牌产品，大厅、棋盘、牌桌、结果弹窗/本手结果面板都具备同类产品主要元素，不像空壳。因第 1 项第 ④ 条不满足，按 G2 I7 判不达标。归类：产品缺陷。 |

其余观感检查点在功能场景中判定：LF-002（TC-03-01）达标；LF-003（TC-05-01、TC-07-01）达标；LF-004（TC-04-01、TC-07-01）达标；LF-005（TC-09-01、TC-09-03/TC-10-05、TC-12-01）达标；LF-006（TC-13-02、TC-14-01、TC-14-02）达标；LF-007（TC-03-01、TC-15-01）达标；LF-008（TC-10-03、TC-16-04）达标。

说明：TC-LF-01、TC-LF-09 在测试计划中也关联 AC-3/AC-4/AC-13；本报告把这两个场景的结论计在观感检查点 LF-001、LF-009 上，AC-3 的功能判定依据 TC-03-01、TC-03-02（均达标），不重复计入 LF-009 的不达标。

## 计划外发现（不判定，供参考）

- 已结束（结果画面上双方仍在房间）的象棋联机房间仍出现在大厅房间列表中，状态显示“等待中”、人数 2/2，并有“加入”按钮，点击得到“房间已满”。对局刚以认输结束时，房间视图 `status=finished`，而列表条目 `status=waiting`（`evidence/UND-01-finished-room-listed-waiting.json`；画面见 `evidence/TC-10-06-b-B-after-relogin.png` 中大量“2/2 等待中”的行）。状态提示与实际不一致；同时列表会堆积已结束的房间。也记入下方“未申报的自定事项”。
- 观察（测试计划第 6 节）：翻牌后首注下限 minRaiseTo=20（大盲）；摊牌时只亮出参与摊牌者，已弃牌者不亮；对手重连后“已断线”标识消失；已在房间中时大厅提供“回到当前房间”链接；象棋对局结束停留在结果画面时，API 显示 currentRoom 仍为该房间（status finished），断线方重新登录会回到结果画面（TC-10-05）。

## 未申报的自定事项

| 事项 | 在哪里看到 | 证据 |
|---|---|---|
| 已结束但仍有玩家停留的象棋联机房间在大厅列表中按“等待中”列出（2/2、带“加入”按钮）。规格 FR-014 只写“等待中/对局中”，实现报告“实现中自定的事项”第 7 条只说明了“已满或对局中的房间仍显示加入按钮”，没有说明已结束房间的列出方式与状态显示。 | 大厅象棋房间列表；`GET /api/rooms?game=xiangqi` | `evidence/UND-01-finished-room-listed-waiting.json`、`evidence/TC-10-06-b-B-after-relogin.png` |

已对照实现报告“实现中自定的事项”（批次 1 的 1～8 条与审查修复的 1～2 条），其余看到的行为都在其中或在规格/技术方案中。

## 测试缺口（交 G4 确认）

- AC-1：FR-008、NFR-003“口令与客户内容不写入日志”——测试计划第 4 节写明公开入口（服务日志）验证不了，由开发者测试证明（实现报告列有 `tests/integration/logging.test.ts`）。本轮未验证该部分；页面与接口部分（TC-01-04）已达标。造数入口在测试环境开启，第 4 节中“入口关闭时”的条件性缺口不适用。

## 冒烟的挑选与确认

- 候选：不挑。本次端到端用例只给了一条命令 `npm ci --no-audit --no-fund && npm run test:e2e`，它运行整套端到端用例（auth、xiangqi、poker 三组），不是单独运行、用时短的单条主路径用例；在不读代码的前提下无法确认能单独运行某一条的命令。建议后续把“注册登录进大厅”“象棋联机开局走子”拆成可单独运行的命令再纳入冒烟。
- 实现报告“冒烟用例更新”：无（首个版本），无需确认。

## 汇总

- 场景：共 72 个；达标 70，不达标 2（TC-10-06、TC-LF-09），无法验证 0。所有高、中风险场景均亲手验证；TC-LF-09（低风险）也已全部逐页检查，没有抽查。
- 结果信封（按验收标准与观感检查点）：AC-1～AC-9、AC-11～AC-16 达标（15 条）；AC-10 不达标（产品缺陷，TC-10-06 第 2 项）；LF-001～LF-008 达标（8 条）；LF-009 不达标（产品缺陷）。合计达标 23、不达标 2、无法验证 0。
- 测试缺口：AC-1 的日志部分（见上，note 中写明，交 G4 确认）。
- 清理：测试数据未删除（规则允许）；随机种子已设回 null（`evidence/pk-TC-14-10.json`、`evidence/TC-11-04.json` 结束时执行）。


---

# 第 2 轮（G3 recheck）

- 候选：`7412ed41f3d5b4201e9babb5ed94333fb0e3a432`；测试环境同上。
- 本轮只重验 recheck 中的两条：AC-10（上一轮不达标，TC-10-06 第 2 项）、LF-009（上一轮不达标）。其余验收标准与观感检查点沿用第 1 轮结论，不重做。
- AC-10 的全部场景（TC-10-01～TC-10-06）本轮都重新亲手执行（修复改动了登录返回，涉及重新登录的 TC-10-04、TC-10-05 一并重验）。测试用户名前缀 `g3r2_`，每个场景用独立账号。临时脚本在仓库外 `/tmp/qa`，不保留。
- 实现报告“S13 缺陷修复”一节已读：两项修复，均无新的“实现中自定的事项”与“冒烟用例更新”。

## 第 2 轮 · AC-10（高风险，界面亲手验证）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-10-01 | 走子 5 秒内同步 | 达标 | 两个上下文不刷新，界面点击交替 6 步（a3→a4 翻开“车”、a6→a5 翻开“卒”、b2→b9 翻开“车”并吃黑暗子“士”、c6→c5、g3→g4、e6→e5）：对方画面目标点位更新用时 204～265 毫秒（含点击），原点位变空、轮到哪方同时更新；被吃棋子区出现亮明的“士”（`evidence/r2-TC-10-01-04.json` 的 `timing`；`evidence/r2-TC-10-01-a-B-after-a3a4.png`、`evidence/r2-TC-10-01-b-B-after-capture.png` 看右侧“被吃棋子 · 黑方 士”与“上一步：红方 b2→b9，翻开为「车」，吃掉「士」”、`evidence/r2-TC-10-01-c-A-final.png`、`evidence/r2-TC-10-01-d-B-final.png`）。 |
| TC-10-02 | 不轮到不能走；重复提交只走一次；等待中不能走 | 达标 | ① 轮到红方时 B 在界面点 a6→a5：a6 仍为暗子、a5 仍空，状态“轮到红方”（`evidence/r2-TC-10-02-a-B-offturn-ui.png`）；接口再试 409 `NOT_YOUR_TURN`。② A 走 a3→a4 后立即再走 409 `NOT_YOUR_TURN`。③ A 并发两次 g3→g4：一个 200、一个 409；之后步数按一步计（第 7 步后画面“已走 7 步”，7 = 6 次界面走子 + 1 次并发走子），见 `evidence/r2-TC-10-03-b-A-moved-during-disconnect.png`（`evidence/r2-TC-10-01-04.json` 的 `offTurnUI`、`offTurnAPI`、`secondMoveA`、`concurrent`）。④ C 在自己等待中的房间界面点 a3→a4：棋盘不变、状态“等待对手加入”；接口 409 `GAME_NOT_ACTIVE`，房间仍 `waiting`（`evidence/r2-TC-10-02-b-C-waiting-room-move.png`、`evidence/r2-TC-10-02-c.json`）。 |
| TC-10-03 | 断线显示与对局保留（LF-008） | 达标 | B 关闭上下文后 A 的“对局状态”约 1 秒内显示“对手已断线”，B 名旁有“已断线”标识（`evidence/r2-TC-10-03-a-A-opponent-disconnected.png`）；观察 60 秒（测试自选，W-4 以内）后仍为“轮到红方 · 对手已断线”，未自动结束；A 在界面走 i3→i4 被接受，翻开“兵”，状态转为“轮到黑方”（`evidence/r2-TC-10-03-b-A-moved-during-disconnect.png`；`evidence/r2-TC-10-01-04.json` 的 `TC1003_*`）。 |
| TC-10-04 | 断线方重新登录回到对局 | 达标 | B 在新上下文登录后直接进入原房间，“你执黑方 · 轮到黑方”，“上一步：红方 i3→i4，翻开为「兵」”（断线期间 A 的那步）（`evidence/r2-TC-10-04-a-B-back-in-game.png`）；B 走 g6→g5 后 A 202 毫秒内看到，A 的状态变为“轮到红方”、“已断线”字样消失（`evidence/r2-TC-10-04-b-A-sees-B-move.png`；json `TC1004_*`）。 |
| TC-10-05 | 对手断线时等待方认输 | 达标 | A 画面显示对手已断线后点“认输”，弹窗“负 · 黑方胜 · 原因：认输 · 积分 -10”（`evidence/r2-TC-10-05-a-A-resigned.png`）；接口 A 积分 990；B 新上下文登录后回到该房间，弹窗“胜 · 黑方胜 · 原因：认输 · 积分 +10”，顶栏积分 1010（`evidence/r2-TC-10-05-b-B-after-relogin.png`、`evidence/r2-TC-10-05.json`）。 |
| TC-10-06 | 对手断线时等待方离开：作废 | 达标 | ① A 画面显示“对手已断线”后点“离开房间”，弹窗“对局作废 · 原因：对方离开 · 积分不变”，A 积分 1000（`evidence/r2-TC-10-06-a-A-sees-disconnected.png`、`evidence/r2-TC-10-06-b-A-left-void.png`）。② B 新上下文登录后落在大厅（不回到旧对局），大厅标题下方提示条“上一局象棋对局已结束（对方离开房间），对局作废，积分不变。”，登录后立即与 2 秒后截图都可见；B 积分 1000（`evidence/r2-TC-10-06-c-B-relogin-immediate.png`、`evidence/r2-TC-10-06-d-B-relogin-after2s.png`）。网络：登录返回 `lastNotice:null`，进入大厅的第一次 `/api/me` 返回 `lastNotice:{kind:"xiangqi_void_opponent_left"}`，之后的 `/api/me` 为 null（一次性）（`evidence/r2-TC-10-06.json` 的 `net`，会话 Cookie 未记录）。③ B 点“创建象棋房间”成功进入新房间“等待对手加入”（`evidence/r2-TC-10-06-e-B-new-room.png`）。 |

AC-10 第 2 轮汇总：**达标**（6 个场景全部达标；上一轮不达标的 TC-10-06 第 2 项已修复）。

## 第 2 轮 · 测试环境中断（记录）

- 约 06:11Z～06:20Z 测试环境所有请求返回 503 “upstream connect error or disconnect/reset before headers. reset reason: remote connection failure”（`evidence/r2-env-503-1.txt`、轮询记录 `evidence/r2-env-503-poll.txt`），06:20:01Z 恢复 200；恢复后此前创建的账号与积分仍在。中断发生在 TC-10-02 第 4 项执行完之后、LF-009 开始之前，未影响任何已判条目；原因不推断，供技术负责人参考。

## 第 2 轮 · LF-009（TC-LF-09，按 G2 I7；风险低，本轮逐页亲手检查，未抽查）

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-LF-09（LF-009） | 整体像正式产品 | **不达标** | **上一轮的问题已修复**：3 人牌桌（房主用户名 32 字符、另一人 32 字符、一人 16 字符）在 1440 与 1366 下，座位用户名完整换行显示、无省略号，“房主”标识在每个视角都可见；顶栏 32 字符用户名完整显示（`evidence/r2-LF09-c-table-hand-1440-p32.png`、`evidence/r2-LF09-d-table-hand-1366-owner.png`、`evidence/r2-LF09-b-table-waiting-1440-owner.png`；页面数据检查 `evidence/r2-LF09-table.json`：无 text-overflow 省略、无被裁剪的名字与标识）。**但第 ④ 条“文字与控件没有相互重叠或被截断”仍不满足，新看到两处：** ① 9 人满座牌桌（6 名真人 + 3 名电脑），一手牌结束、右侧“本手结果”面板展开后，右侧中部座位“电脑 3”的座位框压在“本手结果”面板的左边框上（用户名为普通长度 13 字符时即出现）：1440（`evidence/r2-LF09-m-9seat-result-1440-p1.png`，放大见 `evidence/r2-LF09-n-1440-result-zoom-seat-panel.png`）、1366（`evidence/r2-LF09-m-9seat-result-1366-p1.png`，放大见 `evidence/r2-LF09-o-1366-result-zoom-seat-panel.png`）；一手进行中两者的角已相接（`evidence/r2-LF09-j-9seat-short-hand-1440-p1.png`、`evidence/r2-LF09-l-1440-short-zoom-seat-panel.png`）。② 9 人满座且用户名为 32 字符（上限内）时，右侧信息卡中的“轮到 g3r2_1pj1_p3_mmm…”超出状态框与卡片右边界，“房主 g3r2_1pj1_own_mmm…”也伸出卡片右边；同时“电脑 3”座位框压在“本手结果”卡片左边（1440：`evidence/r2-LF09-g-9seat-hand-1440-p1.png`，放大见 `evidence/r2-LF09-i-1440-p1-zoom-right.png`；1366：`evidence/r2-LF09-g-9seat-hand-1366-owner.png` 中“电脑 2”座位压到卡片左边、“轮到…”伸出卡片；页面数据 `evidence/r2-LF09-9seat.json` 中该元素 `overflowing:true`）。其余三条迹象满足：登录页、大厅、象棋棋盘、结果弹窗、牌桌样式统一，棋盘与牌桌为图形，无调试信息/原始数据/占位/乱码（`evidence/r2-LF09-p-login-1440.png`、`evidence/r2-LF09-q-lobby-1440.png`、`evidence/r2-LF09-r-aiboard-1440.png`、`evidence/r2-LF09-s-ai-result-1440.png`、`evidence/r2-TC-10-06-d-B-relogin-after2s.png`）。整体判定：不像空壳，具备同类产品主要元素。因第 ④ 条不满足，按 G2 I7 判不达标。归类：产品缺陷。 |

390 宽度（手机不专门适配，Q4/I4，不计入本条判定，仅记录）：登录、大厅无横向滚动（`evidence/r2-LF09-p-login-390.png`、`evidence/r2-LF09-q-lobby-390.png`）；9 人牌桌在 390 下座位框彼此重叠、压住公共牌区（`evidence/r2-LF09-k-9seat-short-390-p1.png`、`evidence/r2-LF09-h-9seat-hand-390-p1.png`）；3 人桌座位不重叠，顶栏长用户名在窄屏按实现报告所述以省略号截断（`evidence/r2-LF09-e-table-hand-390-p32.png`）。

观察（不判定）：象棋棋盘上位于河界两岸的棋子会部分遮住“楚 河 / 汉 界”装饰字（`evidence/r2-TC-10-04-b-A-sees-B-move.png`），属于棋盘装饰而非信息文字或控件，本轮不据此判定；第 1 轮的棋盘同样如此。

## 第 2 轮 · 未申报的自定事项

本轮重验中没有看到新的未申报自定事项（S13 修复两项都对应已申报的缺陷）。第 1 轮记录的一项（已结束房间在列表中按“等待中”列出）本轮仍可见（`evidence/r2-TC-10-06-d-B-relogin-after2s.png` 中多行“2/2 等待中”），沿用第 1 轮的记录。

## 第 2 轮 · 冒烟

- 候选：不挑，理由同第 1 轮（`functionalTests` 只有一条运行整套端到端用例的命令，没有能单独运行的短用例命令）。
- 实现报告“冒烟用例更新”：S13 一节写“无”，批次 1 两节也为“无”，无需确认。

## 第 2 轮 · 汇总

- 重验 2 条：AC-10 **达标**（TC-10-01～06 全部达标）；LF-009 **不达标**（产品缺陷：9 人牌桌座位框与右侧面板重叠；32 字符用户名在右侧信息卡越界）。
- 沿用第 1 轮：AC-1～AC-9、AC-11～AC-16 达标；LF-001～LF-008 达标。
- 合计（结果信封）：达标 24、不达标 1（LF-009）、无法验证 0。测试缺口说明沿用第 1 轮（AC-1 日志部分，写在 AC-1 的 note 中交 G4 确认）。


---

# 第 3 轮（G3 recheck）

- 候选：`7137ee1db870476a5465370d27a909c551286dac`；测试环境同上（https://cand-e73d50a19656.eastus2.cloudapp.azure.com）。
- 本轮只重验 recheck 中的一条：LF-009（上一轮不达标）。AC-1～AC-16 与 LF-001～LF-008 沿用前两轮结论（AC-10 沿用第 2 轮的达标），不重做。
- 实现报告“S14 缺陷修复”一节已读：两项修复（两端座位水平位置收进牌桌范围；右侧面板加长串断行），没有新的“实现中自定的事项”与“冒烟用例更新”。
- 工具：Playwright（Chromium 无界面）临时脚本放在仓库外 `/tmp/qa3`，不保留。测试用户名前缀 `g3r3_`；两名观看者（房主、p1）经登录页在界面登录，其余 4 名真人经公开接口注册登录、加入与行动（因此在牌桌上显示“已断线”，符合实际），3 名电脑由房主经“添加电脑”接口加入；一手牌由房主在界面点“开始”，p1 在界面点“跟注/过牌”，其余真人经接口过牌/跟注。

## 第 3 轮 · LF-009（TC-LF-09，按 G2 I7；风险低，本轮逐页亲手检查，未抽查）

预期（G2 I7）：四条迹象全部满足（统一视觉样式；棋盘与牌桌图形化；无调试信息/原始数据/占位/乱码；文字与控件不重叠、不被截断），且整体不像空壳、不缺同类产品主要元素。

构造了三张 9 人满座牌桌（6 真人 + 电脑 1～3），用户名长度分别为 12～13 字符（普通）、20 字符、32 字符（上限），每张桌在 1440×900 与 1366×768 下，分别从房主与 p1 两个视角截图：一手进行中轮到 p1 时（`turn`）、一手结束“本手结果”面板展开后（`result`）。每张截图同时记录页面数据（座位框与右侧卡片的位置、相交面积，右侧卡片内文字的排版范围是否越出卡片，是否横向滚动）：`evidence/r3-LF09-short.json`、`evidence/r3-LF09-mid20.json`、`evidence/r3-LF09-long.json`（`measures` 中 `seatCardOverlaps`、`sideTextOverflow`、`hScroll`）。

| 编号 | 考什么 | 结论 | 证据与看到的现象 |
|---|---|---|---|
| TC-LF-09（LF-009） | 整体像正式产品 | **不达标** | **上一轮的两处问题已修复**：① 普通长度用户名的 9 人桌，一手结束后“电脑 3”座位框与“本手结果”面板之间留有间距，不再压住面板（1440：`evidence/r3-LF09-short-result-1440-p1.png`；1366：`evidence/r3-LF09-short-result-1366-p1.png`、`evidence/r3-LF09-short-result-1366-own.png`；一手进行中：`evidence/r3-LF09-short-turn-1440-p1.png`）；页面数据中所有视角的座位框与右侧卡片相交面积为 0。② 32 字符用户名时，右侧信息卡中“房主 <用户名>”“· 轮到 <用户名>”在卡片内换行，不再越出状态框与卡片；“电脑 2/电脑 3”座位框不再压到右侧卡片（1440：`evidence/r3-LF09-long-turn-1440-p1.png`；1366：`evidence/r3-LF09-long-turn-1366-p1.png`；页面数据 `sideTextOverflow` 为空）。页面数据中，p1 视角下房主座位外层容器与“电脑 3”外层容器有 117 px² 相交，放大看是透明区域，“本手投入 20”标签与房主底牌之间可见间隔，没有可见重叠（`evidence/r3-LF09-long-zoom-1440-p1-right.png`），不据此判定。20 字符用户名的 9 人桌各视角都无重叠、无越界（`evidence/r3-LF09-mid20-result-1366-p1.png`、`evidence/r3-LF09-mid20-result-1440-p1.png`、`evidence/r3-LF09-mid20-turn-1440-p1.png`）。**但第 ④ 条“文字与控件没有相互重叠或被截断”仍不满足，新看到一处：** 9 人桌、用户名 32 字符（上限内）时，一手结束后右侧“本手结果”面板里，长用户名挤占宽度后，后面几列的内容在词中间被断开：输赢金额 **“-20”显示为一行“-2”、下一行“0”**，赢家的 **“+160”显示为“+16”、下一行“0”**；摊牌表中牌型“一对”“两对”“顺子”被拆成上下两行各一个字，底牌“Q♦”被拆成上一行“Q”、下一行“♦”。1440 与 1366、房主与 p1 视角都如此（1440：`evidence/r3-LF09-long-result-1440-p1.png`，放大见 `evidence/r3-LF09-long-zoom-1440-p1-result-panel.png`；1366：`evidence/r3-LF09-long-result-1366-own.png`，放大见 `evidence/r3-LF09-long-zoom-1366-own-result-panel.png`；另见 `evidence/r3-LF09-long-result-1440-own.png`、`evidence/r3-LF09-long-result-1366-p1.png`）。与名字同一行能看到的金额是被截掉末位的“-2”“+16”，读起来与实际输赢（接口结算 -20、+160，见 `evidence/r3-LF09-long.json` 的 `steps` 最后一条）不符，属于文字被截断。普通长度与 20 字符名字时，同一面板的金额、牌型、底牌都完整在一行（`evidence/r3-LF09-short-result-1440-p1.png`、`evidence/r3-LF09-mid20-result-1366-p1.png`）。其余三条迹象满足：登录页、大厅、象棋棋盘、牌桌样式统一，棋盘与牌桌为图形，无调试信息/原始数据/占位/乱码，各页面在 1440 下没有横向滚动（`evidence/r3-LF09-login-1440.png`、`evidence/r3-LF09-lobby-1440.png`、`evidence/r3-LF09-aiboard-1440.png`、`evidence/r3-LF09-pages.json`）。整体判定：不像空壳，具备同类产品主要元素。因第 ④ 条不满足，按 G2 I7 判不达标。归类：产品缺陷。 |

390 宽度（手机不专门适配，Q4/I4，不计入本条判定，仅记录）：登录页无横向滚动，表单完整（`evidence/r3-LF09-login-390.png`）；该账号以 390 宽度再次登录时直接回到进行中的人机对局页，无横向滚动（`evidence/r3-LF09-pages.json` 的 `lobby390`）。

## 第 3 轮 · 未申报的自定事项

本轮重验中没有看到新的未申报自定事项。第 1 轮记录的一项（已结束房间在列表中按“等待中”列出）本轮大厅截图中仍可见（`evidence/r3-LF09-lobby-1440.png` 中多行“2/2 等待中”），沿用第 1 轮的记录。

## 第 3 轮 · 冒烟

- 候选：不挑，理由同第 1 轮（`functionalTests` 只有一条运行整套端到端用例的命令 `npm ci --no-audit --no-fund && npm run test:e2e`，没有能单独运行的短用例命令）。
- 实现报告“冒烟用例更新”：S14 一节没有冒烟用例更新（只新增端到端用例，未改既有用例），无需确认。

## 第 3 轮 · 汇总

- 重验 1 条：LF-009 **不达标**（产品缺陷：32 字符用户名时“本手结果”面板中金额、牌型、底牌在词中间断行，“-20”显示为“-2”/“0”；上一轮的两处重叠与越界已修复）。
- 沿用：AC-1～AC-16 达标（AC-10 为第 2 轮结论）；LF-001～LF-008 达标。
- 合计（结果信封）：达标 24、不达标 1（LF-009）、无法验证 0。测试缺口说明沿用第 1 轮（AC-1 日志部分，写在 AC-1 的 note 中交 G4 确认）。
