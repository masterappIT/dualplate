<template>
  <!-- 車牌徽章：縮小版仿真車牌，凡顯示車牌處都用它（docs/design-system.md 第二節）。 -->
  <view class="plate-chip" :class="[kind, size]" :aria-label="label + ' ' + shown"><text class="num">{{ shown }}</text></view>
</template>
<script setup>
import { computed } from 'vue'
// kind 自動判斷：內地（省份簡稱開頭，如「粵Z」）黑底白字；香港（1–2 個英文字母＋數字，或自訂字串）黃底黑字；
// 澳門（M 開頭加數字分段，如「MA-12-34」）黑底白字銀灰框並統一顯示為 XX-XX-XX；判斷不了用中性框。
const props = defineProps({ plate: { type: String, default: '' }, region: { type: String, default: '' }, size: { type: String, default: 'md' } })
const raw = computed(() => String(props.plate || '').trim() || '待補充')
const kind = computed(() => {
  if (props.region) return { 內地: 'mainland', 香港: 'hk', 澳門: 'mo' }[props.region] || 'unknown'
  const text = raw.value.toUpperCase()
  if (/^[一-龥]/.test(text)) return 'mainland'
  if (/^M[A-Z]?[-\s]?\d{2}[-\s]?\d{2}$/.test(text)) return 'mo'
  if (/^[A-Z0-9 ]{1,8}$/.test(text) && text !== '待補充') return 'hk'
  return 'unknown'
})
const shown = computed(() => {
  if (kind.value !== 'mo') return raw.value
  const compact = raw.value.toUpperCase().replace(/[\s-]+/g, '')
  const m = compact.match(/^([A-Z]{1,2})(\d{2})(\d{2})$/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : raw.value
})
const label = computed(() => ({ mainland: '內地車牌', hk: '香港車牌', mo: '澳門車牌', unknown: '車牌' })[kind.value])
</script>
<style scoped>
.plate-chip{display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:3px;padding:2px 8px;font-weight:800;line-height:1.3;white-space:nowrap;box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)}
.plate-chip .num{letter-spacing:.06em;line-height:1.4}
.md{font-size:var(--fs-body)}.sm{font-size:var(--fs-cap);padding:1px 6px}.lg{font-size:var(--fs-h);padding:4px 10px}
.mainland{background:#141414;color:#fff;box-shadow:inset 0 0 0 1px #141414,inset 0 0 0 2px #fff}
.hk{background:#F2C230;color:#111}
.mo{background:#141414;color:#fff;box-shadow:inset 0 0 0 1px #141414,inset 0 0 0 2px #c9c9c9}
.unknown{background:var(--muted-bg);color:var(--ink-3);box-shadow:inset 0 0 0 1px var(--rule);font-weight:700}
</style>
