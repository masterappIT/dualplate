import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { chmodSync, createWriteStream, mkdirSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { db, now } from './db.js'

// 客戶端各端版本管理與強制更新（管理者在「設定 › 客戶端版本」操作，修改即時生效，免重新部署）。
// Android 向下相容 /download/version.json（由 Caddy 轉發至此）；iOS／微信小程序／H5 讀 /api/public/client-version?platform=...
// 後台亦可直接上傳新版 Android APK，串流寫入暫存檔並核對 ZIP/APK 檔頭後原子替換，避免半截檔案被下載。
db.exec(`CREATE TABLE IF NOT EXISTS client_versions(
  platform TEXT PRIMARY KEY,
  version_name TEXT NOT NULL,
  version_code INTEGER NOT NULL DEFAULT 1,
  min_version_name TEXT NOT NULL DEFAULT '',
  min_version_code INTEGER NOT NULL DEFAULT 0,
  force_update INTEGER NOT NULL DEFAULT 0,
  download_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT,
  updated_by_name TEXT,
  updated_at TEXT NOT NULL
);`)

export const PLATFORMS = {
  android: 'Android App',
  ios: 'iOS App',
  mp_weixin: '微信小程序',
  h5: '網頁版',
}
const DEFAULTS = [
  { platform: 'android', version_name: '1.1.5', version_code: 4, min_version_name: '1.1.5', min_version_code: 4, force_update: 1, download_url: 'https://dualplate.masterappinc.com/download/dualplate.apk', notes: '優化使用體驗並修復已知問題' },
  { platform: 'ios', version_name: '1.1.5', version_code: 1, min_version_name: '1.1.4', min_version_code: 0, force_update: 0, download_url: '', notes: '' },
  { platform: 'mp_weixin', version_name: '1.1.5', version_code: 1, min_version_name: '1.1.4', min_version_code: 0, force_update: 0, download_url: '', notes: '' },
  { platform: 'h5', version_name: '1.1.5', version_code: 1, min_version_name: '1.1.5', min_version_code: 0, force_update: 0, download_url: '', notes: '' },
]
for (const item of DEFAULTS) {
  db.prepare('INSERT OR IGNORE INTO client_versions(platform,version_name,version_code,min_version_name,min_version_code,force_update,download_url,notes,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(item.platform, item.version_name, item.version_code, item.min_version_name, item.min_version_code, item.force_update, item.download_url, item.notes, now())
}

const MAX_APK_BYTES = 120 * 1024 * 1024
const isObject = value => value && typeof value === 'object' && !Array.isArray(value)
function compareSemver(a, b) {
  const pa = String(a || '').split('.').map(s => /^\d+$/.test(s) ? Number(s) : NaN)
  const pb = String(b || '').split('.').map(s => /^\d+$/.test(s) ? Number(s) : NaN)
  if (!pa.length || !pb.length || pa.some(Number.isNaN) || pb.some(Number.isNaN)) return null
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}
const apkDir = () => process.env.APK_DIR || '/srv/dualplate/download'
const apkPath = () => join(apkDir(), 'dualplate.apk')
let apkHashCache = { path: '', size: 0, mtimeMs: 0, sha256: '' }
const apkSha256 = (path, st) => {
  if (apkHashCache.path === path && apkHashCache.size === st.size && apkHashCache.mtimeMs === st.mtimeMs) return apkHashCache.sha256
  const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex')
  apkHashCache = { path, size: st.size, mtimeMs: st.mtimeMs, sha256 }
  return sha256
}
const apkInfo = () => {
  try {
    const path = apkPath()
    const st = statSync(path)
    return { exists: true, size: st.size, updatedAt: st.mtime.toISOString(), sha256: apkSha256(path, st) }
  } catch {
    return { exists: false, size: 0, updatedAt: null, sha256: '' }
  }
}

const rowView = row => ({
  platform: row.platform,
  label: PLATFORMS[row.platform] || row.platform,
  versionName: row.version_name,
  versionCode: row.version_code,
  minVersionName: row.min_version_name || '',
  minVersionCode: row.min_version_code || 0,
  forceUpdate: Boolean(row.force_update),
  url: row.download_url || '',
  notes: row.notes || '',
  updatedByName: row.updated_by_name || '',
  updatedAt: row.updated_at,
})

function validateUpdate(platform, body) {
  const keys = ['versionName', 'versionCode', 'minVersionName', 'minVersionCode', 'forceUpdate', 'url', 'notes']
  if (!isObject(body) || Object.keys(body).some(k => !keys.includes(k))) return { error: '內容無效' }
  const versionName = typeof body.versionName === 'string' ? body.versionName.trim() : ''
  if (!versionName || versionName.length > 40) return { error: '請填寫最新版本名稱（1–40 字）' }
  const forceUpdate = body.forceUpdate === undefined ? false : body.forceUpdate
  if (typeof forceUpdate !== 'boolean') return { error: '強制更新欄位無效' }
  let versionCode = 1
  if (body.versionCode !== undefined) {
    if (!Number.isInteger(body.versionCode) || body.versionCode < 1 || body.versionCode > 999999) return { error: '版本編號須為正整數' }
    versionCode = body.versionCode
  }
  let minVersionCode = 0
  if (body.minVersionCode !== undefined) {
    if (!Number.isInteger(body.minVersionCode) || body.minVersionCode < 0 || body.minVersionCode > 999999) return { error: '最低版本編號須為非負整數' }
    minVersionCode = body.minVersionCode
  }
  const minVersionName = body.minVersionName === undefined ? '' : typeof body.minVersionName === 'string' ? body.minVersionName.trim() : null
  if (minVersionName === null || minVersionName.length > 40) return { error: '最低版本名稱無效' }
  const url = body.url === undefined ? '' : typeof body.url === 'string' ? body.url.trim() : null
  if (url === null || url.length > 500) return { error: '網址無效' }
  if (url && !/^https?:\/\//i.test(url)) return { error: '網址須以 https:// 開頭' }
  const notes = body.notes === undefined ? '' : typeof body.notes === 'string' ? body.notes.trim() : null
  if (notes === null || notes.length > 500) return { error: '更新說明不可超過 500 字' }

  if (platform === 'android') {
    if (!url) return { error: 'Android 必須填寫 APK 下載網址' }
    if (forceUpdate && (minVersionCode < 1 || minVersionCode > versionCode)) return { error: '啟用強制更新時，最低版本編號須介於 1 與最新版本編號之間' }
  }
  if (platform === 'ios' && forceUpdate) {
    if (!minVersionName) return { error: '啟用 iOS 強制更新時，請填寫最低可用版本名稱' }
    if (!/^https:\/\/(apps|itunes)\.apple\.com\//i.test(url)) return { error: '啟用 iOS 強制更新時，請填寫正確的 App Store 商店網址' }
    if ((compareSemver(minVersionName, versionName) ?? 0) > 0) return { error: '最低可用版本不可高於最新版本' }
  }
  if ((platform === 'mp_weixin' || platform === 'h5') && forceUpdate) {
    if (!minVersionName) return { error: '啟用強制更新時，請填寫最低可用版本名稱' }
    if ((compareSemver(minVersionName, versionName) ?? 0) > 0) return { error: '最低可用版本不可高於最新版本' }
  }
  return { versionName, versionCode, minVersionName, minVersionCode, forceUpdate: forceUpdate ? 1 : 0, url, notes }
}

// 串流寫入上傳的 APK 並驗證 ZIP/APK 檔頭（PK\x03\x04）
function receiveApk(req) {
  return new Promise((resolve, reject) => {
    const dir = apkDir()
    try { mkdirSync(dir, { recursive: true }) } catch (e) { return reject(Object.assign(new Error(`無法建立目錄：${e.message}`), { status: 500 })) }
    const tmp = join(dir, `.dualplate.apk.${randomUUID()}.tmp`)
    const out = createWriteStream(tmp)
    const hash = createHash('sha256')
    let size = 0, header = Buffer.alloc(0), failed = null

    const abort = (status, message) => {
      if (failed) return
      failed = Object.assign(new Error(message), { status })
      out.destroy()
      try { unlinkSync(tmp) } catch {}
      reject(failed)
    }

    req.on('data', chunk => {
      if (failed) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buf.length
      if (size > MAX_APK_BYTES) return abort(413, 'APK 檔案超過 120 MB 上限')
      if (header.length < 4) header = Buffer.concat([header, buf.subarray(0, 4 - header.length)])
      hash.update(buf)
      if (!out.write(buf)) {
        req.pause()
        out.once('drain', () => req.resume())
      }
    })
    req.on('error', () => abort(400, '上傳中斷，請重試'))
    out.on('error', e => abort(500, `寫入 APK 失敗：${e.message}`))
    req.on('end', () => {
      if (failed) return
      if (size < 4 || header[0] !== 0x50 || header[1] !== 0x4b || header[2] !== 0x03 || header[3] !== 0x04) {
        return abort(400, '檔案格式不正確，請上傳有效的 .apk 安裝檔')
      }
      out.end(() => {
        if (failed) return
        const digest = hash.digest('hex')
        const current = apkInfo()
        if (current.exists && current.sha256 === digest) {
          try { unlinkSync(tmp) } catch {}
          return reject(Object.assign(new Error('這個 APK 檔案與正式主機上現有的版本完全相同，無需重複上傳'), { status: 409 }))
        }
        try {
          chmodSync(tmp, 0o644)
          renameSync(tmp, apkPath())
          const st = statSync(apkPath())
          apkHashCache = { path: apkPath(), size: st.size, mtimeMs: st.mtimeMs, sha256: digest }
          resolve({ size, sha256: digest, apk: apkInfo() })
        } catch (e) {
          try { unlinkSync(tmp) } catch {}
          reject(Object.assign(new Error(`替換 APK 失敗：${e.message}`), { status: 500 }))
        }
      })
    })
  })
}

function validCiToken(req) {
  const expected = String(process.env.CI_APK_UPLOAD_TOKEN || '').trim()
  const actual = String(req.headers['x-apk-upload-token'] || '').trim()
  if (!expected || !actual || expected.length !== actual.length) return false
  return timingSafeEqual(Buffer.from(expected), Buffer.from(actual))
}

function syncCiVersion(url) {
  const vName = String(url.searchParams.get('versionName') || '').trim()
  const vCode = Number(url.searchParams.get('versionCode') || '')
  if (!vName || vName.length > 40 || !Number.isInteger(vCode) || vCode < 1 || vCode > 999999) return
  const current = db.prepare('SELECT version_code FROM client_versions WHERE platform=?').get('android')
  if (current && vCode >= current.version_code) {
    db.prepare('UPDATE client_versions SET version_name=?, version_code=?, updated_by=?, updated_by_name=?, updated_at=? WHERE platform=?')
      .run(vName, vCode, 'ci', 'GitHub Actions', now(), 'android')
  }
}

// 公開路由：/download/version.json（相容所有舊版 Android）、/api/public/client-version 與 CI 專用 APK 上傳
export async function clientVersionPublicRoutes(req, res, url, { json, fail }) {
  const path = url.pathname, method = req.method
  if (path === '/api/client-versions/android/apk' && req.headers['x-apk-upload-token']) {
    if (method !== 'POST') return fail(res, 405, '不支援此操作'), true
    if (!validCiToken(req)) return fail(res, 401, '上傳權杖無效'), true
    try {
      const result = await receiveApk(req)
      syncCiVersion(url)
      return json(res, 200, { ok: true, ...result }), true
    } catch (error) {
      return fail(res, error.status || 400, error.message || '上傳失敗'), true
    }
  }
  if (path === '/download/version.json') {
    if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
    const row = db.prepare('SELECT * FROM client_versions WHERE platform=?').get('android')
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify({
      versionCode: row.version_code,
      versionName: row.version_name,
      minVersionCode: row.force_update ? row.min_version_code : 0,
      url: row.download_url,
      notes: row.notes || '',
    }))
    return true
  }
  if (path === '/api/public/client-version') {
    if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
    const platform = String(url.searchParams.get('platform') || '').trim()
    if (!Object.hasOwn(PLATFORMS, platform)) return fail(res, 400, '未知的客戶端類型'), true
    const row = db.prepare('SELECT * FROM client_versions WHERE platform=?').get(platform)
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(rowView(row)))
    return true
  }
  return false
}

// 後台管理路由：只限管理者
export async function clientVersionAdminRoutes(req, res, url, user, { json, fail, parseBody }) {
  const path = url.pathname, method = req.method
  const apkUpload = path === '/api/client-versions/android/apk'
  const platformMatch = apkUpload ? null : path.match(/^\/api\/client-versions\/([^/]+)$/)
  if (path !== '/api/client-versions' && !platformMatch && !apkUpload) return false
  if (user.role !== 'admin') return fail(res, 403, '無權限'), true

  if (path === '/api/client-versions') {
    if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
    const order = ['android', 'ios', 'mp_weixin', 'h5']
    const rows = db.prepare('SELECT * FROM client_versions').all()
    rows.sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform))
    return json(res, 200, { platforms: rows.map(rowView), apk: apkInfo() }), true
  }
  if (apkUpload) {
    if (method !== 'POST') return fail(res, 405, '不支援此操作'), true
    try {
      const result = await receiveApk(req)
      return json(res, 200, { ok: true, ...result }), true
    } catch (error) {
      return fail(res, error.status || 400, error.message || '上傳失敗'), true
    }
  }
  const platform = platformMatch[1]
  if (!Object.hasOwn(PLATFORMS, platform)) return fail(res, 404, '客戶端類型不存在'), true
  if (method !== 'PUT') return fail(res, 405, '不支援此操作'), true
  const body = await parseBody(req)
  const parsed = validateUpdate(platform, body)
  if (parsed.error) return fail(res, 400, parsed.error), true
  db.prepare('UPDATE client_versions SET version_name=?, version_code=?, min_version_name=?, min_version_code=?, force_update=?, download_url=?, notes=?, updated_by=?, updated_by_name=?, updated_at=? WHERE platform=?')
    .run(parsed.versionName, parsed.versionCode, parsed.minVersionName, parsed.minVersionCode, parsed.forceUpdate, parsed.url, parsed.notes, user.id, user.name, now(), platform)
  return json(res, 200, rowView(db.prepare('SELECT * FROM client_versions WHERE platform=?').get(platform))), true
}
