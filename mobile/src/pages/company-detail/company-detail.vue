<template>
  <view class="page company-detail">
    <view v-if="loaded && !tabs.length" class="card empty">找不到這組公司的資料。</view>
    <template v-else-if="tabs.length">
      <view v-if="tabs.length > 1" class="segmented detail-tabs">
        <text v-for="t in tabs" :key="t.key" class="seg" :class="{ on: activeTab === t.key }" @click="switchTab(t.key)">{{ t.label }}</text>
      </view>

      <template v-if="currentCompany">
        <view class="card">
          <view class="row head-row">
            <text class="jur-badge" :class="currentCompany.jurisdiction === '內地' ? 'jur-cn' : 'jur-local'">{{ jurLabel }}</text>
            <text class="pill" :class="currentCompany.status === '已註銷' ? 'gray' : currentCompany.status !== '存續' ? 'amber' : ''">{{ currentCompany.status || '存續' }}</text>
          </view>
          <text class="page-title title-main">{{ currentCompany.name || currentCompany.nameEn || '未命名公司' }}</text>
          <text v-if="currentCompany.jurisdiction === '香港' && currentCompany.name && currentCompany.nameEn" class="subtle name-en">{{ currentCompany.nameEn }}</text>
          <text v-else-if="currentCompany.jurisdiction === '香港' && currentCompany.companyType !== '無限公司' && !currentCompany.nameEn" class="subtle note-amber">未填英文名稱</text>
          <text v-if="isPending('company', currentCompany.id)" class="pill amber pending-tag">已修改，待核對</text>

          <view v-if="!editing" class="facts">
            <view class="kv"><text class="k">{{ regLabel }}</text><text class="v num">{{ currentCompany.registrationNo || '未填寫' }}</text></view>
            <view v-if="currentCompany.jurisdiction === '香港' && currentCompany.companyType !== '無限公司'" class="kv"><text class="k">公司編號（CR）</text><text class="v num">{{ currentCompany.companyNumber || '未填寫' }}</text></view>
            <view class="kv"><text class="k">成立日期</text><text class="v num">{{ currentCompany.incorporatedOn || '未填寫' }}</text></view>
            <view v-if="currentCompany.jurisdiction === '內地'" class="kv"><text class="k">納稅人類型</text><text class="v">{{ currentCompany.taxpayerType || '未填寫' }}</text></view>
            <view class="action-bar">
              <button class="btn-sm solid" @click="editing = true">修改公司資料</button>
              <button v-if="!selfManagedMode" class="btn-sm" @click="openScope(currentCompany.id)">委託內容</button>
            </view>
          </view>
          <CompanyEditor v-else :key="currentCompany.id" :company="currentCompany" @close="editing = false" @saved="onSaved" />
        </view>

        <view class="card">
          <text class="section-title">公司事項</text>
          <view v-if="currentDeadlines.length" class="list">
            <view v-for="(d, i) in currentDeadlines" :key="d.code + ':' + (d.period || i)" class="row deadline-row">
              <view class="grow">
                <view class="item-head">
                  <text class="item-name">{{ d.name }}</text>
                  <text v-if="d.inProgress" class="pill" :class="progressTone(d)" @click.stop="openProgress(d)">{{ progressText(d) }}</text>
                  <text v-else-if="showSelfTag(d)" class="who">{{ selfHandled }}</text>
                </view>
                <text v-if="d.inProgress?.kind === 'light' && d.inProgress.note" class="subtle">進度：{{ d.inProgress.note }}</text>
                <text v-if="d.code === 'hk_nar1'" class="subtle">{{ d.detail ? d.detail + ' · ' : '' }}依成立日期自動推算</text>
                <text v-else-if="d.detail" class="subtle">{{ d.detail }}</text>
                <text v-if="isPending(d.ownerType, d.ownerId, 'date:' + d.code)" class="pill amber pending-tag">已修改，待核對</text>
              </view>
              <picker v-if="d.editable" mode="date" :value="d.dueOn" @change="saveDate(d, $event.detail.value)">
                <view class="date-edit">
                  <DueDate :date="d.dueOn" :days="d.daysLeft" :level="d.inProgress ? 'muted' : d.level" />
                  <text class="link">修改</text>
                </view>
              </picker>
              <view v-else-if="d.selfCompletable" class="date-edit">
                <DueDate :date="d.dueOn" :days="d.daysLeft" :level="d.inProgress ? 'muted' : d.level" />
                <button class="btn-done" :disabled="completing === d.code" @click="markDone(currentCompany.id, d)">{{ completing === d.code ? '處理中…' : '已辦好' }}</button>
              </view>
              <view v-else class="date-edit">
                <DueDate :date="d.dueOn" :days="d.daysLeft" :level="d.inProgress ? 'muted' : d.level" />
              </view>
            </view>
          </view>
          <text v-else class="subtle">目前沒有快到期的事項。</text>
          <view v-if="hasInProgress" class="progress-calm">目前無須你操作；辦妥後會更新紀錄並通知你。</view>
          <view v-if="lastCompleted && lastCompleted.companyId === currentCompany.id" class="undo-bar">
            <text class="subtle">已標記 {{ lastCompleted.period }} 年度「{{ lastCompleted.name }}」辦好</text>
            <text class="link" @click="undoDone">撤銷</text>
          </view>

          <view v-if="currentUndated.length" class="sub-block">
            <text class="side-label">還沒有填日期</text>
            <view v-for="(d, i) in currentUndated" :key="'u' + i" class="row deadline-row">
              <view class="grow">
                <text class="item-name">{{ d.name }}</text>
                <text v-if="d.hint" class="subtle">{{ companyHint(d.hint) }}</text>
              </view>
              <picker v-if="d.fill === 'date'" mode="date" @change="fillDate(d, $event.detail.value)">
                <text class="link">填日期</text>
              </picker>
            </view>
            <text class="subtle undated-note">填上到期日後，到期前會提醒你。</text>
          </view>
        </view>

        <view v-if="currentFilings.length" class="card">
          <text class="section-title">每月報帳</text>
          <view class="filing-grid">
            <view v-for="f in currentFilings.slice(0, 6)" :key="f.period" class="filing-cell">
              <text class="filing-month num">{{ Number(f.period.slice(5)) }}月</text>
              <text class="pill" :class="filingTone(f)">{{ filingWord(f) }}</text>
            </view>
          </view>
        </view>
        <button v-if="selfManagedMode && !editing" class="btn-line danger-btn" :disabled="deleting" @click="deleteCompany">{{ deleting ? '正在刪除…' : '刪除這間公司' }}</button>
      </template>

      <view v-else-if="activeTab === 'plates'" class="card">
        <text class="section-title">持有的牌照（{{ groupPlates.length }}）</text>
        <view v-for="p in groupPlates" :key="p.id" class="row rel-row" @click="openPlate(p.id)">
          <view class="plates">
            <PlateChip v-for="(part, i) in plateParts(p.label)" :key="i" :plate="part" />
            <text v-if="!plateParts(p.label).length" class="subtle">車牌待補充</text>
          </view>
          <text class="chev">›</text>
        </view>
      </view>
    </template>
    <wd-message-box />
  </view>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { api, getUser, openPlate, selfHandled, isSelfManaged, showSelfTag, forMode, clientStage } from '../../lib/api'
import { useBackClose } from '../../lib/back-close'
import { useConfirm } from '../../lib/choice'
import PlateChip from '../../components/PlateChip.vue'
import CompanyEditor from '../../components/CompanyEditor.vue'
import DueDate from '../../components/DueDate.vue'

useBackClose()
const confirmBox = useConfirm()
const selfManagedMode = ref(isSelfManaged())
const targetGroupId = ref('')
const targetCompanyId = ref('')
const data = ref({ groups: [], ungrouped: [] })
const pending = ref([])
const filingsMap = ref({})
const loaded = ref(false)
const activeTab = ref('')
const editing = ref(false)
const deleting = ref(false)
const completing = ref('')
const lastCompleted = ref(null)

const contextGroup = computed(() => {
  const groups = data.value.groups || []
  if (targetGroupId.value) {
    const g = groups.find(item => item.id === targetGroupId.value)
    if (g) return { members: [...(g.offshore || []), ...(g.mainland || [])], deadlines: g.deadlines || [], undated: g.undated || [], plates: g.plates || [] }
  }
  if (targetCompanyId.value) {
    for (const g of groups) {
      const members = [...(g.offshore || []), ...(g.mainland || [])]
      if (members.some(c => c.id === targetCompanyId.value)) {
        return { members, deadlines: g.deadlines || [], undated: g.undated || [], plates: g.plates || [] }
      }
    }
    const loose = (data.value.ungrouped || []).find(c => c.id === targetCompanyId.value)
    if (loose) return { members: [loose], deadlines: loose.deadlines || [], undated: loose.undated || [], plates: [] }
  }
  return { members: [], deadlines: [], undated: [], plates: [] }
})

const tabs = computed(() => {
  const items = contextGroup.value.members.map(c => ({
    key: c.id,
    label: c.jurisdiction === '香港' && c.companyType === '無限公司' ? '香港無限公司' : `${c.jurisdiction}公司`,
  }))
  if (contextGroup.value.plates.length) items.push({ key: 'plates', label: `牌照 (${contextGroup.value.plates.length})` })
  return items
})

watch(tabs, list => {
  if (!list.length) return
  if (activeTab.value && list.some(t => t.key === activeTab.value)) return
  if (targetCompanyId.value && list.some(t => t.key === targetCompanyId.value)) activeTab.value = targetCompanyId.value
  else activeTab.value = list[0].key
}, { immediate: true })

const currentCompany = computed(() => contextGroup.value.members.find(c => c.id === activeTab.value) || null)
const currentDeadlines = computed(() => currentCompany.value ? contextGroup.value.deadlines.filter(d => d.ownerId === currentCompany.value.id) : [])
const currentUndated = computed(() => currentCompany.value ? contextGroup.value.undated.filter(d => d.ownerId === currentCompany.value.id) : [])
const currentFilings = computed(() => currentCompany.value ? (filingsMap.value[currentCompany.value.id] || []) : [])
const groupPlates = computed(() => contextGroup.value.plates)

const jurLabel = computed(() => !currentCompany.value ? '' : currentCompany.value.jurisdiction === '香港' && currentCompany.value.companyType === '無限公司' ? '香港無限公司' : `${currentCompany.value.jurisdiction}公司`)
const regLabel = computed(() => !currentCompany.value ? '登記號碼' : currentCompany.value.jurisdiction === '內地' ? '統一社會信用代碼' : currentCompany.value.jurisdiction === '澳門' ? '商業登記編號' : '商業登記號碼')
const isPending = (type, id, field) => pending.value.some(x => x.entityType === type && x.entityId === id && (!field || x.field === field))
const companyHint = hint => String(hint || '').replace('在「我的公司」', '按「修改公司資料」')

async function deleteCompany() {
  const c = currentCompany.value
  if (!c || deleting.value) return
  const label = c.name || c.nameEn || '這間公司'
  const ok = await confirmBox.ask({ title: '確定刪除這間公司？', msg: `公司「${label}」及相關到期與報帳記錄會即時刪除，不能復原。`, ok: '刪除', cancel: '取消' })
  if (!ok) return
  deleting.value = true
  try {
    await api('/my/companies/' + encodeURIComponent(c.id), 'DELETE')
    uni.showToast({ title: '已刪除公司', icon: 'none' })
    setTimeout(() => uni.switchTab({ url: '/pages/companies/companies' }), 200)
  } catch (e) {
    uni.showToast({ title: e.message || '刪除失敗', icon: 'none' })
  } finally {
    deleting.value = false
  }
}
const plateParts = label => String(label || '').split(' · ').filter(part => part && !part.includes('待補'))
const hasInProgress = computed(() => currentDeadlines.value.some(d => Boolean(d.inProgress)) && !currentDeadlines.value.some(d => d.inProgress?.kind === 'work_order' && d.inProgress.status === '需要你提供資料'))
const progressTone = d => d.inProgress?.kind === 'work_order' && d.inProgress.status === '需要你提供資料' ? 'amber' : 'blue'
const progressText = d => { const p = d.inProgress; if (!p) return ''; const prefix = forMode('顧問代辦中', '代辦中'); if (p.kind === 'work_order') { const detail = p.status === '需要你提供資料' ? '等你補件' : clientStage(p.stage); return detail ? `${prefix} · ${detail}` : prefix } return prefix }
const openProgress = d => { if (d.inProgress?.kind === 'work_order') uni.navigateTo({ url: '/pages/request-detail/request-detail?id=' + encodeURIComponent(d.inProgress.requestId) }) }
const filingWord = f => f.status === '已完成' ? (f.zeroFiling ? '零申報' : '已完成') : f.status === '已申報' ? '已申報' : f.status === '公司已註銷' ? '不需申報' : ['資料已收', '會計處理中'].includes(f.status) ? '辦理中' : '待交資料'
const filingTone = f => ['已完成', '已申報'].includes(f.status) ? '' : f.status === '公司已註銷' ? 'gray' : f.status === '未開始' ? 'amber' : 'blue'

function switchTab(key) { activeTab.value = key; editing.value = false }
function openScope(id) { uni.navigateTo({ url: `/pages/scope/scope?id=${encodeURIComponent(id)}` }) }
async function onSaved() { editing.value = false; await load() }

async function fillDate(d, date) {
  if (!date) return
  try {
    await api('/my/dates', 'PUT', { ownerType: d.ownerType, ownerId: d.ownerId, code: d.code, expiresOn: date })
    await load()
    uni.showToast({ title: selfManagedMode.value ? '已記錄，到期前會提醒你' : '已記錄，顧問會再核對', icon: 'none' })
  } catch (e) { uni.showToast({ title: e.message, icon: 'none' }) }
}

async function saveDate(d, date) {
  if (!date || date === d.dueOn) return
  try {
    await api('/my/dates', 'PUT', { ownerType: d.ownerType, ownerId: d.ownerId, code: d.code, expiresOn: date })
    await load()
    uni.showToast({ title: forMode('到期日已更新，顧問會再核對', '到期日已更新'), icon: 'none' })
  } catch (e) { uni.showToast({ title: e.message, icon: 'none' }) }
}

async function markDone(companyId, d) {
  if (completing.value || !d.period) return
  const res = await confirmBox.ask({
    title: '確認已辦好？',
    msg: `確認 ${d.period} 年度的「${d.name}」已辦好？標記後下次提醒會自動順延至下一期。`,
    ok: '確認已辦好',
    cancel: '取消',
  })
  if (res !== 'confirm') return
  completing.value = d.code
  try {
    await api(`/my/companies/${companyId}/completions`, 'POST', { code: d.code, period: d.period })
    lastCompleted.value = { companyId, code: d.code, period: d.period, name: d.name }
    await load()
    uni.showToast({ title: '已標記辦好，已順延至下一期', icon: 'none' })
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  } finally {
    completing.value = ''
  }
}

async function undoDone() {
  const item = lastCompleted.value
  if (!item || completing.value) return
  completing.value = item.code
  try {
    await api(`/my/companies/${item.companyId}/completions`, 'DELETE', { code: item.code, period: item.period })
    lastCompleted.value = null
    await load()
    uni.showToast({ title: '已撤銷標記', icon: 'none' })
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  } finally {
    completing.value = ''
  }
}

async function load() {
  selfManagedMode.value = isSelfManaged()
  if (!getUser()) return uni.navigateTo({ url: '/pages/login/login' })
  try {
    data.value = await api('/my/companies')
    api('/my/pending').then(list => { pending.value = list }).catch(() => { pending.value = [] })
    api('/my/filings').then(list => { filingsMap.value = Object.fromEntries(list.map(item => [item.companyId, item.periods])) }).catch(() => {})
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  } finally {
    loaded.value = true
  }
}

onLoad(query => {
  targetGroupId.value = query?.groupId || ''
  targetCompanyId.value = query?.id || ''
  if (query?.edit === '1') editing.value = true
})
onShow(load)
</script>
<style scoped>
.detail-tabs{margin-bottom:14px}
.head-row{align-items:center;justify-content:space-between;margin-bottom:8px}
.jur-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:99px;font-size:var(--fs-cap);font-weight:700;line-height:18px}
.jur-local{background:var(--jade-soft);color:var(--jade)}
.jur-cn{background:var(--active-bg);color:var(--active)}
.title-main{margin-bottom:2px}
.name-en{margin-bottom:8px}
.note-amber{color:var(--due);margin-bottom:8px}
.pending-tag{margin-top:6px;width:fit-content}
.facts{margin-top:10px;border-top:1px solid var(--rule);padding-top:6px}
.facts .kv{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:4px 0}
.facts .kv .k{color:var(--ink-3);font-size:var(--fs-meta);flex-shrink:0}
.facts .kv .v{color:var(--ink);font-size:var(--fs-body);font-weight:600;text-align:right}
.action-bar{display:flex;gap:8px;margin-top:14px}.action-bar .btn-sm{flex:1}
.section-title{margin-top:0;margin-bottom:8px}
.deadline-row{align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--rule)}
.deadline-row:last-child{border-bottom:0;padding-bottom:0}
.item-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.item-head .who{margin-top:0}
.item-name{font-size:var(--fs-h);font-weight:700;line-height:1.4;color:var(--ink)}
.date-edit{display:flex;align-items:center;gap:8px;flex-shrink:0}
.btn-done{height:36px;line-height:36px;padding:0 12px;border-radius:var(--r-control);border:0;background:var(--jade-soft);color:var(--jade);font-size:var(--fs-cap);font-weight:700;white-space:nowrap;flex-shrink:0;margin:0}
.undo-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;padding:8px 12px;border-radius:var(--r-control);background:var(--paper)}
.undo-bar .subtle{flex:1;min-width:0}
.undo-bar .link{flex-shrink:0}
.sub-block{margin-top:14px;padding-top:12px;border-top:1px solid var(--rule)}
.side-label{display:block;font-size:var(--fs-meta);font-weight:700;color:var(--ink-3);margin-bottom:4px}
.undated-note{margin-top:8px}
.filing-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:6px}
.filing-cell{background:var(--paper);border-radius:var(--r-control);padding:8px 4px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:4px}
.filing-month{font-size:var(--fs-meta);font-weight:700;color:var(--ink)}
.rel-row{align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--rule)}
.rel-row:last-child{border-bottom:0;padding-bottom:0}
.plates{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.danger-btn{width:100%;margin-top:4px;color:var(--overdue);border-color:var(--overdue)}
.progress-calm{margin-top:12px;padding:10px 12px;border-radius:var(--r-card);background:var(--active-bg);border:1px solid #C4DCF7;color:var(--active);font-size:var(--fs-meta);line-height:1.5}
</style>
