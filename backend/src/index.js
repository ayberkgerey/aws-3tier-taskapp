import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import { createPool, initSchema } from "./db.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(rootDir, ".env") });

const port = Number(process.env.PORT ?? 3000);
const pool = createPool();
const app = createApp(pool);

try {
  await initSchema(pool);
} catch (err) {
  console.error("Could not connect to PostgreSQL or create the tasks table.");
  console.error(err.message);
  await pool.end();
  process.exit(1);
}

const server = app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});

async function shutdown() {
  server.close();
  await pool.end();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
