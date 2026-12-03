<script setup>
import { computed, ref, watch } from 'vue'
import { api, user } from '../../api'
import { useAdminStore } from '../../store'
import Button from '../ui/Button.vue'
import Modal from '../ui/Modal.vue'
import FormDialog from './FormDialog.vue'
import Field from '../ui/Field.vue'
import TextInput from '../ui/TextInput.vue'
import Select from '../ui/Select.vue'
import Tag from '../ui/Tag.vue'
import DueDate from '../ui/DueDate.vue'
import PlateChip from '../ui/PlateChip.vue'

const props = defineProps({ plateId: String, customerId: String })
const emit = defineEmits(['saved'])
const { openPlateById, showError } = useAdminStore()
const canEdit = user()?.role === 'admin' || user()?.role === 'staff'
const registration = ref(null), available = ref([]), loading = ref(false), error = ref(''), saving = ref(false), open = ref(false), creating = ref(false)
const selection = ref({ main: '', deputies: ['', ''] }), newDriver = ref({ name: '' })
const viewingId = ref(''), detailForm = ref({ name: '', hkIdNo: '', homeReturnPermitNo: '', notes: '' }), detailSaving = ref(false), detailError = ref('')
const options = computed(() => [{ value: '', label: '不登記' }, ...available.value.map(driver => ({ value: driver.id, label: driver.name }))])
const driverDetail = driverId => available.value.find(item => item.id === driverId) || null
const viewingDriver = computed(() => viewingId.value ? driverDetail(viewingId.value) : null)

async function load() {
  if (!props.plateId || !props.customerId) return
  loading.value = true; error.value = ''
  try {
    const [plate, drivers] = await Promise.all([api(`/plates/${props.plateId}/drivers`), api(`/drivers?customerId=${encodeURIComponent(props.customerId)}`)])
    registration.value = plate; available.value = drivers
  } catch (cause) { error.value = `未能取得司機登記：${cause.message}` }
  finally { loading.value = false }
}
watch(() => [props.plateId, props.customerId], load, { immediate: true })

function openDriver(driverId) {
  const driver = driverDetail(driverId)
  if (!driver) return
  viewingId.value = driver.id
  detailError.value = ''
  detailForm.value = { name: driver.name || '', hkIdNo: driver.hkIdNo || '', homeReturnPermitNo: driver.homeReturnPermitNo || '', notes: driver.notes || '' }
}
function closeDriver() { viewingId.value = ''; detailError.value = '' }
async function saveDriverDetail() {
  if (!viewingDriver.value || detailSaving.value) return
  if (!detailForm.value.name.trim()) { detailError.value = '請填寫司機姓名'; return }
  detailSaving.value = true; detailError.value = ''
  try {
    await api(`/drivers/${viewingDriver.value.id}`, 'PATCH', { ...detailForm.value, name: detailForm.value.name.trim() })
    await load()
    emit('saved', '司機資料已儲存')
    closeDriver()
  } catch (cause) { detailError.value = cause.message }
  finally { detailSaving.value = false }
}
async function saveDocDate(driver, document, expiresOn) {
  try {
    await api('/tracked-items', 'PUT', { ownerType: 'driver', ownerId: driver.id, code: document.code, expiresOn })
    await load()
    emit('saved', '證件到期日已儲存')
    return true
  } catch (cause) { showError(cause); return false }
}
function jumpPlate(plateId) {
  closeDriver()
  if (plateId && plateId !== props.plateId) openPlateById(plateId)
}

function start() { const rows = registration.value?.drivers || []; selection.value = { main: rows.find(driver => driver.role === '主')?.driverId || '', deputies: [...rows.filter(driver => driver.role === '副').map(driver => driver.driverId), '', ''].slice(0, 2) }; error.value = ''; open.value = true }
async function save() { const chosen = [selection.value.main, ...selection.value.deputies].filter(Boolean); if (new Set(chosen).size !== chosen.length) { error.value = '同一位司機不能重複登記'; return } saving.value = true; error.value = ''; try { registration.value = await api(`/plates/${props.plateId}/drivers`, 'PUT', { drivers: chosen.map(driverId => ({ driverId, role: driverId === selection.value.main ? '主' : '副' })) }); open.value = false; emit('saved', '司機登記已更新') } catch (cause) { error.value = cause.message } finally { saving.value = false } }
async function create() { if (!newDriver.value.name.trim()) { error.value = '請填寫司機姓名'; return } saving.value = true; error.value = ''; try { const result = await api('/drivers', 'POST', { customerId: props.customerId, name: newDriver.value.name.trim() }); available.value.push(result); const vacant = selection.value.deputies.findIndex(id => !id); if (!selection.value.main) selection.value.main = result.id; else if (vacant !== -1) selection.value.deputies[vacant] = result.id; creating.value = false; newDriver.value = { name: '' }; emit('saved', '司機已新增，請儲存牌照登記') } catch (cause) { error.value = cause.message } finally { saving.value = false } }
async function sync() { saving.value = true; error.value = ''; try { registration.value = await api(`/plates/${props.plateId}/drivers/sync-from-card`, 'POST'); await load(); emit('saved', '司機登記已按批文卡同步') } catch (cause) { error.value = cause.message } finally { saving.value = false } }
defineExpose({ load })
</script>
<template>
  <section class="panel"><div class="panel-head"><div><h2>司機</h2><p>主司機最多一位，副司機最多兩位；點擊司機姓名可查看與編輯資料及證件到期日。</p></div><Button v-if="canEdit" size="sm" @click="start">更換司機</Button></div>
    <p v-if="loading" role="status">正在載入司機登記…</p><p v-if="error && !open && !creating" class="error" role="alert">{{ error }} <Button size="sm" @click="load">重試</Button></p>
    <p v-if="registration?.mismatch" class="warning">批文卡駕駛人與司機登記不一致 <Button v-if="canEdit" size="sm" :loading="saving" @click="sync">同步</Button></p>
    <div v-for="driver in registration?.drivers || []" :key="driver.driverId" class="driver-card">
      <div class="driver-card-head">
        <span class="driver-card-title">
          <Tag :tone="driver.role === '主' ? 'info' : 'neutral'">{{ driver.role }}司機</Tag>
          <button type="button" class="text-button driver-name-btn" @click="openDriver(driver.driverId)">{{ driver.name }}</button>
        </span>
        <span class="driver-card-meta">
          <span class="num cell-sub">登記日期 {{ driver.registeredOn || '未記錄' }}</span>
          <button type="button" class="text-button" @click="openDriver(driver.driverId)">查看資料 →</button>
        </span>
      </div>
      <div v-if="driverDetail(driver.driverId)?.documents?.length" class="driver-doc-list">
        <span v-for="doc in driverDetail(driver.driverId).documents" :key="doc.code" class="driver-doc-item">
          <span class="cell-sub">{{ doc.name }}</span>
          <DueDate v-if="doc.expiresOn" :date="doc.expiresOn" />
          <Tag v-else tone="neutral">未填</Tag>
        </span>
      </div>
    </div>
    <p v-if="registration && !registration.drivers.length" class="empty">尚未登記司機 <Button v-if="canEdit" size="sm" @click="start">更換司機</Button></p>
  </section>
  <Modal :open="!!viewingDriver" :title="viewingDriver ? `${viewingDriver.name} · 司機資料` : ''" sub="查看或更新司機資料、證件號碼、到期日及名下牌照。" :width="640" close-on-overlay @close="closeDriver">
    <template v-if="viewingDriver">
      <div class="form-grid">
        <Field label="姓名" required><TextInput v-model="detailForm.name" :disabled="!canEdit" /></Field>
        <Field label="香港身份證號碼"><TextInput v-model="detailForm.hkIdNo" :disabled="!canEdit" placeholder="只保存最後 4 碼" /></Field>
        <Field label="回鄉證號碼"><TextInput v-model="detailForm.homeReturnPermitNo" :disabled="!canEdit" /></Field>
      </div>
      <Field label="備註"><TextInput v-model="detailForm.notes" multiline :disabled="!canEdit" /></Field>
      <div class="driver-detail-section">
        <strong>證件到期日</strong>
        <div class="driver-detail-docs">
          <div v-for="doc in viewingDriver.documents || []" :key="doc.code" class="driver-detail-doc-row">
            <span>{{ doc.name }}</span>
            <DueDate :date="doc.expiresOn" :label="doc.name" :editable="canEdit" :on-save="value => saveDocDate(viewingDriver, doc, value)" />
          </div>
        </div>
      </div>
      <div class="driver-detail-section">
        <strong>已登記牌照</strong>
        <div v-if="viewingDriver.plates?.length" class="driver-detail-plates">
          <div v-for="plate in viewingDriver.plates" :key="plate.plateId" class="driver-detail-plate-row">
            <button type="button" class="phase-link" @click="jumpPlate(plate.plateId)">
              <PlateChip :plate="plate.mainlandPlate || plate.localPlate" :route="plate.route" />
            </button>
            <Tag :tone="plate.role === '主' ? 'info' : 'neutral'">{{ plate.role }}司機</Tag>
            <span class="num cell-sub">登記日期 {{ plate.registeredOn || '未記錄' }}</span>
          </div>
        </div>
        <p v-else class="cell-sub">尚未登記牌照</p>
      </div>
      <p v-if="detailError" class="error" role="alert">{{ detailError }}</p>
    </template>
    <template #footer>
      <Button @click="closeDriver">關閉</Button>
      <Button v-if="canEdit" variant="primary" :loading="detailSaving" @click="saveDriverDetail">儲存司機資料</Button>
    </template>
  </Modal>
  <FormDialog :open="open" title="更換司機" sub="從客戶司機名單選擇；新增司機後仍需儲存登記。" :saving="saving" @close="open = false" @submit="save">
    <Field label="主司機"><Select v-model="selection.main" :options="options" filterable /></Field><Field label="副司機一"><Select v-model="selection.deputies[0]" :options="options" filterable /></Field><Field label="副司機二"><Select v-model="selection.deputies[1]" :options="options" filterable /></Field><Button size="sm" @click="creating = true">新增司機</Button><p v-if="error" class="error" role="alert">{{ error }}</p>
  </FormDialog>
  <Modal :open="creating" title="新增司機" @close="creating = false"><Field label="姓名" required><TextInput v-model="newDriver.name" /></Field><p v-if="error" class="error" role="alert">{{ error }}</p><template #footer><Button @click="creating = false">取消</Button><Button variant="primary" :loading="saving" @click="create">新增司機</Button></template></Modal>
</template>
<style scoped>
.driver-card { display: grid; gap: 8px; padding: 12px 0; border-bottom: 1px solid var(--border); }
.driver-card:last-of-type { border-bottom: 0; }
.driver-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.driver-card-title, .driver-card-meta { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.driver-name-btn { font-weight: 600; }
.driver-doc-list { display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: center; }
.driver-doc-item { display: inline-flex; align-items: center; gap: 6px; }
.driver-detail-section { display: grid; gap: 8px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); }
.driver-detail-docs, .driver-detail-plates { display: grid; gap: 8px; }
.driver-detail-doc-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.driver-detail-plate-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
</style>
