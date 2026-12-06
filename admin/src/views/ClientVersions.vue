<script setup>
// 客戶端各端版本管理與強制更新（只限管理者）：支援 Android APK 直接上傳、四端版本號與強制更新開關，修改即時生效。
import { ref, computed, onMounted } from 'vue'
import { api, uploadBinary, dateTime } from '../api'
import { confirm } from '../composables/confirm'
import Segmented from '../components/ui/Segmented.vue'
import Field from '../components/ui/Field.vue'
import TextInput from '../components/ui/TextInput.vue'
import Switch from '../components/ui/Switch.vue'
import Button from '../components/ui/Button.vue'
import Tag from '../components/ui/Tag.vue'
import KeyValue from '../components/ui/KeyValue.vue'

const emit = defineEmits(['saved', 'error'])
const platforms = ref([]), apk = ref({ exists: false, size: 0, updatedAt: null, sha256: '' })
const active = ref('android'), loaded = ref(false), loadError = ref(''), saving = ref(false), formError = ref('')
const uploading = ref(false), checkingApk = ref(false), uploadPct = ref(0), uploadError = ref('')
const form = ref({ versionName: '', versionCode: '1', minVersionName: '', minVersionCode: '0', forceUpdate: false, url: '', notes: '' })

const platformOptions = [
  { value: 'android', label: 'Android App' },
  { value: 'ios', label: 'iOS App' },
  { value: 'mp_weixin', label: '微信小程序' },
  { value: 'h5', label: '網頁版' },
]
const currentRow = computed(() => platforms.value.find(p => p.platform === active.value) || null)
const isAndroid = computed(() => active.value === 'android')
const isIos = computed(() => active.value === 'ios')
const apkSizeText = computed(() => apk.value.exists ? `${(apk.value.size / 1048576).toFixed(1)} MB` : '尚未上傳')
const overviewItems = computed(() => platforms.value.map(p => ({
  label: p.label,
  value: `v${p.versionName}${p.platform === 'android' ? ` (+${p.versionCode})` : ''} · ${p.forceUpdate ? '強制更新中' : '一般提示'}`,
})))

function fillForm(row) {
  if (!row) return
  form.value = {
    versionName: row.versionName || '',
    versionCode: String(row.versionCode ?? 1),
    minVersionName: row.minVersionName || '',
    minVersionCode: String(row.minVersionCode ?? 0),
    forceUpdate: Boolean(row.forceUpdate),
    url: row.url || '',
    notes: row.notes || '',
  }
  formError.value = ''
}

async function load() {
  try {
    const data = await api('/client-versions')
    platforms.value = data.platforms || []
    apk.value = data.apk || { exists: false, size: 0, updatedAt: null }
    fillForm(currentRow.value)
    loadError.value = ''
  } catch (error) {
    loadError.value = error.message
  } finally {
    loaded.value = true
  }
}
onMounted(load)

function selectPlatform(key) {
  active.value = key
  fillForm(platforms.value.find(p => p.platform === key))
}

function syncMinToLatest() {
  form.value.forceUpdate = true
  if (isAndroid.value) form.value.minVersionCode = form.value.versionCode
  else form.value.minVersionName = form.value.versionName
}

async function sha256Hex(file) {
  if (!window.crypto?.subtle) return ''
  const buf = await file.arrayBuffer()
  const digest = await window.crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

async function pickApk(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  if (!/\.apk$/i.test(file.name)) { uploadError.value = '請選擇 .apk 安裝檔'; return }
  if (file.size > 120 * 1024 * 1024) { uploadError.value = 'APK 不可超過 120 MB'; return }
  uploadError.value = ''
  if (apk.value.exists && apk.value.sha256) {
    checkingApk.value = true
    try {
      const localHash = await sha256Hex(file)
      if (localHash && localHash === apk.value.sha256) {
        uploadError.value = '這個 APK 檔案與正式主機上現有的版本完全相同，無需重複上傳'
        return
      }
    } finally { checkingApk.value = false }
  }
  uploading.value = true; uploadPct.value = 0
  try {
    const res = await uploadBinary('/client-versions/android/apk', file, pct => { uploadPct.value = pct })
    apk.value = res.apk || apk.value
    emit('saved', `新版 APK 已上傳（${(res.size / 1048576).toFixed(1)} MB）；確認版本編號無誤後按「儲存設定」即可生效`)
  } catch (error) {
    uploadError.value = error.message
  } finally {
    uploading.value = false
  }
}

async function save() {
  formError.value = ''
  const vCode = Number(form.value.versionCode)
  const minCode = Number(form.value.minVersionCode)
  if (form.value.forceUpdate) {
    const target = isAndroid.value ? `versionCode ${minCode}` : `v${form.value.minVersionName}`
    const ok = await confirm({
      title: '確定啟用強制更新？',
      message: `所有低於 ${target} 的「${currentRow.value?.label || active.value}」用戶打開 App 時將無法略過，必須更新至 v${form.value.versionName}。請確認新版已正式發佈。`,
      confirmText: '確定啟用並儲存',
      danger: true,
    })
    if (!ok) return
  }
  saving.value = true
  try {
    const payload = {
      versionName: form.value.versionName.trim(),
      versionCode: isAndroid.value ? vCode : 1,
      minVersionName: form.value.minVersionName.trim(),
      minVersionCode: isAndroid.value ? minCode : 0,
      forceUpdate: Boolean(form.value.forceUpdate),
      url: form.value.url.trim(),
      notes: form.value.notes.trim(),
    }
    const updated = await api(`/client-versions/${active.value}`, 'PUT', payload)
    platforms.value = platforms.value.map(p => p.platform === updated.platform ? updated : p)
    fillForm(updated)
    emit('saved', `${updated.label} 版本設定已儲存並即時生效`)
  } catch (error) {
    formError.value = error.message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2>客戶端版本管理</h2>
        <p>統一管理各端版本號與強制更新開關，修改儲存後即時生效，不需重新部署。</p>
      </div>
    </div>

    <p v-if="!loaded" role="status">正在載入…</p>
    <p v-else-if="loadError" class="error" role="alert">{{ loadError }} <Button size="sm" @click="load">重試</Button></p>
    <template v-else>
      <KeyValue :items="overviewItems" />

      <div class="ver-tabs">
        <Segmented :model-value="active" :options="platformOptions" label="選擇客戶端" @update:model-value="selectPlatform" />
      </div>

      <div v-if="isAndroid" class="renter-link-share">
        <div class="ver-apk-head">
          <div class="ver-apk-meta">
            <strong>正式主機 APK 安裝檔</strong>
            <Tag :tone="apk.exists ? 'ok' : 'warning'">{{ apk.exists ? `${apkSizeText} · ${dateTime(apk.updatedAt)}${apk.sha256 ? ` · ${apk.sha256.slice(0, 8)}` : ''}` : '尚未上傳' }}</Tag>
          </div>
          <label class="file-button button">
            {{ checkingApk ? '正在核對檔案…' : uploading ? `上傳中 ${uploadPct}%…` : '上傳新版 APK' }}
            <input type="file" accept=".apk,application/vnd.android.package-archive" :disabled="uploading || checkingApk" @change="pickApk" />
          </label>
        </div>
        <p class="cell-sub ver-hint">建議先上傳新版 .apk，再調高下方 versionCode 並儲存，避免用戶下載到舊安裝檔。</p>
        <p v-if="uploadError" class="error" role="alert">{{ uploadError }}</p>
      </div>

      <div class="record-form ver-form">
        <div class="ver-row">
          <Field label="最新版本名稱" required hint="例如 1.1.5"><TextInput v-model="form.versionName" placeholder="1.1.5" /></Field>
          <Field v-if="isAndroid" label="最新版本編號（versionCode）" required hint="每次發佈須比上一版大"><TextInput v-model="form.versionCode" type="number" /></Field>
        </div>

        <Field label="強制更新" group :hint="isIos ? '請確認 App Store 已審核上架該版本，再開啟強制更新。' : '開啟後，低於最低版本的用戶必須更新才能繼續使用。'">
          <div class="ver-switch-row">
            <Switch v-model="form.forceUpdate" :label="form.forceUpdate ? '已啟用強制更新' : '關閉（僅建議更新，用戶可略過）'" />
            <Button size="sm" variant="text" @click="syncMinToLatest">設為與最新版一致</Button>
          </div>
        </Field>

        <Field v-if="isAndroid" label="最低可用版本編號（minVersionCode）" hint="低於此編號的 Android App 將被強制要求更新。">
          <TextInput v-model="form.minVersionCode" type="number" />
        </Field>
        <Field v-else label="最低可用版本名稱（minVersionName）" hint="低於此版本號的舊版將被要求更新，例如 1.1.5。">
          <TextInput v-model="form.minVersionName" placeholder="1.1.5" />
        </Field>

        <Field v-if="isAndroid || isIos" :label="isAndroid ? 'APK 下載網址' : 'App Store 商店網址'" :required="isAndroid || (isIos && form.forceUpdate)" :hint="isIos ? '例如 https://apps.apple.com/app/id…' : '正式下載位址，預設為 /download/dualplate.apk'">
          <TextInput v-model="form.url" :placeholder="isIos ? 'https://apps.apple.com/app/id…' : 'https://dualplate.masterappinc.com/download/dualplate.apk'" />
        </Field>

        <Field label="更新說明" hint="顯示在用戶更新提示框內。">
          <TextInput v-model="form.notes" multiline :rows="2" placeholder="例如：修正介面問題並優化使用體驗" />
        </Field>
      </div>

      <p v-if="currentRow?.updatedByName" class="cell-sub">上次修改：{{ currentRow.updatedByName }} · {{ dateTime(currentRow.updatedAt) }}</p>
      <p v-if="formError" class="error" role="alert">{{ formError }}</p>
      <div class="heading-actions"><Button variant="primary" :loading="saving" @click="save">儲存設定</Button></div>
    </template>
  </section>
</template>

<style scoped>
.ver-tabs { margin: 16px 0; }
.ver-form { max-width: 600px; margin-top: 16px; }
.ver-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.ver-apk-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ver-apk-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ver-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ver-hint { margin-top: 8px; }
.heading-actions { margin-top: 16px; }
</style>
