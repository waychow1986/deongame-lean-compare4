// 测试造数入口 /api/test/**（TD-012）：只有服务进程配置了 AIDH_SECRET_TEST_HOOKS_TOKEN 时才注册，且请求头须匹配。
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import type { RoomRuntime } from '../rooms/runtime.js';
import { AppError } from '../rooms/types.js';
import { isCard } from '../engine/poker/cards.js';

const PIECE_TYPES = ['king', 'advisor', 'elephant', 'horse', 'rook', 'cannon', 'pawn'];

export function registerTestHooks(app: FastifyInstance, deps: { db: pg.Pool; runtime: RoomRuntime; check: (req: FastifyRequest) => boolean }): void {
  const { db, runtime } = deps;
  app.register(async (scope) => {
    scope.addHook('onRequest', async (req) => {
      if (!deps.check(req)) throw new AppError(404, 'NOT_FOUND', '未找到');
    });

    scope.put('/api/test/users/:username/balances', {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          properties: { xiangqiRating: { type: 'integer', minimum: 0 }, chips: { type: 'integer' } },
        },
      },
    }, async (req) => {
      const username = (req.params as { username: string }).username;
      const b = req.body as { xiangqiRating?: number; chips?: number };
      const { rows } = await db.query(
        `UPDATE users SET xiangqi_rating = COALESCE($2, xiangqi_rating), chips = COALESCE($3, chips) WHERE username=$1
         RETURNING id, username, xiangqi_rating, chips`,
        [username, b.xiangqiRating ?? null, b.chips ?? null],
      );
      if (!rows.length) throw new AppError(404, 'NOT_FOUND', '用户不存在');
      const id = Number(rows[0].id);
      runtime.chips.set(id, Number(rows[0].chips));
      const room = runtime.roomOfUser(id);
      if (room) runtime.push(room);
      return { id, username: rows[0].username, xiangqiRating: rows[0].xiangqi_rating, chips: Number(rows[0].chips), currentRoom: null, lastNotice: null };
    });

    scope.put('/api/test/rooms/:id/xiangqi/position', {
      schema: {
        body: {
          type: 'object',
          required: ['turn', 'pieces'],
          additionalProperties: false,
          properties: {
            turn: { type: 'string', enum: ['red', 'black'] },
            plyCount: { type: 'integer', minimum: 0, maximum: 299 },
            pieces: {
              type: 'array',
              maxItems: 32,
              items: {
                type: 'object',
                required: ['pos', 'side', 'type', 'hidden'],
                additionalProperties: false,
                properties: {
                  pos: { type: 'string', pattern: '^[a-i][0-9]$' },
                  side: { type: 'string', enum: ['red', 'black'] },
                  type: { type: 'string', enum: PIECE_TYPES },
                  hidden: { type: 'boolean' },
                },
              },
            },
          },
        },
      },
    }, async (req) => {
      const b = req.body as { turn: 'red' | 'black'; plyCount?: number; pieces: Parameters<RoomRuntime['testSetPosition']>[3] };
      const room = await runtime.testSetPosition((req.params as { id: string }).id, b.turn, b.plyCount ?? 0, b.pieces);
      const red = [...room.members.entries()].find(([, s]) => s === 0)?.[0] ?? -1;
      return { room: runtime.view(room, red) };
    });

    scope.put('/api/test/rooms/:id/poker/next-deck', {
      schema: { body: { type: 'object', required: ['cards'], additionalProperties: false, properties: { cards: { type: 'array', maxItems: 52, items: { type: 'string' } } } } },
    }, async (req, reply) => {
      const cards = (req.body as { cards: string[] }).cards;
      if (!cards.every(isCard) || new Set(cards).size !== cards.length) throw new AppError(422, 'VALIDATION_FAILED', '牌面无效或重复', { field: 'cards' });
      await runtime.testNextDeck((req.params as { id: string }).id, cards);
      return reply.status(204).send();
    });

    scope.put('/api/test/rng-seed', {
      schema: { body: { type: 'object', required: ['seed'], additionalProperties: false, properties: { seed: { type: ['integer', 'null'] } } } },
    }, async (req, reply) => {
      runtime.globalSeed = (req.body as { seed: number | null }).seed;
      return reply.status(204).send();
    });

    scope.delete('/api/test/users', {
      schema: { querystring: { type: 'object', required: ['prefix'], properties: { prefix: { type: 'string', minLength: 6 } } } },
    }, async (req) => {
      const prefix = (req.query as { prefix: string }).prefix;
      const like = prefix.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
      const { rows } = await db.query('SELECT id, username FROM users WHERE username LIKE $1', [like]);
      for (const r of rows) {
        const user = { id: Number(r.id), username: r.username as string };
        const room = runtime.roomOfUser(user.id);
        if (room) await runtime.leave(user, room.id).catch(() => undefined);
      }
      const del = await db.query('DELETE FROM users WHERE username LIKE $1', [like]);
      for (const r of rows) runtime.chips.delete(Number(r.id));
      return { deleted: del.rowCount ?? 0 };
    });
  });
}
