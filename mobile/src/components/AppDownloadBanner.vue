<template>
  <!-- #ifdef H5 -->
  <view v-if="visible" class="app-banner" :class="{ flush }">
    <view class="banner-row">
      <view class="banner-close" role="button" aria-label="關閉下載提示" @click="dismiss">✕</view>
      <view class="banner-icon"><image class="banner-mark" src="/static/masterapp-mark.svg" mode="aspectFit" /></view>
      <view class="banner-info">
        <text class="banner-title">跨境車牌管家 App</text>
        <text class="banner-sub">{{ subtitle }}</text>
      </view>
      <button class="banner-btn" @click="openOrDownload">{{ buttonLabel }}</button>
    </view>
    <view v-if="showWechatTip" class="wechat-tip">
      <text class="wechat-tip-text">微信會攔截安裝檔，請點右上角「⋯」選「在瀏覽器打開」即可下載。</text>
    </view>
  </view>
  <!-- #endif -->
</template>
<script setup>
// #ifdef H5
import { ref, computed, onMounted } from 'vue'
import { api } from '../lib/api'

defineProps({
  flush: { type: Boolean, default: false }
})

const DISMISS_KEY = 'dualplate_app_banner_dismissed_until'
const DISMISS_DAYS = 7
const ANDROID_PACKAGE = 'com.masterappinc.dualplate'
const urlCache = { android: '', ios: '', loaded: {} }

const visible = ref(false)
const downloadUrl = ref('')
const platform = ref('')
const isWechat = ref(false)
const isChrome = ref(false)
const showWechatTip = ref(false)

const subtitle = computed(() => platform.value === 'android' ? '拍照辨識批文卡更流暢' : '已安裝可直接打開，未安裝立即下載')
const buttonLabel = computed(() => (platform.value === 'ios' || (platform.value === 'android' && isChrome.value && !isWechat.value)) ? '打開／下載' : '下載 App')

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
  const chrome = isAndroid && /Chrome\/\d+/i.test(ua) && !/EdgA|OPR|SamsungBrowser|MicroMessenger/i.test(ua)
  return { os: isIos ? 'ios' : 'android', wechat, chrome }
}

async function loadUrl(os) {
  if (urlCache.loaded[os]) return urlCache[os]
  try {
    const res = await api(`/public/client-version?platform=${os}`)
    urlCache[os] = typeof res?.url === 'string' ? res.url.trim() : ''
    urlCache.loaded[os] = true
  } catch {
    urlCache[os] = ''
  }
  return urlCache[os]
}

function dismiss() {
  visible.value = false
  showWechatTip.value = false
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_DAYS * 86400000))
  } catch {}
}

function openIosWithFallback(fallbackUrl) {
  let left = false
  const onLeave = () => { left = true }
  const cleanup = () => {
    document.removeEventListener('visibilitychange', onLeave)
    window.removeEventListener('pagehide', onLeave)
  }
  document.addEventListener('visibilitychange', onLeave)
  window.addEventListener('pagehide', onLeave)
  window.location.href = 'dualplate://open'
  setTimeout(() => {
    cleanup()
    if (!left && !document.hidden) window.location.href = fallbackUrl
  }, 1200)
}

function openOrDownload() {
  const target = downloadUrl.value
  if (!target) return
  if (platform.value === 'ios') {
    if (isWechat.value) {
      // iOS 微信封鎖自訂協議但支援 Universal Links：已安裝喚起 App，未安裝由 /open-app 302 跳 App Store
      window.location.href = `${window.location.origin}/open-app`
      return
    }
    // iOS Safari／Chrome 等：先嘗試喚起已安裝 App，未安裝則回退至 App Store
    openIosWithFallback(target)
    return
  }
  if (platform.value === 'android' && isWechat.value) {
    showWechatTip.value = true
    return
  }
  if (platform.value === 'android' && isChrome.value) {
    // Android Chrome：先嘗試透過自訂協議喚起已安裝 App，未安裝自動回退至 APK 下載連結
    const intentUrl = `intent://open#Intent;scheme=dualplate;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(target)};end`
    window.location.href = intentUrl
    return
  }
  window.location.href = target
}

onMounted(async () => {
  const env = detectEnvironment()
  if (!env) return
  const url = await loadUrl(env.os)
  if (!url) return
  platform.value = env.os
  isWechat.value = env.wechat
  isChrome.value = env.chrome
  downloadUrl.value = url
  visible.value = true
})
// #endif
</script>
<style scoped>
.app-banner {
  background: var(--card);
  border-bottom: 1px solid var(--rule);
  padding: 8px 12px;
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
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-3);
  font-size: 14px;
}
.banner-icon {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: var(--jade-deep);
  display: flex;
  align-items: center;
  justify-content: center;
}
.banner-mark {
  width: 22px;
  height: 22px;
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
  padding: 0 12px;
  height: 30px;
  line-height: 30px;
  border-radius: var(--r-control);
  background: var(--jade);
  color: #fff;
  font-size: var(--fs-meta);
  font-weight: 700;
}
.banner-btn::after {
  border: 0;
}
.wechat-tip {
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: var(--r-control);
  background: var(--due-bg, #FEF6E6);
  border: 1px solid var(--rule);
}
.wechat-tip-text {
  display: block;
  font-size: var(--fs-meta);
  color: var(--due);
  line-height: 1.45;
}
</style>
