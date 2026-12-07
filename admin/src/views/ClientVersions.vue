<script setup>
// 客戶端各端版本管理與強制更新（獨立側欄頁，只限管理者）：
// 支援四端總覽切換、未儲存變更保護、Android APK 手動覆蓋上傳（平時由 GitHub Actions 自動發佈）、防呆校驗與即時生效。
import { ref, computed, watch, onMounted } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { api, privateFile, uploadBinary, dateTime } from '../api'
import { confirm } from '../composables/confirm'
import PageHeader from '../components/ui/PageHeader.vue'
import StatCard from '../components/ui/StatCard.vue'
import Segmented from '../components/ui/Segmented.vue'
import Field from '../components/ui/Field.vue'
import TextInput from '../components/ui/TextInput.vue'
import Switch from '../components/ui/Switch.vue'
import Button from '../components/ui/Button.vue'
import Tag from '../components/ui/Tag.vue'

const emit = defineEmits(['saved', 'error'])
const platforms = ref([]), apk = ref({ exists: false, size: 0, updatedAt: null, sha256: '' })
const staging = ref({ exists: false, size: 0, updatedAt: null, sha256: '', versionName: '', versionCode: 0, commitSha: '', matchesLive: false })
const active = ref('android'), loaded = ref(false), refreshing = ref(false), loadError = ref(''), saving = ref(false), formError = ref('')
const uploading = ref(false), checkingApk = ref(false), uploadPct = ref(0), uploadError = ref('')
const downloadingStaging = ref(false), promoting = ref(false), stagingError = ref('')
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
const isApp = computed(() => isAndroid.value || isIos.value)
const canOpenUrl = computed(() => /^https?:\/\//i.test(form.value.url.trim()))
const apkSizeText = computed(() => apk.value.exists ? `${(apk.value.size / 1048576).toFixed(1)} MB` : '尚未上傳')
const stagingSizeText = computed(() => staging.value.exists ? `${(staging.value.size / 1048576).toFixed(1)} MB` : '')
const stagingSummary = computed(() => {
  if (!staging.value.exists) return '尚無待發佈構建'
  const parts = []
  if (staging.value.versionName) parts.push(`v${staging.value.versionName}${staging.value.versionCode ? ` (+${staging.value.versionCode})` : ''}`)
  parts.push(stagingSizeText.value)
  if (staging.value.updatedAt) parts.push(dateTime(staging.value.updatedAt))
  if (staging.value.commitSha) parts.push(staging.value.commitSha.slice(0, 7))
  if (staging.value.sha256) parts.push(staging.value.sha256.slice(0, 8))
  return parts.join(' · ')
})
const notesCount = computed(() => form.value.notes.length)

const isDirty = computed(() => {
  const row = currentRow.value
  if (!row) return false
  return form.value.versionName.trim() !== (row.versionName || '')
    || (isAndroid.value && String(form.value.versionCode).trim() !== String(row.versionCode ?? 1))
    || (isIos.value && form.value.minVersionName.trim() !== (row.minVersionName || ''))
    || (isAndroid.value && String(form.value.minVersionCode).trim() !== String(row.minVersionCode ?? 0))
    || (isApp.value && Boolean(form.value.forceUpdate) !== Boolean(row.forceUpdate))
    || (isApp.value && form.value.url.trim() !== (row.url || ''))
    || form.value.notes.trim() !== (row.notes || '')
})

function compareSemver(a, b) {
  const pa = String(a || '').split('.').map(s => /^\d+$/.test(s) ? Number(s) : NaN)
  const pb = String(b || '').split('.').map(s => /^\d+$/.test(s) ? Number(s) : NaN)
  if (!pa.length || !pb.length || pa.some(Number.isNaN) || pb.some(Number.isNaN)) return null
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

function cardValue(row) {
  return row.platform === 'android' ? `v${row.versionName} (+${row.versionCode})` : `v${row.versionName}`
}
function cardHint(row) {
  if (row.platform === 'mp_weixin') return '版本記錄 · 微信自動更新'
  if (row.platform === 'h5') return '版本記錄 · 重整即最新'
  if (!row.forceUpdate) return '一般更新提示'
  return row.platform === 'android' ? `強制更新 · 最低 +${row.minVersionCode}` : `強制更新 · 最低 v${row.minVersionName}`
}
function cardTone(row) {
  if (row.platform === 'mp_weixin' || row.platform === 'h5') return 'neutral'
  return row.forceUpdate ? 'warning' : 'ok'
}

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

// 打開強制更新時，若最低版本還是空值或 0，自動帶入目前最新版本避免誤觸發驗證錯誤
watch(() => form.value.forceUpdate, enabled => {
  if (!enabled) return
  if (isAndroid.value && (!Number(form.value.minVersionCode) || Number(form.value.minVersionCode) < 1)) {
    form.value.minVersionCode = form.value.versionCode || '1'
  }
  if (!isAndroid.value && !form.value.minVersionName.trim()) {
    form.value.minVersionName = form.value.versionName.trim()
  }
})

async function load(manual = false) {
  if (manual) refreshing.value = true
  try {
    const data = await api('/client-versions')
    platforms.value = data.platforms || []
    apk.value = data.apk || { exists: false, size: 0, updatedAt: null, sha256: '' }
    staging.value = data.staging || { exists: false, size: 0, updatedAt: null, sha256: '', versionName: '', versionCode: 0, commitSha: '', matchesLive: false }
    fillForm(currentRow.value)
    loadError.value = ''
    if (manual) emit('saved', '已重新讀取最新客戶端版本資訊')
  } catch (error) {
    loadError.value = error.message
  } finally {
    loaded.value = true
    refreshing.value = false
  }
}
onMounted(() => load(false))

onBeforeRouteLeave(async () => {
  if (!isDirty.value) return true
  return confirm({
    title: '捨棄未儲存的修改？',
    message: `「${currentRow.value?.label || active.value}」尚有未儲存的修改，離開後將不會保留。`,
    confirmText: '捨棄並離開',
  })
})

function openTestUrl() {
  if (!canOpenUrl.value) return
  window.open(form.value.url.trim(), '_blank', 'noopener,noreferrer')
}

async function selectPlatform(key) {
  if (key === active.value) return
  if (isDirty.value) {
    const ok = await confirm({
      title: '捨棄未儲存的修改？',
      message: `「${currentRow.value?.label || active.value}」尚有未儲存的修改，切換後將還原為已儲存的設定。`,
      confirmText: '捨棄並切換',
    })
    if (!ok) return
  }
  active.value = key
  fillForm(platforms.value.find(p => p.platform === key))
}

function resetForm() {
  fillForm(currentRow.value)
}

function syncMinToLatest() {
  form.value.forceUpdate = true
  if (isAndroid.value) form.value.minVersionCode = form.value.versionCode
  else form.value.minVersionName = form.value.versionName
}

function validateBeforeSave() {
  const versionName = form.value.versionName.trim()
  const url = form.value.url.trim()
  const notes = form.value.notes.trim()
  const minVersionName = form.value.minVersionName.trim()
  if (!versionName || versionName.length > 40) return '請填寫最新版本名稱（1–40 字）'
  if (notes.length > 500) return '更新說明不可超過 500 字'
  if (url && !/^https?:\/\//i.test(url)) return '網址須以 https:// 開頭'

  if (isAndroid.value) {
    const vCode = Number(form.value.versionCode)
    const minCode = Number(form.value.minVersionCode)
    if (!Number.isInteger(vCode) || vCode < 1 || vCode > 999999) return '最新版本編號（versionCode）須為正整數'
    if (!Number.isInteger(minCode) || minCode < 0 || minCode > 999999) return '最低可用版本編號須為非負整數'
    if (!url) return 'Android 必須填寫 APK 下載網址'
    if (form.value.forceUpdate && (minCode < 1 || minCode > vCode)) return '啟用強制更新時，最低版本編號須介於 1 與最新版本編號之間'
  } else if (isIos.value && form.value.forceUpdate) {
    if (!minVersionName) return '啟用強制更新時，請填寫最低可用版本名稱'
    if ((compareSemver(minVersionName, versionName) ?? 0) > 0) return '最低可用版本不可高於最新版本'
    if (!/^https:\/\/(apps|itunes)\.apple\.com\//i.test(url)) return '啟用 iOS 強制更新時，請填寫正確的 App Store 商店網址'
  }
  return ''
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
    if (res.staging) staging.value = res.staging
    emit('saved', `新版 APK 已上傳（${(res.size / 1048576).toFixed(1)} MB）；確認版本編號無誤後按「儲存設定」即可生效`)
  } catch (error) {
    uploadError.value = error.message
  } finally {
    uploading.value = false
  }
}

async function downloadStagingApk() {
  if (!staging.value.exists || downloadingStaging.value) return
  downloadingStaging.value = true
  stagingError.value = ''
  try {
    const blob = await privateFile('/client-versions/android/staging-apk')
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `dualplate-${staging.value.versionName || 'staging'}-staging.apk`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (error) {
    stagingError.value = error.message
  } finally {
    downloadingStaging.value = false
  }
}

async function promoteStaging() {
  if (!staging.value.exists || promoting.value) return
  const verText = staging.value.versionName
    ? `v${staging.value.versionName}${staging.value.versionCode ? ` (+${staging.value.versionCode})` : ''}`
    : '最新測試包'
  const ok = await confirm({
    title: '設為正式版 APK？',
    message: `將把待發佈測試包（${verText}）切換為正式下載檔 /download/dualplate.apk，並同步最新版本號。原本的「強制更新」開關與最低版本不會自動變更。`,
    confirmText: '確定設為正式版',
  })
  if (!ok) return
  promoting.value = true
  stagingError.value = ''
  try {
    const res = await api('/client-versions/android/promote', 'POST')
    if (res.platform) {
      platforms.value = platforms.value.map(p => p.platform === res.platform.platform ? res.platform : p)
      fillForm(res.platform)
    }
    if (res.apk) apk.value = res.apk
    if (res.staging) staging.value = res.staging
    emit('saved', `已將 ${verText} 設為正式版 APK 並同步版本號`)
  } catch (error) {
    stagingError.value = error.message
  } finally {
    promoting.value = false
  }
}

async function save() {
  formError.value = validateBeforeSave()
  if (formError.value) return
  const vCode = Number(form.value.versionCode)
  const minCode = Number(form.value.minVersionCode)
  if (isApp.value && form.value.forceUpdate) {
    const target = isAndroid.value ? `versionCode ${minCode}` : `v${form.value.minVersionName.trim()}`
    const ok = await confirm({
      title: '確定啟用強制更新？',
      message: `所有低於 ${target} 的「${currentRow.value?.label || active.value}」用戶打開 App 時將無法略過，必須更新至 v${form.value.versionName.trim()}。請確認新版已正式發佈。`,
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
      minVersionName: isIos.value ? form.value.minVersionName.trim() : '',
      minVersionCode: isAndroid.value ? minCode : 0,
      forceUpdate: isApp.value ? Boolean(form.value.forceUpdate) : false,
      url: isApp.value ? form.value.url.trim() : '',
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
  <PageHeader title="客戶端版本" desc="獨立管理 Android、iOS、微信小程序與網頁版版本號、更新說明與強制更新開關；修改儲存後即時生效。">
    <Button :loading="refreshing" @click="load(true)">重新整理</Button>
  </PageHeader>

  <p v-if="!loaded" role="status">正在載入…</p>
  <p v-else-if="loadError" class="error" role="alert">{{ loadError }} <Button size="sm" @click="load(false)">重試</Button></p>
  <template v-else>
    <div class="metrics">
      <StatCard
        v-for="row in platforms"
        :key="row.platform"
        :label="row.label"
        :value="cardValue(row)"
        :hint="cardHint(row)"
        :tone="cardTone(row)"
        :active="active === row.platform"
        @click="selectPlatform(row.platform)"
      />
    </div>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>{{ currentRow?.label || '客戶端設定' }}</h2>
          <p v-if="isAndroid">推送到 main 後 GitHub Actions 會自動編譯簽名 APK 至下方「待發佈測試包」（不覆蓋正式版）；實測確認後點「設為正式版」即刻切換。</p>
          <p v-else-if="isIos">版本號請填寫安裝包內的實際版本（app/pubspec.yaml），待 App Store 審核上架後再開啟強制更新。</p>
          <p v-else>微信小程序由微信內建機制更新、網頁版重整即為最新；此處僅供版本記錄與營運對照，不攔截舊版。</p>
        </div>
        <div class="ver-head-tags">
          <Tag v-if="isApp" :tone="form.forceUpdate ? 'warning' : 'ok'">{{ form.forceUpdate ? '強制更新' : '一般提示' }}</Tag>
          <Tag v-else tone="neutral">版本記錄</Tag>
          <Tag v-if="isDirty" tone="info">未儲存</Tag>
        </div>
      </div>

      <div class="ver-tabs">
        <Segmented :model-value="active" :options="platformOptions" label="選擇客戶端" @update:model-value="selectPlatform" />
      </div>

      <div v-if="isAndroid" class="renter-link-share">
        <div class="ver-apk-head">
          <div class="ver-apk-meta">
            <strong>待發佈測試包（CI 自動構建）</strong>
            <Tag :tone="staging.exists ? (staging.matchesLive ? 'ok' : 'info') : 'neutral'">{{ stagingSummary }}</Tag>
            <Tag v-if="staging.exists && staging.matchesLive" tone="ok">已與正式版一致</Tag>
          </div>
          <div class="ver-apk-actions">
            <Button size="sm" :loading="downloadingStaging" :disabled="!staging.exists" @click="downloadStagingApk">下載測試包</Button>
            <Button size="sm" variant="primary" :loading="promoting" :disabled="!staging.exists || staging.matchesLive" @click="promoteStaging">設為正式版</Button>
          </div>
        </div>
        <p class="cell-sub ver-hint">每次推送開發變更只會更新這個測試包，不會影響客戶下載；在實機安裝確認無誤後，再按「設為正式版」替換正式檔。</p>
        <p v-if="stagingError" class="error" role="alert">{{ stagingError }}</p>
      </div>

      <div v-if="isAndroid" class="renter-link-share ver-apk-gap">
        <div class="ver-apk-head">
          <div class="ver-apk-meta">
            <strong>正式主機 APK 安裝檔</strong>
            <Tag :tone="apk.exists ? 'ok' : 'warning'">{{ apk.exists ? `${apkSizeText} · ${dateTime(apk.updatedAt)}${apk.sha256 ? ` · ${apk.sha256.slice(0, 8)}` : ''}` : '尚未上傳' }}</Tag>
          </div>
          <label class="file-button button">
            {{ checkingApk ? '正在核對檔案…' : uploading ? `上傳中 ${uploadPct}%…` : '手動上傳 APK' }}
            <input type="file" accept=".apk,application/vnd.android.package-archive" :disabled="uploading || checkingApk" @change="pickApk" />
          </label>
        </div>
        <p class="cell-sub ver-hint">客戶下載頁與 App 內更新均使用此正式檔；緊急情況亦可直接手動上傳 .apk 覆蓋。</p>
        <p v-if="uploadError" class="error" role="alert">{{ uploadError }}</p>
      </div>

      <div class="record-form ver-form">
        <div class="ver-row">
          <Field label="最新版本名稱" required :hint="isIos ? '須與 app/pubspec.yaml 一致，例如 1.1.5' : '三段版本號，例如 1.1.5'">
            <TextInput v-model="form.versionName" placeholder="1.1.5" />
          </Field>
          <Field v-if="isAndroid" label="最新版本編號（versionCode）" required hint="對應 pubspec.yaml 的 +構建號，每次發佈須遞增">
            <TextInput v-model="form.versionCode" type="number" />
          </Field>
        </div>

        <template v-if="isApp">
          <Field label="強制更新" group :hint="isIos ? '請確認 App Store 已審核上架該版本，再開啟強制更新。' : '開啟後，低於下方最低版本的用戶必須更新才能繼續使用。'">
            <div class="ver-switch-row">
              <Switch v-model="form.forceUpdate" :label="form.forceUpdate ? '已啟用強制更新' : '關閉（僅建議更新，用戶可略過）'" />
              <Button size="sm" variant="text" @click="syncMinToLatest">設為與最新版一致</Button>
            </div>
          </Field>

          <Field v-if="isAndroid" label="最低可用版本編號（minVersionCode）" :hint="form.forceUpdate ? '低於此編號的 Android App 將被強制要求更新。' : '目前未啟用強制更新，此值不會阻擋舊版用戶。'">
            <TextInput v-model="form.minVersionCode" type="number" />
          </Field>
          <Field v-else label="最低可用版本名稱（minVersionName）" :hint="form.forceUpdate ? '低於此版本號的舊版將被要求更新，不可高於最新版本。' : '目前未啟用強制更新，此值不會阻擋舊版用戶。'">
            <TextInput v-model="form.minVersionName" placeholder="1.1.5" />
          </Field>

          <Field :label="isAndroid ? 'APK 下載網址' : 'App Store 商店網址'" :required="isAndroid || (isIos && form.forceUpdate)" :hint="isIos ? '例如 https://apps.apple.com/app/id…' : '正式下載位址，預設為 /download/dualplate.apk'">
            <div class="ver-url-row">
              <TextInput v-model="form.url" :placeholder="isIos ? 'https://apps.apple.com/app/id…' : 'https://dualplate.masterappinc.com/download/dualplate.apk'" />
              <Button size="sm" :disabled="!canOpenUrl" @click="openTestUrl">測試開啟</Button>
            </div>
          </Field>
        </template>

        <Field label="更新說明" :hint="`以繁體中文條列 2–5 項用戶看得懂的改動（${notesCount} / 500 字）。`">
          <TextInput v-model="form.notes" multiline :rows="3" placeholder="• 新增或優化的功能說明&#10;• 修復已知問題並提升穩定性" />
        </Field>
      </div>

      <p v-if="currentRow?.updatedByName" class="cell-sub ver-updated">上次修改：{{ currentRow.updatedByName }} · {{ dateTime(currentRow.updatedAt) }}</p>
      <p v-if="formError" class="error" role="alert">{{ formError }}</p>
      <div class="heading-actions">
        <Button variant="primary" :loading="saving" :disabled="!isDirty" @click="save">儲存設定</Button>
        <Button v-if="isDirty" :disabled="saving" @click="resetForm">還原</Button>
      </div>
    </section>
  </template>
</template>

<style scoped>
.ver-tabs { margin: 16px 0; }
.ver-head-tags { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ver-form { max-width: 620px; margin-top: 16px; }
.ver-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.ver-apk-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ver-apk-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ver-apk-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ver-apk-gap { margin-top: 12px; }
.ver-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ver-url-row { display: flex; align-items: center; gap: 8px; }
.ver-url-row > :first-child { flex: 1; min-width: 0; }
.ver-hint { margin-top: 8px; }
.ver-updated { margin-top: 12px; }
.heading-actions { display: flex; align-items: center; gap: 10px; margin-top: 16px; }
</style>
