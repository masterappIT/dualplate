import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'

const fixture = {}

before(async () => {
  fixture.directory = mkdtempSync(join(tmpdir(), 'company-self-complete-'))
  process.env.DB_PATH = join(fixture.directory, 'fresh.db')
  process.env.DEMO_SEED = '0'
  process.env.API_NO_LISTEN = '1'
  fixture.server = (await import('../src/server.js')).server
  fixture.db = new DatabaseSync(process.env.DB_PATH)
  fixture.customer = randomUUID()
  fixture.otherCustomer = randomUUID()
  fixture.db.prepare('INSERT INTO customers(id,name,kind,tenant_id) VALUES (?,?,?,?)').run(fixture.customer, '李先生', '個人', 'default')
  fixture.db.prepare('INSERT INTO customers(id,name,kind,tenant_id) VALUES (?,?,?,?)').run(fixture.otherCustomer, '陳先生', '個人', 'default')
  for (const [token, role, customerId] of [['admin-token', 'admin', null], ['client-token', 'customer', fixture.customer], ['other-client', 'customer', fixture.otherCustomer]]) {
    const userId = randomUUID()
    fixture.db.prepare('INSERT INTO users(id,role,name,email,password_hash,customer_id,tenant_id) VALUES (?,?,?,?,?,?,?)').run(userId, role, role, `${token}@test.invalid`, 'unused', customerId, 'default')
    fixture.db.prepare('INSERT INTO sessions(token,user_id,expires_at) VALUES (?,?,?)').run(token, userId, '2099-01-01T00:00:00Z')
  }
  const group = await request('/company-groups', 'POST', { customerId: fixture.customer, name: '測試組' })
  assert.equal(group.status, 201)
  fixture.groupId = group.body.id

  // 1. 香港有限公司（客戶自理 NAR1）
  const hkLtd = await request('/companies', 'POST', { customerId: fixture.customer, groupId: fixture.groupId, jurisdiction: '香港', companyType: '有限公司', name: '法加有限公司', nameEn: 'Fajia Co., Limited', incorporatedOn: '2017-09-26' })
  assert.equal(hkLtd.status, 201)
  fixture.hkLtdId = hkLtd.body.id
  // 設為客戶自理
  fixture.db.prepare("INSERT OR REPLACE INTO service_scopes(tenant_id,owner_type,owner_id,service,handler,provider_name,started_on,updated_at) VALUES ('default','company',?,'hk_nar1','client','','2025-01-01',?)").run(fixture.hkLtdId, new Date().toISOString())

  // 2. 香港有限公司（我們負責 NAR1）
  const hkUs = await request('/companies', 'POST', { customerId: fixture.customer, groupId: fixture.groupId, jurisdiction: '香港', companyType: '有限公司', name: '我們負責有限公司', nameEn: 'Managed Ltd', incorporatedOn: '2017-09-26' })
  assert.equal(hkUs.status, 201)
  fixture.hkUsId = hkUs.body.id

  // 3. 香港無限公司（無英文名，不應有 NAR1）
  const hkUnl = await request('/companies', 'POST', { customerId: fixture.customer, groupId: fixture.groupId, jurisdiction: '香港', companyType: '無限公司', name: '偉勝公司' })
  assert.equal(hkUnl.status, 201)
  fixture.hkUnlId = hkUnl.body.id

  // 4. 內地公司
  const cn = await request('/companies', 'POST', { customerId: fixture.customer, groupId: fixture.groupId, jurisdiction: '內地', name: '深圳测试有限公司' })
  assert.equal(cn.status, 201)
  fixture.cnId = cn.body.id
})

after(() => {
  fixture.db?.close()
  fixture.server?.close()
  if (fixture.directory) rmSync(fixture.directory, { recursive: true, force: true })
})

function request(path, method = 'GET', body, token = 'admin-token') {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const incoming = Readable.from(payload ? [payload] : [])
  Object.assign(incoming, { method, url: `/api${path}`, headers: { host: 'localhost', authorization: `Bearer ${token}`, 'content-type': 'application/json' } })
  return new Promise(resolve => {
    const outgoing = { setHeader() {}, writeHead(status) { this.status = status }, end(text) { resolve({ status: this.status, body: JSON.parse(text) }) } }
    fixture.server.emit('request', incoming, outgoing)
  })
}

test('香港無限公司可不填英文名且不套用 NAR1 規則', async () => {
  const mine = await request('/my/companies', 'GET', undefined, 'client-token')
  assert.equal(mine.status, 200)
  const group = mine.body.groups[0]
  const unl = group.offshore.find(c => c.id === fixture.hkUnlId)
  assert.equal(unl.companyType, '無限公司')
  assert.equal(unl.nameEn, '')
  assert.ok(!group.deadlines.some(d => d.ownerId === fixture.hkUnlId && d.code === 'hk_nar1'))
  assert.ok(!group.undated.some(d => d.ownerId === fixture.hkUnlId && d.code === 'hk_nar1'))
})

test('香港無限公司中英文名稱皆空回 400', async () => {
  const res = await request('/companies', 'POST', { customerId: fixture.customer, jurisdiction: '香港', companyType: '無限公司', name: '', nameEn: '' })
  assert.equal(res.status, 400)
})

test('內地公司不可設定 companyType', async () => {
  const res = await request(`/my/companies/${fixture.cnId}`, 'PATCH', { companyType: '無限公司' }, 'client-token')
  assert.equal(res.status, 400)
})

test('客戶自理的香港公司 NAR1 顯示 selfCompletable 並可標記已辦好順延下一年且不進待核對', async () => {
  const beforeRes = await request('/my/companies', 'GET', undefined, 'client-token')
  const beforeItem = beforeRes.body.groups[0].deadlines.find(d => d.ownerId === fixture.hkLtdId && d.code === 'hk_nar1')
  assert.ok(beforeItem)
  assert.equal(beforeItem.selfCompletable, true)
  const firstPeriod = beforeItem.period
  assert.match(firstPeriod, /^\d{4}$/)

  const done = await request(`/my/companies/${fixture.hkLtdId}/completions`, 'POST', { code: 'hk_nar1', period: firstPeriod }, 'client-token')
  assert.equal(done.status, 200)

  const pendingCount = fixture.db.prepare("SELECT COUNT(*) n FROM customer_changes WHERE entity_id=? AND status='待核對'").get(fixture.hkLtdId).n
  assert.equal(pendingCount, 0)

  const afterRes = await request('/my/companies', 'GET', undefined, 'client-token')
  const afterItem = afterRes.body.groups[0].deadlines.find(d => d.ownerId === fixture.hkLtdId && d.code === 'hk_nar1')
  assert.ok(!afterItem || Number(afterItem.period) > Number(firstPeriod))

  const undo = await request(`/my/companies/${fixture.hkLtdId}/completions`, 'DELETE', { code: 'hk_nar1', period: firstPeriod }, 'client-token')
  assert.equal(undo.status, 200)
  const restoredRes = await request('/my/companies', 'GET', undefined, 'client-token')
  const restoredItem = restoredRes.body.groups[0].deadlines.find(d => d.ownerId === fixture.hkLtdId && d.code === 'hk_nar1')
  assert.equal(restoredItem.period, firstPeriod)
})

test('我們負責的公司事項不可由客戶自行標記已辦好（403）', async () => {
  const res = await request(`/my/companies/${fixture.hkUsId}/completions`, 'POST', { code: 'hk_nar1', period: '2026' }, 'client-token')
  assert.equal(res.status, 403)
})

test('到期類規則（hk_br）不支援 completions 接口（400）', async () => {
  const res = await request(`/my/companies/${fixture.hkLtdId}/completions`, 'POST', { code: 'hk_br', period: '2026' }, 'client-token')
  assert.equal(res.status, 400)
})

test('completions 邊界檢查：無效期數、null、陣列、跨客戶、管理員回報正確狀態碼', async () => {
  assert.equal((await request(`/my/companies/${fixture.hkLtdId}/completions`, 'POST', { code: 'hk_nar1', period: 'bad' }, 'client-token')).status, 400)
  assert.equal((await request(`/my/companies/${fixture.hkLtdId}/completions`, 'POST', null, 'client-token')).status, 400)
  assert.equal((await request(`/my/companies/${fixture.hkLtdId}/completions`, 'POST', [], 'client-token')).status, 400)
  assert.equal((await request(`/my/companies/${fixture.hkLtdId}/completions`, 'POST', { code: 'hk_nar1', period: '2026' }, 'other-client')).status, 404)
  assert.equal((await request(`/my/companies/${fixture.hkLtdId}/completions`, 'POST', { code: 'hk_nar1', period: '2026' }, 'admin-token')).status, 403)
})
