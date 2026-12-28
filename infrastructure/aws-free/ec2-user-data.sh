#!/usr/bin/env bash
set -euo pipefail

# Automated Ubuntu 24.04 bootstrap for AWS Free Tier EC2 (t2.micro / t3.micro)
apt-get update -y
apt-get install -y curl git sqlite3 debian-keyring debian-archive-keyring apt-transport-https

# Install Node.js 24 LTS (includes built-in node:sqlite!)
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs

# Install Caddy for automatic free Let's Encrypt HTTPS
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
apt-get update -y
apt-get install -y caddy

# Prepare app directory + 1GB swapfile (recommended safety net on 1GB Free Tier RAM)
mkdir -p /opt/shasthra-command/data
chown -R ubuntu:ubuntu /opt/shasthra-command

if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "Bootstrap complete. Node version: $(node -v)"
