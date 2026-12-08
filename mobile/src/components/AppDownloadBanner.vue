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
<script setup>
// #ifdef H5
import { ref, computed } from 'vue'

defineProps({
  flush: { type: Boolean, default: false }
})

const DISMISS_KEY = 'dualplate_app_banner_dismissed_until'
const DISMISS_DAYS = 7
const ANDROID_PACKAGE = 'com.masterappinc.dualplate'
const DOWNLOAD_PAGE_URL = 'https://dualplate.masterappinc.com/download/'

function detectEnvironment() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null
  const ua = navigator.userAgent || ''
  // 已在獨立模式（主畫面捷徑）或 App 內嵌 WebView 打開：不顯示
  const standalone = Boolean(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true)
  if (standalone || /Dualplate/i.test(ua)) return null
  // 7 天內關閉過：不顯示
  try {
    const until = Number(localStorage.getItem(DISMISS_KEY) || 0)
    if (until > Date.now()) return null
  } catch {}

  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isAndroid = /Android/i.test(ua)
  if (!isIos && !isAndroid) return null

  const wechat = /MicroMessenger/i.test(ua)
  const iosNonSafari = /CriOS|FxiOS|EdgiOS|OPiOS|MicroMessenger|WeChat|FBAN|FBAV|Line\//i.test(ua)
  // iOS Safari 使用蘋果原生 Smart App Banner（自動識別已安裝／未安裝），避免出現雙重橫幅
  if (isIos && /Safari/i.test(ua) && !iosNonSafari) return null

  const chrome = isAndroid && /Chrome\/\d+/i.test(ua) && !/EdgA|OPR|SamsungBrowser|MicroMessenger/i.test(ua)
  return { os: isIos ? 'ios' : 'android', wechat, chrome }
}

// 同步初始化，避免載入後才插入橫幅推擠登入頁背景畫布
const env = detectEnvironment()
const visible = ref(Boolean(env))
const buttonLabel = computed(() => env?.os === 'android' && env.chrome && !env.wechat ? '打開 App' : '下載 App')

function dismiss() {
  visible.value = false
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_DAYS * 86400000))
  } catch {}
}

function openOrDownload() {
  if (env?.os === 'android' && env.chrome && !env.wechat) {
    // Android Chrome：先嘗試喚起已安裝 App，未安裝自動回退至既有官方下載頁（含完整安裝指引）
    window.location.href = `intent://open#Intent;scheme=dualplate;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(DOWNLOAD_PAGE_URL)};end`
    return
  }
  // iOS 及其他瀏覽器：直接前往既有官方下載頁（含 App Store、APK 與微信下載指引，絕不觸發無效網址彈窗）
  window.location.href = DOWNLOAD_PAGE_URL
}
// #endif
</script>
<style scoped>
.app-banner {
  background: var(--card);
  border-bottom: 1px solid var(--rule);
  padding: 6px 12px 6px 4px;
  margin: -16px -16px 12px;
}
.app-banner.flush {
  margin: 0;
}
.banner-row {
  display: flex;
  align-items: center;
  gap: 8px;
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
  margin: 0;
  padding: 0 14px;
  height: 36px;
  line-height: 36px;
  border-radius: var(--r-control);
  background: var(--jade);
  color: #fff;
  font-size: var(--fs-meta);
  font-weight: 700;
}
.banner-btn::after {
  border: 0;
}
</style>
