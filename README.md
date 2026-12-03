# dualplate · 車牌管家

粵港澳兩地車牌代辦 CRM。

此倉庫提供客戶端（微信小程序、iOS／Android App 資源及 H5 預覽）、管理端和本機可運行的 API。服務目錄包括粵港／粵澳新申請、續期、換車、換司機、口岸變更、持有人資料變更、補領、驗車、海關／邊檢備案及其他要求。

所有政策、條件、表格及流程文字均以政府或主管部門官方來源為準；每項業務附來源索引。產品提醒天數和公司內部節點屬系統設計，並非官方辦理承諾。未核實的申請資格或驗車要求維持人工核對。

- [安裝、運行、編譯與功能邊界](docs/implementation.md)
- [官方資料與規則索引](docs/official-sources.md)
- [UI 品質檢查與設計依據](docs/design-qa.md)
- [交互與跨端資料驗收](docs/interaction-qa.md)
- [項目需求與流程](docs/PRD.md)

## 本機開發固定登入帳密（僅限本機，切勿用於正式環境）

首次啟動或既有本機資料庫缺少測試帳號時，執行一次即可建立／重設以下固定帳密（不清空既有資料）：

```bash
cd api && npm run dev-accounts
```

| 端點 | 本機網址 | 登入介面 | 固定帳號 | 固定密碼 |
| --- | --- | --- | --- | --- |
| 管理端 | `http://localhost:5174` | `POST /api/admin/login`（`username`） | `admin` | `AdminDemo123!` |
| 客戶端（H5／App） | `http://localhost:5173` | `POST /api/login`（`email`） | `customer@demo.local` | `CustomerDemo123!` |

- **iOS 模擬器規範**：本機檢查 Flutter iOS App 一律使用最新 iOS 版本的 **iPhone 17 Pro Max** 模擬器（不使用舊機型或舊 iOS 版本），並以 `--dart-define=API_BASE=http://localhost:4100` 連接本機 API。

官方資料核對日期：2026-10-15。正式使用前應再次核對主管部門頁面及表格。
