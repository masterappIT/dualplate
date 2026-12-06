# 發佈 iOS、Android App（Flutter）

2026-11-23 起兩個平台都是 Flutter 版（`app/`）。舊的 DCloud 專案 `android/`、`ios/` 已在階段 6 刪除，本文件接手兩者 README 裏仍然有用的部分。

## 版本號與發版規範（方案 A：統一版本號，測試與小修只升構建號）

唯一版本來源為 `app/pubspec.yaml` 的 `version: MAJOR.MINOR.PATCH+BUILD`（例：`1.1.6+5`），iOS 與 Android 共用同一份：

1. **一個正式發佈週期鎖定同一個三段版本號（如 `1.1.6`）**
   - **主版本（MAJOR）**：重大改版或不相容變更。
   - **次版本（MINOR）**：新增主要功能模組。
   - **修訂號（PATCH）**：日常問題修復、體驗優化、小功能調整。
   - **構建號（+BUILD）**：Android 的 `versionCode`，每次對外發佈 APK 必遞增 `+1`（只增不減）。
2. **TestFlight 反覆測試不升版本號**
   - 正式送審前，無論推幾次 TestFlight，`pubspec.yaml` 前三段（如 `1.1.6`）**維持不動**，由 GitHub Actions 自動遞增括號內構建號：`1.1.6 (58.1)` → `1.1.6 (59.1)` → `1.1.6 (60.1)`。
3. **中途 Android 需要先發更新時，只升 `+BUILD`**
   - 例如 `1.1.6+5` → `1.1.6+6` → `1.1.6+7`。Android 系統與自動更新檢查都比對 `versionCode`，客戶照常收到更新提示，同時不會把 iOS TestFlight 的 `1.1.6` 推歪。
4. **正式上架後才開啟下一個版本號**
   - 等 iOS 該版本在 App Store 審核通過（Apple 會拒收已審批同版本號的新上傳），再於下次改動 `app/` 前把 `pubspec.yaml` 升到下一版（如 `1.1.7+8`）。
   - 在 App Store Connect 建立新版本時，**版本號必須與 `pubspec.yaml` 相同**（Apple 允許跳號，例如由 `1.1.2` 直接跳至 `1.1.6` 對齊）。
5. **管理後台「設定 › 客戶端版本」與四端對齊**
   - iOS / Android 後台版本號**一律填 `pubspec.yaml` 的版本**（即安裝包內實際回報的版本）。
   - iOS 強制更新必須等 **App Store 審核通過且商店可下載新版後** 才開啟。
   - 微信小程序與 H5 網頁版沿用相同三段版本號，方便客服與營運辨識功能範圍。
6. **更新說明（Release Notes）規範**
   - 管理後台與 App Store 統一使用**繁體中文**、條列 2–5 條（順序：新功能 → 體驗優化 → 問題修復）。
   - 禁止寫 `Bug Fixed`、開發術語（API、組件、padding 等）或「境外」字眼。

## 簽名檔案（只放本機，不入庫）

都在 `app/signing/`（`.gitignore` 已排除）。**檔案和密碼要另外備份**，弄丟了：安卓用戶不能覆蓋更新；iOS 要撤銷再重建。

| 位置 | 內容 |
|---|---|
| `app/signing/android/dualplate-release.jks` | 安卓正式簽名金鑰（`CN=Dualplate, O=IM MASTER INC. LIMITED`，SHA1 `0A:11:6B:44:2E:25:A8:EC:4B:30:90:E5:24:3F:22:8E:87:6E:71:1F`）。每一版 APK 都要用同一把；以後上架 Google Play 時選「使用自己的金鑰」，交給 Google 的也是這一把，網站版和 Play 版才能互相更新 |
| `app/signing/android/release.properties` | `RELEASE_STORE_FILE`（金鑰檔名）、`RELEASE_STORE_PASSWORD`、`RELEASE_KEY_ALIAS`、`RELEASE_KEY_PASSWORD`；也可以用同名環境變數代替。裏面的 `DCLOUD_APPKEY` 是舊 DCloud 版用的，已不需要 |
| `app/signing/ios/AuthKey_*.p8` | App Store Connect API 金鑰（團隊金鑰 `dualplate-ci`）。Apple 只讓下載一次，遺失就要撤銷再建一把 |
| `app/signing/ios/dist.p12`、`dist.p12.password`、`profile.mobileprovision` | 發佈證書和 App Store 描述檔，**2027-11-03 到期**，到期前用 `app/tool/create-signing.mjs` 重建（見下面「iOS」） |

## iOS

推送到 main、`Deploy production` 成功後，`.github/workflows/testflight.yml` 檢查 `app/` 從上一次上傳以來有沒有改動，有就用 `app/tool/testflight.sh` 打包上傳 TestFlight。想手動發佈：Actions › TestFlight › Run workflow。

- 版本名稱取自 `app/pubspec.yaml` 的 `version`（`+` 前面的部分）；Build 號是工作流程的「執行編號.重試次數」。每次成功上傳會在該提交打 `testflight/<編號>` 標籤。
- 送審版本號要比 App Store 上的版本大，先改 `pubspec.yaml` 再推送。
- 審查備註：更新版只寫幾行（修正、登入方法、註銷位置）。

環境 `testflight`（只限 main）用到的 secret：

| 名稱 | 內容 |
|---|---|
| `ASC_KEY_ID`、`ASC_ISSUER_ID`、`ASC_KEY_BASE64` | App Store Connect API 金鑰 |
| `IOS_DIST_P12_BASE64`、`IOS_DIST_P12_PASSWORD`、`IOS_PROFILE_BASE64` | 發佈證書和描述檔（`app/signing/ios/` 的三個檔，base64） |

證書和描述檔一年到期，重建（只建新的，不會撤銷現有證書；輸出不印內容）：

```bash
ASC_KEY_ID=… ASC_ISSUER_ID=… ASC_KEY_PATH=app/signing/ios/AuthKey_….p8 node app/tool/create-signing.mjs app/signing/ios
```

重建後把三個檔案 base64 後更新上表的 secret。

## Android

APK 在網站下載（`/download/dualplate.apk`），不經 Google Play，由 App 自己檢查新版本（`lib/business/app_update.dart`）：打開時讀 `/download/version.json`（由後端即時從資料庫輸出），比對已安裝的 `versionCode`；有新版本問「稍後／立即更新」，已安裝版本低於 `minVersionCode` 必須更新。

自動發版（標準流程）：

1. 依上方「方案 A」調整 `app/pubspec.yaml` 的 `+BUILD`（若開啟新正式週期才一併升三段版本號），提交並推送到 `main`。
2. `Deploy production` 成功後，`.github/workflows/android-apk.yml` 會自動編譯簽名 APK、核對憑證指紋，並透過專用權杖上傳至正式伺服器同時更新後台的 Android 版本號（不改動強制更新開關）。
3. 構建完成後，到管理後台「設定 › 客戶端版本 › Android App」補上繁體中文更新說明；若舊版已不可用，再於後台開啟「強制更新」並設定最低版本編號。

本機手動打包與除錯：

- 本機打包：`app/tool/build_apk.sh`（版本取自 `app/pubspec.yaml`）；若有需要，可在管理後台「設定 › 客戶端版本 › Android App」直接拖放 `.apk` 上傳（含重複檔 SHA-256 偵測與原子替換）。
- 在模擬器上看新版：`app/run.sh`（每次先移除舊 App；版本照網站 `version.json`，不會被強制更新擋住）。
