import express from "express";
import cors from "cors";
import {
  createTask,
  deleteTask,
  listTasks,
  statsFromTasks,
  updateTaskCompleted,
} from "./db.js";
import { validateCompleted, validateTitle } from "./validate.js";

function parseTaskId(value) {
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function envValue(env, key) {
  const value = env[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function instanceFromEnv(env = process.env) {
  return {
    region: envValue(env, "AWS_REGION"),
    instanceId: envValue(env, "EC2_INSTANCE_ID"),
    instanceType: envValue(env, "EC2_INSTANCE_TYPE"),
    availabilityZone: envValue(env, "EC2_AVAILABILITY_ZONE"),
    publicIp: envValue(env, "EC2_PUBLIC_IP"),
    privateIp: envValue(env, "EC2_PRIVATE_IP"),
    appUrl: envValue(env, "APP_URL"),
    vpcId: envValue(env, "VPC_ID"),
    subnetId: envValue(env, "SUBNET_ID"),
    securityGroupId: envValue(env, "SECURITY_GROUP_ID"),
  };
}

export function createApp(pool, options = {}) {
  const runtimeEnv = options.env ?? process.env;
  const origin = options.frontendOrigin ?? runtimeEnv.FRONTEND_ORIGIN ?? "http://localhost:8080";
  const app = express();

  app.use(cors({ origin }));
  app.use(express.json());

  app.get("/health", async (_req, res) => {
    const instance = instanceFromEnv(runtimeEnv);

    try {
      await pool.query("SELECT 1");
      res.json({
        status: "ok",
        healthCheck: { method: "GET", path: "/health" },
        checks: { api: "ok", database: "ok" },
        instance,
      });
    } catch {
      res.status(503).json({
        status: "error",
        healthCheck: { method: "GET", path: "/health" },
        checks: { api: "ok", database: "error" },
        instance,
      });
    }
  });

  app.get("/api/tasks", async (_req, res, next) => {
    try {
      const tasks = await listTasks(pool);
      res.json({ tasks, stats: statsFromTasks(tasks) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/tasks", async (req, res, next) => {
    try {
      const error = validateTitle(req.body?.title);
      if (error) {
        return res.status(400).json({ error });
      }

      const task = await createTask(pool, req.body.title.trim());
      res.status(201).json(task);
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/tasks/:id", async (req, res, next) => {
    try {
      const id = parseTaskId(req.params.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid task id." });
      }

      const error = validateCompleted(req.body?.completed);
      if (error) {
        return res.status(400).json({ error });
      }

      const task = await updateTaskCompleted(pool, id, req.body.completed);
      if (!task) {
        return res.status(404).json({ error: "Task not found." });
      }

      res.json(task);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/tasks/:id", async (req, res, next) => {
    try {
      const id = parseTaskId(req.params.id);
      if (!id) {
        return res.status(400).json({ error: "Invalid task id." });
      }

      const deleted = await deleteTask(pool, id);
      if (!deleted) {
        return res.status(404).json({ error: "Task not found." });
      }

      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.use((err, _req, res, _next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Request body must be JSON." });
    }

    console.error(err.message);
    res.status(500).json({ error: "Internal server error." });
  });

  return app;
}
