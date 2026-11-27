#!/bin/bash
set -euo pipefail

APP_DIR=/opt/task-it-up
cd "$APP_DIR"

if [[ ! -f .env ]]; then
  echo "Missing ${APP_DIR}/.env. Create it on the instance before deploying."
  exit 1
fi

if [[ -z "${FRONTEND_IMAGE:-}" || -z "${BACKEND_IMAGE:-}" ]]; then
  echo "FRONTEND_IMAGE and BACKEND_IMAGE are required."
  exit 1
fi

cat > images.env <<EOF
FRONTEND_IMAGE=${FRONTEND_IMAGE}
BACKEND_IMAGE=${BACKEND_IMAGE}
EOF

if [[ -s ghcr-token && -s ghcr-user ]]; then
  tr -d '\n' < ghcr-token | docker login ghcr.io --username "$(tr -d '\n' < ghcr-user)" --password-stdin
fi

# Never run docker compose down -v. The named volume pgdata holds the tasks.
docker compose --env-file .env --env-file images.env pull frontend backend
docker compose --env-file .env --env-file images.env up -d

for _ in 1 2 3 4 5 6; do
  if curl -fsS http://127.0.0.1/health >/dev/null; then
    echo "Health check passed for ${FRONTEND_IMAGE} and ${BACKEND_IMAGE}."
    exit 0
  fi
  sleep 5
done

echo "Health check failed."
docker compose --env-file .env --env-file images.env ps
docker compose --env-file .env --env-file images.env logs --tail 40 frontend backend
exit 1
