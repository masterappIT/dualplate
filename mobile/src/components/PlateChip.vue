<template>
  <!-- 車牌徽章：縮小版模擬真實車牌（內地按 GA 36—2018 比例與字槽排版，含金屬漸層、邊框、光澤與錨釘），凡顯示車牌處統一使用。 -->
  <view class="plate-chip" :class="[kind, size, { 'is-ga': isGaMainland }]" :aria-label="label + ' ' + shown">
    <view v-if="kind === 'mainland' || kind === 'mo'" class="rim" />
    <view v-if="kind !== 'unknown'" class="sheen" />
    <template v-if="kind === 'mainland'">
      <template v-if="isGaMainland">
        <view class="rivet r-tl" /><view class="rivet r-tr" /><view class="rivet r-bl" /><view class="rivet r-br" />
        <view v-for="(ch, idx) in mainlandChars" :key="idx" class="slot" :style="slotStyle(idx)">
          <text class="ch" :class="isHan(ch) ? 'han' : 'latin'">{{ ch }}</text>
        </view>
        <view class="dot" />
      </template>
      <text v-else class="num">{{ shown }}</text>
    </template>
    <template v-else-if="kind === 'hk' || kind === 'mo'">
      <view class="rivet r-l" /><view class="rivet r-r" />
      <text class="num">{{ shown }}</text>
    </template>
    <text v-else class="num">{{ shown }}</text>
  </view>
</template>
<script setup>
import { computed } from 'vue'
const props = defineProps({ plate: { type: String, default: '' }, region: { type: String, default: '' }, size: { type: String, default: 'md' } })
const MM = 440
const LEFTS = [15.5, 72.5, 151.5, 208.5, 265.5, 322.5, 379.5]
const raw = computed(() => String(props.plate || '').trim() || '待補充')
const kind = computed(() => {
  if (props.region) return { 內地: 'mainland', 香港: 'hk', 澳門: 'mo' }[props.region] || 'unknown'
  const text = raw.value.toUpperCase()
  if (/^[一-龥]/.test(text)) return 'mainland'
  if (/^M[A-Z]?[-\s]?\d{2}[-\s]?\d{2}$/.test(text)) return 'mo'
  if (/^[A-Z0-9 ]{1,8}$/.test(text) && text !== '待補充') return 'hk'
  return 'unknown'
})
const mainlandChars = computed(() => {
  if (kind.value !== 'mainland') return []
  const compact = raw.value.toUpperCase().replace(/[\s·•.-]/g, '').replace(/^粤/, '粵')
  const m = compact.match(/^([粵])([A-Z])([A-Z0-9]{4})([港澳])$/)
  return m ? [m[1], m[2], ...m[3].split(''), m[4]] : []
})
const isGaMainland = computed(() => mainlandChars.value.length === 7)
const isHan = ch => /[一-鿿]/.test(ch)
const slotStyle = idx => ({ left: (LEFTS[idx] / MM * 100) + '%', width: (45 / MM * 100) + '%' })
const shown = computed(() => {
  const text = raw.value
  if (kind.value === 'mo') {
    const compact = text.toUpperCase().replace(/[\s-]+/g, '')
    const m = compact.match(/^([A-Z]{1,2})(\d{2})(\d{2})$/)
    return m ? `${m[1]}-${m[2]}-${m[3]}` : text
  }
  if (kind.value === 'hk') {
    const compact = text.toUpperCase().replace(/\s+/g, '')
    const m = compact.match(/^([A-Z]{1,2})(\d{1,4})$/)
    return m ? `${m[1]} ${m[2]}` : text
  }
  if (kind.value === 'mainland') {
    const compact = text.toUpperCase().replace(/[\s·•.-]/g, '').replace(/^粤/, '粵')
    const m = compact.match(/^([粵][A-Z])([A-Z0-9]{4}[港澳])$/)
    return m ? `${m[1]}·${m[2]}` : text
  }
  return text
})
const label = computed(() => ({ mainland: '內地車牌', hk: '香港車牌', mo: '澳門車牌', unknown: '車牌' })[kind.value])
</script>
<style scoped>
.plate-chip{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:4px;font-weight:800;line-height:1;white-space:nowrap;overflow:hidden;box-sizing:border-box}
.plate-chip .num{position:relative;z-index:1;letter-spacing:.04em;line-height:1.2}

/* 尺寸：默認中號、小號、大號 */
.md{height:26px;padding:0 12px;font-size:13px}
.sm{height:21px;padding:0 9px;font-size:11px;border-radius:3px}
.lg{height:31px;padding:0 14px;font-size:15px;border-radius:5px}

/* 內地港澳入出境黑牌：精準 440:140 比例 + 壓紋黑金屬漸層 + 細白內框 + 四角錨釘 + GA 36 字槽 */
.mainland{background:linear-gradient(180deg,#282828 0%,#0b0b0b 45%,#151515 100%);color:#f5f5f5;box-shadow:0 2px 5px rgba(0,0,0,.38),0 1px 0 #000,inset 0 1px 0 rgba(255,255,255,.22),inset 0 -1px 0 rgba(0,0,0,.65)}
.mainland.is-ga{padding:0}
.mainland.is-ga.sm{width:76px;height:24px;border-radius:3px}
.mainland.is-ga.md{width:94px;height:30px;border-radius:4px}
.mainland.is-ga.lg{width:114px;height:36px;border-radius:5px}
.mainland .rim{position:absolute;top:1.5px;right:1.5px;bottom:1.5px;left:1.5px;border:1px solid #f2f2f2;border-radius:2.5px;box-shadow:0 1px 1px rgba(0,0,0,.75),inset 0 1px 1px rgba(0,0,0,.75);pointer-events:none}
.mainland.sm .rim{top:1.2px;right:1.2px;bottom:1.2px;left:1.2px;border-radius:2px}
.mainland .slot{position:absolute;top:21%;height:58%;display:flex;align-items:center;justify-content:center;z-index:1;overflow:visible}
.mainland .ch{color:#f5f5f5;line-height:1;white-space:nowrap;font-weight:700;text-shadow:0 -.5px 0 rgba(255,255,255,.35),0 1px 1px rgba(0,0,0,.9)}
.mainland .latin{font-family:'DIN Alternate','DIN Condensed','Arial Narrow',Arial,sans-serif;transform:scaleX(.66)}
.mainland .han{font-family:'PingFang SC','Heiti SC','Microsoft YaHei',sans-serif;transform:scaleX(.62)}
.mainland.sm .latin{font-size:14.5px}.mainland.sm .han{font-size:10.5px}
.mainland.md .latin{font-size:18px}.mainland.md .han{font-size:13px}
.mainland.lg .latin{font-size:21.5px}.mainland.lg .han{font-size:15.5px}
.mainland .dot{position:absolute;left:30.57%;top:50%;transform:translate(-50%,-50%);width:3px;height:3px;border-radius:50%;background:#f5f5f5;box-shadow:0 1px 1px rgba(0,0,0,.85);z-index:1;pointer-events:none}
.mainland.sm .dot{width:2.2px;height:2.2px}
.mainland.lg .dot{width:3.6px;height:3.6px}

/* 香港反光黃牌：真實反光黃漸層 + 深琥珀邊框 + 左右上角錨釘 */
.hk{background:linear-gradient(180deg,#ffd83a 0%,#f6c400 55%,#eab900 100%);color:#111;border:1px solid rgba(60,45,0,.55);box-shadow:0 2px 4px rgba(0,0,0,.22),inset 0 1px 0 rgba(255,255,255,.62),inset 0 -1px 0 rgba(120,85,0,.35);padding:0 13px}
.hk.sm{padding:0 10px}.hk.lg{padding:0 15px}
.hk .num{font-family:Arial,'Helvetica Neue',sans-serif;font-weight:800;transform:scaleX(.88);text-shadow:0 1px 0 rgba(255,255,255,.4)}

/* 澳門黑牌：金屬黑漸層 + 銀白細框 + 左右錨釘 */
.mo{background:linear-gradient(180deg,#282828 0%,#0f0f0f 48%,#181818 100%);color:#f5f5f5;box-shadow:0 2px 5px rgba(0,0,0,.34),inset 0 1px 0 rgba(255,255,255,.2);padding:0 13px}
.mo.sm{padding:0 10px}.mo.lg{padding:0 15px}
.mo .rim{position:absolute;top:1.5px;right:1.5px;bottom:1.5px;left:1.5px;border:1px solid rgba(215,218,222,.85);border-radius:2.5px;pointer-events:none}
.mo .num{font-family:'DIN Alternate',Arial,sans-serif;font-weight:800;transform:scaleX(.9);text-shadow:0 1px 1px rgba(0,0,0,.8)}

/* 未知／未填 */
.unknown{background:var(--muted-bg);color:var(--ink-3);border:1px solid var(--rule);font-weight:700;padding:0 9px}

/* 斜向金屬反光 */
.sheen{position:absolute;inset:0;background:linear-gradient(160deg,rgba(255,255,255,.22) 0%,rgba(255,255,255,.06) 34%,rgba(255,255,255,0) 37%);pointer-events:none;z-index:2}
.hk .sheen{background:linear-gradient(160deg,rgba(255,255,255,.38) 0%,rgba(255,255,255,.1) 34%,rgba(255,255,255,0) 37%)}

/* 模擬真實車牌錨釘 */
.rivet{position:absolute;width:2.6px;height:2.6px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#f4f4f4,#7c7c7c 72%);box-shadow:0 0 0 .5px rgba(0,0,0,.55);pointer-events:none;z-index:3}
.sm .rivet{width:2px;height:2px}
.lg .rivet{width:3.2px;height:3.2px}
.r-tl{top:3.3px;left:18.2%;transform:translateX(-50%)}.r-tr{top:3.3px;left:79.6%;transform:translateX(-50%)}
.r-bl{bottom:3.3px;left:18.2%;transform:translateX(-50%)}.r-br{bottom:3.3px;left:79.6%;transform:translateX(-50%)}
.sm .r-tl,.sm .r-tr{top:2.6px}.sm .r-bl,.sm .r-br{bottom:2.6px}
.lg .r-tl,.lg .r-tr{top:4px}.lg .r-bl,.lg .r-br{bottom:4px}
.r-l{top:3.5px;left:4.5px}.r-r{top:3.5px;right:4.5px}
.mo .r-l,.mo .r-r{top:50%;transform:translateY(-50%);left:5px}
.mo .r-r{left:auto;right:5px}
</style>
