<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { api, dateTime, photoData, privateFile } from '../../api'
import Tag from '../ui/Tag.vue'
import Modal from '../ui/Modal.vue'
import FilePreviewModal from './FilePreviewModal.vue'

// 車輛證件：內地行駛證、香港車輛牌照與牌簿／澳門車輛登記文件、保險單。上傳原件 → 系統讀出欄位，
// 只填入車輛資料中仍空白的欄（不覆蓋），香港車輛牌照的有效期寫入到期日；證件之間車架號碼、車牌不一致時提示。
const props = defineProps({ vehicleId: String })
const emit = defineEmits(['saved', 'error', 'updated'])
const data = ref(null), busy = ref(''), preview = ref(null)
const editing = ref(null), editForm = ref({}), savingEdit = ref(false), editOriginalUrl = ref('')
let editOriginalSeq = 0
const statusText = { uncertain: '請核對', failed: '未能辨識' }

async function load() {
  if (!props.vehicleId) return
  try { data.value = await api(`/vehicles/${encodeURIComponent(props.vehicleId)}/documents`) } catch (error) { emit('error', error) }
}
function summary(result, doc) {
  if (result.mime === 'application/pdf') return `${doc.label} PDF 原件已上傳（PDF 不自動辨識，請按原件手動核對填寫）`
  if (!doc.recognizable) return `${doc.label}原件已上傳`
  if (result.recognitionFailed) return `${doc.label}原件已上傳，但未能辨識，請按原件手動填寫`
  if (result.applied.length) return `${doc.label}已辨識，已填入：${result.applied.map(item => `${item.label} ${item.value}`).join('、')}；請對照原件核對`
  return `${doc.label}已辨識；沒有空白欄位需要填入，請對照原件核對`
}
function readPdfData(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error('PDF 文件不可超過 5 MB')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('PDF 文件無法讀取'))
    reader.readAsDataURL(file)
  })
}
async function upload(doc, event) {
  const file = event.target.files?.[0]
  if (!file || busy.value) return
  busy.value = doc.kind
  try {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')
    const image = isPdf ? await readPdfData(file) : await photoData(file)
    const result = await api(`/vehicles/${encodeURIComponent(props.vehicleId)}/documents/${doc.kind}`, 'POST', { image })
    data.value = { vehicleId: result.vehicleId, retired: result.retired, documents: result.documents, checks: result.checks }
    emit('updated', result.vehicle)
    emit('saved', summary(result, doc))
  } catch (error) { emit('error', error) } finally { busy.value = ''; event.target.value = '' }
}
function open(doc) {
  preview.value = { label: doc.label, mime: doc.mime || '', path: `/vehicles/${encodeURIComponent(props.vehicleId)}/documents/${doc.kind}/image` }
}
function revokeEditOriginal() {
  if (editOriginalUrl.value) {
    URL.revokeObjectURL(editOriginalUrl.value)
    editOriginalUrl.value = ''
  }
}
function closeEdit() {
  editOriginalSeq += 1
  revokeEditOriginal()
  editing.value = null
}
async function openEdit(doc) {
  const map = Object.fromEntries((doc.fields || []).map(field => [field.key, field.value || '']))
  const defs = doc.fieldDefs?.length ? doc.fieldDefs : (doc.fields || []).map(field => ({ key: field.key, label: field.label, type: 'text' }))
  editForm.value = Object.fromEntries(defs.map(def => [def.key, map[def.key] || '']))
  editing.value = { kind: doc.kind, label: doc.label, fieldDefs: defs }
  const seq = ++editOriginalSeq
  revokeEditOriginal()
  try {
    const raw = await privateFile(`/vehicles/${encodeURIComponent(props.vehicleId)}/documents/${doc.kind}/image`)
    if (seq !== editOriginalSeq || !editing.value) return
    const mime = (raw.type || doc.mime || '').toLowerCase()
    const blob = raw.type ? raw : (mime ? new Blob([raw], { type: mime }) : raw)
    editOriginalUrl.value = URL.createObjectURL(blob)
  } catch { /* 原件載入失敗不影響手動修正表單 */ }
}
async function saveEdit() {
  if (!editing.value || savingEdit.value) return
  savingEdit.value = true
  try {
    const label = editing.value.label
    const result = await api(`/vehicles/${encodeURIComponent(props.vehicleId)}/documents/${editing.value.kind}`, 'PATCH', { fields: editForm.value })
    data.value = { vehicleId: result.vehicleId, retired: result.retired, documents: result.documents, checks: result.checks }
    emit('updated', result.vehicle)
    const note = result.applied?.length ? `，並已更新車輛資料：${result.applied.map(item => `${item.label} ${item.value}`).join('、')}` : ''
    emit('saved', `${label}內容已修正${note}`)
    closeEdit()
  } catch (error) { emit('error', error) } finally { savingEdit.value = false }
}
onBeforeUnmount(() => { editOriginalSeq += 1; revokeEditOriginal() })
watch(() => props.vehicleId, load, { immediate: true })
defineExpose({ load })
</script>

<template>
  <section class="panel vehicle-documents">
    <div class="panel-head">
      <div>
        <h2>車輛證件</h2>
        <p>上傳原件相片或 PDF（相片會自動辨識車架號碼與日期，只填入仍空白的欄位，不會覆蓋已有資料；PDF 只存原件供查看）。</p>
      </div>
    </div>
    <div v-if="data?.checks?.length" class="document-checks" role="alert">
      <p v-for="check in data.checks" :key="check.code"><Tag tone="warning">請核對</Tag> {{ check.text }}</p>
    </div>
    <p v-if="data?.retired" class="cell-sub">這部車已換走，證件保留作記錄，不可再上傳。</p>
    <div v-if="data" class="document-grid">
      <article v-for="doc in data.documents" :key="doc.kind" class="document-item">
        <div class="document-head">
          <strong>{{ doc.label }}</strong>
          <Tag :tone="doc.uploaded ? 'ok' : doc.primary ? 'warning' : 'neutral'">{{ doc.uploaded ? '已上傳' : doc.primary ? '未上傳' : '可選' }}</Tag>
        </div>
        <small class="cell-sub">{{ doc.hint }}</small>
        <small v-if="doc.uploaded" class="cell-sub">{{ doc.uploadedByName || '—' }} 上傳於 {{ dateTime(doc.uploadedAt) }}</small>
        <dl v-if="doc.fields.length" class="key-value document-fields">
          <div v-for="field in doc.fields" :key="field.key">
            <dt>{{ field.label }}</dt>
            <dd>{{ field.value || '—' }} <Tag v-if="statusText[field.status]" tone="warning">{{ statusText[field.status] }}</Tag></dd>
          </div>
        </dl>
        <div class="document-actions">
          <button v-if="doc.uploaded" type="button" class="button" @click="open(doc)">看原件</button>
          <button v-if="doc.uploaded && doc.recognizable && !data.retired" type="button" class="button" @click="openEdit(doc)">修改內容</button>
          <label v-if="!data.retired" class="button file-button" :class="{ disabled: !!busy }">
            {{ busy === doc.kind ? (doc.recognizable ? '正在處理…' : '正在上傳…') : doc.uploaded ? '重新上傳' : '上傳相片／PDF' }}
            <input type="file" accept="image/png,image/jpeg,application/pdf" :disabled="!!busy" :aria-label="`上傳${doc.label}`" @change="upload(doc, $event)" />
          </label>
        </div>
      </article>
    </div>
    <p v-else class="cell-sub">正在載入證件…</p>
    <FilePreviewModal :open="!!preview" :title="preview ? `${preview.label} · 原件` : ''" sub="上傳的原件；請逐欄對照車輛資料。" :path="preview?.path" :mime="preview?.mime" :file-name="preview?.label" @close="preview = null" @error="emit('error', $event)" />
    <Modal :open="!!editing" :title="editing ? `修改${editing.label}內容` : ''" sub="對照原件手動修正辨識結果；空白或原由本證件填入的車輛資料會一併更新，不覆蓋其他已有資料。" :width="560" @close="closeEdit">
      <form v-if="editing" id="vehicle-doc-edit-form" class="form-grid" @submit.prevent="saveEdit">
        <label v-for="def in editing.fieldDefs" :key="def.key" class="field">
          <span>{{ def.label }}</span>
          <input v-if="def.type === 'date'" v-model="editForm[def.key]" type="date" />
          <input v-else-if="def.type === 'year'" v-model="editForm[def.key]" type="number" min="1950" max="2099" placeholder="例如 2021" />
          <input v-else v-model="editForm[def.key]" type="text" maxlength="60" :placeholder="`請輸入${def.label}`" />
        </label>
      </form>
      <template #footer>
        <a v-if="editOriginalUrl" :href="editOriginalUrl" target="_blank" rel="noopener" class="button modal-foot-start">新分頁看原件</a>
        <button type="button" class="button" :disabled="savingEdit" @click="closeEdit">取消</button>
        <button type="submit" form="vehicle-doc-edit-form" class="button primary" :disabled="savingEdit">{{ savingEdit ? '正在儲存…' : '儲存修正' }}</button>
      </template>
    </Modal>
  </section>
</template>

<style scoped>
.document-checks { display: grid; gap: 6px; margin-bottom: 12px; }
.document-checks p { margin: 0; }
.document-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.document-item { display: grid; align-content: start; gap: 6px; min-width: 0; padding: 12px; border: 1px solid var(--border); }
.document-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.document-fields { padding-top: 8px; border-top: 1px solid var(--border); }
.document-fields dd { overflow-wrap: anywhere; }
.document-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.file-button { position: relative; }
.file-button.disabled { pointer-events: none; opacity: .6; }
.modal-foot-start { margin-right: auto; text-decoration: none; }
.document-image { display: block; max-width: 100%; margin: 0 auto; }
</style>
