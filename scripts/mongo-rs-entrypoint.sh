#!/usr/bin/env bash
set -euo pipefail

# Khởi động MongoDB 7 ở chế độ Single-Node Replica Set (rs0) kèm keyFile nội bộ
# để hỗ trợ ACID multi-document transactions (Kho / Đơn hàng / BOM / Sản xuất).
KEYFILE_PATH="/data/db/.rs-keyfile"

if [ ! -f "$KEYFILE_PATH" ]; then
  echo "🔐 [MongoDB RS] Tạo mới keyFile cho Replica Set rs0..."
  openssl rand -base64 756 > "$KEYFILE_PATH"
fi

chmod 400 "$KEYFILE_PATH"
chown 999:999 "$KEYFILE_PATH"

exec docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --keyFile "$KEYFILE_PATH"
