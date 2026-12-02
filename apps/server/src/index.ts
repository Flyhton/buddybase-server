import { buildApp } from './app.js';
import { config } from './config.js';
import { repairApprovedFriendRooms } from './friendships.js';

const app = await buildApp();

await app.listen({ port: config.port, host: config.host });
console.log(`[BuddyBase] Server läuft auf http://localhost:${config.port}`);

// Einmalige Selbstheilung: freigegebene Freundschaften ohne DM-Raum nachziehen.
void repairApprovedFriendRooms()
  .then((repaired) => { if (repaired > 0) console.log(`[BuddyBase] ${repaired} fehlende Freundschafts-Räume repariert.`); })
  .catch((error) => console.error('[BuddyBase] Raum-Reparatur fehlgeschlagen:', error));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
