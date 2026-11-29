#!/bin/bash
set -euo pipefail

# t2.nano has 512 MiB of RAM. Swap keeps dnf and the three containers from being OOM-killed.
if [[ ! -f /swapfile ]]; then
  dd if=/dev/zero of=/swapfile bs=1M count=1024
  chmod 600 /swapfile
  mkswap /swapfile
  echo '/swapfile none swap defaults 0 0' >> /etc/fstab
fi
swapon -a

# Amazon Linux 2023 ships curl-minimal. Installing the full curl package conflicts with it and stops this script.
dnf install -y --setopt=install_weak_deps=False docker
systemctl enable --now docker

mkdir -p /usr/local/lib/docker/cli-plugins /opt/task-it-up
curl -fsSL \
  "https://github.com/docker/compose/releases/download/v5.8.0/docker-compose-linux-x86_64" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod 755 /usr/local/lib/docker/cli-plugins/docker-compose
docker compose version
