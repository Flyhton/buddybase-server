import { buildApp } from './app.js';
import { config } from './config.js';

const app = await buildApp();

await app.listen({ port: config.port, host: config.host });
console.log(`[BuddyBase] Server läuft auf http://localhost:${config.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
