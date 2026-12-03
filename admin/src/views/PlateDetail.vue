<template>
  <template v-if="selectedPlate">
  <div class="page-heading">
    <div>
      <button class="back" @click="view = 'plates'">← 返回牌照</button>
      <h1>
        <PlateChip :plate="selectedPlate.mainland_plate" />
        <PlateChip :plate="selectedPlate.local_plate" :route="selectedPlate.route" />
      </h1>
      <p class="plate-head-meta">
        <span>{{ selectedPlate.route }}</span>
        <span aria-hidden="true">·</span>
        <button v-if="plateCustomer" type="button" class="text-button" @click="openCustomer(plateCustomer)">{{ plateCustomer.name }}</button>
        <span v-else>{{ customerName(selectedPlate.customer_id) }}</span>
        <template v-if="plateCustomer?.phone">
          <span aria-hidden="true">·</span>
          <span class="num">{{ phoneText(plateCustomer.phone) }}</span>
        </template>
      </p>
    </div>
    <div class="heading-actions">
      <button v-if="isAdmin" class="button" @click="openRental()">＋ 新增合約</button>
      <button class="button primary" @click="startRequest">＋ 開工單</button>
    </div>
  </div>
  <section v-if="selectedPlate.warnings?.length" class="panel plate-warnings-panel" role="alert">
    <div class="status-warnings">
      <span v-for="warning in selectedPlate.warnings" :key="warning" class="warning">{{ warning }}</span>
    </div>
  </section>
  <section class="panel plate-summary-panel">
    <div class="plate-summary-grid">
      <div class="plate-summary-item">
        <span class="cell-sub">上牌／使用狀態</span>
        <div class="plate-summary-tags">
          <Tag :tone="selectedPlate.installation_status === '已上牌' ? 'ok' : selectedPlate.installation_status === '未上牌' ? 'warning' : 'neutral'">{{ selectedPlate.installation_status || '待核對' }}</Tag>
          <Tag :tone="usageTone(selectedPlate.usage_status)">{{ selectedPlate.usage_status || '待核對' }}</Tag>
        </div>
      </div>
      <div class="plate-summary-item">
        <span class="cell-sub">口岸與指標</span>
        <strong>{{ selectedPlate.port || '未設口岸' }} · {{ selectedPlate.indicator_category || '未設類別' }}</strong>
      </div>
      <div class="plate-summary-item">
        <span class="cell-sub">批文卡號／核對</span>
        <strong class="num">{{ selectedPlate.card_number || '未填卡號' }} · {{ selectedPlate.card_status || '待核對' }}</strong>
      </div>
      <div class="plate-summary-item">
        <span class="cell-sub">批文到期日</span>
        <div>
          <DueDate v-if="selectedPlate.card_expires_on" :date="selectedPlate.card_expires_on" />
          <span v-else class="cell-sub">未記錄</span>
        </div>
      </div>
    </div>
  </section>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2>批文卡 · 模擬卡預覽</h2>
        <p>
          客戶端同步顯示以下內容 · {{ selectedPlate.card_status || "待核對" }} ·
          {{ selectedPlate.card_updated_by || "尚未更新" }}
        </p>
      </div>
      <!-- 上傳放在標題列（管理者 2026-10-18）：選檔案後先對準框；還沒有正本時只可上傳並讀取 -->
      <div class="page-actions">
        <button class="button primary" @click="openCrop('read')">上傳並讀取內容</button>
        <button v-if="hasOriginal" class="button" @click="openCrop('save')">只保存正本</button>
      </div>
    </div>
    <div class="approval-admin-grid">
      <div>
        <ApprovalCard :key="selectedPlate.id" :data="cardDraft" />
        <!-- 原件縮圖放在模擬卡下面，點開放大對照（原本收在摺疊區） -->
        <p class="cell-sub">原件掃描與重新上傳（供核對）</p>
        <div class="card-original-row">
          <button v-for="side in ['front', 'back']" :key="side" type="button" class="card-original" :disabled="!selectedPlate.cardImages?.[side]" @click="viewing = side">
            <img v-if="selectedPlate.cardImages?.[side]" :src="selectedPlate.cardImages[side]" :alt="`${side === 'front' ? '正面' : '背面'}原件`" />
            <span v-else class="card-placeholder">尚未上傳</span>
            <strong>{{ side === "front" ? "正面" : "背面" }}</strong>
          </button>
        </div>
        <small class="cell-sub">只保存正本：資料不變，只留相片記錄。上傳並讀取內容：辨識後填入欄位，標為待核對。</small>
        <p class="preview-note">
          模板按提供的批文卡原件重繪；文字由欄位資料即時生成。上傳後請逐欄核對。
        </p>
      </div>
      <div>
        <div class="form-grid card-form-grid">
          <div v-for="field in cardFields" :key="field.key">
            <label
              >{{ field.label
              }}<span
                v-if="fieldStatusText(cardFieldStatus[field.key])"
                class="card-field-status"
                :class="fieldStatusClass(cardFieldStatus[field.key])"
                >{{ fieldStatusText(cardFieldStatus[field.key]) }}</span
              ></label
            ><input v-model="cardDraft[field.key]" />
          </div>
        </div>
        <button class="button" @click="saveCard">儲存並核對</button>
      </div>
    </div>
  </section>
  <CardCropper :open="cropOpen" :side="cropSide" :mode="cropMode" @close="cropOpen = false" @confirm="onCrop" />
  <Modal :open="!!viewing" :title="viewing === 'back' ? '背面原件' : '正面原件'" :width="880" close-on-overlay @close="viewing = ''">
    <img v-if="viewing && selectedPlate.cardImages?.[viewing]" :src="selectedPlate.cardImages[viewing]" class="card-original-full" alt="" />
  </Modal>
  <section class="panel plate-vehicle">
    <div class="panel-head">
      <div>
        <h2>車輛與證件</h2>
        <p>內地行駛證、{{ selectedPlate.route === '粵澳' ? '澳門車輛登記文件' : '香港車輛牌照' }}和保險單可在車輛頁上傳；已上傳原件可直接在此查看。</p>
      </div>
      <div>
        <button v-if="boundVehicle" type="button" class="button primary" @click="openVehicle(boundVehicle)">車輛資料與證件 →</button>
        <button v-else-if="selectedPlate.local_plate && selectedPlate.installation_status !== '未上牌'" type="button" class="button primary" :disabled="registering" @click="registerVehicle">{{ registering ? '正在登記…' : '登記這部車' }}</button>
      </div>
    </div>
    <template v-if="boundVehicle">
      <div class="plate-vehicle-facts">
        <div class="plate-summary-item">
          <span class="cell-sub">綁定車輛</span>
          <strong><PlateChip :plate="boundVehicle.plate" :route="boundVehicle.route" /></strong>
        </div>
        <div class="plate-summary-item">
          <span class="cell-sub">來源地／品牌型號</span>
          <strong>{{ boundVehicle.origin || '—' }} · {{ [boundVehicle.brand, boundVehicle.model].filter(Boolean).join(' ') || '品牌型號待補' }}</strong>
        </div>
        <div class="plate-summary-item">
          <span class="cell-sub">車架號碼</span>
          <strong class="num">{{ boundVehicle.vin || '待補' }}</strong>
        </div>
        <div class="plate-summary-item">
          <span class="cell-sub">製造年份／首次登記</span>
          <strong class="num">{{ boundVehicle.manufactured_year || '—' }} ／ {{ boundVehicle.first_registered_on || '待補' }}</strong>
        </div>
      </div>
      <div v-if="vehicleDocs?.checks?.length" class="plate-doc-checks" role="alert">
        <p v-for="check in vehicleDocs.checks" :key="check.code"><Tag tone="warning">請核對</Tag> {{ check.text }}</p>
      </div>
      <div v-if="vehicleDocs?.documents?.length" class="plate-doc-list">
        <div v-for="doc in vehicleDocs.documents" :key="doc.kind" class="plate-doc-chip">
          <span class="plate-doc-name">{{ doc.label }}</span>
          <Tag :tone="doc.uploaded ? 'ok' : doc.primary ? 'warning' : 'neutral'">{{ doc.uploaded ? '已上傳' : doc.primary ? '未上傳' : '可選' }}</Tag>
          <button v-if="doc.uploaded" type="button" class="text-button" @click="openVehicleDoc(doc)">看原件</button>
        </div>
      </div>
    </template>
    <div v-else class="record-row">
      <div>
        <strong>尚未登記車輛</strong>
        <small>{{ selectedPlate.installation_status === '未上牌' ? '這個牌照未上牌；上牌後再登記車輛。' : selectedPlate.local_plate ? `按港澳車牌 ${selectedPlate.local_plate} 登記這部車，之後即可上傳證件。` : '請先在下方填寫港澳車牌，再登記車輛。' }}</small>
      </div>
    </div>
  </section>
  <PlateDrivers ref="plateDrivers" :plate-id="selectedPlate.id" :customer-id="selectedPlate.customer_id" @saved="showSuccess" />
  <ExpiryPanel
    owner-type="plate"
    :owner-id="selectedPlate.id"
    @saved="showSuccess"
    @error="showError"
  />
  <CrossingRecords :plate-id="selectedPlate.id" @saved="crossingSaved" @error="showError" />
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2>關聯工單</h2>
        <p>與此兩地牌相關的進行中與歷史辦理紀錄；點擊可查看進度與客戶上傳文件。</p>
      </div>
      <button type="button" class="button" @click="startRequest">＋ 開工單</button>
    </div>
    <div v-for="req in selectedPlate.requests || []" :key="req.id" class="record-row">
      <div>
        <div class="plate-req-head">
          <strong>{{ req.title }}</strong>
          <Tag :tone="requestStatusTone(req.status)">{{ req.status }}</Tag>
        </div>
        <small class="num">目前階段：{{ req.stage || '待內部受理' }} · 截止：{{ req.due_on || '未設定' }} · 更新：{{ dateTime(req.updated_at) }}</small>
      </div>
      <div class="record-right">
        <button type="button" class="text-button" @click="openRequest(req)">查看工單 →</button>
      </div>
    </div>
    <div v-if="!(selectedPlate.requests?.length)" class="empty">
      尚無關聯工單，可按右上角「＋ 開工單」建立辦理項目。
    </div>
  </section>
  <div class="grid-two">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>牌照使用狀態</h2>
          <p>上牌與出租分開記錄</p>
        </div>
      </div>
      <div class="form-grid">
        <Field label="內地車牌"><TextInput v-model="plateForm.mainlandPlate" /></Field>
        <Field label="港／澳車牌"><TextInput v-model="plateForm.localPlate" /></Field>
        <Field label="上牌狀態"><Select v-model="plateForm.installationStatus" :options="['待核對', '未上牌', '已上牌']" /></Field>
        <Field label="使用狀態"><Select v-model="plateForm.usageStatus" :options="[{ value: '待核對', label: '待核對' }, { value: '自用', label: '自用' }, { value: '出租中', label: '出租中（由合約推算）', disabled: true }, { value: '暫停使用', label: '暫停使用' }]" /></Field>
        <Field label="綁定車輛"><Select v-model="plateForm.vehicleId" :options="vehicleOptions" /></Field>
        <Field label="批文卡號"><TextInput v-model="plateForm.cardNumber" /></Field>
        <Field label="批文卡有效期"><DateInput v-model="plateForm.cardExpiresOn" label="批文卡有效期" /></Field>
      </div>
      <Field label="備註"><TextInput v-model="plateForm.notes" multiline /></Field><button class="button" @click="savePlate">儲存兩地牌</button>
    </section>
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>出租記錄</h2>
          <p>合約與收款記錄，不代表官方轉讓批准</p>
        </div>
      </div>
      <div v-for="r in selectedPlate.rentalContracts" :key="r.id" class="record-row">
        <div>
          <strong>{{ r.renter_name }}</strong
          ><small
            >{{ r.renter_vehicle_plate || "承租車牌待補充" }} ·
            {{ r.starts_on || "開始待補充" }} 至
            {{ r.ends_on || "未定" }} · {{ rentMoney(r.rent_amount, r.currency) }}／期 · {{ r.collection_mode }}</small
          >
        </div>
        <div class="record-right">
          <strong>{{ r.status }}</strong
          ><button class="text-button" @click="openRental(r.id)">查看合約與收款 →</button>
        </div>
      </div>
      <div v-if="!selectedPlate.rentalContracts?.length" class="empty">
        尚無合約，可在頁首新增合約。
      </div>
    </section>
  </div>
  <section v-if="isAdmin" class="panel">
    <div class="panel-head">
      <div>
        <h2>關聯收費</h2>
        <p>綁定到此兩地牌的收費項目與已收進度。</p>
      </div>
      <button type="button" class="text-button" @click="openFees">前往收費列表 →</button>
    </div>
    <div v-for="fee in selectedPlate.fees || []" :key="fee.id" class="record-row">
      <div>
        <div class="plate-req-head">
          <strong>{{ fee.description }}</strong>
          <Tag :tone="fee.voided ? 'neutral' : fee.paid >= fee.amount ? 'ok' : fee.paid > 0 ? 'info' : 'warning'">{{ fee.voided ? '作廢' : fee.paid >= fee.amount ? '已收' : fee.paid > 0 ? '部分收' : '未收' }}</Tag>
        </div>
        <small class="num">{{ feeKindLabel[fee.kind] || fee.kind }} · 到期 {{ fee.due_on || '未設定' }} · 已收 {{ rentMoney(fee.paid, fee.currency) }}</small>
      </div>
      <div class="record-right">
        <strong class="num">{{ rentMoney(fee.amount, fee.currency) }}</strong>
      </div>
    </div>
    <div v-if="!(selectedPlate.fees?.length)" class="empty">
      尚無直接關聯此牌照的收費項目。
    </div>
  </section>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2>公司組與指標</h2>
        <p>管理指標所屬公司組、類別與口岸。</p>
      </div>
      <button v-if="plateCustomer" type="button" class="text-button" @click="openCustomer(plateCustomer)">前往客戶頁查看公司 →</button>
    </div>
    <div v-if="selectedPlate.companyStatuses?.length" class="plate-company-list">
      <div v-for="company in selectedPlate.companyStatuses" :key="company.id" class="plate-company-card">
        <div class="plate-company-head">
          <div>
            <span class="cell-sub">{{ company.jurisdiction }}公司</span>
            <strong><CompanyName :company="company" /></strong>
          </div>
          <Tag :tone="company.status === '存續' ? 'ok' : 'danger'">{{ company.status }}</Tag>
        </div>
        <small class="num cell-sub">
          <template v-if="company.jurisdiction === '內地'">
            統一社會信用代碼：{{ company.registration_no || '未填' }} · 納稅人類型：{{ company.taxpayer_type || '未填' }} · 報帳：{{ company.filing_cycle === 'quarterly' ? '按季' : '按月' }}
          </template>
          <template v-else>
            商業登記號：{{ company.registration_no || '未填' }}<template v-if="company.company_number"> · 公司編號：{{ company.company_number }}</template><template v-if="company.incorporated_on"> · 成立日：{{ company.incorporated_on }}</template>
          </template>
        </small>
      </div>
    </div>
    <div class="form-grid">
      <Field label="公司組"><Select v-model="plateForm.groupId" :options="groupOptions" /></Field>
      <Field label="指標類別"><Select v-model="plateForm.indicatorCategory" :options="indicatorCategoryOptions" /></Field>
      <Field label="口岸"><Select v-model="plateForm.port" :options="portOptions" /></Field>
    </div>
    <button class="button" @click="savePlate">儲存指標資料</button>
  </section>
  <ServiceScope v-if="isAdmin" owner-type="plate" :owner-id="selectedPlate.id" :is-self="!!plateCustomer?.is_self" @saved="showSuccess" @error="showError" />
  <PlateTransfer v-if="isAdmin" :plate="selectedPlate" :customers="customers" :groups="companyGroups" :vehicles="vehicles" @saved="transferSaved" @error="showError" />
  <FilePreviewModal :open="!!vehicleDocPreview" :title="vehicleDocPreview ? `${vehicleDocPreview.label} · 原件` : ''" sub="車輛證件原件" :path="vehicleDocPreview?.path" :mime="vehicleDocPreview?.mime" :file-name="vehicleDocPreview?.label" @close="vehicleDocPreview = null" @error="showError" />
  </template>
  <div v-else class="panel empty" role="status">正在載入牌照資料…</div>
</template>
<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { api, dateTime, phoneText, rentMoney, user } from '../api'
import ServiceScope from '../components/ui/ServiceScope.vue'
import CrossingRecords from '../components/ui/CrossingRecords.vue'
import PlateTransfer from '../components/ui/PlateTransfer.vue'
import { useAdminStore } from "../store";
import ApprovalCard from "../components/ApprovalCard.vue";
import ExpiryPanel from "../components/ExpiryPanel.vue";
import PlateChip from '../components/ui/PlateChip.vue';
import Field from '../components/ui/Field.vue';
import TextInput from '../components/ui/TextInput.vue';
import Select from '../components/ui/Select.vue';
import DateInput from '../components/ui/DateInput.vue';
import DueDate from '../components/ui/DueDate.vue';
import Tag from '../components/ui/Tag.vue';
import PlateDrivers from '../components/business/PlateDrivers.vue'
import CompanyName from '../components/business/CompanyName.vue'
import CardCropper from '../components/business/CardCropper.vue'
import FilePreviewModal from '../components/business/FilePreviewModal.vue'
import Modal from '../components/ui/Modal.vue'
const {
  selectedPlate,
  view,
  customerName,
  plateForm,
  vehicles,
  customers,
  companyGroups,
  refresh,
  savePlate,
  plateGroups,
  cardDraft,
  cardFields,
  saveCard,
  fieldStatusText,
  cardFieldStatus,
  fieldStatusClass,
  uploadCard,
  showSuccess,
  showError,
  newRequest,
  openVehicle,
  openCustomer,
  openRequest,
} = useAdminStore();
// 批文卡上傳：先開對準框，裁好的卡面才上傳；read＝上傳並讀取內容，save＝只保存正本
const hasOriginal = computed(() => !!(selectedPlate.value?.cardImages?.front || selectedPlate.value?.cardImages?.back))
const cropOpen = ref(false), cropMode = ref('read'), cropSide = ref('front'), viewing = ref('')
function openCrop(mode) {
  cropMode.value = hasOriginal.value ? mode : 'read'
  cropSide.value = selectedPlate.value?.cardImages?.front && !selectedPlate.value?.cardImages?.back ? 'back' : 'front'
  cropOpen.value = true
}
async function onCrop({ side, image }) {
  cropOpen.value = false
  await uploadCard(side, image, cropMode.value === 'read')
}
// 從批文卡建檔或匯入的牌照沒有車輛記錄：按港澳車牌登記並綁定，然後打開車輛頁上傳證件
const boundVehicle = computed(() => vehicles.value.find(vehicle => vehicle.id === selectedPlate.value?.vehicle_id) || null)
const plateCustomer = computed(() => customers.value.find(item => item.id === selectedPlate.value?.customer_id) || null)
const vehicleDocs = ref(null), vehicleDocPreview = ref(null)
watch(() => boundVehicle.value?.id, async vehicleId => {
  vehicleDocs.value = null
  if (!vehicleId) return
  try { vehicleDocs.value = await api(`/vehicles/${encodeURIComponent(vehicleId)}/documents`) } catch { vehicleDocs.value = null }
}, { immediate: true })
function openVehicleDoc(doc) {
  if (!boundVehicle.value?.id) return
  vehicleDocPreview.value = { label: doc.label, mime: doc.mime || '', path: `/vehicles/${encodeURIComponent(boundVehicle.value.id)}/documents/${doc.kind}/image` }
}
const registering = ref(false)
async function registerVehicle() {
  if (registering.value) return
  registering.value = true
  try {
    const result = await api(`/plate-assets/${encodeURIComponent(selectedPlate.value.id)}/vehicle`, 'POST')
    await refresh()
    showSuccess(result.created ? `已登記車輛 ${result.vehicle.plate}，請上傳證件` : `已綁定車輛 ${result.vehicle.plate}，請上傳證件`)
    await openVehicle(result.vehicle)
  } catch (error) { showError(error) } finally { registering.value = false }
}
const router = useRouter()
function openRental(contractId) { router.push({ path: '/rentals', query: contractId ? { contractId } : { plateId: selectedPlate.value.id, new: '1' } }) }
function openFees() { router.push({ path: '/fees' }) }
const isAdmin = user()?.role === 'admin'
// 為這個牌照開工單：帶入客戶、牌照與路線
// 改客戶或路線會清空已選牌照，所以等清空跑完再帶入牌照
function startRequest() { const plate = selectedPlate.value; newRequest.value.customerId = plate.customer_id; newRequest.value.route = plate.route || newRequest.value.route; nextTick(() => { newRequest.value.plateAssetId = plate.id; newRequest.value.vehicleId = plate.vehicle_id || '' }); view.value = 'new-request' }
const plateDrivers = ref(null)
watch(() => selectedPlate.value?.cardData, (current, previous) => { if (current && previous && current !== previous) plateDrivers.value?.load() })
async function crossingSaved(message) { showSuccess(message); await refresh() }
async function transferSaved(message) { showSuccess(message); await refresh(); view.value = 'plates' }
const usageTone = status => ({ '自用': 'ok', '出租中': 'info', '閒置': 'neutral', '暫停使用': 'warning' })[status] || 'neutral'
const requestStatusTone = status => ({ '已完成': 'ok', '待客戶提供': 'warning', '進行中': 'info', '已取消': 'neutral' })[status] || 'neutral'
const feeKindLabel = { annual: '年費', service: '代辦費', gov_fee: '政府規費', advance: '代墊', rent_commission: '租金管理費' }
const vehicleOptions = computed(() => [{ value: '', label: '未綁定' }, ...vehicles.value.filter(vehicle => vehicle.customer_id === selectedPlate.value?.customer_id && vehicle.route === selectedPlate.value?.route).map(vehicle => ({ value: vehicle.id, label: `${vehicle.plate} · ${vehicle.brand || ''} ${vehicle.model || ''}` }))]);
const groupOptions = computed(() => [{ value: '', label: '未分組' }, ...plateGroups.value.map(group => ({ value: group.id, label: group.name }))]);
const baseIndicatorCategories = ['投資類', '資格類', '人才類', '投資高新企業類', '捐贈類', '其他']
const indicatorCategoryOptions = computed(() => {
  const current = plateForm.value?.indicatorCategory
  const list = current && !baseIndicatorCategories.includes(current) ? [current, ...baseIndicatorCategories] : baseIndicatorCategories
  return [{ value: '', label: '未設定' }, ...list.map(value => ({ value, label: value }))]
})
const basePorts = ['深圳灣', '港珠澳大橋', '蓮塘／香園圍', '落馬洲', '皇崗', '文錦渡', '沙頭角', '拱北', '橫琴', '其他']
const portOptions = computed(() => {
  const current = plateForm.value?.port
  const list = current && !basePorts.includes(current) ? [current, ...basePorts] : basePorts
  return [{ value: '', label: '未設定' }, ...list.map(value => ({ value, label: value }))]
})
</script>

<style scoped>
.plate-head-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.plate-warnings-panel { padding-top: 12px; padding-bottom: 12px; }
.plate-summary-grid, .plate-vehicle-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px 16px; }
.plate-summary-item { display: grid; align-content: start; gap: 4px; min-width: 0; }
.plate-summary-tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.plate-doc-checks { display: grid; gap: 6px; margin-top: 12px; }
.plate-doc-checks p { margin: 0; }
.plate-doc-list { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); }
.plate-doc-chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border: 1px solid var(--border); background: var(--surface); }
.plate-doc-name { font-weight: 500; }
.plate-req-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.plate-company-list { display: grid; gap: 10px; margin-bottom: 14px; }
.plate-company-card { display: grid; gap: 4px; padding: 10px 12px; border: 1px solid var(--border); background: var(--surface); }
.plate-company-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.card-upload-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 4px; }
.file-button { position: relative; }
</style>
