// 连接池：只从注入的 AIDH_DEP_POSTGRES_* 读取连接信息；可选 DB_SCHEMA 只影响 search_path（集成测试隔离）。
import pg from 'pg';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Db = pg.Pool;

export function createPool(schema = process.env.DB_SCHEMA || 'public'): pg.Pool {
  const addr = process.env.AIDH_DEP_POSTGRES_ADDRESS ?? '';
  const i = addr.lastIndexOf(':');
  const host = i > 0 ? addr.slice(0, i) : addr || 'localhost';
  const port = i > 0 ? Number(addr.slice(i + 1)) : 5432;
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('invalid DB_SCHEMA');
  return new pg.Pool({
    host,
    port,
    database: process.env.AIDH_DEP_POSTGRES_DATABASE,
    user: process.env.AIDH_DEP_POSTGRES_USERNAME,
    password: process.env.AIDH_DEP_POSTGRES_PASSWORD,
    max: 10,
    options: schema === 'public' ? undefined : `-c search_path=${schema}`,
  });
}

function migrationsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // 源码运行：server/db/migrations；编译后：dist/server/db → 仓库/镜像中的 server/db/migrations
  const candidates = [path.join(here, 'migrations'), path.resolve(here, '../../../server/db/migrations')];
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error('migrations directory not found');
  return found;
}

export async function migrate(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727001)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name as string));
    const dir = migrationsDir();
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(path.join(dir, f), 'utf8'));
        await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => undefined);
    client.release();
  }
}
