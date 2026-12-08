import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DOWNLOAD_PAGE_URL,
  SESSION_DISMISS_KEY,
  buildAndroidIntentUrl,
  detectBannerEnvironment,
  dismissBanner,
  isBannerDismissed,
  resetBannerDismissedForTest
} from '../src/lib/app-banner.js'

const ctx = (userAgent, extra = {}) => ({
  userAgent,
  platform: '',
  maxTouchPoints: 0,
  standalone: false,
  dismissed: false,
  ...extra
})

test('iPhone Safari returns null so native Smart App Banner handles it', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  assert.equal(detectBannerEnvironment(ctx(ua)), null)
})

test('iPadOS Safari desktop-mode UA returns null for native Smart App Banner', () => {
  const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
  assert.equal(detectBannerEnvironment(ctx(ua, { platform: 'MacIntel', maxTouchPoints: 5 })), null)
})

test('iOS Chrome shows custom download banner pointing to official download page', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.58 Mobile/15E148 Safari/604.1'
  assert.deepEqual(detectBannerEnvironment(ctx(ua)), {
    os: 'ios',
    mode: 'download',
    buttonLabel: '下載 App',
    targetUrl: DOWNLOAD_PAGE_URL
  })
})

test('iOS Edge shows custom download banner', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 EdgiOS/130.0.2849.46 Mobile/15E148 Safari/605.1.15'
  assert.deepEqual(detectBannerEnvironment(ctx(ua)), {
    os: 'ios',
    mode: 'download',
    buttonLabel: '下載 App',
    targetUrl: DOWNLOAD_PAGE_URL
  })
})

test('iOS Firefox shows custom download banner', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/131.0 Mobile/15E148 Safari/605.1.15'
  assert.equal(detectBannerEnvironment(ctx(ua))?.mode, 'download')
})

test('iOS WeChat shows custom download banner', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x18003235) NetType/WIFI Language/zh_HK'
  assert.deepEqual(detectBannerEnvironment(ctx(ua)), {
    os: 'ios',
    mode: 'download',
    buttonLabel: '下載 App',
    targetUrl: DOWNLOAD_PAGE_URL
  })
})

test('iOS generic WKWebView without Safari token shows custom download banner', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
  assert.equal(detectBannerEnvironment(ctx(ua))?.mode, 'download')
})

test('Android pure Chrome uses intent:// with download fallback and 打開／下載 label', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.58 Mobile Safari/537.36'
  assert.deepEqual(detectBannerEnvironment(ctx(ua)), {
    os: 'android',
    mode: 'intent',
    buttonLabel: '打開／下載',
    targetUrl: buildAndroidIntentUrl(DOWNLOAD_PAGE_URL)
  })
})

test('Android System WebView (wv) does not misidentify as pure Chrome', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36'
  assert.deepEqual(detectBannerEnvironment(ctx(ua)), {
    os: 'android',
    mode: 'download',
    buttonLabel: '下載 App',
    targetUrl: DOWNLOAD_PAGE_URL
  })
})

test('Android WebView with Version/4.0 Chrome without wv token falls back to download', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 12; SM-G9910) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/110.0.0.0 Mobile Safari/537.36'
  assert.equal(detectBannerEnvironment(ctx(ua))?.mode, 'download')
})

test('Android WeChat falls back to official download page', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 14; 23116PN5BC Build/UKQ1.230804.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.188 Mobile Safari/537.36 XWEB/1260053 MMWEBSDK/20240501 MicroMessenger/8.0.50.2701'
  assert.equal(detectBannerEnvironment(ctx(ua))?.mode, 'download')
})

test('Android QQ / MQQBrowser falls back to download page', () => {
  const ua = 'Mozilla/5.0 (Linux; U; Android 13; zh-cn; M2012K11AC) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.5414.118 Mobile Safari/537.36 MQQBrowser/14.9 QQ/9.0.60'
  assert.equal(detectBannerEnvironment(ctx(ua))?.mode, 'download')
})

test('Android Huawei and Xiaomi browsers fall back to download page', () => {
  const huawei = 'Mozilla/5.0 (Linux; Android 12; ALN-AL00) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.5735.196 HuaweiBrowser/15.0.2.301 Mobile Safari/537.36'
  const xiaomi = 'Mozilla/5.0 (Linux; U; Android 14; zh-cn; 23116PN5BC) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36 XiaoMi/MiuiBrowser/18.2.100310'
  assert.equal(detectBannerEnvironment(ctx(huawei))?.mode, 'download')
  assert.equal(detectBannerEnvironment(ctx(xiaomi))?.mode, 'download')
})

test('Android Edge, Samsung, Opera, UC and Quark browsers fall back to download page', () => {
  const cases = [
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 EdgA/130.0.2849.46',
    'Mozilla/5.0 (Linux; Android 14; SM-S9280) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36 OPR/84.0.4437.81040',
    'Mozilla/5.0 (Linux; U; Android 13; zh-CN; V2227A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.58 UCBrowser/16.0.0.1255 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; U; Android 14; zh-CN; 23116PN5BC) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.5615.136 Quark/7.1.0.590 Mobile Safari/537.36'
  ]
  for (const ua of cases) {
    assert.equal(detectBannerEnvironment(ctx(ua))?.mode, 'download', ua)
  }
})

test('Desktop browsers return null', () => {
  const desktopCases = [
    ctx('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', { platform: 'MacIntel', maxTouchPoints: 0 }),
    ctx('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', { platform: 'MacIntel', maxTouchPoints: 0 }),
    ctx('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0', { platform: 'Win32', maxTouchPoints: 0 })
  ]
  for (const c of desktopCases) {
    assert.equal(detectBannerEnvironment(c), null)
  }
})

test('Standalone PWA and Dualplate in-app WebView return null', () => {
  const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
  assert.equal(detectBannerEnvironment(ctx(androidChrome, { standalone: true })), null)
  assert.equal(detectBannerEnvironment(ctx(`${androidChrome} Dualplate/1.1.6`)), null)
})

test('Session dismiss state persists across pages and handles storage errors safely', () => {
  resetBannerDismissedForTest()
  const store = new Map()
  const fakeStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) }
  }
  assert.equal(isBannerDismissed(fakeStorage), false)
  dismissBanner(fakeStorage)
  assert.equal(store.get(SESSION_DISMISS_KEY), '1')
  assert.equal(isBannerDismissed(fakeStorage), true)

  resetBannerDismissedForTest()
  const throwingStorage = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') }
  }
  assert.equal(isBannerDismissed(throwingStorage), false)
  dismissBanner(throwingStorage)
  assert.equal(isBannerDismissed(throwingStorage), true)
  resetBannerDismissedForTest()
})

test('Empty, null, or already-dismissed context returns null', () => {
  assert.equal(detectBannerEnvironment(null), null)
  assert.equal(detectBannerEnvironment({}), null)
  assert.equal(detectBannerEnvironment(ctx('')), null)
  const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
  assert.equal(detectBannerEnvironment(ctx(androidChrome, { dismissed: true })), null)
})
