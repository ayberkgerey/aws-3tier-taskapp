import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import dotenv from "dotenv";
import pg from "pg";
import { createApp, instanceFromEnv } from "../src/app.js";
import { createPool, initSchema } from "../src/db.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(rootDir, ".env") });

const TEST_DATABASE = "taskitup_test";

let pool;
let server;
let baseUrl;
let skipReason;

function adminConfig() {
  const config = {
    host: process.env.PGHOST || "localhost",
    port: process.env.PGPORT ? Number(process.env.PGPORT) : 5432,
    database: "postgres",
    user: process.env.PGUSER,
  };

  if (process.env.PGPASSWORD) {
    config.password = process.env.PGPASSWORD;
  }

  return config;
}

async function connectTestPool() {
  const admin = new pg.Client(adminConfig());

  try {
    await admin.connect();
  } catch (err) {
    skipReason = `PostgreSQL is not reachable (${err.message})`;
    return null;
  }

  try {
    const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [TEST_DATABASE]);
    if (existing.rowCount === 0) {
      await admin.query(`CREATE DATABASE ${TEST_DATABASE}`);
    }
  } finally {
    await admin.end();
  }

  const testPool = createPool({
    ...process.env,
    PGDATABASE: TEST_DATABASE,
  });
  await initSchema(testPool);
  await testPool.query("TRUNCATE tasks RESTART IDENTITY");
  return testPool;
}

before(async () => {
  pool = await connectTestPool();
  if (!pool) {
    return;
  }

  const app = createApp(pool, {
    frontendOrigin: "http://localhost:8080",
    env: blankInstanceEnv(),
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  if (pool) {
    await pool.end();
  }
});

function blankInstanceEnv(overrides = {}) {
  return {
    AWS_REGION: "",
    EC2_INSTANCE_ID: "",
    EC2_INSTANCE_TYPE: "",
    EC2_AVAILABILITY_ZONE: "",
    EC2_PUBLIC_IP: "",
    EC2_PRIVATE_IP: "",
    APP_URL: "",
    VPC_ID: "",
    SUBNET_ID: "",
    SECURITY_GROUP_ID: "",
    ...overrides,
  };
}

function listen(app) {
  const server = app.listen(0, "127.0.0.1");
  return new Promise((resolve) => {
    server.once("listening", () => {
      resolve({
        server,
        url: `http://127.0.0.1:${server.address().port}`,
      });
    });
  });
}

function skipWithoutDatabase(t) {
  if (!pool) {
    t.skip(skipReason);
  }
}

async function api(path, options) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...options?.headers,
    },
  });

  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
}

test("health endpoint reports the database and empty EC2 fields", async (t) => {
  skipWithoutDatabase(t);
  const { status, body } = await api("/health");
  assert.equal(status, 200);
  assert.equal(body.status, "ok");
  assert.deepEqual(body.healthCheck, { method: "GET", path: "/health" });
  assert.deepEqual(body.checks, { api: "ok", database: "ok" });
  assert.deepEqual(body.instance, instanceFromEnv(blankInstanceEnv()));
});

test("health endpoint returns configured EC2 details", async (t) => {
  skipWithoutDatabase(t);
  const env = blankInstanceEnv({
    AWS_REGION: "eu-central-1",
    EC2_INSTANCE_ID: "i-0123456789abcdef0",
    EC2_INSTANCE_TYPE: "t3.micro",
    EC2_AVAILABILITY_ZONE: "eu-central-1a",
    EC2_PUBLIC_IP: "203.0.113.10",
    EC2_PRIVATE_IP: "10.0.1.20",
    APP_URL: "http://203.0.113.10",
    VPC_ID: "vpc-abc123",
    SUBNET_ID: "subnet-abc123",
    SECURITY_GROUP_ID: "sg-abc123",
  });
  const started = await listen(createApp(pool, { env }));

  try {
    const response = await fetch(`${started.url}/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.instance.region, "eu-central-1");
    assert.equal(body.instance.instanceId, "i-0123456789abcdef0");
    assert.equal(body.instance.publicIp, "203.0.113.10");
    assert.equal(body.instance.appUrl, "http://203.0.113.10");
    assert.equal(body.instance.securityGroupId, "sg-abc123");
  } finally {
    await new Promise((resolve, reject) => {
      started.server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test("health endpoint returns 503 when the database check fails", async () => {
  const failingPool = {
    query() {
      throw new Error("connection refused");
    },
  };
  const started = await listen(createApp(failingPool, { env: blankInstanceEnv() }));

  try {
    const response = await fetch(`${started.url}/health`);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.status, "error");
    assert.deepEqual(body.checks, { api: "ok", database: "error" });
  } finally {
    await new Promise((resolve, reject) => {
      started.server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test("creates, lists, completes, and deletes a task", async (t) => {
  skipWithoutDatabase(t);

  const created = await api("/api/tasks", {
    method: "POST",
    body: JSON.stringify({ title: "  Write the API  " }),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.title, "Write the API");
  assert.equal(created.body.completed, false);

  const listed = await api("/api/tasks");
  assert.equal(listed.status, 200);
  assert.equal(listed.body.tasks.length, 1);
  assert.deepEqual(listed.body.stats, { total: 1, completed: 0, pending: 1 });

  const updated = await api(`/api/tasks/${created.body.id}`, {
    method: "PATCH",
    body: JSON.stringify({ completed: true }),
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.completed, true);

  const afterUpdate = await api("/api/tasks");
  assert.deepEqual(afterUpdate.body.stats, { total: 1, completed: 1, pending: 0 });

  const removed = await api(`/api/tasks/${created.body.id}`, { method: "DELETE" });
  assert.equal(removed.status, 204);
  assert.equal(removed.body, null);

  const afterDelete = await api("/api/tasks");
  assert.equal(afterDelete.body.tasks.length, 0);
  assert.deepEqual(afterDelete.body.stats, { total: 0, completed: 0, pending: 0 });
});

test("rejects an empty title and an invalid update", async (t) => {
  skipWithoutDatabase(t);

  const empty = await api("/api/tasks", {
    method: "POST",
    body: JSON.stringify({ title: "   " }),
  });
  assert.equal(empty.status, 400);

  const missing = await api("/api/tasks/999999", {
    method: "PATCH",
    body: JSON.stringify({ completed: true }),
  });
  assert.equal(missing.status, 404);

  const badId = await api("/api/tasks/nope", {
    method: "PATCH",
    body: JSON.stringify({ completed: true }),
  });
  assert.equal(badId.status, 400);

  const badBody = await api("/api/tasks/1", {
    method: "PATCH",
    body: JSON.stringify({ completed: "yes" }),
  });
  assert.equal(badBody.status, 400);

  const missingDelete = await api("/api/tasks/999999", { method: "DELETE" });
  assert.equal(missingDelete.status, 404);
});
