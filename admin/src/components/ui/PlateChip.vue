<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ plate?: string | null; route?: string }>()
// 統一車牌徽章：縮小版模擬真實車牌（內地按 GA 36—2018 440:140 比例與 7 字槽排版，香港反光黃牌，澳門黑牌銀框，均帶金屬光澤與錨釘）。
// 傳入「內地 · 香港」合併字串（點號前後有空格）時拆成兩個徽章；內地車牌本身的「粵Z·A123港」不拆。
const MM = 440
const LEFTS = [15.5, 72.5, 151.5, 208.5, 265.5, 322.5, 379.5]

const kind = (value: string) => {
  if (/^[京津滬渝冀豫雲遼黑湘皖魯新蘇浙贛鄂桂甘晉蒙陝吉閩貴粵青藏川寧瓊]/u.test(value)) return 'mainland'
  // 澳門車牌固定「M＋字母＋兩組兩位數字」；粵澳路線的非內地車牌也是澳門牌
  if (/^M[A-Z]?[-\s]?\d{2}[-\s]?\d{2}$/i.test(value) || (props.route === '粵澳' && value)) return 'macau'
  // 香港車牌含自訂車牌（如 LUCKY8、ME1KA、0NL1NG）：最多 8 個英文字母、數字或空格
  if (/^[A-Z0-9][A-Z0-9 ]{0,7}$/i.test(value)) return 'hongkong'
  return 'unknown'
}

const mainlandChars = (value: string) => {
  const compact = value.toUpperCase().replace(/[\s·•.-]/g, '').replace(/^粤/, '粵')
  const m = compact.match(/^([粵])([A-Z])([A-Z0-9]{4})([港澳])$/)
  return m ? [m[1], m[2], ...m[3].split(''), m[4]] : []
}

const isHan = (ch: string) => /[一-鿿]/.test(ch)
const slotStyle = (idx: number) => ({ left: (LEFTS[idx] / MM * 100) + '%', width: (45 / MM * 100) + '%' })

const format = (value: string, k: string) => {
  if (!value) return '待補充'
  if (k === 'macau') {
    const compact = value.toUpperCase().replace(/[\s-]+/g, '')
    const m = compact.match(/^([A-Z]{1,2})(\d{2})(\d{2})$/)
    return m ? `${m[1]}-${m[2]}-${m[3]}` : value
  }
  if (k === 'hongkong') {
    const compact = value.toUpperCase().replace(/\s+/g, '')
    const m = compact.match(/^([A-Z]{1,2})(\d{1,4})$/)
    return m ? `${m[1]} ${m[2]}` : value
  }
  if (k === 'mainland') {
    const compact = value.toUpperCase().replace(/[\s·•.-]/g, '').replace(/^粤/, '粵')
    const m = compact.match(/^([粵][A-Z])([A-Z0-9]{4}[港澳])$/)
    return m ? `${m[1]}·${m[2]}` : value
  }
  return value
}

const items = computed(() => {
  const list = String(props.plate || '').split(/\s+[·・]\s+/).map(item => item.trim()).filter(item => item && !/待補/.test(item))
  const rawList = list.length ? list : ['']
  return rawList.map(raw => {
    const k = kind(raw)
    const chars = k === 'mainland' ? mainlandChars(raw) : []
    return { raw, kind: k, chars, isGa: chars.length === 7, text: format(raw, k) }
  })
})
</script>
<template>
  <span v-if="items.length > 1" class="plate-chip-pair">
    <span v-for="(item, index) in items" :key="index" :class="['plate-chip', `plate-chip-${item.kind}`, { 'plate-chip-ga': item.isGa }]">
      <span v-if="item.kind === 'mainland' || item.kind === 'macau'" class="pc-rim" aria-hidden="true" />
      <span v-if="item.kind !== 'unknown'" class="pc-sheen" aria-hidden="true" />
      <template v-if="item.kind === 'mainland'">
        <span class="pc-rivet pc-r-tl" aria-hidden="true" /><span class="pc-rivet pc-r-tr" aria-hidden="true" />
        <span class="pc-rivet pc-r-bl" aria-hidden="true" /><span class="pc-rivet pc-r-br" aria-hidden="true" />
        <template v-if="item.isGa">
          <span v-for="(ch, ci) in item.chars" :key="ci" class="pc-slot" :style="slotStyle(ci)">
            <span :class="['pc-ch', isHan(ch) ? 'pc-han' : 'pc-latin']">{{ ch }}</span>
          </span>
          <span class="pc-dot" aria-hidden="true" />
        </template>
        <span v-else class="pc-num">{{ item.text }}</span>
      </template>
      <template v-else-if="item.kind === 'hongkong' || item.kind === 'macau'">
        <span class="pc-rivet pc-r-l" aria-hidden="true" /><span class="pc-rivet pc-r-r" aria-hidden="true" />
        <span class="pc-num">{{ item.text }}</span>
      </template>
      <span v-else class="pc-num">{{ item.text }}</span>
    </span>
  </span>
  <span v-else :class="['plate-chip', `plate-chip-${items[0].kind}`, { 'plate-chip-ga': items[0].isGa }]">
    <span v-if="items[0].kind === 'mainland' || items[0].kind === 'macau'" class="pc-rim" aria-hidden="true" />
    <span v-if="items[0].kind !== 'unknown'" class="pc-sheen" aria-hidden="true" />
    <template v-if="items[0].kind === 'mainland'">
      <span class="pc-rivet pc-r-tl" aria-hidden="true" /><span class="pc-rivet pc-r-tr" aria-hidden="true" />
      <span class="pc-rivet pc-r-bl" aria-hidden="true" /><span class="pc-rivet pc-r-br" aria-hidden="true" />
      <template v-if="items[0].isGa">
        <span v-for="(ch, ci) in items[0].chars" :key="ci" class="pc-slot" :style="slotStyle(ci)">
          <span :class="['pc-ch', isHan(ch) ? 'pc-han' : 'pc-latin']">{{ ch }}</span>
        </span>
        <span class="pc-dot" aria-hidden="true" />
      </template>
      <span v-else class="pc-num">{{ items[0].text }}</span>
    </template>
    <template v-else-if="items[0].kind === 'hongkong' || items[0].kind === 'macau'">
      <span class="pc-rivet pc-r-l" aria-hidden="true" /><span class="pc-rivet pc-r-r" aria-hidden="true" />
      <span class="pc-num">{{ items[0].text }}</span>
    </template>
    <span v-else class="pc-num">{{ items[0].text }}</span>
  </span>
</template>
