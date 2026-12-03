import { closeDb, ensureSchema, getDbMode } from "./index.ts";

async function migrate(): Promise<void> {
  try {
    await ensureSchema();
    console.log(`Applied 0001_initial.sql to ${getDbMode()}.`);
  } finally {
    await closeDb();
  }
}

migrate().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
