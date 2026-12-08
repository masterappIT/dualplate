import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { randomUUID } from 'node:crypto'

// 代辦進度連動與輕量「開始辦理」測試（進程內請求，不開連接埠）
const state = {}
const addDaysIso = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

before(async () => {
  state.dir = mkdtempSync(join(tmpdir(), 'deadline-progress-'))
  process.env.DB_PATH = join(state.dir, 'api.db')
  process.env.DEMO_SEED = '0'
  process.env.API_NO_LISTEN = '1'
  const { server } = await import('../src/server.js')
  const { hashPassword } = await import('../src/db.js')
  state.server = server
  state.db = new DatabaseSync(process.env.DB_PATH)
  const now = new Date().toISOString()

  state.db.prepare('INSERT INTO tenants(id,name,created_at) VALUES (?,?,?)').run('other', '其他租戶', now)
  state.customer = randomUUID()
  state.selfManagedCustomer = randomUUID()
  state.foreignCustomer = randomUUID()
  state.selfCustomer = state.db.prepare("SELECT id FROM customers WHERE tenant_id='default' AND is_self=1").get().id

  state.db.prepare("INSERT INTO customers(id,name,kind,phone,tenant_id,service_mode) VALUES (?,?,?,?,?,'托管')").run(state.customer, '陳先生', '個人', '+85291234567', 'default')
  state.db.prepare("INSERT INTO customers(id,name,kind,phone,tenant_id,service_mode) VALUES (?,?,?,?,?,'自管')").run(state.selfManagedCustomer, '林小姐', '個人', '+85298887777', 'default')
  state.db.prepare("INSERT INTO customers(id,name,kind,tenant_id) VALUES (?,?,?,?)").run(state.foreignCustomer, '外租戶客戶', '個人', 'other')

  const users = [
    ['admin', 'admin', null, 'default'],
    ['staff', 'staff', null, 'default'],
    ['client', 'customer', state.customer, 'default'],
    ['self-client', 'customer', state.selfManagedCustomer, 'default'],
    ['foreign-admin', 'admin', null, 'other']
  ]
  for (const [token, role, customerId, tenant] of users) {
    const userId = randomUUID()
    state[`${token}Id`] = userId
    state.db.prepare('INSERT INTO users(id,role,name,email,password_hash,customer_id,tenant_id) VALUES (?,?,?,?,?,?,?)')
      .run(userId, role, token, `${token}@test.invalid`, hashPassword('Password12345'), customerId, tenant)
    state.db.prepare('INSERT INTO sessions(token,user_id,expires_at) VALUES (?,?,?)')
      .run(token, userId, '2099-01-01T00:00:00Z')
  }

  // 牌照：批文卡與禁區紙 20 天內到期
  state.plate = randomUUID()
  state.selfPlate = randomUUID()
  state.foreignPlate = randomUUID()
  const dueSoon = addDaysIso(20)
  state.db.prepare("INSERT INTO plate_assets(id,customer_id,route,mainland_plate,local_plate,card_number,card_expires_on,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(state.plate, state.customer, '粵港', '粵Z·8888港', 'AB1234', 'CARD-001', dueSoon, now, now)
  state.db.prepare("INSERT INTO plate_assets(id,customer_id,route,mainland_plate,local_plate,card_number,card_expires_on,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(state.selfPlate, state.selfCustomer, '粵港', '粵Z·9999港', 'SELF99', 'CARD-SELF', dueSoon, now, now)
  state.db.prepare("INSERT INTO plate_assets(id,customer_id,route,mainland_plate,local_plate,card_number,card_expires_on,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(state.foreignPlate, state.foreignCustomer, '粵港', '粵Z·1111港', 'FOR111', 'CARD-FOR', dueSoon, now, now)

  // 禁區紙到期日
  state.db.prepare('INSERT INTO tracked_items(tenant_id,owner_type,owner_id,code,expires_on,notes,updated_at) VALUES (?,?,?,?,?,?,?)')
    .run('default', 'plate', state.plate, 'hk_crp', dueSoon, '', now)

  // 香港公司（商業登記證 15 天內到期，且成立日期讓 NAR1 到期）
  state.company = randomUUID()
  state.selfManagedCompany = randomUUID()
  state.selfCompany = randomUUID()
  const incDate = '2020-01-01'
  state.db.prepare("INSERT INTO companies(id,tenant_id,customer_id,jurisdiction,name,incorporated_on,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'存續',?,?)")
    .run(state.company, 'default', state.customer, '香港', '永盛貿易有限公司', incDate, now, now)
  state.db.prepare("INSERT INTO companies(id,tenant_id,customer_id,jurisdiction,name,incorporated_on,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'存續',?,?)")
    .run(state.selfManagedCompany, 'default', state.selfManagedCustomer, '香港', '自管貿易有限公司', incDate, now, now)
  state.db.prepare("INSERT INTO companies(id,tenant_id,customer_id,jurisdiction,name,incorporated_on,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'存續',?,?)")
    .run(state.selfCompany, 'default', state.selfCustomer, '香港', '自有貿易有限公司', incDate, now, now)

  state.db.prepare('INSERT INTO tracked_items(tenant_id,owner_type,owner_id,code,expires_on,notes,updated_at) VALUES (?,?,?,?,?,?,?)')
    .run('default', 'company', state.company, 'hk_br', addDaysIso(15), '', now)
  state.db.prepare('INSERT INTO tracked_items(tenant_id,owner_type,owner_id,code,expires_on,notes,updated_at) VALUES (?,?,?,?,?,?,?)')
    .run('default', 'company', state.selfManagedCompany, 'hk_br', addDaysIso(15), '', now)
  state.db.prepare('INSERT INTO tracked_items(tenant_id,owner_type,owner_id,code,expires_on,notes,updated_at) VALUES (?,?,?,?,?,?,?)')
    .run('default', 'company', state.selfCompany, 'hk_br', addDaysIso(15), '', now)
})

after(() => {
  state.db?.close()
  state.server?.close()
  rmSync(state.dir, { recursive: true, force: true })
})

function req(path, method = 'GET', body, token = 'admin') {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const incoming = Readable.from(payload ? [payload] : [])
  Object.assign(incoming, { method, url: `/api${path}`, headers: { host: 'localhost', authorization: token ? `Bearer ${token}` : '' } })
  return new Promise(resolve => state.server.emit('request', incoming, {
    headers: {},
    setHeader() {},
    writeHead(status, headers) { this.status = status; this.headers = headers || {} },
    end(data) { const text = typeof data === 'string' ? data : null; resolve({ status: this.status, headers: this.headers, body: text ? JSON.parse(text) : null }) }
  }))
}

test('開工單帶 startNow 與 linkedItems 會直接進入進行中並發站內通知', async () => {
  const created = await req('/work-orders', 'POST', {
    customerId: state.customer,
    route: '粵港',
    serviceCode: 'renewal',
    plateAssetId: state.plate,
    title: '批文卡續期 · 粵Z·8888港',
    startNow: true,
    linkedItems: [
      { ownerType: 'plate', ownerId: state.plate, code: 'approval' },
      { ownerType: 'plate', ownerId: state.plate, code: 'hk_crp' }
    ]
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  assert.equal(created.body.status, '進行中')
  state.renewalId = created.body.id

  const detail = await req(`/requests/${state.renewalId}`)
  assert.equal(detail.status, 200)
  assert.equal(detail.body.tasks[0].status, '進行中')
  assert.equal(detail.body.customerPhone, '+85291234567')
  assert.equal(detail.body.isSelf, false)
  assert.equal(detail.body.linkedItems.length, 2)

  const notices = await req('/my/notifications', 'GET', undefined, 'client')
  assert.equal(notices.status, 200)
  assert.ok(notices.body.items.some(item => item.kind === 'request' && item.title.includes('辦理中')))
})

test('續期工單關聯的多個到期項同時在管理端與客戶端顯示 inProgress', async () => {
  const adminOverview = await req('/overview')
  assert.equal(adminOverview.status, 200)
  const adminApproval = adminOverview.body.deadlines.find(d => d.ownerId === state.plate && d.ruleCode === 'approval')
  const adminCrp = adminOverview.body.deadlines.find(d => d.ownerId === state.plate && d.ruleCode === 'hk_crp')
  assert.equal(adminApproval?.inProgress?.kind, 'work_order')
  assert.equal(adminApproval?.inProgress?.requestId, state.renewalId)
  assert.equal(adminCrp?.inProgress?.requestId, state.renewalId)

  const clientOverview = await req('/my/overview', 'GET', undefined, 'client')
  assert.equal(clientOverview.status, 200)
  const clientApproval = clientOverview.body.deadlines.find(d => d.ownerId === state.plate && d.code === 'approval')
  const clientCrp = clientOverview.body.deadlines.find(d => d.ownerId === state.plate && d.code === 'hk_crp')
  assert.equal(clientApproval?.inProgress?.kind, 'work_order')
  assert.equal(clientApproval?.inProgress?.status, '辦理中')
  assert.equal(clientCrp?.inProgress?.requestId, state.renewalId)

  const plateDetail = await req(`/my/plates/${state.plate}`, 'GET', undefined, 'client')
  assert.equal(plateDetail.status, 200)
  const plateApproval = plateDetail.body.deadlines.find(d => d.code === 'approval')
  assert.equal(plateApproval?.inProgress?.requestId, state.renewalId)
})

test('工單更新說明勾選 notifyClient 會發送進度更新通知', async () => {
  const res = await req(`/requests/${state.renewalId}`, 'PATCH', {
    note: '已向廣東交管局提交續期申請，預計 5 個工作天出證',
    notifyClient: true
  })
  assert.equal(res.status, 200)
  const notices = await req('/my/notifications', 'GET', undefined, 'client')
  assert.ok(notices.body.items.some(item => item.title.includes('進度更新') && item.body.includes('廣東交管局')))
})

test('開工單 startNow 或 linkedItems 格式錯誤、跨租戶對象一律回 400', async () => {
  assert.equal((await req('/work-orders', 'POST', { customerId: state.customer, route: '粵港', serviceCode: 'renewal', startNow: 'yes' })).status, 400)
  assert.equal((await req('/work-orders', 'POST', { customerId: state.customer, route: '粵港', serviceCode: 'renewal', linkedItems: 'bad' })).status, 400)
  assert.equal((await req('/work-orders', 'POST', { customerId: state.customer, route: '粵港', serviceCode: 'renewal', linkedItems: [{ ownerType: 'plate', ownerId: state.foreignPlate, code: 'approval' }] })).status, 400)
  assert.equal((await req(`/requests/${state.renewalId}`, 'PATCH', { notifyClient: 'yes' })).status, 400)
})

test('員工與管理者可標記輕量「開始辦理」，客戶端與通知同步呈現', async () => {
  const put = await req('/deadline-progress', 'PUT', {
    ownerType: 'company',
    ownerId: state.company,
    code: 'hk_br',
    note: '已核對商業登記證資料，正在續期'
  }, 'staff')
  assert.equal(put.status, 200, JSON.stringify(put.body))
  assert.equal(put.body.kind, 'light')
  assert.equal(put.body.note, '已核對商業登記證資料，正在續期')

  const myCompanies = await req('/my/companies', 'GET', undefined, 'client')
  assert.equal(myCompanies.status, 200)
  const co = myCompanies.body.ungrouped.find(item => item.id === state.company)
  const br = co?.deadlines.find(d => d.code === 'hk_br')
  assert.equal(br?.inProgress?.kind, 'light')
  assert.equal(br?.inProgress?.note, '已核對商業登記證資料，正在續期')

  const notices = await req('/my/notifications', 'GET', undefined, 'client')
  assert.ok(notices.body.items.some(item => item.kind === 'deadline_progress' && item.title.includes('香港商業登記證')))
})

test('更新到期日後自動清除輕量「辦理中」並發完成通知', async () => {
  const nextYear = addDaysIso(365)
  const updated = await req('/tracked-items', 'PUT', {
    ownerType: 'company',
    ownerId: state.company,
    code: 'hk_br',
    expiresOn: nextYear
  }, 'staff')
  assert.equal(updated.status, 200)

  const row = state.db.prepare("SELECT * FROM deadline_progress WHERE owner_type='company' AND owner_id=? AND code='hk_br'").get(state.company)
  assert.equal(row, undefined)

  const notices = await req('/my/notifications', 'GET', undefined, 'client')
  assert.ok(notices.body.items.some(item => item.kind === 'deadline_progress' && item.title.includes('已完成')))
})

test('輕量「開始辦理」可撤回（DELETE）', async () => {
  await req('/deadline-progress', 'PUT', { ownerType: 'company', ownerId: state.company, code: 'hk_br', note: '測試撤回' })
  const del = await req('/deadline-progress', 'DELETE', { ownerType: 'company', ownerId: state.company, code: 'hk_br' }, 'staff')
  assert.equal(del.status, 200)
  const row = state.db.prepare("SELECT * FROM deadline_progress WHERE owner_type='company' AND owner_id=? AND code='hk_br'").get(state.company)
  assert.equal(row, undefined)
})

test('客戶自理事項不可標記為代辦中', async () => {
  const res = await req('/deadline-progress', 'PUT', {
    ownerType: 'company',
    ownerId: state.selfManagedCompany,
    code: 'hk_br',
    note: '不應成功'
  })
  assert.equal(res.status, 400)
})

test('本公司自有指標標記辦理中或開工單不會發客戶通知', async () => {
  const beforeCount = state.db.prepare('SELECT COUNT(*) c FROM notifications WHERE customer_id=?').get(state.selfCustomer).c
  const res = await req('/deadline-progress', 'PUT', {
    ownerType: 'company',
    ownerId: state.selfCompany,
    code: 'hk_br',
    note: '內部處理'
  })
  assert.equal(res.status, 200)
  const wo = await req('/work-orders', 'POST', {
    customerId: state.selfCustomer,
    route: '粵港',
    serviceCode: 'renewal',
    plateAssetId: state.selfPlate,
    startNow: true
  })
  assert.equal(wo.status, 201)
  const afterCount = state.db.prepare('SELECT COUNT(*) c FROM notifications WHERE customer_id=?').get(state.selfCustomer).c
  assert.equal(afterCount, beforeCount)
})

test('deadline-progress 權限與輸入邊界：客戶 403、跨租戶 404、空值與錯型 400', async () => {
  assert.equal((await req('/deadline-progress', 'PUT', { ownerType: 'company', ownerId: state.company, code: 'hk_br' }, 'client')).status, 403)
  assert.equal((await req('/deadline-progress', 'DELETE', { ownerType: 'company', ownerId: state.company, code: 'hk_br' }, 'client')).status, 403)
  assert.equal((await req('/deadline-progress', 'PUT', { ownerType: 'plate', ownerId: state.foreignPlate, code: 'approval' }, 'admin')).status, 404)
  for (const bad of [null, [], {}, { ownerType: 'bad', ownerId: state.company, code: 'hk_br' }, { ownerType: 'company', ownerId: '', code: 'hk_br' }, { ownerType: 'company', ownerId: state.company, code: 'hk_br', note: 123 }]) {
    assert.equal((await req('/deadline-progress', 'PUT', bad)).status, 400)
  }
})

test('待開始工單不會將到期項目誤標為代辦中', async () => {
  const plateId = randomUUID()
  const now = new Date().toISOString()
  state.db.prepare("INSERT INTO plate_assets(id,customer_id,route,mainland_plate,local_plate,card_number,card_expires_on,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(plateId, state.customer, '粵港', '粵Z·7777港', 'CD5678', 'CARD-WAIT', addDaysIso(20), now, now)
  const created = await req('/work-orders', 'POST', {
    customerId: state.customer,
    route: '粵港',
    serviceCode: 'renewal',
    plateAssetId: plateId,
    title: '未開始續期',
    linkedItems: [{ ownerType: 'plate', ownerId: plateId, code: 'approval' }]
  })
  assert.equal(created.status, 201)
  assert.equal(created.body.status, '待開始')
  const overview = await req('/my/overview', 'GET', undefined, 'client')
  const approval = overview.body.deadlines.find(d => d.ownerId === plateId && d.code === 'approval')
  assert.ok(approval)
  assert.equal(approval.inProgress, undefined)
})

test('公司開始辦理通知連結直達該公司詳情頁', async () => {
  const res = await req('/deadline-progress', 'PUT', {
    ownerType: 'company',
    ownerId: state.company,
    code: 'hk_br',
    note: '測試連結直達'
  })
  assert.equal(res.status, 200)
  const notices = await req('/my/notifications', 'GET', undefined, 'client')
  const matched = notices.body.items.find(item => item.kind === 'deadline_progress' && item.link === `/pages/company-detail/company-detail?id=${state.company}`)
  assert.ok(matched, JSON.stringify(notices.body.items))
})

test('牌照詳情進行中工單帶回待客戶補件文件清單', async () => {
  const tasks = state.db.prepare('SELECT id FROM tasks WHERE request_id=? ORDER BY sort,rowid').all(state.renewalId)
  assert.ok(tasks.length > 0)
  const patched = await req(`/tasks/${tasks[0].id}`, 'PATCH', { owner: 'client', documents: ['最新商業登記證副本', '內地納稅證明'] })
  assert.equal(patched.status, 200)
  const detail = await req(`/my/plates/${state.plate}`, 'GET', undefined, 'client')
  assert.equal(detail.status, 200)
  const activeReq = detail.body.requests.find(r => r.id === state.renewalId)
  assert.ok(activeReq)
  assert.equal(activeReq.status, '需要你提供資料')
  assert.deepEqual(activeReq.documents, ['最新商業登記證副本', '內地納稅證明'])
})
