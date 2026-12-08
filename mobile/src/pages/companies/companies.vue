<template>
  <view class="page companies">
    <view class="header-bar">
      <view class="header-stat">
        <text class="stat-num num">{{ orderedGroups.length }}</text>
        <text class="stat-label">組公司</text>
        <text v-if="overdueGroupCount" class="stat-dot red">· {{ overdueGroupCount }} 組需處理</text>
      </view>
      <button class="add-pill" @click="addCompany">＋ 新增公司</button>
    </view>

    <view v-if="orderedGroups.length + ungroupedList.length > 2" class="search-shell">
      <input class="search-input" v-model="keyword" placeholder="搜尋公司名稱或車牌…" />
      <text v-if="keyword" class="search-clear" @click="keyword = ''">×</text>
    </view>

    <view
      v-for="g in visibleGroups"
      :key="g.id"
      class="dossier-card"
      :class="g.toneClass"
      @click="openGroup(g.id)"
    >
      <view class="dossier-head">
        <view class="plate-wrap">
          <template v-if="g.plates.length">
            <PlateChip v-for="(part, i) in plateParts(g.plates[0].label)" :key="i" :plate="part" />
            <text v-if="g.plates.length > 1" class="more-badge num">+{{ g.plates.length - 1 }}</text>
          </template>
          <text v-else class="group-fallback">{{ g.name }}</text>
        </view>
        <text v-if="g.urgent" class="pill" :class="g.urgent.tone">{{ g.urgent.text }}</text>
        <text v-else class="pill">正常</text>
      </view>

      <view class="dossier-body">
        <view class="pair-rail" :class="{ single: g.members.length <= 1 }">
          <view v-for="(c, idx) in g.members" :key="c.id" class="entity-node">
            <view class="rail-col">
              <view class="node-dot" :class="c.jurisdiction === '內地' ? 'cn' : 'hk'" />
              <view v-if="idx < g.members.length - 1" class="rail-line" />
            </view>
            <view class="entity-info">
              <view class="entity-top">
                <text class="entity-tag" :class="c.jurisdiction === '內地' ? 'cn' : 'hk'">{{ jurShort(c) }}</text>
                <text v-if="c.status && c.status !== '存續'" class="pill mini" :class="c.status === '已註銷' ? 'gray' : 'amber'">{{ c.status }}</text>
              </view>
              <text class="entity-name" :class="{ 'is-primary': idx === 0 }">{{ c.name || c.nameEn || '未命名公司' }}</text>
              <text v-if="c.jurisdiction === '香港' && c.name && c.nameEn" class="entity-en">{{ c.nameEn }}</text>
            </view>
          </view>
        </view>
      </view>

      <view class="dossier-foot" :class="g.footTone">
        <view class="foot-left">
          <view class="foot-dot" :class="g.footTone" />
          <text v-if="g.nextDeadline" class="foot-text">{{ g.nextDeadline.name }} · {{ dueSummary(g.nextDeadline) }}</text>
          <text v-else-if="g.undatedCount" class="foot-text">尚有 {{ g.undatedCount }} 項待補日期</text>
          <text v-else class="foot-text">查看公司資料與年度事項</text>
        </view>
        <text class="foot-arrow">→</text>
      </view>
    </view>

    <view
      v-for="c in visibleUngrouped"
      :key="c.id"
      class="dossier-card"
      :class="c.toneClass"
      @click="openCompany(c.id)"
    >
      <view class="dossier-head">
        <text class="entity-tag" :class="c.jurisdiction === '內地' ? 'cn' : 'hk'">{{ jurShort(c) }}</text>
        <text v-if="c.status && c.status !== '存續'" class="pill" :class="c.status === '已註銷' ? 'gray' : 'amber'">{{ c.status }}</text>
        <text v-else-if="c.urgent" class="pill" :class="c.urgent.tone">{{ c.urgent.text }}</text>
        <text v-else class="pill">正常</text>
      </view>
      <view class="dossier-body">
        <text class="entity-name is-primary">{{ c.name || c.nameEn || '未命名公司' }}</text>
        <text v-if="c.jurisdiction === '香港' && c.name && c.nameEn" class="entity-en">{{ c.nameEn }}</text>
      </view>
      <view class="dossier-foot" :class="c.footTone">
        <view class="foot-left">
          <view class="foot-dot" :class="c.footTone" />
          <text v-if="c.nextDeadline" class="foot-text">{{ c.nextDeadline.name }} · {{ dueSummary(c.nextDeadline) }}</text>
          <text v-else-if="c.undatedCount" class="foot-text">尚有 {{ c.undatedCount }} 項待補日期</text>
          <text v-else class="foot-text">查看公司資料與年度事項</text>
        </view>
        <text class="foot-arrow">→</text>
      </view>
    </view>

    <view v-if="loaded && (orderedGroups.length || ungroupedList.length) && !visibleGroups.length && !visibleUngrouped.length" class="card empty">沒有符合條件的公司。</view>
    <view v-if="loaded && !orderedGroups.length && !ungroupedList.length && selfManagedMode" class="card empty-library">
      <text class="list-title">還沒有公司</text>
      <text class="list-sub">登記牌照時，批文卡上的公司會自動加到這裏。</text>
      <button class="primary empty-btn" @click="addPlate">拍批文卡</button>
    </view>
    <view v-else-if="loaded && !orderedGroups.length && !ungroupedList.length" class="card empty">公司資料由你的顧問整理後會顯示在這裏。</view>
  </view>
</template>
<script setup>
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { api, getUser, isSelfManaged } from '../../lib/api'
import PlateChip from '../../components/PlateChip.vue'

const selfManagedMode = ref(isSelfManaged())
const data = ref({ groups: [], ungrouped: [] })
const loaded = ref(false)
const keyword = ref('')

const levelRank = { overdue: 0, due: 1, upcoming: 3, ok: 4 }
const jurShort = c => c.jurisdiction === '香港' && c.companyType === '無限公司' ? '香港無限' : `${c.jurisdiction}公司`
const plateParts = label => String(label || '').split(' · ').filter(part => part && !part.includes('待補'))
const dueSummary = d => {
  if (d.inProgress) {
    const prefix = selfManagedMode.value ? '代辦中' : '顧問代辦中'
    if (d.inProgress.kind === 'work_order' && d.inProgress.status === '需要你提供資料') return `${prefix} · 等你補件`
    if (d.inProgress.kind === 'light' && d.inProgress.note) return `${prefix} · ${d.inProgress.note}`
    return prefix
  }
  if (d.daysLeft === 0) return '今天到期'
  if (typeof d.daysLeft === 'number' && d.daysLeft < 0) return `已過期 ${Math.abs(d.daysLeft)} 天`
  if (typeof d.daysLeft === 'number') return `${d.daysLeft} 天後到期`
  return d.dueOn || ''
}

function summarizeDeadlines(deadlines, undated) {
  const rankOf = d => {
    if (d.inProgress) return d.inProgress.kind === 'work_order' && d.inProgress.status === '需要你提供資料' ? 1 : 2
    return levelRank[d.level] ?? 9
  }
  const sorted = (deadlines || []).slice().sort((a, b) => rankOf(a) - rankOf(b) || String(a.dueOn || '').localeCompare(String(b.dueOn || '')))
  const overdue = sorted.filter(d => d.level === 'overdue' && !d.inProgress).length
  const due = sorted.filter(d => d.level === 'due' && !d.inProgress).length
  const inProgressCount = sorted.filter(d => Boolean(d.inProgress)).length
  const prefix = selfManagedMode.value ? '代辦中' : '顧問代辦中'
  const urgent = overdue
    ? { tone: 'red', text: `已逾期 ${overdue} 項`, needsAction: true }
    : due
      ? { tone: 'amber', text: `${due} 項快到期`, needsAction: true }
      : inProgressCount
        ? { tone: 'blue', text: inProgressCount === 1 ? prefix : `${inProgressCount} 項代辦中`, needsAction: false }
        : null
  const toneClass = overdue ? 'is-overdue' : due ? 'is-due' : inProgressCount ? 'is-progress' : 'is-ok'
  const first = sorted[0] || null
  const footTone = first?.inProgress
    ? (first.inProgress.kind === 'work_order' && first.inProgress.status === '需要你提供資料' ? 'amber' : 'blue')
    : first?.level === 'overdue' ? 'red' : first?.level === 'due' ? 'amber' : 'neutral'
  const rank = overdue ? 0 : due ? 1 : inProgressCount ? 2 : (undated || []).length ? 3 : 4
  return { nextDeadline: first, undatedCount: (undated || []).length, urgent, toneClass, footTone, rank }
}

const orderedGroups = computed(() => (data.value.groups || []).map(g => {
  const members = [...(g.offshore || []), ...(g.mainland || [])]
  const summary = summarizeDeadlines(g.deadlines, g.undated)
  return { ...g, members, plates: g.plates || [], ...summary }
}).sort((a, b) => a.rank - b.rank))

const overdueGroupCount = computed(() => orderedGroups.value.filter(g => g.urgent?.needsAction).length)

const ungroupedList = computed(() => (data.value.ungrouped || []).map(c => ({
  ...c,
  ...summarizeDeadlines(c.deadlines, c.undated),
})).sort((a, b) => a.rank - b.rank))

const visibleGroups = computed(() => {
  const key = keyword.value.trim().toLowerCase()
  if (!key) return orderedGroups.value
  return orderedGroups.value.filter(g => {
    const hay = [g.name, ...g.members.flatMap(c => [c.name, c.nameEn, c.registrationNo]), ...g.plates.map(p => p.label)].filter(Boolean).join(' ').toLowerCase()
    return hay.includes(key)
  })
})

const visibleUngrouped = computed(() => {
  const key = keyword.value.trim().toLowerCase()
  if (!key) return ungroupedList.value
  return ungroupedList.value.filter(c => [c.name, c.nameEn, c.registrationNo].filter(Boolean).join(' ').toLowerCase().includes(key))
})

function openGroup(groupId) { uni.navigateTo({ url: `/pages/company-detail/company-detail?groupId=${encodeURIComponent(groupId)}` }) }
function openCompany(id, edit = false) { uni.navigateTo({ url: `/pages/company-detail/company-detail?id=${encodeURIComponent(id)}${edit ? '&edit=1' : ''}` }) }
function addCompany() { uni.navigateTo({ url: '/pages/company-new/company-new' }) }
function addPlate() { uni.navigateTo({ url: '/pages/plate-create/plate-create' }) }

function openRequested() {
  const id = uni.getStorageSync('editCompany')
  if (!id) return
  uni.removeStorageSync('editCompany')
  openCompany(id, true)
}

async function load() {
  selfManagedMode.value = isSelfManaged()
  if (!getUser()) return uni.navigateTo({ url: '/pages/login/login' })
  try {
    data.value = await api('/my/companies')
    openRequested()
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  } finally {
    loaded.value = true
  }
}
onShow(load)
</script>
<style scoped>
.header-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
.header-stat{flex:1;min-width:0;display:flex;align-items:baseline;gap:4px;flex-wrap:wrap}
.stat-num{font-size:20px;font-weight:800;color:var(--jade-deep);line-height:1}
.stat-label{font-size:var(--fs-body);font-weight:700;color:var(--ink-2)}
.stat-dot{font-size:var(--fs-meta);font-weight:700;margin-left:4px}
.stat-dot.red{color:var(--overdue)}
.add-pill{flex-shrink:0;margin:0;height:36px;line-height:36px;padding:0 14px;border:0;border-radius:99px;background:var(--jade);color:#fff;font-size:var(--fs-meta);font-weight:700;white-space:nowrap}
.search-shell{display:flex;align-items:center;gap:8px;height:40px;padding:0 14px;margin-bottom:14px;border-radius:99px;background:var(--card);border:1px solid var(--rule)}
.search-input{flex:1;min-width:0;height:100%;font-size:16px;color:var(--ink)}
.search-clear{font-size:18px;color:var(--ink-3);padding:0 4px;line-height:1}

.dossier-card{margin-bottom:14px;border-radius:14px;background:var(--card);border:1px solid rgba(11,59,48,.09);box-shadow:0 6px 20px rgba(11,59,48,.06);overflow:hidden;cursor:pointer;transition:transform .16s ease,box-shadow .16s ease}
.dossier-card:active{transform:scale(.988);box-shadow:0 2px 8px rgba(11,59,48,.05)}
.dossier-card.is-overdue{border-color:rgba(194,54,42,.22)}
.dossier-card.is-due{border-color:rgba(196,122,0,.24)}
.dossier-card.is-progress{border-color:rgba(45,99,166,.22)}

.dossier-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;background:linear-gradient(135deg,#FAFAF7 0%,#F1F6F3 100%);border-bottom:1px solid rgba(11,59,48,.06)}
.dossier-card.is-overdue .dossier-head{background:linear-gradient(135deg,#FFF9F8 0%,#FDF0EE 100%)}
.dossier-card.is-due .dossier-head{background:linear-gradient(135deg,#FFFDF7 0%,#FDF5E4 100%)}
.dossier-card.is-progress .dossier-head{background:linear-gradient(135deg,#F8FBFF 0%,#EAF2FC 100%)}
.plate-wrap{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;flex:1}
.more-badge{display:inline-flex;align-items:center;justify-content:center;height:22px;padding:0 7px;border-radius:99px;background:rgba(11,59,48,.08);color:var(--jade-deep);font-size:11px;font-weight:700}
.group-fallback{font-size:var(--fs-body);font-weight:700;color:var(--jade-deep)}

.dossier-body{padding:14px 16px 12px}
.pair-rail{display:flex;flex-direction:column}
.entity-node{display:flex;align-items:stretch;gap:12px}
.rail-col{display:flex;flex-direction:column;align-items:center;width:12px;flex-shrink:0;padding-top:6px}
.node-dot{width:9px;height:9px;border-radius:99px;flex-shrink:0}
.node-dot.hk{background:var(--jade);box-shadow:0 0 0 3px var(--jade-soft)}
.node-dot.cn{background:var(--active);box-shadow:0 0 0 3px var(--active-bg)}
.rail-line{width:1.5px;flex:1;min-height:18px;margin:4px 0;background:linear-gradient(180deg,rgba(15,92,74,.28) 0%,rgba(45,99,166,.28) 100%);border-radius:2px}
.entity-info{flex:1;min-width:0;padding-bottom:12px}
.entity-node:last-child .entity-info{padding-bottom:0}
.entity-top{display:flex;align-items:center;gap:6px;margin-bottom:2px}
.entity-tag{font-size:11px;font-weight:700;letter-spacing:.02em}
.entity-tag.hk{color:var(--jade)}
.entity-tag.cn{color:var(--active)}
.entity-name{display:block;font-size:15px;font-weight:700;color:var(--ink);line-height:1.38}
.entity-name.is-primary{font-size:16px;color:var(--jade-deep)}
.entity-en{display:block;margin-top:2px;font-size:12px;color:var(--ink-3);line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pill.mini{font-size:11px;padding:1px 6px}

.dossier-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 12px 12px;padding:9px 12px;border-radius:10px;background:var(--paper)}
.dossier-foot.red{background:var(--overdue-bg)}
.dossier-foot.amber{background:var(--due-bg)}
.dossier-foot.blue{background:var(--active-bg)}
.foot-left{display:flex;align-items:center;gap:8px;flex:1;min-width:0}
.foot-dot{width:6px;height:6px;border-radius:99px;background:var(--ink-3);flex-shrink:0}
.foot-dot.red{background:var(--overdue)}
.foot-dot.amber{background:var(--due)}
.foot-dot.blue{background:var(--active)}
.foot-text{font-size:var(--fs-meta);font-weight:700;color:var(--ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dossier-foot.red .foot-text{color:var(--overdue)}
.dossier-foot.amber .foot-text{color:var(--due)}
.dossier-foot.blue .foot-text{color:var(--active)}
.foot-arrow{font-size:14px;font-weight:700;color:var(--ink-3);flex-shrink:0}
.dossier-foot.red .foot-arrow{color:var(--overdue)}
.dossier-foot.amber .foot-arrow{color:var(--due)}
.dossier-foot.blue .foot-arrow{color:var(--active)}

.empty-library{text-align:center;padding:24px 16px}.empty-btn{margin-top:14px}
</style>
