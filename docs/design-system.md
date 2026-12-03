# 設計系統（2026-10-16 負責人決定，同日按管理者指示修訂）

管理者要求：
1. 整個產品要有統一的視覺語言，組件規範、優先復用、不重複造輪子、對齊最佳實踐。
2. **以管理者的後台腳手架 `/Users/vincentw/development/scaffold-master` 為參考：交互和排版直接使用，但必須有自己的風格，不能照搬它的「珍珠玻璃」風格。**

本文件是所有畫面的唯一依據，`AGENTS.md` 要求每輪遵守。

## 一、取用與不取用

| 直接使用（交互與排版） | 不照搬（風格） |
|---|---|
| 頁面骨架：頁首與主操作 → 查詢區 → 表格面板與工具列 → 分頁 | 珍珠玻璃材質（半透明、模糊、漸變面、玻璃描邊） |
| `ListPage` + `useListPage`：查詢、重置、載入、分頁、勾選、匯出 | 藍色主色＋青檸狀態色 |
| `FormDialog` + `Field`、`TextInput`、`Select`、`Switch`、`Checkbox` 的表單交互與錯誤顯示 | 「儀器化」語彙：等寬大讀數、刻度尺、斜線填充、深色規格銘牌、里程表滾動、環比膠囊 |
| `DataTable`：操作欄吸附右側、窄螢幕容器內橫向滾動、單元格插槽 | 圖譜舞台的珍珠球、虹彩、玻璃表盤材質（交互保留，外觀換成本產品的實心材質） |
| 勾選後底部浮條批量操作（`.float-bar`、`#batch` 插槽） | 大圓角（16–24px）和多層陰影 |
| `Modal`、`Drawer`、`HoverCard`、確認框、提示（toast）及 `focus.ts` 多層浮層焦點管理 | 登錄頁的左側動態畫布、卡片傾斜 |
| `Segmented` 分段切換、`AppShell`／`Sidebar`／`Topbar` 外殼、820px 以下側欄改抽屜 | |
| `CommandPalette` 指令面板（⌘K 快速找客戶、車牌） | |
| `BoardView` 看板（工單改版使用）、拖動與鍵盤「移動到…」替代 | |
| **`motion.ts` 全部動效語態**（放／導／結／停擺）：按鈕漣漪、浮層從觸發點展開、浮條升降、列表級聯、彈簧落位、數字滾動落定；減少動態效果時直接終態（管理者 2026-10-16：「裡面的交互動畫我非常喜歡」） | |
| **動態視圖**：部門畫布 `OrgCanvas`＋`viewport` 平移縮放、角色溯源 `PermissionTrace`／`RelationGraph` 三層下鑽、菜單星圖 `MenuStarMap`、權限矩陣 `PermissionMatrix`＋浮條一次提交、泳道 `Swimlane`、熱力格 `HeatGrid`、`TickRing`、`Odometer`、`InsightPanel`、`neural.ts` 繪製與性能紅線——按第九節對應到本產品業務 | |
| 七層樣式的**分層方法**（tokens → base → materials → components → layout → pages） | |
| 業務中文文案、圖示按鈕有中文無障礙名稱、鍵盤操作規範 | |

技術上：把腳手架 `scaffold-vue/src` 的上述組件、composables、樣式分層**複製進 `admin/`**（MIT 授權，屬管理者本人），保留它們的 API 和交互，**重寫 token 與材質層**成本產品風格，刪去不取用的部分。管理端改為 Vue 3 + TypeScript + Vue Router 4（hash 模式，保留現有 `#plates` 等網址）+ GSAP 3，與腳手架一致。**不再採用 Ant Design Vue**（先前決定作廢）。

## 二、本產品的視覺識別：「證件感」

管理者 2026-10-16 再次強調：**必須有自己的視覺風格；操作風格可以用（腳手架、Wot）**。所以交互照用，外觀全部按本節自己做，管理端和客戶端一致。

### 概念

這個產品管理的是**官方證件**：批文卡、通行證、車牌、商業登記證。視覺語言取材於這些證件——紙質、防偽底紋、印章、票根、車牌——讓人一看就知道是「管兩地牌的系統」，而不是任何一個通用後台。

### 色彩

| token | 值 | 角色 |
|---|---|---|
| `--jade` | `#0F5C4A` | 主色「通行綠」：主按鈕、選中、連結 |
| `--jade-deep` | `#0B3B30` | 側欄、登入畫布、標題墨色 |
| `--jade-soft` | `#E3EFEA` | 選中底色、淡標籤 |
| `--plate-yellow` | `#F2C230` | 點綴「牌照黃」（取自香港車牌）：焦點環、當前項指示條、重要提醒的小標記；**每屏只用於一兩處**，不作大面積 |
| `--paper` | `#F7F6F1` | 頁面底色：偏暖的證件紙色（不用冷灰） |
| `--card` | `#FFFFFF` | 卡片 |
| `--ink` / `--ink-2` / `--ink-3` | `#14201B` / `#4E5D55` / `#85918A` | 正文 / 次要 / 輔助 |
| `--rule` | `#E2E1D8` | 分隔線（暖灰） |

狀態色（顏色＋文字）：已逾期 `#C2362A`、快到期 `#C47A00`、正常 `#2E7D52`、進行中 `#2D63A6`、待錄入／客戶自理 `#8A8F86`。

### 形狀與質感

| 元素 | 做法 | 用在 |
|---|---|---|
| **防偽底紋** | 極淡的細線扭索紋（guilloche，SVG 生成，透明度 4–6%） | 登入畫布、首頁主卡、牌照詳情頁首、月報封面 |
| **票根分隔** | 卡片內用一排小半圓缺口＋虛線分隔「摘要」與「明細」 | 牌照卡、工單卡、收款單 |
| **印章** | 圓形雙線印章，內寫狀態字（「已辦好」「已收款」「已核對」）；完成時「蓋章」動效：輕微放大→壓下→墨色擴散 | 標記完成、結案、確認收款 |
| **車牌徽章 `PlateChip`** | 縮小版仿真車牌：內地「粵Z…港」黑底白字、香港黃底黑字、澳門黑底白字銀灰框（`XX-XX-XX`，如「MA-12-34」）；**沿用客戶端現有 `MainlandPlate.vue`、`HongKongPlate.vue`、`MacauPlate.vue` 的比例與字形**，做成小尺寸。管理端同樣沿用這套原有樣式。登入頁的車牌示例改用仿真車牌（`MainlandPlate`、`HongKongPlate`、`MacauPlate`，開 `relief` 立體壓印：字和框凸起、邊緣倒角、陰影和反光），同高約 34px，寬度照實物比例（內地 107px、港澳 159px）；澳門仿真車牌黑底白字銀灰框，寫成「MA-12-34」 | 凡顯示車牌處；仿真車牌用在牌照詳情和登入頁 |
| **到期徽章 `DueDate`** | 日期（等寬數字）＋「還有 N 天／逾期 N 天」＋左側狀態色條 | 凡顯示到期日處 |
| 圓角 | 4（控件）／8（卡片）／12（大面板）——比通用後台更「方正」，像證件 | |
| 陰影 | 幾乎不用；以細線和紙色層次區分，浮層才有 `0 12px 32px rgba(11,59,48,.14)` | |
| 線條 | 1px 暖灰細線；重要分隔用雙細線（證件格線感） | |

### 字體

- 系統字體，繁體優先：`-apple-system, "PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif`
- **車牌號、日期、金額、批文號**一律等寬數字（`font-variant-numeric: tabular-nums`，車牌另加 `letter-spacing: .04em`），像證件上的編號
- 頁標題 22／區塊 16／正文 14／表格 13／輔助 12；統計數字 28，字重 700

### 動效（交互沿用腳手架，配上本產品的「證件」語彙）

- 沿用腳手架 `motion.ts` 的全部語態與時長
- 本產品增加：**蓋章**（完成類操作）、**翻證**（批文卡已有的翻轉，推廣到牌照卡正反面）、**票根撕開**（打開詳情時摘要與明細沿票根線分開展開）
- 登入畫布：腳手架的節點網絡交互不變，外觀改為深通行綠底＋淡防偽底紋，節點是口岸與牌照，脈衝用牌照黃

### 一句話檢驗

截圖遮住文字後，仍能看出「這是管證件和車牌的系統」：紙色、底紋、印章、票根、車牌徽章、通行綠＋牌照黃。做不到就是還沒有自己的風格。

## 三、目錄與分層（`admin/src/`）

```
styles/      tokens.css → base.css → materials.css → components.css → layout.css → pages.css（按此順序在 main.ts 引入）
components/ui/        基礎控件（從腳手架移植＋本產品新增）
components/business/  ListPage、SearchForm、FormDialog、BoardView 及本產品業務組件
components/layout/    AppShell、Sidebar、Topbar、CommandPalette
composables/          list、focus、motion、toast、confirm、view
views/                頁面：只寫業務欄位、動作、校驗
```

## 四、組件清單

**從腳手架移植（保留 API 與交互，換成本產品樣式）：**
`Button`、`IconButton`、`Field`、`TextInput`、`Select`、`Checkbox`、`Switch`、`Segmented`、`Tag`、`StatusTag`、`Avatar`、`Panel`、`PageHeader`、`DataTable`、`Pagination`、`Modal`、`Drawer`、`EmptyState`、`HoverCard`、`ToastHost`、`ConfirmHost`；`ListPage`、`SearchForm`、`FormDialog`、`BoardView`；`AppShell`、`Sidebar`、`Topbar`、`CommandPalette`。

**本產品新增（登記於此）：**

| 組件 | 作用 |
|---|---|
| `PhoneInput` | 客戶登入手機：區號（香港 +852／澳門 +853／內地 +86）＋號碼，值為「+區號號碼」；與 `TextInput` 同外觀 |
| `DateInput` | 日期輸入（腳手架沒有）：鍵盤可輸入 `YYYY-MM-DD`，也可點開原生日期選擇；與 `TextInput` 同外觀 |
| `DueDate` | 到期徽章；`editable` 時點擊變 `DateInput`，選定即觸發 `save`，儲存中顯示載入、失敗還原並提示 |
| `PlateChip` | 車牌徽章（見第二節） |
| `BrandMark` | MasterApp 白色雲形 M，用在側欄和登入頁的產品名稱旁；圖形不可改動、只可等比縮放，裏面不加內容，只放深色底上。客戶端登入頁同一圖形用 `static/masterapp-mark.svg` |
| `StatCard` | 統計數字卡（取代腳手架 `Metric` 的大讀數），可點擊作篩選 |
| `KeyValue` | 詳情頁「標籤：值」清單，窄螢幕改單欄，不可省略標籤 |
| `StampMark` | 印章：完成類操作蓋章（放大 → 壓下 → 落定），與客戶端同款 |
| `ServiceScope` | 公司／牌照的委託範圍區塊與修改彈窗（我們做／外包／客戶自理） |
| `ServiceScopeMatrix` | 委託範圍矩陣：按香港／澳門／內地公司及車牌分段，每段只列客戶清單內適用的事項（車牌按小組成欄、可展開逐件），欄標題整欄設定，改動累計後以底部浮條一次提交（整批 API） |
| `PriceTable` | 價目表：每件事及按次業務的收費方式（年費內／按次收費／不收），粵港粵澳分開；傳入客戶時顯示該客戶的收費並標「特別價」，可恢復預設 |
| `CompanyCard` | 公司卡：名稱（香港公司附英文名稱）、狀態、編輯；登記資料用 `KeyValue`；到期事項用 `ExpiryPanel` 的精簡模式（日期點擊即改、備註另開），所有到期日只在這裏填一次 |
| `PlateTransfer` | 牌照轉讓彈窗：同公司組其他牌照須一併勾選 |
| `CrossingRecords` | 90 天過關提醒開關與過關記錄 |
| `FilterBar` | 工作隊列的分段切換與客戶／狀態篩選排成同一列，窄螢幕保留標籤並換行 |
| `CustomerChanges` | 今日工作的「客戶更新待核對」：客戶在客戶端改過的資料按「客戶 × 對象」合成一件（例如一張批文卡改了 8 項是一件），展開逐欄看改前→改後；有改日期的件標「影響到期」排最前；管理者整件核對無誤，錯的欄位單獨改回（通知客戶）；已包在客戶自辦裏的批文卡修改不重複列出；「最近已處理」看 7 天內核對或改回的記錄 |
| `VehicleDocuments` | 車輛詳情的「車輛證件」：按來源地列出內地行駛證、香港車輛牌照與牌簿／澳門車輛登記文件、保險單；上傳原件後顯示讀出的欄位（不確定標「請核對」、讀不到標「未能辨識」），車架號碼或車牌不一致時在頂部提示；「看原件」用 `Modal` |
| `CardCropper` | 批文卡對準框（牌照頁「上傳並讀取內容」「只保存正本」共用）：選檔案後在 `Modal` 裏拖動、縮放、旋轉，把卡面對齊框線，只上傳框內卡面（固定 2030×1290 JPEG），不保存整張原檔；與客戶端 `CardCapture` 同一裁切方式 |
| `SelfHandledChanges` | 今日工作的「客戶自行辦理待核對」：客戶自辦換車、續期、換司機、口岸、商號、補領、驗車、備案或不再續期，每件寫成幾行白話（改前→改後、未填、未辦），標示原屬我們代辦、未結案工單、與批文卡不符；「對照正本」看批文卡正本與客戶相片；管理者核對無誤／寫明原因退回（通知客戶） |
| `ServiceModePanel` | 客戶概覽的「委託方式」：托管或自管、切換日期和切換人、托管的合約結束日；對不上時列「要處理」提示；管理者切換（填生效日）或修改合約結束日，用 `Modal`；切換記錄收在 `details` |
| `ServiceEnd` | 客戶頁的「結束服務」：已結束時在客戶頁頂部顯示結束日期、原因、操作人，管理者可「恢復服務」（`Modal` 確認）；結束彈窗用 `FormDialog`，填結束日期和原因，列出未完成工單、未收費用和會停用的登入，提醒但不阻止 |
| `SignupApplications` | 今日工作的「註冊申請」：客戶在客戶端自行申請使用，只給管理者；號碼一按開 WhatsApp；批准（`FormDialog` 內須勾選「已聯絡申請人，確認號碼屬於本人」）開自管客戶和登入帳戶；拒絕可填內部原因；最近已處理收在 `details`；沒有待審批時不顯示 |
| `AccountClosures` | 今日工作的「帳戶已注銷」：自管客戶自行注銷後通知管理者，列出注銷時的名稱、原因、牌照數、是否保留了收費記錄；管理者按「知道了」收起；通知 30 天後刪除；沒有時不顯示 |
| `SupportInbox` | 今日工作的「客戶訊息」：自管客戶在客戶端發的訊息，員工和管理者共用收件匣；未讀排最前，按一行用 `Drawer` 打開對話並回覆（回覆通知客戶）；沒有對話時不顯示 |
| `SupportContact`（設定頁） | 客服聯絡方式：公司 WhatsApp 號碼、微信號、微信二維碼、企業微信客服連結；只限管理者修改，員工只看 |
| `ClientRentals` | 今日工作的「客戶新增出租」：客戶在客戶端自行新增的出租，員工不用批准；列出承租人、租期、由誰負責、換車換司機由誰辦及狀態，按「知道了」後不再列出，客戶取消會重新列出；沒有時不顯示 |
| `ClientCancels` | 今日工作的「客戶取消的委託」：客戶在員工還沒開始、還沒報價時自行取消的委託；列出客戶、委託、原因、取消時間，按「知道了」後不再列出 |
| `ContractEndings` | 今日工作的「托管合約到期」：合約 30 天內結束或已結束仍標托管的客戶，只給管理者，沒有時不顯示 |
| `TermsSettings`（設定頁） | 服務條款及私隱聲明：同意方式選「提示」或「強制」；編輯並發佈新版本（「【請填寫…】」未改好不能發佈，已發佈版本不能修改）；客戶同意記錄（已同意最新版／只同意舊版／未同意） |

**不移植：** 只有純外觀語彙 `Ruler`、`SpecPlate`、`SectionLabel` 的英文眉標、`instruments.css` 的斜線與深色銘牌、`AppearanceDialog`（V1 不做暗色）。**所有交互動畫都移植**（管理者 2026-10-16：「裡面所有的交互動畫我都喜歡」），對應見第九節，於第 11.6 輪起移植。

規則：
- 新頁面先找現有組件；沒有才新增到 `ui/` 或 `business/`，並在上表登記
- 頁面 `<style>` 只可寫版面排列（grid、間距、對齊），不可寫顏色、字號、圓角、陰影；這些只能來自 token
- `npm run check` 包含樣式規則檢查，違反即失敗

## 五、頁面骨架

```
Sidebar（深綠實心） │ Topbar：麵包屑 ………… ⌘K 搜尋 · 今日日期 · 使用者
                   │ PageHeader：標題 + 一句說明 ……………… [次要] [主要]
                   │ （可選）StatCard 一列
                   │ SearchForm / Segmented 篩選
                   │ Panel：DataTable（勾選後底部浮條批量操作）→ Pagination
```

- 每頁最多一個主要按鈕
- 詳情頁：返回連結 → 標題＋狀態 → `Segmented` 或分頁切換 → 內容；摘要用 `KeyValue`
- 新增／編輯：欄位 ≤ 6 用 `FormDialog`（Modal）；更多或要邊看邊填用 `Drawer`
- 不可逆操作用確認框寫清楚後果；結果用 toast

## 六、用語與文字

- **不照搬腳手架的用字**（管理者 2026-10-16）：移植組件時，所有介面文字、無障礙名稱、提示語都改為繁體和本產品業務用語；不得出現「部門、崗位、字典、菜單、角色、數據權限、用戶、服務健康、能力模組、ADMIN CONSOLE」等不屬於本產品的詞，也不得留簡體字

- 白話短句；按鈕動詞開頭；不用技術詞（規則→到期事項、參數→怎樣計算、節點→步驟、案件→工單）
- 不加英文眉標（腳手架同樣的規範）；頁面位置由麵包屑承擔
- 日期 `YYYY-MM-DD`；金額帶幣種 `HK$ 1,200`、`¥ 1,200`、`MOP 1,200`
- 不用「境外」（見 `AGENTS.md`）

## 七、響應式與無障礙

- 820px 以下側欄改抽屜（沿用腳手架）；表格在容器內橫向滾動，**操作欄吸附右側**；頁面整體不可橫向溢出
- 390px 下表單、標題、按鈕可換行，主要操作可達；不可刪去標籤和單位
- 對比度 WCAG AA；鍵盤可操作；焦點可見；圖示按鈕有中文 `aria-label`；尊重「減少動態效果」

## 八、客戶端（uni-app）

採用 **Wot Design Uni**（`wot-design-uni@1.14`，支援微信小程序與 H5），只用它的**操作與組件行為**，外觀以 `ConfigProvider` 的 `themeVars` 和本產品樣式覆寫成第二節的證件感（紙色、通行綠、牌照黃點綴、印章、票根、車牌徽章）；由負責人親自遷移。批文卡 `ApprovalCard.vue` 不受本設計系統約束、不得改動。

客戶端自建組件：`SignaturePad`（手寫簽名框，2026-10-18）——網頁版用原生 canvas＋指標事件，手指和滑鼠都可以簽；微信小程序照用 Wot 的 `wd-signature`。原因：`wd-signature` 只聽觸控事件，電腦上用滑鼠簽不到。

客戶端字號與控件（2026-10-17 負責人修訂）：字號一律用 `App.vue` 的變量（px，不隨螢幕寬度縮放）——頁標題 22／區塊與列表標題 16／正文 14／輔助 13／標籤 12／統計數字 28，**不得出現小於 12px 的字**；輸入框 16px。主要按鈕高 48、次要 44、行內小按鈕 40；分段切換統一用 `.segmented`；不能復原的操作（例如注銷帳號）用 `.primary.danger`，按下後先用確認框再確認。頂部導航列已顯示頁名的頁面不再重複大標題，改用一句 `.intro` 說明。狀態顏色與用語統一取 `lib/api.js`：`requestTone`（辦理狀態）、`clientStage`（把「客戶提供……」改成「等你提供……」）、`selfHandled`（客戶自己辦的事項一律標「自行辦理」，灰色）、`money`（HK$／¥／MOP）。到期日一律用 `DueDate`。

### 客戶端（Flutter）

2026-11-15 起 iOS、Android App 改用 Flutter（`app/`，方案見 `docs/tasks/flutter-app-plan.md`）。外觀和互動必須和現在的 uni-app App 一比一，不用 Material／Cupertino 外觀。數值一律放 `app/lib/ui/tokens.dart`（照抄 `mobile/src/App.vue` 和各組件樣式），頁面內不可自寫顏色、字號、圓角、陰影。文字用 `ts()`：先用系統字（對應 `-apple-system`），中文落到蘋方；行高照 WebView 向下取整。

| 組件 | 檔案 | 對應現有 App |
|---|---|---|
| `PageBody`、`PageTitle`、`Intro`、`CardBox`、`ListCard`／`ListTitle`／`ListSub`／`ListNote`、`SectionHead`、`Pill`、`Who`、`Chips`／`Chip`、`Segmented`、`Btn`、`Field`、`Kv`、`Empty` 等 | `lib/ui/base.dart` | `App.vue` 同名通用類別 |
| `ask`（確認框）、`notice`（提示框，可鎖定）、`choose`（底部選單） | `lib/ui/dialogs.dart` | `lib/choice.js`（`wd-message-box`、`wd-action-sheet`） |
| `DialogArea` | `lib/ui/dialogs.dart` | 彈窗只蓋頁面內容區（現有 App 的彈窗在 WebView 裏）；`AppPage` 自動使用，頁面不用自己加。在內容區裏 `Navigator.of(context)` 指向彈窗區自己的導航器，頁面要離開用 go_router 或導航列返回箭頭 |
| `WdRadioGroup`／`WdRadio`、`WdCheckbox` | `lib/ui/choices.dart` | `wd-radio shape="dot"`、`wd-checkbox shape="square"` |
| `showToast`／`hideToast` | `lib/ui/toast.dart` | `uni.showToast({ icon: 'none' })`（App 端原生等待框） |
| `MainlandPlate`、`HongKongPlate`、`MacauPlate` | `lib/business/plates.dart` | 同名 `.vue`（仿真車牌，受保護設計） |
| `PlateChip`（sm／md／lg） | `lib/business/plate_chip.dart` | `PlateChip.vue` |
| `DueDate` | `lib/business/due_date.dart` | `DueDate.vue` |
| `StampMark` | `lib/business/stamp_mark.dart` | `StampMark.vue`（含蓋章動畫） |
| `NavBar`、`BackArrow`、`AppPage` | `lib/shell/nav_bar.dart` | uni-app 原生導航列；有導航列的頁面一律用 `AppPage` |
| `BottomTabs`、`TabsShell` | `lib/shell/tab_bar.dart` | `pages.json` 的 tabBar |
| `PopInPage` | `lib/shell/page_route.dart` | 原生換頁（iOS 300ms easeInOut＋右滑返回；Android pop-in 300／360ms） |
| `KeyboardBarArea`、`KeyboardBar` | `lib/ui/keyboard_bar.dart` | iOS WebView 鍵盤上方的「上一項／下一項／完成」工具列（系統畫的，Flutter 要自己畫）；只在 iOS 顯示 |
| `ContactCard`、`copyText`、`openLink` | `lib/pages/login/contact_card.dart` | `ContactCard.vue`、`lib/api.js`；暫放登入頁目錄，階段 3 其他頁要用時移到 `lib/ui/` |
| `SvgImage`（`brandMark`、`whatsappIcon`、`wechatIcon`） | `lib/pages/login/svg_icon.dart` | `static/` 同名 SVG（只畫用到的路徑） |
| `PortsCanvas` | `lib/pages/login/ports_canvas.dart` | `lib/ports-canvas.js`（口岸圖） |
| `LoginInput` | `lib/pages/login/login_page.dart` | 登入頁 `.field`（高 48）；`lib/ui/base.dart` 的 `Field` 高 50，兩者是否統一待定 |
| `ApprovalCard` | `lib/business/approval_card.dart` | `ApprovalCard.vue`（正反面、翻轉；受保護設計）；卡底圖 `assets/approval_card/`，宋體子集 `DualplateSong` 只在 Android 用 |
| `openCardCapture`、`CardCapturePage` | `lib/business/card_capture.dart`、`card_capture_page.dart` | `CardCapture.vue`、`pages/card-capture`（全螢幕對準框）；計算和裁切在 `card_stage.dart`（`card-stage.js`） |
| `CardEdges`、`detectCardEdges`、`EdgeWorker`、`FramePainter`（綠色框線） | `lib/business/card_edges.dart`、`card_capture_page.dart` | `api/src/card-face.js` 找邊方法（現有 App 沒有即時標示）；對齊的框線、四角和「可以拍了」用 `CaptureStyle.edgeOn`（= `C.onDeepOk`）、`readySize`、`readyWeight` |
| `askPermission`、`notifyDenied`、`PermissionCard`、`pickPhoto` | `lib/business/pick_image.dart` | `lib/pick-image.js`（Android 權限用途說明卡） |
| `showSelectorPicker`、`showDatePicker` | `lib/ui/pickers.dart` | `<picker>`（選項、日期）；登入頁區號選擇器仍在 `area_picker.dart` |
| `UniSwitch` | `lib/ui/uni_switch.dart` | `<switch>` |
| `showLoading`、`hideLoading` | `lib/ui/loading.dart` | `uni.showLoading` |
| `previewImages` | `lib/ui/image_preview.dart` | `uni.previewImage`（未做長按保存） |
| `SignaturePad`、`SignatureController` | `lib/business/signature_pad.dart` | `SignaturePad.vue`（手寫簽名，輸出白底 PNG data URL） |
| `CompanyEditor` | `lib/business/company_editor.dart` | `CompanyEditor.vue`（修改公司資料表單；`main()` 經 `CompaniesPage.editor` 接上） |
| `UniTextArea` | `lib/business/uni_textarea.dart` | `<textarea>` |
| `showToastOn` | `lib/ui/toast.dart` | 頁面先關、稍後才提示時用（先記下根浮層） |
| 牌照詳情頁內組件（`Blk`、`DBtn`、`PickerBox`、`TextArea`、`StatusLabel`、`EditorBox`、`FoldHead` 等） | `lib/pages/plate_detail/plate_detail_widgets.dart` | 詳情頁的頁內樣式類別；階段 3 其他頁要用時搬到 `lib/ui/` |

共用邏輯（`lib/core/`）：`api.dart`（`api`、`publicApi`、401 自動登出並打開登入頁、條款檢查）、`session.dart`（登入狀態、`isSelfManaged`）、`wording.dart`（自管／托管用語、`money`、`friendlyDate`、`daysLeft`、`phoneText`、`requestTone`、`clientStage` 等，對應 `lib/api.js` 同名函數）、`js.dart`（照 JavaScript 的真假值和字串轉換，讓移植的判斷結果一樣）。

`lib/business/css.dart` 提供 rpx 換算、CSS 陰影和行高換算，給照抄 CSS 數值的組件用。新頁面在 `lib/shell/router.dart` 登記。

## 九、動態視圖對應（第 11.6 輪起；2026-10-16 按管理者「要搬到有用的地方，不要為了做而做」重新篩選）

**原則：每個動畫都要回答「它幫用戶看懂或做到甚麼」。答不出就不做。** 動效只用在三類地方：
1. **回饋**：操作有沒有成功（按鈕漣漪、蓋章、儲存失敗輕搖、浮條升起表示已選中）
2. **方向**：東西從哪裡來、到哪裡去（彈窗從觸發點展開、抽屜從列表行長出、下鑽與返回）
3. **看懂數據**：結構、時間、密度一眼看清（畫布、時間軸、熱力格、數字滾動落定表示數據已更新）

**能做成動態的就不做靜態**（管理者 2026-10-16）：同一份資訊，若動態呈現（數據進場生長、狀態變化有過渡、可下鑽、可拖動）能讓人更快看懂或操作，就用動態；靜態只留給純文字與表單。但純裝飾、會拖慢日常操作的不做。高頻操作（每天幾十次的填日期、打勾）動效要短（≤ 200ms）且不阻擋下一步。

外觀換成本產品（紙面、通行綠、白底節點、狀態五色；中心節點用「客戶印章」）。每個視圖都是 `ListPage` 的 `altView`，可切回表格，偏好按頁記住，820px 以下首次預設表格。

### 採用

| 腳手架 | 本產品位置 | 幫用戶做到甚麼 |
|---|---|---|
| 部門「畫布」`OrgCanvas` | 客戶詳情 →「結構」 | 一眼看清「哪間香港公司配哪間內地公司、持哪幾個牌照、掛哪部車」，已註銷公司紅標——12 個指標的客戶靠表格很難看出這層關係 |
| 泳道 `Swimlane` | 客戶詳情 →「時間軸」 | 看到未來半年每個牌照甚麼時候要辦甚麼，便於合併同一時段的業務一次辦 |
| 熱力格 `HeatGrid` | 今日工作 →「到期日曆」 | 看出哪幾週特別忙，提早分配人手；點格子篩出當天到期 |
| 角色「矩陣」＋底部浮條 | 委託範圍（第 12 輪）、員工權限（第 14 輪） | 一屏看完全部公司 × 服務，批量改完一次提交，不用逐間點開 |
| `BoardView` 看板 | 業務 →「看板」（第 14 輪） | 工單卡在哪一步一目了然，拖動即改狀態 |
| 參數「面板」＋浮條 | 設定 → 到期事項 | 分組行內改提醒天數和開關，一次提交 |
| 代碼生成「流水線」連線 | 牌照 → CSV 匯入「欄位對應」 | 客戶的 Excel 表頭五花八門，自動對應並用連線顯示，對錯一眼看出、拖動即改 |
| 菜單「星圖」`MenuStarMap` | 牌照總表 →「口岸」（管理者 2026-10-16 指定要做） | 按口岸看全部牌照：每個口岸一個表盤，刻度是該口岸牌照的到期狀態佔比，點位是牌照、顏色是最嚴重狀態。用途：(1) 同一口岸的續期、備案常在同一辦事點辦，可按口岸批量安排；(2) 自有指標按口岸看庫存與使用（口岸不同價值不同：皇崗、深圳灣、港珠澳）；(3) 點表盤即篩出該口岸的牌照列表 |
| 角色「溯源」三層下鑽（同一組件） | 設定 → 員工「權限全景」（第 14 輪） | 一眼看清誰能做甚麼；停用、久未登入、只剩一位管理者等風險標紅 |
| 角色「溯源」三層下鑽（管理者附截圖指定） | 牌照總表 →「全景」 | 一屏看到全部客戶、牌照、公司及異常數（逾期、已註銷、資料不全）；點表盤看該類每一條，有問題的紅線一眼可見；再點進去看完整鏈路與到期——查問題、向客戶解釋結構時不用跳頁 |
| 岗位「阶梯」的脊線脈衝 | 工單詳情「步驟」（第 14 輪） | 改為直式步驟條（對角線階梯在步驟多時難讀），保留脊線脈衝逐級推進到目前步驟、完成步驟逐一點亮——一眼看到卡在哪一步 |
| `TickRing` 刻度環 | 今日工作「本週進度」 | 本週到期事項已辦／總數，刻度逐根點亮；讓團隊看到進度，激勵清單清零 |
| `TrendChart` 折線描繪 | 今日工作「到期趨勢」 | 未來 6 個月每月到期數，提早看到高峰月 |
| `Odometer` | 統計卡 | 數字滾動落定＝數據剛更新，用戶知道不是舊數 |
| `CommandPalette`、`HoverCard` | 全站 | ⌘K 直接找客戶或車牌；懸停車牌預覽到期，不用點進去 |
| 登入頁 `NeuralNet` 畫布、卡片輕傾、成功對勾 | 登入頁 | 品牌第一印象（管理者指定）；登入成功與失敗有明確回饋。每天只看一次，不影響工作效率 |
| 操作日誌「泳道」 | 設定 → 操作記錄（第 21 輪） | 按時間看誰改了甚麼，查錯時快 |

### 不做（為了做而做）

| 腳手架 | 原構想 | 不做的理由 |
|---|---|---|
| 字典「樣本冊」翻卡 | 業務範本翻卡編輯 | 翻卡多一步操作；範本編輯用普通列表＋抽屜更快 |
| 問答塢 `AskDock` | 頂欄「問問系統」 | 規則式問答答不到點子上會誤導；⌘K 搜尋＋篩選已覆蓋常用需要。V2 再評估 |
| 用戶「看板」 | 牌照「使用看板」 | 使用狀態由出租合約推算，不應手動拖動改 |
