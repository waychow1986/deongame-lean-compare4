// Fastify 应用：REST /api、Socket.IO 推送、静态前端、测试造数入口（TD-012）。
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import type pg from 'pg';
import { Server as IOServer } from 'socket.io';
import type { Me } from '../../shared/types.js';
import { hashPassword, newToken, tokenHash, verifyPassword } from '../db/auth.js';
import { RoomRuntime, type UserRef } from '../rooms/runtime.js';
import { AppError } from '../rooms/types.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: UserRef;
  }
}

export interface AppOptions {
  db: pg.Pool;
  logger?: boolean;
  /** 日志输出目标（缺省为标准输出）；测试用它读取日志内容。 */
  logStream?: { write(msg: string): void };
  testHooksToken?: string;
  staticDir?: string;
}

const SESSION_DAYS = 30;

function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; runtime: RoomRuntime; io: IOServer }> {
  const { db } = opts;
  const app = Fastify({
    trustProxy: true,
    logger:
      opts.logger === false
        ? false
        : {
            level: process.env.LOG_LEVEL || 'info',
            formatters: { level: (label: string) => ({ level: label }) },
            redact: ['req.headers.cookie', 'req.headers["x-test-hooks-token"]', 'res.headers["set-cookie"]', '*.password'],
            ...(opts.logStream ? { stream: opts.logStream } : {}),
          },
  });
  const runtime = new RoomRuntime(db);
  runtime.onError = (e) => app.log.error({ err: e }, 'bot action failed');

  // ---------- 会话 ----------
  async function userFromToken(token: string | null): Promise<UserRef | null> {
    if (!token) return null;
    const { rows } = await db.query(
      `UPDATE sessions s SET last_seen_at = now() FROM users u
        WHERE s.token_hash=$1 AND u.id = s.user_id AND s.last_seen_at > now() - interval '${SESSION_DAYS} days'
        RETURNING u.id, u.username`,
      [tokenHash(token)],
    );
    return rows.length ? { id: Number(rows[0].id), username: rows[0].username } : null;
  }

  async function requireUser(req: FastifyRequest): Promise<UserRef> {
    const u = await userFromToken(parseCookie(req.headers.cookie, 'sid'));
    if (!u) throw new AppError(401, 'UNAUTHENTICATED', '请先登录');
    req.user = u;
    return u;
  }

  async function meOf(user: UserRef, consumeNotice = true): Promise<Me> {
    const { rows } = await db.query('SELECT id, username, xiangqi_rating, chips FROM users WHERE id=$1', [user.id]);
    if (!rows.length) throw new AppError(401, 'UNAUTHENTICATED', '请先登录');
    const room = runtime.roomOfUser(user.id);
    const notice = !consumeNotice ? { rows: [] as { room_id: string }[] } : await db.query(
      `UPDATE xiangqi_games SET notice_pending_user_id = NULL
        WHERE id = (SELECT id FROM xiangqi_games WHERE notice_pending_user_id=$1 ORDER BY ended_at DESC LIMIT 1)
        RETURNING room_id`,
      [user.id],
    );
    return {
      id: Number(rows[0].id),
      username: rows[0].username,
      xiangqiRating: rows[0].xiangqi_rating,
      chips: Number(rows[0].chips),
      currentRoom: room ? { id: room.id, game: room.game, mode: room.mode, status: room.status } : null,
      lastNotice: notice.rows.length ? { kind: 'xiangqi_void_opponent_left', roomId: notice.rows[0].room_id } : null,
    };
  }

  // ---------- 错误映射 ----------
  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof AppError) {
      req.log.info({ code: err.code }, 'request rejected');
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, ...err.extra } });
    }
    const e = err as { validation?: { instancePath?: string; params?: { missingProperty?: string } }[]; statusCode?: number; code?: string; message?: string };
    if (e.validation) {
      const v = e.validation[0];
      const field = (v?.params?.missingProperty ?? v?.instancePath?.replace(/^\//, '')) || undefined;
      return reply.status(400).send({ error: { code: 'VALIDATION_FAILED', message: '请求内容不正确', field } });
    }
    if (e.statusCode === 415 || e.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      return reply.status(415).send({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: '请求须为 JSON' } });
    }
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: { code: 'VALIDATION_FAILED', message: '请求内容不正确' } });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: '服务暂时出错，请稍后重试' } });
  });

  app.addHook('preValidation', async (req) => {
    if (req.method === 'POST' && req.url.startsWith('/api/')) {
      const ct = req.headers['content-type'] ?? '';
      if (!ct.startsWith('application/json')) throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求须为 JSON');
    }
  });

  app.get('/healthz', async (_req, reply) => {
    try {
      await db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return reply.status(503).send({ status: 'unavailable' });
    }
  });

  // ---------- 账号 ----------
  const credsSchema = {
    body: {
      type: 'object',
      required: ['username', 'password'],
      additionalProperties: false,
      properties: { username: { type: 'string' }, password: { type: 'string' } },
    },
  };

  function checkCreds(body: { username: string; password: string }): { username: string; password: string } {
    const username = body.username.trim();
    if (!username) throw new AppError(400, 'VALIDATION_FAILED', '请输入用户名', { field: 'username' });
    if (username.length > 32) throw new AppError(400, 'VALIDATION_FAILED', '用户名长度须为 1～32 个字符', { field: 'username' });
    if (!body.password) throw new AppError(400, 'VALIDATION_FAILED', '请输入密码', { field: 'password' });
    if (body.password.length > 128) throw new AppError(400, 'VALIDATION_FAILED', '密码长度须为 1～128 个字符', { field: 'password' });
    return { username, password: body.password };
  }

  app.post('/api/auth/register', { schema: credsSchema }, async (req, reply) => {
    const { username, password } = checkCreds(req.body as { username: string; password: string });
    const hash = await hashPassword(password);
    const r = await db.query('INSERT INTO users(username, password_hash) VALUES ($1,$2) ON CONFLICT (username) DO NOTHING RETURNING id, username', [username, hash]);
    if (!r.rows.length) throw new AppError(409, 'USERNAME_TAKEN', '用户名已被占用', { field: 'username' });
    const user = { id: Number(r.rows[0].id), username };
    return reply.status(201).send({ user: await meOf(user) });
  });

  app.post('/api/auth/login', { schema: credsSchema }, async (req, reply) => {
    const { username, password } = checkCreds(req.body as { username: string; password: string });
    const { rows } = await db.query('SELECT id, username, password_hash FROM users WHERE username=$1', [username]);
    if (!rows.length || !(await verifyPassword(password, rows[0].password_hash))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', '用户名或密码错误');
    }
    const token = newToken();
    await db.query('INSERT INTO sessions(token_hash, user_id) VALUES ($1,$2)', [tokenHash(token), rows[0].id]);
    const secure = req.protocol === 'https' ? '; Secure' : '';
    reply.header('set-cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/${secure}`);
    // 登录响应不读取通知：作废对局的通知留给进入大厅时的 GET /api/me 读取并显示（FR-041A、FR-042）
    return { user: await meOf({ id: Number(rows[0].id), username: rows[0].username }, false) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = parseCookie(req.headers.cookie, 'sid');
    if (token) await db.query('DELETE FROM sessions WHERE token_hash=$1', [tokenHash(token)]);
    reply.header('set-cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return reply.status(204).send();
  });

  app.get('/api/me', async (req) => meOf(await requireUser(req)));

  // ---------- 房间 ----------
  const uuidParam = { type: 'object', properties: { id: { type: 'string', pattern: '^[0-9a-f-]{36}$' } } };
  const emptyBody = { type: 'object', additionalProperties: false, properties: {} };

  app.get('/api/rooms', { schema: { querystring: { type: 'object', required: ['game'], properties: { game: { type: 'string', enum: ['xiangqi', 'poker'] } } } } }, async (req) => {
    await requireUser(req);
    return { rooms: runtime.listRooms((req.query as { game: 'xiangqi' | 'poker' }).game) };
  });

  app.post(
    '/api/rooms',
    {
      schema: {
        body: {
          type: 'object',
          required: ['game'],
          additionalProperties: false,
          properties: { game: { type: 'string', enum: ['xiangqi', 'poker'] }, mode: { type: 'string', enum: ['pvp', 'ai'] } },
        },
      },
    },
    async (req, reply) => {
      const user = await requireUser(req);
      const b = req.body as { game: 'xiangqi' | 'poker'; mode?: 'pvp' | 'ai' };
      if (b.game === 'xiangqi' && !b.mode) throw new AppError(400, 'VALIDATION_FAILED', '缺少对战方式', { field: 'mode' });
      const room = await runtime.create(user, b.game, b.game === 'poker' ? 'table' : b.mode!);
      return reply.status(201).send({ room: runtime.view(room, user.id) });
    },
  );

  app.post('/api/rooms/:id/join', { schema: { params: uuidParam, body: emptyBody } }, async (req) => {
    const user = await requireUser(req);
    const room = await runtime.join(user, (req.params as { id: string }).id);
    return { room: runtime.view(room, user.id) };
  });

  app.get('/api/rooms/:id', { schema: { params: uuidParam } }, async (req) => {
    const user = await requireUser(req);
    const room = runtime.getRoom((req.params as { id: string }).id);
    if (!room.members.has(user.id)) throw new AppError(403, 'NOT_A_MEMBER', '你不在这个房间中');
    return { room: runtime.view(room, user.id) };
  });

  app.post('/api/rooms/:id/leave', { schema: { params: uuidParam, body: emptyBody } }, async (req) => {
    const user = await requireUser(req);
    const room = await runtime.leave(user, (req.params as { id: string }).id);
    return { room: room ? runtime.view(room, user.id) : null };
  });

  app.post(
    '/api/rooms/:id/xiangqi/move',
    {
      schema: {
        params: uuidParam,
        body: {
          type: 'object',
          required: ['from', 'to'],
          additionalProperties: false,
          properties: { from: { type: 'string', pattern: '^[a-i][0-9]$' }, to: { type: 'string', pattern: '^[a-i][0-9]$' } },
        },
      },
    },
    async (req) => {
      const user = await requireUser(req);
      const b = req.body as { from: string; to: string };
      const room = await runtime.xqMove(user, (req.params as { id: string }).id, b.from, b.to);
      return { room: runtime.view(room, user.id) };
    },
  );

  app.post('/api/rooms/:id/xiangqi/resign', { schema: { params: uuidParam, body: emptyBody } }, async (req) => {
    const user = await requireUser(req);
    const room = await runtime.xqResign(user, (req.params as { id: string }).id);
    return { room: runtime.view(room, user.id) };
  });

  app.post('/api/rooms/:id/poker/start', { schema: { params: uuidParam, body: emptyBody } }, async (req) => {
    const user = await requireUser(req);
    const room = await runtime.pokerStart(user, (req.params as { id: string }).id);
    return { room: runtime.view(room, user.id) };
  });

  app.post(
    '/api/rooms/:id/poker/action',
    {
      schema: {
        params: uuidParam,
        body: {
          type: 'object',
          required: ['action'],
          additionalProperties: false,
          properties: { action: { type: 'string', enum: ['fold', 'check', 'call', 'raise', 'allin'] }, amount: {} },
        },
      },
    },
    async (req) => {
      const user = await requireUser(req);
      const b = req.body as { action: 'fold' | 'check' | 'call' | 'raise' | 'allin'; amount?: unknown };
      if (b.action === 'raise' && (typeof b.amount !== 'number' || !Number.isInteger(b.amount) || b.amount <= 0)) {
        throw new AppError(422, 'INVALID_AMOUNT', '加注金额须为正整数', { field: 'amount' });
      }
      const room = await runtime.pokerAction(user, (req.params as { id: string }).id, { action: b.action, amount: b.amount as number | undefined });
      return { room: runtime.view(room, user.id) };
    },
  );

  app.post('/api/rooms/:id/poker/bots', { schema: { params: uuidParam, body: emptyBody } }, async (req, reply) => {
    const user = await requireUser(req);
    const room = await runtime.pokerAddBot(user, (req.params as { id: string }).id);
    return reply.status(201).send({ room: runtime.view(room, user.id) });
  });

  app.delete('/api/rooms/:id/poker/bots/:seat', async (req) => {
    const user = await requireUser(req);
    const p = req.params as { id: string; seat: string };
    const seat = Number(p.seat);
    if (!Number.isInteger(seat) || seat < 0 || seat > 8) throw new AppError(404, 'NOT_FOUND', '该座位不是电脑');
    const room = await runtime.pokerRemoveBot(user, p.id, seat);
    return { room: runtime.view(room, user.id) };
  });

  // ---------- 测试造数入口（仅配置了测试机密时） ----------
  const hookToken = opts.testHooksToken;
  if (hookToken) {
    const { registerTestHooks } = await import('./testHooks.js');
    registerTestHooks(app, { db, runtime, check: (req: FastifyRequest) => tokenMatches(req.headers['x-test-hooks-token'], hookToken) });
  }

  // ---------- 静态前端 ----------
  const here = path.dirname(fileURLToPath(import.meta.url));
  const staticDir = opts.staticDir ?? [path.resolve(here, '../../web'), path.resolve(here, '../../dist/web')].find((d) => existsSync(path.join(d, 'index.html')));
  if (staticDir) {
    await app.register(fastifyStatic, { root: staticDir, wildcard: true });
  }
  app.setNotFoundHandler((req, reply: FastifyReply) => {
    if (req.url.startsWith('/api/') || req.url.startsWith('/socket.io') || req.method !== 'GET' || !staticDir) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: '未找到' } });
    }
    return reply.sendFile('index.html');
  });

  // ---------- 实时推送 ----------
  const io = new IOServer(app.server, { serveClient: false });
  io.use(async (socket, next) => {
    try {
      const u = await userFromToken(parseCookie(socket.handshake.headers.cookie, 'sid'));
      if (!u) return next(new Error('UNAUTHENTICATED'));
      socket.data.user = u;
      next();
    } catch {
      next(new Error('UNAUTHENTICATED'));
    }
  });
  io.on('connection', (socket) => {
    const u = socket.data.user as UserRef;
    socket.join(`user:${u.id}`);
    socket.join('lobby');
    runtime.setOnline(u.id, 1);
    socket.on('disconnect', () => runtime.setOnline(u.id, -1));
  });
  runtime.emitter = {
    toUser: (id, ev, payload) => {
      if (ev !== 'me:changed') {
        io.to(`user:${id}`).emit(ev, payload);
        return;
      }
      db.query('SELECT username FROM users WHERE id=$1', [id])
        .then(async (r) => {
          if (r.rows.length) io.to(`user:${id}`).emit(ev, await meOf({ id, username: r.rows[0].username }, false));
        })
        .catch((e) => app.log.error({ err: e }, 'me:changed push failed'));
    },
    toLobby: (ev, payload) => io.to('lobby').emit(ev, payload),
  };
  app.addHook('onClose', async () => {
    runtime.stop();
    io.close();
  });

  return { app, runtime, io };
}

function tokenMatches(header: unknown, token: string): boolean {
  if (typeof header !== 'string') return false;
  const a = Buffer.from(header);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
