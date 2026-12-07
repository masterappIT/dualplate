import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { randomUUID } from 'node:crypto'

const state = {}
before(async () => {
  state.dir = mkdtempSync(join(tmpdir(), 'client-versions-'))
  state.apkDir = join(state.dir, 'download')
  Object.assign(process.env, { DB_PATH: join(state.dir, 'api.db'), DEMO_SEED: '0', API_NO_LISTEN: '1', LOG_DIR: join(state.dir, 'logs'), APK_DIR: state.apkDir })
  const { db, hashPassword } = await import('../src/db.js')
  state.db = db
  const stamp = new Date().toISOString()
  const cid = randomUUID()
  db.prepare('INSERT INTO customers(id,name,kind,tenant_id) VALUES (?,?,?,?)').run(cid, '測試客戶', '個人', 'default')
  for (const [token, role, customer] of [['admin', 'admin', null], ['staff', 'staff', null], ['client', 'customer', cid]]) {
    const uid = randomUUID()
    db.prepare('INSERT INTO users(id,role,name,email,password_hash,customer_id,tenant_id,username) VALUES (?,?,?,?,?,?,?,?)').run(uid, role, `${token}名`, `${token}@test.invalid`, hashPassword('Pass123456'), customer, 'default', role === 'customer' ? null : token)
    db.prepare('INSERT INTO sessions(token,user_id,expires_at,last_seen_at) VALUES (?,?,?,?)').run(token, uid, '2099-01-01T00:00:00Z', stamp)
  }
  state.server = (await import('../src/server.js')).server
})
after(() => { state.server?.close(); rmSync(state.dir, { recursive: true, force: true }) })

function sendReq(fullUrl, method = 'GET', payload = null, token = 'admin', contentType = 'application/json') {
  const chunks = payload === null || payload === undefined ? [] : Buffer.isBuffer(payload) ? [payload] : [typeof payload === 'string' ? payload : JSON.stringify(payload)]
  const incoming = Readable.from(chunks)
  Object.assign(incoming, { method, url: fullUrl, headers: { host: 'localhost', 'content-type': contentType, ...(token ? { authorization: `Bearer ${token}` } : {}) } })
  return new Promise(resolve => state.server.emit('request', incoming, {
    headers: {},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v },
    writeHead(status, h = {}) { this.status = status; for (const [k, v] of Object.entries(h)) this.headers[k.toLowerCase()] = v },
    end(data) { resolve({ status: this.status, headers: this.headers, body: typeof data === 'string' && data ? JSON.parse(data) : null }) },
  }))
}

test('公開 /download/version.json 回傳 Android 版本且受強制更新開關控制', async () => {
  const initial = await sendReq('/download/version.json', 'GET', null, null)
  assert.equal(initial.status, 200)
  assert.equal(initial.body.versionCode, 4)
  assert.equal(initial.body.minVersionCode, 4)

  const off = await sendReq('/api/client-versions/android', 'PUT', {
    versionName: '1.1.6', versionCode: 5, minVersionCode: 5, forceUpdate: false,
    url: 'https://dualplate.masterappinc.com/download/dualplate.apk', notes: '更新說明',
  })
  assert.equal(off.status, 200)
  const afterOff = await sendReq('/download/version.json', 'GET', null, null)
  assert.equal(afterOff.body.versionCode, 5)
  assert.equal(afterOff.body.minVersionCode, 0)
})

test('公開 /api/public/client-version 支援四端並拒絕未知平台', async () => {
  for (const plat of ['android', 'ios', 'mp_weixin', 'h5']) {
    const res = await sendReq(`/api/public/client-version?platform=${plat}`, 'GET', null, null)
    assert.equal(res.status, 200)
    assert.equal(res.body.platform, plat)
  }
  assert.equal((await sendReq('/api/public/client-version?platform=windows', 'GET', null, null)).status, 400)
})

test('只有管理者能讀取與修改客戶端版本設定', async () => {
  assert.equal((await sendReq('/api/client-versions', 'GET', null, 'admin')).status, 200)
  assert.equal((await sendReq('/api/client-versions', 'GET', null, 'staff')).status, 403)
  assert.equal((await sendReq('/api/client-versions', 'GET', null, 'client')).status, 403)
  assert.equal((await sendReq('/api/client-versions', 'GET', null, null)).status, 401)
  assert.equal((await sendReq('/api/client-versions/ios', 'PUT', { versionName: '1.1.6', forceUpdate: false }, 'staff')).status, 403)
})

test('更新版本時嚴格驗證欄位與強制更新防呆條件', async () => {
  assert.equal((await sendReq('/api/client-versions/android', 'PUT', { versionName: '', versionCode: 5, forceUpdate: false, url: 'https://a.com/a.apk' })).status, 400)
  assert.equal((await sendReq('/api/client-versions/android', 'PUT', { versionName: '1.1.6', versionCode: 5, minVersionCode: 6, forceUpdate: true, url: 'https://a.com/a.apk' })).status, 400)
  assert.equal((await sendReq('/api/client-versions/ios', 'PUT', { versionName: '1.1.6', minVersionName: '1.1.5', forceUpdate: true, url: 'https://example.com/not-apple' })).status, 400)
  assert.equal((await sendReq('/api/client-versions/ios', 'PUT', { versionName: '1.1.5', minVersionName: '1.1.6', forceUpdate: true, url: 'https://apps.apple.com/app/id123456' })).status, 400)
  assert.equal((await sendReq('/api/client-versions/ios', 'PUT', { versionName: '1.1.6', minVersionName: '1.1.5', forceUpdate: true, url: 'https://apps.apple.com/app/id123456' })).status, 200)
  assert.equal((await sendReq('/api/client-versions/unknown', 'PUT', { versionName: '1.0.0' })).status, 404)
})

test('管理者可直接上傳有效 APK，拒絕非 APK 檔案與非管理者', async () => {
  const fakeApk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('fake-apk-content')])
  const ok = await sendReq('/api/client-versions/android/apk', 'POST', fakeApk, 'admin', 'application/octet-stream')
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.size, fakeApk.length)
  assert.equal(readFileSync(join(state.apkDir, 'dualplate.apk')).equals(fakeApk), true)

  const list = await sendReq('/api/client-versions', 'GET', null, 'admin')
  assert.equal(list.body.apk.exists, true)
  assert.equal(list.body.apk.size, fakeApk.length)
  assert.equal(list.body.apk.sha256, ok.body.sha256)

  // 重複上傳完全相同的 APK：自動偵測並回 409 阻止
  const dup = await sendReq('/api/client-versions/android/apk', 'POST', fakeApk, 'admin', 'application/octet-stream')
  assert.equal(dup.status, 409)
  assert.match(dup.body.error, /完全相同/)

  const bad = await sendReq('/api/client-versions/android/apk', 'POST', Buffer.from('not-a-zip'), 'admin', 'application/octet-stream')
  assert.equal(bad.status, 400)
  assert.equal((await sendReq('/api/client-versions/android/apk', 'POST', fakeApk, 'staff', 'application/octet-stream')).status, 403)
})

test('GitHub Actions 可用專用權杖上傳新版 APK 並同步版本號（不改強制更新開關）', async () => {
  process.env.CI_APK_UPLOAD_TOKEN = 'test-ci-upload-secret-token-123456'
  try {
    const newApk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('ci-apk-v6')])
    const incomingBad = Readable.from([newApk])
    Object.assign(incomingBad, { method: 'POST', url: '/api/client-versions/android/apk', headers: { host: 'localhost', 'content-type': 'application/octet-stream', 'x-apk-upload-token': 'wrong-token' } })
    const badRes = await new Promise(resolve => state.server.emit('request', incomingBad, { headers: {}, setHeader() {}, writeHead(s) { this.s = s }, end(d) { resolve({ status: this.s, body: d ? JSON.parse(d) : null }) } }))
    assert.equal(badRes.status, 401)

    const incomingOk = Readable.from([newApk])
    Object.assign(incomingOk, { method: 'POST', url: '/api/client-versions/android/apk?versionName=1.1.7&versionCode=6', headers: { host: 'localhost', 'content-type': 'application/octet-stream', 'x-apk-upload-token': 'test-ci-upload-secret-token-123456' } })
    const okRes = await new Promise(resolve => state.server.emit('request', incomingOk, { headers: {}, setHeader() {}, writeHead(s) { this.s = s }, end(d) { resolve({ status: this.s, body: d ? JSON.parse(d) : null }) } }))
    assert.equal(okRes.status, 200)
    assert.equal(okRes.body.ok, true)

    const current = await sendReq('/api/public/client-version?platform=android', 'GET', null, null)
    assert.equal(current.body.versionName, '1.1.7')
    assert.equal(current.body.versionCode, 6)
    assert.equal(current.body.forceUpdate, false)
  } finally {
    delete process.env.CI_APK_UPLOAD_TOKEN
  }
})

test('CI 上傳測試槽不覆蓋正式版；管理者可下載測試包並一鍵設為正式版', async () => {
  process.env.CI_APK_UPLOAD_TOKEN = 'test-ci-upload-secret-token-123456'
  try {
    // 沒有測試包時下載與發佈均回 404
    assert.equal((await sendReq('/api/client-versions/android/promote', 'POST', null, 'admin')).status, 404)
    assert.equal((await sendReq('/api/client-versions/android/promote', 'POST', null, 'staff')).status, 403)
    assert.equal((await sendReq('/api/client-versions/android/staging-apk', 'GET', null, 'staff')).status, 403)

    const beforeLive = readFileSync(join(state.apkDir, 'dualplate.apk'))
    const stagingApk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('staging-apk-v8')])
    const incoming = Readable.from([stagingApk])
    Object.assign(incoming, {
      method: 'POST',
      url: '/api/client-versions/android/apk?channel=staging&versionName=1.1.8&versionCode=8&commit=abc1234',
      headers: { host: 'localhost', 'content-type': 'application/octet-stream', 'x-apk-upload-token': 'test-ci-upload-secret-token-123456' },
    })
    const uploadRes = await new Promise(resolve => state.server.emit('request', incoming, { headers: {}, setHeader() {}, writeHead(s) { this.s = s }, end(d) { resolve({ status: this.s, body: d ? JSON.parse(d) : null }) } }))
    assert.equal(uploadRes.status, 200)
    assert.equal(uploadRes.body.channel, 'staging')
    assert.equal(uploadRes.body.staging.versionName, '1.1.8')
    assert.equal(uploadRes.body.staging.versionCode, 8)
    assert.equal(uploadRes.body.staging.commitSha, 'abc1234')
    assert.equal(uploadRes.body.staging.matchesLive, false)

    // 正式版檔案與公開版本號都未被覆蓋
    assert.equal(readFileSync(join(state.apkDir, 'dualplate.apk')).equals(beforeLive), true)
    const pubBefore = await sendReq('/api/public/client-version?platform=android', 'GET', null, null)
    assert.equal(pubBefore.body.versionCode, 6)

    // 管理者一鍵設為正式版
    const promote = await sendReq('/api/client-versions/android/promote', 'POST', null, 'admin')
    assert.equal(promote.status, 200)
    assert.equal(promote.body.ok, true)
    assert.equal(promote.body.platform.versionName, '1.1.8')
    assert.equal(promote.body.platform.versionCode, 8)
    assert.equal(promote.body.staging.matchesLive, true)
    assert.equal(readFileSync(join(state.apkDir, 'dualplate.apk')).equals(stagingApk), true)

    // 重複發佈完全相同的測試包應回 409
    const dupPromote = await sendReq('/api/client-versions/android/promote', 'POST', null, 'admin')
    assert.equal(dupPromote.status, 409)
  } finally {
    delete process.env.CI_APK_UPLOAD_TOKEN
  }
})
