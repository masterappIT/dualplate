import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { randomUUID } from 'node:crypto'

const state = {}
before(async () => {
  state.dir = mkdtempSync(join(tmpdir(), 'company-group-delete-'))
  Object.assign(process.env, { DB_PATH: join(state.dir, 'api.db'), DEMO_SEED: '0', API_NO_LISTEN: '1', LOG_DIR: join(state.dir, 'logs') })
  const { db, hashPassword } = await import('../src/db.js')
  state.db = db
  const stamp = new Date().toISOString()
  db.prepare('INSERT OR IGNORE INTO tenants(id,name,created_at) VALUES (?,?,?)').run('other', '其他租戶', stamp)
  state.customerId = randomUUID()
  db.prepare('INSERT INTO customers(id,name,kind,tenant_id) VALUES (?,?,?,?)').run(state.customerId, '測試客戶', '個人', 'default')
  for (const [token, role, customer, tenant] of [['admin', 'admin', null, 'default'], ['staff', 'staff', null, 'default'], ['client', 'customer', state.customerId, 'default'], ['other-admin', 'admin', null, 'other']]) {
    const uid = randomUUID()
    db.prepare('INSERT INTO users(id,role,name,email,password_hash,customer_id,tenant_id,username) VALUES (?,?,?,?,?,?,?,?)').run(uid, role, `${token}名`, `${token}@test.invalid`, hashPassword('Pass123456'), customer, tenant, role === 'customer' ? null : token)
    db.prepare('INSERT INTO sessions(token,user_id,expires_at,last_seen_at) VALUES (?,?,?,?)').run(token, uid, '2099-01-01T00:00:00Z', stamp)
  }
  state.server = (await import('../src/server.js')).server
})
after(() => { state.server?.close(); rmSync(state.dir, { recursive: true, force: true }) })

function request(path, method = 'GET', body, token = 'admin') {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const incoming = Readable.from(payload ? [payload] : [])
  Object.assign(incoming, { method, url: `/api${path}`, headers: { host: 'localhost', 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } })
  return new Promise(resolve => state.server.emit('request', incoming, {
    headers: {},
    setHeader() {},
    writeHead(status) { this.status = status },
    end(data) { resolve({ status: this.status, body: typeof data === 'string' && data ? JSON.parse(data) : null }) },
  }))
}

test('管理者可刪除空公司組', async () => {
  const created = await request('/company-groups', 'POST', { customerId: state.customerId, name: '空組' })
  assert.equal(created.status, 201)
  const res = await request(`/company-groups/${created.body.id}`, 'DELETE')
  assert.equal(res.status, 200)
  assert.equal(res.body.deleted, true)
  assert.equal(res.body.ungroupedCount, 0)
  assert.equal(state.db.prepare('SELECT COUNT(*) c FROM company_groups WHERE id=?').get(created.body.id).c, 0)
})

test('刪除含公司的公司組（無牌照）：公司組刪除，組內公司保留並改為未分組', async () => {
  const g = (await request('/company-groups', 'POST', { customerId: state.customerId, name: '解散組' })).body
  const c = (await request('/companies', 'POST', { customerId: state.customerId, groupId: g.id, jurisdiction: '香港', name: '保留有限公司', nameEn: 'KEEP LTD' })).body
  const res = await request(`/company-groups/${g.id}`, 'DELETE')
  assert.equal(res.status, 200)
  assert.equal(res.body.ungroupedCount, 1)
  assert.equal(state.db.prepare('SELECT COUNT(*) c FROM company_groups WHERE id=?').get(g.id).c, 0)
  const stored = state.db.prepare('SELECT id, group_id FROM companies WHERE id=?').get(c.id)
  assert.equal(stored.id, c.id)
  assert.equal(stored.group_id, null)
})

test('公司組仍關聯牌照時禁止刪除（409）', async () => {
  const g = (await request('/company-groups', 'POST', { customerId: state.customerId, name: '有牌組' })).body
  const p = await request('/plate-assets', 'POST', { customerId: state.customerId, route: '粵港', mainlandPlate: '粵Z9999港', cardData: { cardNumber: '100999' } })
  assert.equal(p.status, 201)
  state.db.prepare('UPDATE plate_assets SET group_id=? WHERE id=?').run(g.id, p.body.id)
  const res = await request(`/company-groups/${g.id}`, 'DELETE')
  assert.equal(res.status, 409)
  assert.match(res.body.error, /仍關聯著牌照/)
  assert.equal(state.db.prepare('SELECT COUNT(*) c FROM company_groups WHERE id=?').get(g.id).c, 1)
})

test('員工、客戶、別的租戶或不存在的公司組不能刪除', async () => {
  const g = (await request('/company-groups', 'POST', { customerId: state.customerId, name: '權限組' })).body
  assert.equal((await request(`/company-groups/${g.id}`, 'DELETE', undefined, 'staff')).status, 403)
  assert.equal((await request(`/company-groups/${g.id}`, 'DELETE', undefined, 'client')).status, 403)
  assert.equal((await request(`/company-groups/${g.id}`, 'DELETE', undefined, 'other-admin')).status, 404)
  assert.equal((await request('/company-groups/missing-id', 'DELETE', undefined, 'admin')).status, 404)
})
