import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'

const fixture = {}
const records = [
  { Brn: '87654321', Chinese_Company_Name: '大明有限公司', English_Company_Name: 'TAI MING LIMITED', Date_of_Incorporation: '26-09-2017', Company_Type: 'Private company limited by shares', Address_of_Registered_Office: 'Room 1, Central, HK' },
  { Brn: '71234567', Chinese_Company_Name: '法加有限公司', English_Company_Name: 'FA JIA CO., LIMITED', Date_of_Incorporation: '15-03-2021', Company_Type: 'Private company limited by shares', Address_of_Registered_Office: 'Unit 8, Wan Chai, HK' },
  { Brn: '71234568', Chinese_Company_Name: '法加控股有限公司', English_Company_Name: 'FA JIA HOLDINGS LIMITED', Date_of_Incorporation: '01-06-2022', Company_Type: 'Private company limited by shares', Address_of_Registered_Office: 'Unit 9, Wan Chai, HK' },
  { Brn: '71234569', Chinese_Company_Name: '', English_Company_Name: 'ENGLISH ONLY LIMITED', Date_of_Incorporation: '10-10-2023', Company_Type: 'Private company limited by shares', Address_of_Registered_Office: 'Room 2, Admiralty, HK' },
]

before(async () => {
  fixture.mock = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const key1 = url.searchParams.get('query[0][key1]')
    const key2 = url.searchParams.get('query[0][key2]')
    const key3 = url.searchParams.get('query[0][key3]') || ''
    let matched = []
    if (key1 === 'Brn' && key2 === 'equal') {
      matched = records.filter(item => item.Brn === key3)
    } else if (key1 === 'Comp_name' && key2 === 'begins_with') {
      const needle = key3.trim().toLowerCase()
      matched = records.filter(item => item.Chinese_Company_Name.toLowerCase().startsWith(needle) || item.English_Company_Name.toLowerCase().startsWith(needle))
    } else {
      res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<html>400 Error Invalid Request</html>')
      return
    }
    if (!matched.length) {
      res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<html>400 Error Invalid Request</html>')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(matched))
  })
  await new Promise(resolve => fixture.mock.listen(0, '127.0.0.1', resolve))
  const mockPort = fixture.mock.address().port
  fixture.directory = mkdtempSync(join(tmpdir(), 'hk-lookup-'))
  process.env.DB_PATH = join(fixture.directory, 'fresh.db')
  process.env.DEMO_SEED = '0'
  process.env.API_NO_LISTEN = '1'
  process.env.HK_COMPANY_LOOKUP_URL = `http://127.0.0.1:${mockPort}/local/search`
  fixture.server = (await import('../src/server.js')).server
  fixture.db = new DatabaseSync(process.env.DB_PATH)
  fixture.customer = randomUUID()
  fixture.foreignCustomer = randomUUID()
  fixture.db.prepare('INSERT INTO tenants(id,name,created_at) VALUES (?,?,?)').run('other', '其他租戶', new Date().toISOString())
  fixture.db.prepare('INSERT INTO customers(id,name,kind,tenant_id) VALUES (?,?,?,?)').run(fixture.customer, '香港客戶', '公司', 'default')
  fixture.db.prepare('INSERT INTO customers(id,name,kind,tenant_id) VALUES (?,?,?,?)').run(fixture.foreignCustomer, '別租客戶', '公司', 'other')
  for (const [token, role, customerId, tenant] of [['admin-token', 'admin', null, 'default'], ['staff-token', 'staff', null, 'default'], ['client-token', 'customer', fixture.customer, 'default'], ['other-token', 'admin', null, 'other']]) {
    const userId = randomUUID()
    fixture.db.prepare('INSERT INTO users(id,role,name,email,password_hash,customer_id,tenant_id) VALUES (?,?,?,?,?,?,?)').run(userId, role, role, `${token}@test.invalid`, 'unused', customerId, tenant)
    fixture.db.prepare('INSERT INTO sessions(token,user_id,expires_at) VALUES (?,?,?)').run(token, userId, '2099-01-01T00:00:00Z')
  }
  const hkNoBr = await request('/companies', 'POST', { customerId: fixture.customer, jurisdiction: '香港', name: '法加有限公司', nameEn: 'FA JIA CO., LIMITED' })
  assert.equal(hkNoBr.status, 201)
  fixture.hkNoBrId = hkNoBr.body.id
  const cn = await request('/companies', 'POST', { customerId: fixture.customer, jurisdiction: '內地', name: '深圳法加科技有限公司' })
  assert.equal(cn.status, 201)
  fixture.cnId = cn.body.id
  const foreignHk = await request('/companies', 'POST', { customerId: fixture.foreignCustomer, jurisdiction: '香港', name: '法加有限公司', nameEn: 'FA JIA CO., LIMITED' }, 'other-token')
  assert.equal(foreignHk.status, 201)
  fixture.foreignHkId = foreignHk.body.id
})

after(() => {
  fixture.db?.close()
  fixture.server?.close()
  fixture.mock?.close()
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

test('無 BR 時按香港公司中文名稱查詢回傳 BR 與成立日期', async () => {
  const result = await request(`/companies/${fixture.hkNoBrId}/hk-lookup`, 'POST', {})
  assert.equal(result.status, 200)
  assert.equal(result.body.queryBy, 'name')
  assert.equal(result.body.registrationNo, '71234567')
  assert.equal(result.body.englishName, 'FA JIA CO., LIMITED')
  assert.equal(result.body.incorporatedOn, '2021-03-15')
  assert.equal(result.body.matches.length, 1)
})

test('表單帶入英文名稱可查詢並回傳 BR', async () => {
  const result = await request(`/companies/${fixture.hkNoBrId}/hk-lookup`, 'POST', { registrationNo: '', name: '', nameEn: 'FA JIA CO., LIMITED' })
  assert.equal(result.status, 200)
  assert.equal(result.body.registrationNo, '71234567')
  assert.equal(result.body.name, '法加有限公司')
})

test('前綴名稱查詢回傳多筆候選結果', async () => {
  const result = await request(`/companies/${fixture.hkNoBrId}/hk-lookup`, 'POST', { registrationNo: '', name: '法加', nameEn: '' })
  assert.equal(result.status, 200)
  assert.equal(result.body.queryBy, 'name')
  assert.equal(result.body.matches.length, 2)
  assert.deepEqual(result.body.matches.map(item => item.registrationNo).sort(), ['71234567', '71234568'])
})

test('表單帶入未儲存的 8 位 BR 優先按 BR 查詢', async () => {
  const result = await request(`/companies/${fixture.hkNoBrId}/hk-lookup`, 'POST', { registrationNo: '87654321', name: '法加有限公司' })
  assert.equal(result.status, 200)
  assert.equal(result.body.queryBy, 'brn')
  assert.equal(result.body.name, '大明有限公司')
  assert.equal(result.body.registrationNo, '87654321')
})

test('新建公司未存檔可直接呼叫 /companies/hk-lookup 按名稱查詢', async () => {
  const result = await request('/companies/hk-lookup', 'POST', { name: '法加有限公司' })
  assert.equal(result.status, 200)
  assert.equal(result.body.registrationNo, '71234567')
})

test('重複相同查詢結果穩定', async () => {
  const first = await request('/companies/hk-lookup', 'POST', { name: '法加有限公司' })
  const second = await request('/companies/hk-lookup', 'POST', { name: '法加有限公司' })
  assert.deepEqual(second.body, first.body)
})

test('BR 格式錯誤（非 8 位數字）回 400', async () => {
  const result = await request('/companies/hk-lookup', 'POST', { registrationNo: '1234', name: '法加有限公司' })
  assert.equal(result.status, 400)
  assert.equal(result.body.error, '商業登記號碼須為 8 位數字')
})

test('BR 與公司名稱皆空白回 400', async () => {
  const result = await request('/companies/hk-lookup', 'POST', { registrationNo: '  ', name: ' ', nameEn: '' })
  assert.equal(result.status, 400)
  assert.equal(result.body.error, '請先填寫 8 位商業登記號碼或公司名稱')
})

test('請求內容為 null 回 400', async () => {
  assert.equal((await request('/companies/hk-lookup', 'POST', null)).status, 400)
})

test('請求內容為陣列回 400', async () => {
  assert.equal((await request('/companies/hk-lookup', 'POST', [])).status, 400)
})

test('查詢欄位類型錯誤（數字／陣列）回 400', async () => {
  assert.equal((await request('/companies/hk-lookup', 'POST', { name: 123 })).status, 400)
  assert.equal((await request('/companies/hk-lookup', 'POST', { registrationNo: [] })).status, 400)
})

test('查無相符公司回 404', async () => {
  const result = await request('/companies/hk-lookup', 'POST', { name: '不存在測試有限公司' })
  assert.equal(result.status, 404)
  assert.equal(result.body.error, '公司註冊處查無此存續公司，請人工核實')
})

test('內地公司呼叫 hk-lookup 回 400', async () => {
  const result = await request(`/companies/${fixture.cnId}/hk-lookup`, 'POST', { name: '法加有限公司' })
  assert.equal(result.status, 400)
  assert.equal(result.body.error, '只有香港公司可向公司註冊處查詢')
})

test('不存在公司 ID 回 404', async () => {
  assert.equal((await request(`/companies/${randomUUID()}/hk-lookup`, 'POST', { name: '法加有限公司' })).status, 404)
})

test('別的租戶公司 ID 回 404', async () => {
  assert.equal((await request(`/companies/${fixture.foreignHkId}/hk-lookup`, 'POST', { name: '法加有限公司' })).status, 404)
})

test('員工帳號不可呼叫 hk-lookup 回 403', async () => {
  assert.equal((await request('/companies/hk-lookup', 'POST', { name: '法加有限公司' }, 'staff-token')).status, 403)
  assert.equal((await request(`/companies/${fixture.hkNoBrId}/hk-lookup`, 'POST', {}, 'staff-token')).status, 403)
})

test('客戶帳號越權呼叫管理端 hk-lookup 回 403', async () => {
  assert.equal((await request('/companies/hk-lookup', 'POST', { name: '法加有限公司' }, 'client-token')).status, 403)
  assert.equal((await request(`/companies/${fixture.hkNoBrId}/hk-lookup`, 'POST', {}, 'client-token')).status, 403)
})

test('客戶端 /my/companies/hk-lookup 可按名稱查詢並回傳 BR', async () => {
  const result = await request('/my/companies/hk-lookup', 'POST', { name: '法加有限公司' }, 'client-token')
  assert.equal(result.status, 200)
  assert.equal(result.body.registrationNo, '71234567')
  assert.equal(result.body.englishName, 'FA JIA CO., LIMITED')
})

test('客戶端 /my/companies/hk-lookup 查詢無中文名的香港公司不把英文名填進中文名', async () => {
  const result = await request('/my/companies/hk-lookup', 'POST', { nameEn: 'ENGLISH ONLY LIMITED' }, 'client-token')
  assert.equal(result.status, 200)
  assert.equal(result.body.registrationNo, '71234569')
  assert.equal(result.body.name, '')
  assert.equal(result.body.englishName, 'ENGLISH ONLY LIMITED')
})

test('客戶端 /my/companies/hk-lookup 拒絕管理員、員工與多餘欄位', async () => {
  assert.equal((await request('/my/companies/hk-lookup', 'POST', { name: '法加有限公司' }, 'admin-token')).status, 403)
  assert.equal((await request('/my/companies/hk-lookup', 'POST', { name: '法加有限公司' }, 'staff-token')).status, 403)
  assert.equal((await request('/my/companies/hk-lookup', 'GET', undefined, 'client-token')).status, 405)
  assert.equal((await request('/my/companies/hk-lookup', 'POST', { name: '法加有限公司', extra: 'x' }, 'client-token')).status, 400)
  assert.equal((await request('/my/companies/hk-lookup', 'POST', null, 'client-token')).status, 400)
  assert.equal((await request('/my/companies/hk-lookup', 'POST', [], 'client-token')).status, 400)
})

test('管理端新增與修改香港公司可不填中文名稱', async () => {
  const created = await request('/companies', 'POST', { customerId: fixture.customer, jurisdiction: '香港', name: '', nameEn: 'ENGLISH ONLY LIMITED' })
  assert.equal(created.status, 201)
  assert.equal(created.body.name, '')
  assert.equal(created.body.nameEn, 'ENGLISH ONLY LIMITED')
  const patched = await request(`/companies/${fixture.hkNoBrId}`, 'PATCH', { name: '' })
  assert.equal(patched.status, 200)
  assert.equal(patched.body.name, '')
})

test('管理端內地與澳門公司名稱仍為必填', async () => {
  assert.equal((await request('/companies', 'POST', { customerId: fixture.customer, jurisdiction: '內地', name: '' })).status, 400)
  assert.equal((await request('/companies', 'POST', { customerId: fixture.customer, jurisdiction: '澳門', name: '' })).status, 400)
})

test('客戶端修改香港公司可清空中文名稱，內地公司仍不可清空', async () => {
  const hk = await request('/companies', 'POST', { customerId: fixture.customer, jurisdiction: '香港', name: '有中文名有限公司', nameEn: 'HAS CHINESE LIMITED' })
  assert.equal(hk.status, 201)
  const cleared = await request(`/my/companies/${hk.body.id}`, 'PATCH', { name: '', nameEn: 'HAS CHINESE LIMITED' }, 'client-token')
  assert.equal(cleared.status, 200)
  assert.equal(cleared.body.name, '')
  const cnDenied = await request(`/my/companies/${fixture.cnId}`, 'PATCH', { name: '' }, 'client-token')
  assert.equal(cnDenied.status, 400)
})
