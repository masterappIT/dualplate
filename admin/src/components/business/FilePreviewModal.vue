<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { privateFile } from '../../api'
import Modal from '../ui/Modal.vue'
import Button from '../ui/Button.vue'

// 統一頁內預覽圖片與 PDF（工單附件、車輛證件、出租憑證、收費憑證、報帳回執），
// 避免在 async 後呼叫 window.open 被瀏覽器彈出視窗封鎖，並一律提供新分頁與下載。
const props = defineProps({
  open: Boolean,
  title: { type: String, default: '查看文件' },
  sub: { type: String, default: '' },
  path: { type: String, default: '' },
  fileName: { type: String, default: '' },
  mime: { type: String, default: '' }
})
const emit = defineEmits(['close', 'error'])

const loading = ref(false)
const error = ref('')
const blobUrl = ref('')
const detectedMime = ref('')
let requestSeq = 0

const effectiveMime = computed(() => (props.mime || detectedMime.value || '').toLowerCase())
const isPdf = computed(() => effectiveMime.value === 'application/pdf')
const isImage = computed(() => effectiveMime.value.startsWith('image/'))
const downloadName = computed(() => {
  if (props.fileName) return props.fileName
  const ext = isPdf.value ? '.pdf' : effectiveMime.value === 'image/png' ? '.png' : effectiveMime.value === 'image/jpeg' ? '.jpg' : ''
  return `${props.title || '文件'}${ext}`
})

function revoke() {
  if (blobUrl.value) {
    URL.revokeObjectURL(blobUrl.value)
    blobUrl.value = ''
  }
}

async function load() {
  const seq = ++requestSeq
  revoke()
  error.value = ''
  detectedMime.value = ''
  if (!props.open || !props.path) return
  loading.value = true
  try {
    const raw = await privateFile(props.path)
    if (seq !== requestSeq || !props.open) return
    const mime = (raw.type || props.mime || '').toLowerCase()
    detectedMime.value = mime
    const blob = raw.type ? raw : (mime ? new Blob([raw], { type: mime }) : raw)
    blobUrl.value = URL.createObjectURL(blob)
  } catch (cause) {
    if (seq !== requestSeq) return
    error.value = cause?.message || '文件載入失敗，請稍後重試'
    emit('error', cause)
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(() => [props.open, props.path], ([open]) => {
  if (open) load()
  else { requestSeq++; revoke(); loading.value = false; error.value = '' }
}, { immediate: true })

onBeforeUnmount(revoke)
</script>

<template>
  <Modal :open="open" :title="title" :sub="sub" :width="isPdf ? 920 : 760" close-on-overlay @close="emit('close')">
    <p v-if="loading" class="cell-sub" role="status">正在載入文件…</p>
    <p v-else-if="error" class="error" role="alert">{{ error }}</p>
    <img v-else-if="blobUrl && isImage" class="file-preview-image" :src="blobUrl" :alt="title" />
    <iframe v-else-if="blobUrl && isPdf" class="file-preview-pdf" :src="blobUrl" :title="title" />
    <p v-else-if="blobUrl" class="cell-sub">此文件格式無法在頁內預覽，請點擊下方按鈕下載查看。</p>
    <template #footer>
      <div class="file-preview-actions">
        <a v-if="blobUrl" class="button" :href="blobUrl" target="_blank" rel="noopener">在新分頁開啟</a>
        <a v-if="blobUrl" class="button" :href="blobUrl" :download="downloadName">下載原件</a>
        <Button @click="emit('close')">關閉</Button>
      </div>
    </template>
  </Modal>
</template>

<style scoped>
.file-preview-image { display: block; max-width: 100%; margin: 0 auto; }
.file-preview-pdf { display: block; width: 100%; height: 70vh; min-height: 420px; border: 1px solid var(--border); background: var(--surface); }
.file-preview-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; width: 100%; }
</style>
