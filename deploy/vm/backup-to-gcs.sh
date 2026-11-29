#!/usr/bin/env bash
# SQLite 線上備份並上傳到 Dualplate 自己專案的備份 bucket（gs://dualplate-511819-backups/dualplate/，35 天後自動刪除）。
# 裝在 /usr/local/sbin/dualplate-backup；每日由 /etc/cron.d/dualplate-backup 執行，每次發布前也由 dualplate-deploy 執行。
# 用伺服器已有的 rclone 和 gcs-backup-sa.json；這個服務帳號只能新增和讀取，不能覆寫或刪除備份。
set -euo pipefail
ROOT=/srv/apps/dualplate
BUCKET="${BACKUP_BUCKET:-dualplate-511819-backups}"
KEY="${GCS_KEY_FILE:-/srv/infra/secrets/gcs-backup-sa.json}"
if [[ ! -f "$ROOT/data/app.sqlite" ]]; then
  printf 'No database exists; backup cannot run.\n' >&2
  exit 2
fi
[[ -s "$KEY" ]] || { printf 'Backup service account key missing.\n' >&2; exit 2; }
cd "$ROOT"
result="$(docker compose --env-file "$ROOT/deploy.env" -f "$ROOT/compose.yaml" run --rm --no-deps api npm run backup)" || { printf 'SQLite backup failed.\n' >&2; exit 3; }
# 備份程式印出的是容器內的路徑（/srv/dualplate/backups/…），主機上的同一個檔在 $ROOT/backups/
inner="$(printf '%s\n' "$result" | sed -n 's/^備份完成：\([^；]*\).*/\1/p' | tail -1)"
name="$(basename "${inner:-none}")"
file="$ROOT/backups/$name"
if [[ "$inner" != /srv/dualplate/backups/app-*.sqlite || "$name" == */* || ! -s "$file" ]]; then
  printf 'SQLite backup output invalid.\n' >&2
  exit 4
fi
target="dualplate/$(date -u +%Y/%m/%d)/$(basename "$file")"
rclone copyto "$file" ":gcs:${BUCKET}/${target}" \
  --gcs-service-account-file "$KEY" --gcs-bucket-policy-only --gcs-no-check-bucket \
  || { printf 'Cloud Storage upload failed.\n' >&2; exit 5; }
printf 'Backup uploaded: %s\n' "$target"
