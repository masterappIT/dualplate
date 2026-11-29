# 主伺服器位置整理方案（2026-11-30，已完成）

目標：Dualplate 在 `masterapp-prod` 上的位置跟公司規範（MasterApp-infra README）一致：產品設定放 `/srv/apps/<產品>/`，Caddy 站點檔只放 `/srv/infra/sites/`，部署腳本放 `/usr/local/sbin/<產品>-deploy`。

## 唯讀檢查結果（2026-11-29 21:59 UTC）

- `/srv/dualplate/` 不是獨立磁碟，和 `/`、`/srv/apps/` 同一個分區（`/dev/vda1`）。搬目錄只是改名，不用複製資料，SQLite 檔的 inode 不變。
- 大小：`data/` 14MB、`backups/` 341MB（7 天）、`download/`（APK）163MB、`logs/` 32KB。
- 伺服器上的 `deploy.sh`、`rollback.sh`、`refresh-env.sh`、`backup-to-gcs.sh`、forced command、cron 檔和 repo 現版完全相同；`compose.yaml` 等於 `200a8f2`。
- 三個舊備份檔都和 git 某個版本逐字相同：`compose.yaml.bak-20261123` = `91cf69b`，`compose.yaml.prev-20261115` = `1c4167d`，`dualplate.caddy.prev-20261020` = `1c4167d`。
- 兩份 `dualplate.caddy` 內容相同，等於 repo 的 `deploy/vm/dualplate.caddy`。
- 伺服器上提到 `/srv/dualplate` 的地方：`/etc/sudoers.d/dualplate-deploy`、`/etc/cron.d/dualplate-backup`、`/usr/local/bin/dualplate-deploy-ssh`，以及 **MasterApp-infra 的 `/srv/infra/secrets-files.conf` 第 13–14 行**（每日 19:45 UTC 加密備份 `app.env`、`deploy.env`）。該清單已有 `/srv/apps/*/app.env`、`/srv/apps/*/deploy.env`，搬家後會自動包括 Dualplate；第 13–14 行要由 MasterApp-infra 刪除，否則當晚會報「No file matched」。
- `deploy-production.yml` 沒有 `paths-ignore`：**任何推送 main 都會部署**。

## 第 1、2 項：搬到 `/srv/apps/dualplate/`，腳本搬到 `/usr/local/sbin/`（同一次維護做）

新位置：

| 現在 | 之後 |
|---|---|
| `/srv/dualplate/`（compose、env、data、backups、logs、download、lock） | `/srv/apps/dualplate/`（內容不變） |
| `/srv/dualplate/deploy.sh` | `/usr/local/sbin/dualplate-deploy` |
| `/srv/dualplate/rollback.sh` | `/usr/local/sbin/dualplate-rollback` |
| `/srv/dualplate/refresh-env.sh` | `/usr/local/sbin/dualplate-refresh-env` |
| `/srv/dualplate/backup-to-gcs.sh` | `/usr/local/sbin/dualplate-backup` |
| `/usr/local/bin/dualplate-deploy-ssh` | 名稱不變，內容改呼叫 `/usr/local/sbin/dualplate-deploy` |
| `/etc/sudoers.d/dualplate-deploy` | 名稱不變，允許的指令改為 `/usr/local/sbin/dualplate-deploy` |
| `/etc/cron.d/dualplate-backup` | 名稱和時間不變，改呼叫 `/usr/local/sbin/dualplate-backup`，記錄寫到 `/srv/apps/dualplate/logs/backup-cron.log` |

容器**內**的路徑維持 `/srv/dualplate/data|backups|logs`，只改主機那邊的掛載來源。所以 `app.env`（`DB_PATH`、`BACKUP_DIR`、`LOG_DIR`）和 Secret Manager 的副本都不用改，也不用碰秘密。`dualplate-backup` 改為按檔名在主機的 `backups/` 找備份檔（現在是靠兩邊路徑相同）。

做法（避開 19:15 UTC 每日備份）：

1. 確認沒有 GitHub 部署在跑；先執行一次現有備份並上傳 GCS（作為當日備份）。
2. 把原有的 sudoers、cron、forced command、compose 抄一份到 `/root/dualplate-move-20261130/`，方便退回。
3. 安裝四個新腳本到 `/usr/local/sbin/`（這時候還沒有用，不影響運作）。
4. 取得部署鎖 → `docker compose stop`（**開始斷線**）→ `mv /srv/dualplate /srv/apps/dualplate` → 換上新 `compose.yaml` → `docker compose up -d`（**斷線結束**，預計 30–60 秒）。
5. 換 forced command、sudoers（先 `visudo -c`）、cron。
6. 驗證：兩個網域 `/api/health`、管理端 200；手動執行 `dualplate-backup`，確認上傳到 GCS、記錄寫到新位置；以 `deploy-dualplate` 帳號用錯誤參數呼叫 forced command，應回結束碼 2（證明 SSH → sudo → 新腳本整條路通，但不會部署）。

風險與退回：
- 會斷線 30–60 秒（容器停了才搬，確保 SQLite 不在寫入中）。資料不複製，只改名，不會有一半的檔案。
- 維護期間如果有 GitHub 部署進來：會被鎖擋住，或因找不到舊腳本而失敗，兩種都不改動任何東西。
- 退回：停容器 → `mv` 回 `/srv/dualplate` → 從 `/root/dualplate-move-20261130/` 放回舊 compose、sudoers、cron、forced command → `up -d`。舊腳本跟着目錄一起回去，約 2 分鐘。
- MasterApp-infra 要在當日 19:45 UTC 前刪 `secrets-files.conf` 第 13–14 行；搬完我會即時通知它。

## 第 3 項：刪除重複的 `/srv/dualplate/dualplate.caddy`

Caddy 只載入 `/srv/infra/sites/*.caddy`，這份沒有用。`bootstrap.sh` 不再抄這份；文件的首次安裝改為直接從 `deploy/vm/dualplate.caddy` 裝到 `/srv/infra/sites/`。不斷線、不用重新載入 Caddy。退回：從 repo 放回。

## 第 4 項：刪除舊備份檔

MasterApp-infra 定了新規則：改動驗證完就刪 `.bak-*`、`.prev-*`，不長期留在伺服器；`deploy.env.prev` 這類部署退回用的檔案例外（Dualplate 沒有這類檔案）。

- 4a：`compose.yaml.bak-20261123`、`compose.yaml.prev-20261115`、`dualplate.caddy.prev-20261020`，內容都在 git 歷史（見上面）。不斷線。退回：`git show <commit>:<檔案>`。
- 4b：`download/dualplate-1.0.0.apk.bak`（30MB，2026-11-14）、`download/dualplate-1.1.0.apk.bak`（70MB，2026-11-23）。現行 `/download/dualplate.apk` 檢查正常（200，70,022,115 bytes，等於伺服器上的檔案）。網站現在發的是 1.1.1（versionCode 3），舊版會被強制更新。**這兩個 APK 不在 git，本機也找不到相同的檔案，刪了不能取回**；要保留的話可以先下載到本機再刪。不斷線。

## 第 5 項：映像倉庫改 GHCR — 建議不做

管理者 2026-10-19 決定保留 Artifact Registry，2026-11-03 確認結案（`docs/deploy.md`、`docs/ghcr-migration.md`）。改要動 CI 登入、`deploy.sh` 的映像檢查和伺服器登入，好處只是一致；現時運作正常，維持原決定。

## repo 要改的文件（commit 到 main）

`deploy/compose.yaml`、`deploy/vm/*`（`ROOT`、腳本名、`bootstrap.sh` 新位置）、`docs/deploy.md`、`docs/go-live.md`、`app/RELEASE.md`（APK 路徑）、`deploy/web/Caddyfile` 註釋、`api/.env.example` 註釋、`deploy-production.yml` 註釋。

推送 main 會觸發一次正式部署，所以先只在本機 commit，推送與否由管理者決定。伺服器的腳本不經推送更新，是第 4 步手動安裝的，所以推送早或遲都不影響伺服器。

## 不在今次範圍

- forced command、sudoers 檔的名稱（各產品寫法未統一，今次不改）。
- MasterApp-infra 的 README、`docs/step-4-dualplate.md`、`docs/operations.md` 備份表、`secrets-files.conf`：由 MasterApp-infra session 改。

## 執行記錄（2026-11-30 香港早上；以下時間是 UTC 2026-11-29）

管理者批准第 1–4 項、第 5 項不做；次序由 MasterApp-infra 安排。

- 22:11 第 3、4 項：先用 sha256 核對，再刪 `/srv/dualplate/dualplate.caddy`、`compose.yaml.bak-20261123`、`compose.yaml.prev-20261115`、`dualplate.caddy.prev-20261020`、`download/dualplate-1.0.0.apk.bak`、`download/dualplate-1.1.0.apk.bak`。兩個 APK 已先下載到管理者本機 `~/development/dualplate-apk-archive/`（不在 git），sha256 和伺服器上的相同。現行 APK 下載正常。
- 22:12:04 搬遷前備份：`dualplate/2026/11/29/app-2026-11-29T22-12-04-717Z.sqlite`。
- 22:12:38 停容器 → 改名 → 22:12:51 新容器健康。外部每 0.5 秒探測：22:12:39–22:12:51 回 502，**實際斷線約 13 秒**。22:13:07–22:13:35 有 5 次探測在 2 秒內沒有回應，前後都是 200，同時本機正在下載 70MB APK 做驗證，估計是本機網絡，未能證實。
- 驗證：兩個網域 `/api/health` 回 `{"ok":true,"database":"ok"}`；管理端、客戶端首頁 200；APK 200（70,022,115 bytes）；容器掛載來源是 `/srv/apps/dualplate/…`；`/usr/local/sbin/dualplate-backup` 寫入新記錄位置並上傳 `app-2026-11-29T22-13-52-266Z.sqlite`；`deploy-dualplate` 帳號以錯誤參數經 forced command 呼叫，回結束碼 2（SSH → sudo → 新腳本整條路通，沒有部署）。
- 舊腳本副本沒有搬到新目錄（已在 `/usr/local/sbin/`）。退回用的舊設定在 `/root/dualplate-move-20261130/`，等 2026-11-30 19:15 UTC 每日備份成功後刪除。
