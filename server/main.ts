// 服务入口：迁移 → 恢复房间 → 监听。
import { createPool, migrate } from './db/pool.js';
import { buildApp } from './http/app.js';

async function main(): Promise<void> {
  const db = createPool();
  await migrate(db);
  const { app, runtime } = await buildApp({ db, testHooksToken: process.env.AIDH_SECRET_TEST_HOOKS_TOKEN || undefined });
  await runtime.load();
  const port = Number(process.env.PORT || 8080);
  await app.listen({ port, host: '0.0.0.0' });
  const shutdown = () => {
    app.close().finally(() => db.end().finally(() => process.exit(0)));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.log(JSON.stringify({ level: 'fatal', time: Date.now(), msg: 'startup failed', err: { message: String((err as Error)?.message ?? err) } }));
  process.exit(1);
});
