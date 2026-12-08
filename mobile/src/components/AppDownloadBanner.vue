<template>
  <!-- #ifdef H5 -->
  <view v-if="visible" class="app-banner" :class="{ flush }">
    <view class="banner-row">
      <view class="banner-close" role="button" aria-label="關閉下載提示" @click="dismiss">✕</view>
      <image class="banner-icon" src="/static/web/apple-touch-icon.png" mode="aspectFill" />
      <view class="banner-info">
        <text class="banner-title">跨境車牌管家 App</text>
        <text class="banner-sub">拍照辨識批文卡、到期提醒更及時</text>
      </view>
      <button class="banner-btn" @click="openOrDownload">{{ buttonLabel }}</button>
    </view>
  </view>
  <!-- #endif -->
</template>
<script>
// #ifdef H5
import { ref } from 'vue'
import { isBannerDismissed } from '../lib/app-banner'

// 跨頁面實例共享本次工作階段的關閉狀態：登入頁關掉後，進入首頁不會立刻再彈出
const sharedDismissed = ref(isBannerDismissed())
// #endif
</script>
<script setup>
// #ifdef H5
import { computed, watch } from 'vue'
import { detectBannerEnvironment, dismissBanner } from '../lib/app-banner'

defineProps({
  flush: { type: Boolean, default: false }
})

const emit = defineEmits(['visibility-change'])

// 同步初始化，避免載入後才插入橫幅推擠登入頁背景畫布
const env = detectBannerEnvironment()
const visible = computed(() => Boolean(env) && !sharedDismissed.value)
const buttonLabel = computed(() => env?.buttonLabel || '下載 App')

watch(visible, val => emit('visibility-change', val), { immediate: true })

function dismiss() {
  sharedDismissed.value = true
  dismissBanner()
}

function openOrDownload() {
  if (!env?.targetUrl) return
  window.location.href = env.targetUrl
}
// #endif
</script>
<style scoped>
.app-banner {
  background: var(--card);
  border-bottom: 1px solid var(--rule);
  padding: 8px 12px 8px 2px;
  margin: -16px -16px 12px;
}
.app-banner.flush {
  margin: 0;
  padding-top: calc(8px + env(safe-area-inset-top));
}
.banner-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.banner-close {
  flex: none;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-3);
  font-size: 14px;
  cursor: pointer;
}
.banner-icon {
  flex: none;
  width: 38px;
  height: 38px;
  border-radius: 8px;
  overflow: hidden;
  display: block;
}
.banner-info {
  flex: 1;
  min-width: 0;
}
.banner-title {
  display: block;
  font-size: var(--fs-body);
  font-weight: 700;
  color: var(--ink);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.banner-sub {
  display: block;
  font-size: var(--fs-cap);
  color: var(--ink-2);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.banner-btn {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0 12px;
  height: 40px;
  line-height: 40px;
  border: 0;
  border-radius: var(--r-control);
  background: var(--jade);
  color: #fff;
  font-size: var(--fs-meta);
  font-weight: 700;
  white-space: nowrap;
}
.banner-btn::after {
  border: 0;
}
@media screen and (min-width: 780px) {
  /* 寬螢幕（iPad／橫屏）：首頁 .page 為居中 640px 欄位，改為與下方卡片同寬對齊，避免負 margin 錯位 */
  .app-banner:not(.flush) {
    margin: -16px 0 16px;
    border: 1px solid var(--rule);
    border-radius: var(--r-card);
  }
  .app-banner.flush .banner-row {
    max-width: 640px;
    margin: 0 auto;
  }
}
</style>
