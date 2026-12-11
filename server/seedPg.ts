import 'dotenv/config';
import { initDb, flushDb } from './store';
import { isPgConfigured } from './pgStore';

async function main() {
  if (!isPgConfigured()) {
    console.error('Missing DATABASE_URL in environment or .env');
    process.exit(1);
  }
  const state = await initDb({ forceRefresh: true });
  await flushDb();
  console.log(
    `Neon Postgres synced: ${state.restaurants.length} restaurants, ${state.menuItems.length} menu items, ${state.tables.length} tables/rooms, ${state.orders.length} orders, ${state.users.length} staff users.`,
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
