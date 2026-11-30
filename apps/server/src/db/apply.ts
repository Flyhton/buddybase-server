import { closeDatabase } from './client.js';

// Der Import von client.ts wendet alle ausstehenden Drizzle-Migrationen an.
console.log('[BuddyBase] Datenbankmigrationen sind angewendet.');
await closeDatabase();
