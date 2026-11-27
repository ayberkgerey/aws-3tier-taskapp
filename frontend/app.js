function resolveApiBase() {
  const { hostname, port } = window.location;
  const localStaticServer = (hostname === "localhost" || hostname === "127.0.0.1") && port === "8080";
  return localStaticServer ? "http://localhost:3000" : "";
}

const API_BASE = resolveApiBase();

const form = document.querySelector("#task-form");
const titleInput = document.querySelector("#title");
const list = document.querySelector("#task-list");
const message = document.querySelector("#message");
const submitButton = form.querySelector("button[type='submit']");
const statTotal = document.querySelector("#stat-total");
const statCompleted = document.querySelector("#stat-completed");
const statPending = document.querySelector("#stat-pending");

function setMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error", isError);
}

async function request(path, options = {}) {
  let response;

  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        "content-type": "application/json",
        ...options.headers,
      },
    });
  } catch {
    throw new Error(API_BASE ? "Cannot reach the API at http://localhost:3000." : "Cannot reach the API.");
  }

  if (response.status === 204) {
    return null;
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || `Request failed (${response.status}).`);
  }

  return body;
}

function render(data) {
  statTotal.textContent = String(data.stats.total);
  statCompleted.textContent = String(data.stats.completed);
  statPending.textContent = String(data.stats.pending);
  list.replaceChildren();

  if (data.tasks.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No tasks yet.";
    list.append(empty);
    return;
  }

  for (const task of data.tasks) {
    const item = document.createElement("li");
    item.className = task.completed ? "task completed" : "task";

    const title = document.createElement("span");
    title.className = "title";
    title.textContent = task.title;

    const status = document.createElement("span");
    status.className = "status";
    status.textContent = task.completed ? "Completed" : "Pending";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "ghost";
    toggle.textContent = task.completed ? "Reopen" : "Complete";
    toggle.addEventListener("click", () => changeTask(task.id, !task.completed));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "danger";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => removeTask(task.id));

    item.append(title, status, toggle, remove);
    list.append(item);
  }
}

async function loadTasks() {
  const data = await request("/api/tasks");
  render(data);
}

async function changeTask(id, completed) {
  try {
    await request(`/api/tasks/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ completed }),
    });
    await loadTasks();
    setMessage(completed ? "Task completed." : "Task reopened.");
  } catch (err) {
    setMessage(err.message, true);
  }
}

async function removeTask(id) {
  try {
    await request(`/api/tasks/${id}`, { method: "DELETE" });
    await loadTasks();
    setMessage("Task deleted.");
  } catch (err) {
    setMessage(err.message, true);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = titleInput.value.trim();

  if (!title) {
    setMessage("Title is required.", true);
    return;
  }

  submitButton.disabled = true;

  try {
    await request("/api/tasks", {
      method: "POST",
      body: JSON.stringify({ title }),
    });
    titleInput.value = "";
    await loadTasks();
    setMessage("Task added.");
  } catch (err) {
    setMessage(err.message, true);
  } finally {
    submitButton.disabled = false;
    titleInput.focus();
  }
});

function runtimeRow(label, value, tone) {
  const group = document.createElement("div");
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  term.textContent = label;
  detail.textContent = value;
  if (tone) {
    detail.className = tone;
  }
  group.append(term, detail);
  return group;
}

function shown(value) {
  return value ? value : "Not set";
}

function renderRuntime(health) {
  const runtimeList = document.querySelector("#runtime-list");
  const apiOk = health?.checks?.api === "ok";
  const databaseOk = health?.checks?.database === "ok";
  const instance = health?.instance ?? {};
  const fields = [
    ["API", apiOk ? "ok" : "unreachable", apiOk ? "value-ok" : "value-bad"],
    ["Database", databaseOk ? "ok" : "error", databaseOk ? "value-ok" : "value-bad"],
    ["Health check", health?.healthCheck ? `${health.healthCheck.method} ${health.healthCheck.path}` : "GET /health"],
    ["Region", shown(instance.region), instance.region ? "" : "value-empty"],
    ["Instance ID", shown(instance.instanceId), instance.instanceId ? "" : "value-empty"],
    ["Instance type", shown(instance.instanceType), instance.instanceType ? "" : "value-empty"],
    ["Availability zone", shown(instance.availabilityZone), instance.availabilityZone ? "" : "value-empty"],
    ["Public IP", shown(instance.publicIp), instance.publicIp ? "" : "value-empty"],
    ["Private IP", shown(instance.privateIp), instance.privateIp ? "" : "value-empty"],
    ["Application URL", shown(instance.appUrl), instance.appUrl ? "" : "value-empty"],
    ["VPC", shown(instance.vpcId), instance.vpcId ? "" : "value-empty"],
    ["Subnet", shown(instance.subnetId), instance.subnetId ? "" : "value-empty"],
    ["Security group", shown(instance.securityGroupId), instance.securityGroupId ? "" : "value-empty"],
  ];

  runtimeList.replaceChildren(
    ...fields.map(([label, value, tone]) => runtimeRow(label, value, tone)),
  );
}

async function loadRuntime() {
  try {
    const response = await fetch(`${API_BASE}/health`);
    const health = await response.json();
    renderRuntime(health);
  } catch {
    renderRuntime(null);
  }
}

loadTasks().catch((err) => {
  setMessage(err.message, true);
});

loadRuntime();
