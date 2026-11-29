// 集成测试夹具：在 dev 实例中建独立 schema，进程内以随机端口启动服务，结束时删除 schema。
import { createPool, migrate } from '../../server/db/pool.js';
import { buildApp } from '../../server/http/app.js';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { RoomRuntime } from '../../server/rooms/runtime.js';

export interface Harness {
  base: string;
  app: FastifyInstance;
  runtime: RoomRuntime;
  db: pg.Pool;
  token: string;
  close: () => Promise<void>;
}

export async function startHarness(opts: { logStream?: { write(msg: string): void } } = {}): Promise<Harness> {
  const schema = `it_${Date.now().toString(36)}_${process.pid}_${Math.floor(Math.random() * 1e6)}`;
  const admin = createPool('public');
  await admin.query(`CREATE SCHEMA ${schema}`);
  const db = createPool(schema);
  await migrate(db);
  const token = 'it-hooks-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const { app, runtime } = await buildApp({ db, logger: !!opts.logStream, logStream: opts.logStream, testHooksToken: token });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    app,
    runtime,
    db,
    token,
    close: async () => {
      await app.close();
      await db.end();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    },
  };
}

export class Client {
  cookie = '';
  constructor(private base: string) {}

  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
    const res = await fetch(this.base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  post = (p: string, b: unknown = {}) => this.req('POST', p, b);
  get = (p: string) => this.req('GET', p);
}

let n = 0;
export async function newUser(base: string, prefix = 'u'): Promise<{ c: Client; name: string; id: number }> {
  const name = `${prefix}_${Date.now().toString(36)}_${n++}`;
  const c = new Client(base);
  const r = await c.post('/api/auth/register', { username: name, password: 'pw-123456' });
  if (r.status !== 201) throw new Error('register failed ' + JSON.stringify(r.body));
  const l = await c.post('/api/auth/login', { username: name, password: 'pw-123456' });
  if (l.status !== 200) throw new Error('login failed');
  return { c, name, id: l.body.user.id };
}
