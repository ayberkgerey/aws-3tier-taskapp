import pg from "pg";

const { Pool } = pg;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tasks (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tasks_title_not_blank CHECK (length(trim(title)) > 0)
);
`;

export function createPool(env = process.env) {
  const config = {
    host: env.PGHOST || "localhost",
    port: env.PGPORT ? Number(env.PGPORT) : 5432,
    database: env.PGDATABASE,
    user: env.PGUSER,
  };

  if (env.PGPASSWORD) {
    config.password = env.PGPASSWORD;
  }

  return new Pool(config);
}

export async function initSchema(pool) {
  await pool.query(SCHEMA_SQL);
}

function mapTask(row) {
  return {
    id: row.id,
    title: row.title,
    completed: row.completed,
    createdAt: row.created_at,
  };
}

export async function listTasks(pool) {
  const result = await pool.query(
    `SELECT id, title, completed, created_at
     FROM tasks
     ORDER BY created_at DESC, id DESC`,
  );

  return result.rows.map(mapTask);
}

export function statsFromTasks(tasks) {
  const total = tasks.length;
  const completed = tasks.filter((task) => task.completed).length;

  return {
    total,
    completed,
    pending: total - completed,
  };
}

export async function createTask(pool, title) {
  const result = await pool.query(
    `INSERT INTO tasks (title)
     VALUES ($1)
     RETURNING id, title, completed, created_at`,
    [title],
  );

  return mapTask(result.rows[0]);
}

export async function updateTaskCompleted(pool, id, completed) {
  const result = await pool.query(
    `UPDATE tasks
     SET completed = $2
     WHERE id = $1
     RETURNING id, title, completed, created_at`,
    [id, completed],
  );

  return result.rows[0] ? mapTask(result.rows[0]) : null;
}

export async function deleteTask(pool, id) {
  const result = await pool.query("DELETE FROM tasks WHERE id = $1", [id]);
  return result.rowCount > 0;
}
