export const ANDROID_PACKAGE = 'com.masterappinc.dualplate'
export const DOWNLOAD_PAGE_URL = 'https://dualplate.masterappinc.com/download/'
export const SESSION_DISMISS_KEY = 'dualplate_app_banner_dismissed'

// iOS 第三方瀏覽器與常見 App 內嵌 WebView（非系統 Safari，不支援原生 Smart App Banner）
const IOS_NON_SAFARI_RE = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|MicroMessenger|WeChat|\bQQ\/|MQQBrowser|UCBrowser|Quark|baiduboxapp|SogouMobileBrowser|Weibo|DingTalk|FBAN|FBAV|Instagram|Line\/|WhatsApp|Twitter|LinkedInApp|AlipayClient/i

// Android 內嵌 WebView、國產瀏覽器與非純 Chrome 殼（不應盲跑 intent://，以免報 ERR_UNKNOWN_URL_SCHEME）
const ANDROID_NON_CHROME_RE = /;\s*wv\)|\bwv\b|\bVersion\/\d+\.\d+\s+Chrome\/|MicroMessenger|WeChat|MQQBrowser|\bQQ\/|EdgA|OPR|SamsungBrowser|HuaweiBrowser|HMSCore|MiuiBrowser|UCBrowser|Quark|VivoBrowser|HeyTapBrowser|OPPOBrowser|MZBrowser|SogouMobileBrowser|baiduboxapp|Weibo|DingTalk|FBAN|FBAV|Instagram|Line\/|WhatsApp|AlipayClient|YaBrowser|DuckDuckGo|Firefox|FxiOS/i

let memoryDismissed = false

export function buildAndroidIntentUrl(fallbackUrl = DOWNLOAD_PAGE_URL) {
  return `intent://open#Intent;scheme=dualplate;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`
}

export function isBannerDismissed(storage) {
  if (memoryDismissed) return true
  const store = storage === undefined ? getSessionStorage() : storage
  if (!store) return false
  try {
    return store.getItem(SESSION_DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

export function dismissBanner(storage) {
  memoryDismissed = true
  const store = storage === undefined ? getSessionStorage() : storage
  if (!store) return
  try {
    store.setItem(SESSION_DISMISS_KEY, '1')
  } catch {}
}

export function resetBannerDismissedForTest() {
  memoryDismissed = false
}

function getSessionStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage || null
  } catch {
    return null
  }
}

function readBrowserContext() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null
  const standalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    navigator.standalone === true
  )
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: Number(navigator.maxTouchPoints || 0),
    standalone,
    dismissed: isBannerDismissed()
  }
}

/**
 * 方案 A：
 * - App 內嵌 WebView、PWA 獨立視窗、桌面瀏覽器、本工作階段已關閉：不顯示自製橫幅
 * - iOS Safari：交由 index.html 的原生 Smart App Banner (<meta name="apple-itunes-app">) 處理，避免雙重橫幅
 * - iOS 非 Safari（Chrome／Edge／Firefox／微信／其他內嵌瀏覽器）：顯示自製橫幅，跳轉官方下載頁
 * - Android 純 Chrome：顯示自製橫幅（「打開／下載」），以 intent:// 喚起已安裝 App 並回退官方下載頁
 * - Android 其他瀏覽器／國產瀏覽器／WebView／微信：顯示自製橫幅（「下載 App」），直接跳轉官方下載頁
 */
export function detectBannerEnvironment(context) {
  const ctx = context === undefined ? readBrowserContext() : context
  if (!ctx || ctx.dismissed || ctx.standalone) return null

  const ua = String(ctx.userAgent || '')
  if (!ua || /Dualplate/i.test(ua)) return null

  const platform = String(ctx.platform || '')
  const maxTouchPoints = Number(ctx.maxTouchPoints || 0)

  const isIos = /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)
  const isAndroid = /Android/i.test(ua)
  if (!isIos && !isAndroid) return null

  // 真正的 iOS Safari 同時帶有 Version/ 與 Safari/ 且不含第三方／內嵌識別字；使用原生 Smart App Banner
  if (isIos) {
    const isIosSafari = /Version\/\d+/i.test(ua) && /Safari\/\d+/i.test(ua) && !IOS_NON_SAFARI_RE.test(ua)
    if (isIosSafari) return null
    return {
      os: 'ios',
      mode: 'download',
      buttonLabel: '下載 App',
      targetUrl: DOWNLOAD_PAGE_URL
    }
  }

  const isAndroidChrome = /Chrome\/\d+/i.test(ua) && !ANDROID_NON_CHROME_RE.test(ua)
  if (isAndroidChrome) {
    return {
      os: 'android',
      mode: 'intent',
      buttonLabel: '打開／下載',
      targetUrl: buildAndroidIntentUrl(DOWNLOAD_PAGE_URL)
    }
  }

  return {
    os: 'android',
    mode: 'download',
    buttonLabel: '下載 App',
    targetUrl: DOWNLOAD_PAGE_URL
  }
}
