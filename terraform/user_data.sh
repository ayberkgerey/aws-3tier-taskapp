#!/bin/bash
set -euo pipefail

dnf install -y docker curl
systemctl enable --now docker

mkdir -p /usr/local/lib/docker/cli-plugins /opt/task-it-up
curl -fsSL \
  "https://github.com/docker/compose/releases/download/v5.8.0/docker-compose-linux-x86_64" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod 755 /usr/local/lib/docker/cli-plugins/docker-compose
docker compose version
