import { db, id, now } from './db.js'
import { plateFacts, vehicleFacts } from './plate-facts.js'
import { deadlineOwners } from './deadline-owners.js'
import { endedCustomerIds } from './customer-lifecycle.js'
import { driverFor } from './drivers.js'
import { rentOverview } from './rentals.js'
import { filingDeadlines } from './bookkeeping.js'
import { scopeMap } from './entrustment.js'
import { mainlandName, toSimplified, traditionalChars } from './hans.js'
import { priceFor } from './pricing.js'
import { insertFee } from './fees.js'
import { lookupHkCompany } from './hk-lookup.js'
import { computeDeadlines, ruleMatches, ruleScopes, ruleMethods, matchKeys, dateFields, itemGroups, defaultGroup, defaultService } from './rules.js'
import { buildProgressLookup, clearProgress } from './deadline-progress.js'
import { notify } from './client-portal.js'

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max
const validMatch = value => object(value) && Object.entries(value).every(([key, entry]) => matchKeys.includes(key) && (key === 'crossingReminder' ? entry === 1 : typeof entry === 'string' || Array.isArray(entry) && entry.every(part => typeof part === 'string')))
const validParams = (method, value) => {
  if (!object(value)) return false
  const keys = Object.keys(value)
  if (method === 'expiry') return keys.length === 0 || keys.length === 1 && value.field === 'cardExpiresOn'
  if (method === 'anniversary') return keys.length === 1 && integer(value.offsetDays, -3650, 3650)
  if (method === 'yearly') return keys.length === 2 && integer(value.month, 1, 12) && integer(value.day, 1, new Date(Date.UTC(2024, value.month, 0)).getUTCDate())
  if (method === 'inspection') return keys.length === 3 && ['markYears', 'inspectYears'].every(key => Array.isArray(value[key]) && value[key].every(year => integer(year, 1, 200))) && integer(value.yearlyFrom, 1, 200)
  if (method === 'since_last' || method === 'after_field') return keys.length === 2 && dateFields[method].includes(value.field) && integer(value.days, 1, 3650)
  if (method === 'periodic') return keys.every(key => ['months', 'officialUrl'].includes(key)) && Array.isArray(value.months) && value.months.length > 0 && value.months.every(month => integer(month, 1, 12)) && (!('officialUrl' in value) || typeof value.officialUrl === 'string' && /^https?:\/\//.test(value.officialUrl))
  return false
}
const decoded = row => ({ ...row, match: JSON.parse(row.match_json), params: JSON.parse(row.params_json), remindDays: row.remind_days, customerVisible: Boolean(row.customer_visible), itemGroup: row.item_group || null })

export async function phase1Routes(req, res, url, user, h) {
  const { json, fail, parseBody, canAccessCustomer, vehicleFor, plateFor, query, one, clean } = h
  const path = url.pathname, method = req.method, tenant = user.tenant_id
  if (path === '/api/companies/filing-setup') return false
  if (!(/^\/api\/(company-groups|companies|tracked-items|rules|rule-completions|overview|deadline-progress)(\/[^/]+)?$/.test(path) || path === '/api/tracked-items/bulk' || /^\/api\/companies\/[^/]+\/hk-lookup$/.test(path))) return false
  const staffReadOnly = user.role === 'staff' && ((method === 'GET' && /^\/api\/(company-groups|companies|tracked-items|rules|overview)(\/[^/]+)?$/.test(path)) || ['/api/tracked-items', '/api/tracked-items/bulk'].includes(path) && method === 'PUT' || path === '/api/rule-completions' && ['POST', 'DELETE'].includes(method) || path === '/api/rule-completions/batch' && method === 'POST' || path === '/api/deadline-progress' && ['PUT', 'DELETE'].includes(method))
  if (user.role !== 'admin' && !staffReadOnly) { fail(res, 403, '無權限'); return true }
  const send = (status, value) => { json(res, status, value); return true }
  const error = (status, message) => { fail(res, status, message); return true }
  const customer = customerId => canAccessCustomer(user, customerId)
  const group = groupId => one('SELECT * FROM company_groups WHERE id=? AND tenant_id=?', groupId, tenant)
  const company = companyId => one('SELECT * FROM companies WHERE id=? AND tenant_id=?', companyId, tenant)
  const owner = (type, ownerId) => {
    if (type === 'plate') return plateFor(user, ownerId)
    if (type === 'vehicle') return vehicleFor(user, ownerId)
    if (type === 'company') return company(ownerId)
    if (type === 'driver') return driverFor(tenant, ownerId)
    return null
  }
  const facts = (type, item) => type === 'driver' ? { retired: item.retired_on ? 1 : 0 } : type === 'plate' ? plateFacts(item) : type === 'vehicle' ? vehicleFacts(item) : { jurisdiction: item.jurisdiction, companyType: item.company_type || '有限公司', status: item.status || '存續', companyStatus: item.status || '存續', incorporatedOn: item.incorporated_on }
  const statusWarnings = companies => [...new Set(companies.filter(item => item.jurisdiction === '內地' && ['已註銷', '註銷中'].includes(item.status)).map(item => item.status === '已註銷' ? '內承單位已註銷' : '內承單位註銷中'))]
  const companyStatusInfo = (groupId, customerId) => query('SELECT id,jurisdiction,name,name_en,status,status_changed_on FROM companies WHERE tenant_id=? AND group_id=? AND customer_id=? ORDER BY jurisdiction,name', tenant, groupId, customerId)
  const rules = () => query('SELECT * FROM rules WHERE tenant_id=? ORDER BY sort,name', tenant).map(decoded)
  const companySummary = item => {
    if (item.jurisdiction !== '香港') return { ...item, nameEn: '', companyType: '' }
    const br = one('SELECT expires_on FROM tracked_items WHERE tenant_id=? AND owner_type=? AND owner_id=? AND code=?', tenant, 'company', item.id, 'hk_br')
    const nar1Rule = rules().find(rule => rule.code === 'hk_nar1' && rule.active)
    const completions = new Set(query('SELECT code,owner_id,period FROM rule_completions WHERE tenant_id=? AND code=? AND owner_id=?', tenant, 'hk_nar1', item.id).map(entry => `${entry.code}:${entry.owner_id}:${entry.period}`))
    const nar1 = nar1Rule && computeDeadlines({ rules: [nar1Rule], owners: [{ ownerType: 'company', ownerId: item.id, label: item.name || item.name_en, customerId: item.customer_id, facts: facts('company', item) }], tracked: new Map(), completions, windowDays: 365 }).find(entry => entry.ruleCode === 'hk_nar1')
    return { ...item, nameEn: item.name_en || '', companyType: item.company_type || '有限公司', brExpiresOn: br?.expires_on || null, nar1DueOn: nar1?.dueOn || null }
  }
  const customerId = url.searchParams.get('customerId')

  if (path === '/api/company-groups' && method === 'GET') {
    if (customerId && !customer(customerId)) return error(404, '客戶不存在')
    const groups = customerId ? query('SELECT * FROM company_groups WHERE tenant_id=? AND customer_id=? ORDER BY created_at DESC', tenant, customerId) : query('SELECT * FROM company_groups WHERE tenant_id=? ORDER BY created_at DESC', tenant)
    return send(200, groups.map(item => {
      const companies = companyStatusInfo(item.id, item.customer_id), warnings = statusWarnings(companies)
      return { ...item, companies: query('SELECT * FROM companies WHERE tenant_id=? AND group_id=? AND customer_id=? ORDER BY name', tenant, item.id, item.customer_id).map(companySummary), warnings, plates: query('SELECT id,route,mainland_plate,local_plate,indicator_category,port,usage_status FROM plate_assets WHERE group_id=? AND customer_id=?', item.id, item.customer_id).map(plate => ({ ...plate, companyStatuses: companies, warnings })) }
    }))
  }
  if (path === '/api/company-groups' && method === 'POST') {
    const body = await parseBody(req)
    if (!customer(body.customerId)) return error(404, '客戶不存在')
    if (!clean(body.name)) return error(400, '請填寫公司組名稱')
    const groupId = id()
    db.prepare('INSERT INTO company_groups(id,tenant_id,customer_id,name,notes,created_at) VALUES (?,?,?,?,?,?)').run(groupId, tenant, body.customerId, clean(body.name, 160), clean(body.notes, 1000), now())
    return send(201, group(groupId))
  }
  const groupMatch = path.match(/^\/api\/company-groups\/([^/]+)$/)
  if (groupMatch && method === 'PATCH') {
    const old = group(groupMatch[1]); if (!old) return error(404, '公司組不存在')
    const body = await parseBody(req)
    if (body.name !== undefined && !clean(body.name)) return error(400, '請填寫公司組名稱')
    db.prepare('UPDATE company_groups SET name=?,notes=? WHERE id=? AND tenant_id=?').run(body.name === undefined ? old.name : clean(body.name, 160), body.notes === undefined ? old.notes : clean(body.notes, 1000), old.id, tenant)
    return send(200, group(old.id))
  }
  if (groupMatch && method === 'DELETE') {
    const old = group(groupMatch[1]); if (!old) return error(404, '公司組不存在')
    const linked = query('SELECT mainland_plate, local_plate, card_number FROM plate_assets WHERE group_id=? AND customer_id=?', old.id, old.customer_id)
    if (linked.length) {
      const labels = linked.map(p => p.mainland_plate || p.local_plate || `批文卡 ${p.card_number || ''}`.trim()).filter(Boolean).join('、')
      return error(409, `這個公司組仍關聯著牌照（${labels || `${linked.length} 個`}），請先移轉或移除牌照連結`)
    }
    let ungroupedCount = 0
    db.exec('BEGIN IMMEDIATE')
    try {
      ungroupedCount = db.prepare('UPDATE companies SET group_id=NULL WHERE group_id=? AND tenant_id=?').run(old.id, tenant).changes
      db.prepare('DELETE FROM company_groups WHERE id=? AND tenant_id=?').run(old.id, tenant)
      db.exec('COMMIT')
    } catch (e) { db.exec('ROLLBACK'); throw e }
    return send(200, { deleted: true, id: old.id, ungroupedCount })
  }
  if (path === '/api/companies' && method === 'GET') {
    if (customerId && !customer(customerId)) return error(404, '客戶不存在')
    return send(200, (customerId ? query('SELECT * FROM companies WHERE tenant_id=? AND customer_id=? ORDER BY name', tenant, customerId) : query('SELECT * FROM companies WHERE tenant_id=? ORDER BY name', tenant)).map(companySummary))
  }
  if (path === '/api/companies' && method === 'POST' || /^\/api\/companies\/[^/]+$/.test(path) && method === 'PATCH') {
    const old = method === 'PATCH' ? company(path.split('/').pop()) : null
    if (method === 'PATCH' && !old) return error(404, '公司不存在')
    const body = await parseBody(req), targetCustomer = body.customerId ?? old?.customer_id
    if (body.customerId === null || body.name === null || body.jurisdiction === null) return error(400, '公司必填欄位不可為空')
    if (old && body.customerId !== undefined && body.customerId !== old.customer_id) return error(400, '公司不可搬到其他客戶')
    if (typeof targetCustomer !== 'string' || !targetCustomer.trim()) return error(400, '客戶 ID 無效')
    if (!customer(targetCustomer)) return error(404, '客戶不存在')
    if (body.name !== undefined && typeof body.name !== 'string' || body.jurisdiction !== undefined && typeof body.jurisdiction !== 'string' || body.registrationNo !== undefined && body.registrationNo !== null && typeof body.registrationNo !== 'string' || body.groupId !== undefined && body.groupId !== null && typeof body.groupId !== 'string' || body.nameEn !== undefined && typeof body.nameEn !== 'string') return error(400, '公司欄位類型無效')
    const jurisdiction = body.jurisdiction ?? old?.jurisdiction, name = body.name ?? old?.name ?? ''
    if (!['香港', '澳門', '內地'].includes(jurisdiction) || (jurisdiction !== '香港' && !clean(name))) return error(400, '公司名稱或司法區無效')
    if (body.companyType !== undefined && body.companyType !== null && typeof body.companyType !== 'string') return error(400, '公司類型無效')
    const companyType = jurisdiction === '香港' ? (body.companyType === undefined ? (old?.jurisdiction === '香港' ? old.company_type || '有限公司' : '有限公司') : body.companyType || '有限公司') : '有限公司'
    if (jurisdiction === '香港' && !['有限公司', '無限公司'].includes(companyType)) return error(400, '香港公司類型只可為有限公司或無限公司')
    const nameEn = jurisdiction === '香港' ? String(body.nameEn ?? (old?.jurisdiction === '香港' ? old.name_en : '') ?? '').trim().replace(/\s+/g, ' ') : ''
    if (jurisdiction === '香港' && companyType === '有限公司' && !nameEn) return error(400, '香港公司必須填寫英文名稱')
    if (jurisdiction === '香港' && companyType === '無限公司' && !clean(name) && !nameEn) return error(400, '香港無限公司至少須填寫中文或英文名稱')
    if (jurisdiction === '香港' && nameEn && (nameEn.length > 160 || !/^[A-Za-z0-9 ., &()'\-/]+$/.test(nameEn))) return error(400, '英文名稱只可用英文字母、數字和常見符號')
    const normalizedName = jurisdiction === '內地' ? clean(mainlandName(name), 160) : clean(name, 160)
    const traditional = jurisdiction === '內地' ? traditionalChars(normalizedName) : []
    if (traditional.length) return send(400, { error: `內地公司名稱須用簡體字（${traditional.map(item => `${item.from}→${item.to}`).join('、')}），建議：${toSimplified(normalizedName)}`, suggestion: toSimplified(normalizedName) })
    if (jurisdiction === '內地' && body.taxpayerType !== undefined && body.taxpayerType !== null && typeof body.taxpayerType !== 'string') return error(400, '納稅人類型無效')
    if (body.incorporatedOn !== undefined && body.incorporatedOn !== '' && body.incorporatedOn !== null && !date(body.incorporatedOn)) return error(400, '成立日期無效')
    const statuses = ['存續', '經營異常', '註銷中', '已註銷']
    const status = body.status === undefined ? old?.status ?? '存續' : body.status
    if (!statuses.includes(status)) return error(400, '公司狀態無效')
    if (body.statusChangedOn !== undefined && body.statusChangedOn !== '' && body.statusChangedOn !== null && !date(body.statusChangedOn)) return error(400, '狀態變更日期無效')
    const groupId = body.groupId === undefined ? old?.group_id : body.groupId || null
    if (groupId) { const parent = group(groupId); if (!parent) return error(404, '公司組不存在'); if (parent.customer_id !== targetCustomer) return error(400, '公司組與客戶不符') }
    const taxpayerType = jurisdiction === '內地' ? body.taxpayerType ?? (old?.jurisdiction === '內地' ? old.taxpayer_type : '') : ''
    if (jurisdiction === '內地' && taxpayerType && !['小規模納稅人', '一般納稅人'].includes(taxpayerType)) return error(400, '納稅人類型無效')
    if (body.companyNumber !== undefined && body.companyNumber !== null && typeof body.companyNumber !== 'string') return error(400, '公司編號無效')
    const companyNumber = jurisdiction === '香港' ? clean(body.companyNumber ?? (old?.jurisdiction === '香港' ? old.company_number : ''), 100) : ''
    const values = [tenant, targetCustomer, groupId || null, jurisdiction, normalizedName, nameEn, clean(body.registrationNo ?? old?.registration_no, 100), body.incorporatedOn === undefined ? old?.incorporated_on || null : body.incorporatedOn || null, clean(taxpayerType, 100), clean(body.notes ?? old?.notes, 1000), status, body.statusChangedOn === undefined ? old?.status_changed_on || null : body.statusChangedOn || null, companyNumber, companyType]
    if (old) {
      db.prepare('UPDATE companies SET tenant_id=?,customer_id=?,group_id=?,jurisdiction=?,name=?,name_en=?,registration_no=?,incorporated_on=?,taxpayer_type=?,notes=?,status=?,status_changed_on=?,company_number=?,company_type=?,updated_at=? WHERE id=? AND tenant_id=?').run(...values, now(), old.id, tenant)
      return send(200, companySummary(company(old.id)))
    }
    const companyId = id()
    db.prepare('INSERT INTO companies(id,tenant_id,customer_id,group_id,jurisdiction,name,name_en,registration_no,incorporated_on,taxpayer_type,notes,status,status_changed_on,company_number,company_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(companyId, ...values, now(), now())
    return send(201, companySummary(company(companyId)))
  }
  const hkLookupMatch = path === '/api/companies/hk-lookup' ? ['', ''] : path.match(/^\/api\/companies\/([^/]+)\/hk-lookup$/)
  if (hkLookupMatch && method === 'POST') {
    const item = hkLookupMatch[1] ? company(hkLookupMatch[1]) : null
    if (hkLookupMatch[1] && !item) return error(404, '公司不存在')
    if (item && item.jurisdiction !== '香港') return error(400, '只有香港公司可向公司註冊處查詢')
    const body = await parseBody(req)
    const result = await lookupHkCompany({ body, fallbackBrn: item?.registration_no, fallbackName: item?.name, fallbackNameEn: item?.name_en })
    return result.error ? error(result.status, result.error) : send(200, result.data)
  }
  if (path === '/api/rules' && method === 'GET') return send(200, rules())
  if (path === '/api/rules' && method === 'POST' || /^\/api\/rules\/[^/]+$/.test(path) && method === 'PATCH') {
    const old = method === 'PATCH' ? one('SELECT * FROM rules WHERE id=? AND tenant_id=?', path.split('/').pop(), tenant) : null
    if (method === 'PATCH' && !old) return error(404, '規則不存在')
    const body = await parseBody(req)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return error(400, '規則內容無效')
    if (old && ['code','scope','method'].some(key => body[key] !== undefined)) return error(400, '不可修改規則代碼、對象或計算方式')
    const code = body.code, scope = old?.scope ?? body.scope, ruleMethod = old?.method ?? body.method
    const match = body.match === undefined ? old ? JSON.parse(old.match_json) : {} : body.match, params = body.params === undefined ? old ? JSON.parse(old.params_json) : {} : body.params
    const remindDays = body.remindDays === undefined ? old?.remind_days ?? 30 : body.remindDays
    const customerVisible = body.customerVisible === undefined ? old ? Boolean(old.customer_visible) : true : body.customerVisible
    if (!old && (!/^[a-z][a-z0-9_]{1,39}$/.test(code || '') || !ruleScopes.includes(scope) || !ruleMethods.includes(ruleMethod))) return error(400, '規則代碼、對象或方式無效')
    if (params.field === 'cardExpiresOn' && scope !== 'plate') return error(400, '批文卡有效期來源只適用於兩地牌')
    if (['since_last', 'after_field'].includes(ruleMethod) && scope !== 'plate') return error(400, '過關及批文日期計算只適用於兩地牌')
    if (!clean(body.name ?? old?.name) || !integer(remindDays, 0, 730) || !validMatch(match) || !validParams(ruleMethod, params) || body.active !== undefined && typeof body.active !== 'boolean' || typeof customerVisible !== 'boolean') return error(400, '規則內容無效')
    // Plate-side items sit in a matrix group (docs/tasks/scope-items-design.md §3); company rules have none.
    if (body.itemGroup !== undefined && (scope === 'company' ? body.itemGroup !== null : !Object.hasOwn(itemGroups, body.itemGroup))) return error(400, '事項小組無效')
    if (body.addToAll !== undefined && (old || typeof body.addToAll !== 'boolean')) return error(400, '規則內容無效')
    const itemGroup = scope === 'company' ? null : body.itemGroup ?? old?.item_group ?? defaultGroup(scope)
    if (old) {
      db.prepare('UPDATE rules SET name=?,remind_days=?,active=?,customer_visible=?,match_json=?,params_json=?,item_group=? WHERE id=? AND tenant_id=?').run(clean(body.name ?? old.name, 160), remindDays, body.active === undefined ? old.active : Number(body.active), Number(customerVisible), JSON.stringify(match), JSON.stringify(params), itemGroup, old.id, tenant)
      return send(200, decoded(one('SELECT * FROM rules WHERE id=?', old.id)))
    }
    if (one('SELECT id FROM rules WHERE tenant_id=? AND code=?', tenant, code) || ['monthly_filing', 'rent_overdue'].includes(code)) return error(409, '規則代碼已存在')
    const ruleId = id()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO rules(id,tenant_id,code,name,scope,method,match_json,params_json,remind_days,active,customer_visible,sort,service,item_group) VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?,?)').run(ruleId, tenant, code, clean(body.name, 160), scope, ruleMethod, JSON.stringify(match), JSON.stringify(params), remindDays, Number(customerVisible), 1000, defaultService(scope), itemGroup)
      // Customers on the default list get every active item anyway; customers with their own list get it unless told not to.
      if (body.addToAll !== false) db.prepare('INSERT OR IGNORE INTO customer_items(customer_id,tenant_id,item_code,added_by,added_at) SELECT id, tenant_id, ?, ?, ? FROM customers WHERE tenant_id=? AND items_customized=1').run(code, user.id, now(), tenant)
      db.exec('COMMIT')
    } catch (failure) { db.exec('ROLLBACK'); throw failure }
    return send(201, decoded(one('SELECT * FROM rules WHERE id=?', ruleId)))
  }
  if (path === '/api/tracked-items' && method === 'GET') {
    const type = url.searchParams.get('ownerType'), ownerId = url.searchParams.get('ownerId'), item = owner(type, ownerId)
    if (!item) return error(404, '對象不存在')
    return send(200, rules().filter(rule => rule.active && rule.scope === type && rule.method === 'expiry' && ruleMatches(rule, facts(type, item))).map(rule => {
      const tracked = one('SELECT * FROM tracked_items WHERE tenant_id=? AND owner_type=? AND owner_id=? AND code=?', tenant, type, ownerId, rule.code)
      const readOnly = rule.params?.field === 'cardExpiresOn'
      return { code: rule.code, name: rule.name, remindDays: rule.remind_days, expiresOn: readOnly ? item.card_expires_on || null : tracked?.expires_on || null, notes: tracked?.notes || '', updatedBy: tracked?.updated_by || null, updatedAt: tracked?.updated_at || null, ...(readOnly ? { readOnly: true, source: '批文卡有效期' } : {}) }
    }))
  }
  if (path === '/api/tracked-items' && method === 'PUT') {
    const body = await parseBody(req), item = owner(body.ownerType, body.ownerId)
    if (!item) return error(404, '對象不存在')
    const rule = one('SELECT * FROM rules WHERE tenant_id=? AND code=? AND scope=? AND method=? AND active=1', tenant, body.code, body.ownerType, 'expiry')
    if (!rule || !ruleMatches(decoded(rule), facts(body.ownerType, item))) return error(400, '到期規則不適用')
    if (JSON.parse(rule.params_json).field === 'cardExpiresOn') return error(400, '此日期來自批文卡，請在批文卡修改')
    if (body.expiresOn !== '' && !date(body.expiresOn)) return error(400, '到期日期無效')
    db.prepare('INSERT INTO tracked_items(tenant_id,owner_type,owner_id,code,expires_on,notes,updated_by,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(owner_type,owner_id,code) DO UPDATE SET expires_on=excluded.expires_on,notes=excluded.notes,updated_by=excluded.updated_by,updated_at=excluded.updated_at').run(tenant, body.ownerType, body.ownerId, body.code, body.expiresOn || null, clean(body.notes, 1000), user.id, now())
    if (body.expiresOn && clearProgress({ tenantId: tenant, ownerType: body.ownerType, ownerId: body.ownerId, code: body.code })) {
      const cust = item.customer_id && one('SELECT id,is_self FROM customers WHERE id=? AND tenant_id=?', item.customer_id, tenant)
      if (cust && !cust.is_self) notify({ tenantId: tenant, customerId: cust.id, kind: 'deadline_progress', title: `${rule.name}：已完成`, body: `新到期日已更新為 ${body.expiresOn}。`, link: body.ownerType === 'plate' ? `/pages/plate-detail/plate-detail?id=${body.ownerId}` : body.ownerType === 'company' ? `/pages/company-detail/company-detail?id=${encodeURIComponent(body.ownerId)}` : '/pages/deadlines/deadlines', dedupeKey: `progress-done:${body.ownerType}:${body.ownerId}:${body.code}:${body.expiresOn}` })
    }
    return send(200, one('SELECT * FROM tracked_items WHERE tenant_id=? AND owner_type=? AND owner_id=? AND code=?', tenant, body.ownerType, body.ownerId, body.code))
  }
  if (path === '/api/tracked-items/bulk' && method === 'PUT') {
    const body = await parseBody(req)
    // 牌照沿用 plateIds；公司用 ownerType: 'company' + ownerIds（同一事項、同一日期一次填多間公司）
    const isCompany = isPlainObject(body) && body.ownerType === 'company'
    const ids = isPlainObject(body) ? (isCompany ? body.ownerIds : body.plateIds) : null
    if (!isPlainObject(body) || (body.ownerType !== undefined && body.ownerType !== 'company') || !Array.isArray(ids) || !ids.length || ids.length > 500 || new Set(ids).size !== ids.length || ids.some(ownerId => typeof ownerId !== 'string' || !ownerId.trim()) || typeof body.code !== 'string' || !body.code.trim() || typeof body.expiresOn !== 'string' || !date(body.expiresOn)) return error(400, isCompany ? '公司或到期日期無效' : '牌照或到期日期無效')
    const rule = one('SELECT * FROM rules WHERE tenant_id=? AND code=? AND scope=? AND method=? AND active=1', tenant, body.code, isCompany ? 'company' : 'plate', 'expiry')
    if (!rule || JSON.parse(rule.params_json).field === 'cardExpiresOn') return error(400, '到期規則不適用')
    const owners = ids.map(ownerId => isCompany ? company(ownerId) : plateFor(user, ownerId))
    if (owners.some(item => !item || !ruleMatches(decoded(rule), facts(isCompany ? 'company' : 'plate', item)))) return error(400, isCompany ? '公司不存在或規則不適用' : '牌照不存在或規則不適用')
    db.exec('BEGIN IMMEDIATE')
    try {
      const statement = db.prepare('INSERT INTO tracked_items(tenant_id,owner_type,owner_id,code,expires_on,notes,updated_by,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(owner_type,owner_id,code) DO UPDATE SET expires_on=excluded.expires_on,updated_by=excluded.updated_by,updated_at=excluded.updated_at')
      for (const ownerId of ids) {
        statement.run(tenant, isCompany ? 'company' : 'plate', ownerId, body.code, body.expiresOn, '', user.id, now())
        clearProgress({ tenantId: tenant, ownerType: isCompany ? 'company' : 'plate', ownerId, code: body.code })
      }
      db.exec('COMMIT')
    } catch (failure) { db.exec('ROLLBACK'); throw failure }
    return send(200, { updated: ids.length })
  }
  if (path === '/api/deadline-progress' && ['PUT', 'DELETE'].includes(method)) {
    const body = await parseBody(req)
    if (!isPlainObject(body) || !['plate', 'vehicle', 'company', 'driver'].includes(body.ownerType) || typeof body.ownerId !== 'string' || !body.ownerId.trim() || typeof body.code !== 'string' || !body.code.trim()) return error(400, '辦理對象或事項無效')
    if (body.period !== undefined && body.period !== null && typeof body.period !== 'string') return error(400, '期數格式無效')
    if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') return error(400, '備註格式無效')
    const ownerType = body.ownerType, ownerId = body.ownerId.trim(), code = body.code.trim(), period = String(body.period ?? '').trim().slice(0, 32)
    const item = owner(ownerType, ownerId)
    if (!item) return error(404, '對象不存在')
    if (method === 'DELETE') {
      clearProgress({ tenantId: tenant, ownerType, ownerId, code, period })
      return send(200, { ok: true })
    }
    const rule = one('SELECT * FROM rules WHERE tenant_id=? AND code=? AND scope=? AND active=1', tenant, code, ownerType)
    if (!rule || !ruleMatches(decoded(rule), facts(ownerType, item))) return error(400, '到期規則不適用')
    const scopeTarget = ownerType === 'vehicle' ? (() => { const plate = one('SELECT id FROM plate_assets WHERE vehicle_id=? AND customer_id=?', ownerId, item.customer_id); return plate ? ['plate', plate.id] : [ownerType, ownerId] })() : [ownerType, ownerId]
    const handling = scopeMap(tenant).handling(scopeTarget[0], scopeTarget[1], code, item.customer_id)
    if (!handling || handling.handler === 'client') return error(400, '客戶自理事項不可標記為代辦中')
    const note = clean(body.note, 200), stamp = now()
    db.prepare('INSERT INTO deadline_progress(tenant_id,owner_type,owner_id,code,period,note,started_by,started_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_type,owner_id,code,period) DO UPDATE SET note=excluded.note,started_by=excluded.started_by,updated_at=excluded.updated_at').run(tenant, ownerType, ownerId, code, period, note, user.id, stamp, stamp)
    const cust = item.customer_id && one('SELECT id,is_self FROM customers WHERE id=? AND tenant_id=?', item.customer_id, tenant)
    if (cust && !cust.is_self) {
      const ownerLabel = ownerType === 'plate' ? [item.mainland_plate, item.local_plate].filter(Boolean).join(' · ') : ownerType === 'company' ? (item.name || item.name_en || '') : ownerType === 'vehicle' ? (item.plate || '') : (item.name || '')
      const link = ownerType === 'plate' ? `/pages/plate-detail/plate-detail?id=${ownerId}` : ownerType === 'company' ? `/pages/company-detail/company-detail?id=${encodeURIComponent(ownerId)}` : '/pages/deadlines/deadlines'
      notify({ tenantId: tenant, customerId: cust.id, kind: 'deadline_progress', title: `${rule.name}：顧問已開始辦理`, body: [ownerLabel, note || '我們正在為你處理，辦妥後會再通知你。'].filter(Boolean).join(' · '), link, dedupeKey: `progress:${ownerType}:${ownerId}:${code}:${period}` })
    }
    const row = one('SELECT * FROM deadline_progress WHERE tenant_id=? AND owner_type=? AND owner_id=? AND code=? AND period=?', tenant, ownerType, ownerId, code, period)
    return send(200, { kind: 'light', ownerType, ownerId, code, period, note: row.note, startedAt: row.started_at, updatedAt: row.updated_at })
  }
  if (path === '/api/rule-completions' && ['POST','DELETE'].includes(method)) {
    const body = await parseBody(req), rule = one('SELECT * FROM rules WHERE tenant_id=? AND code=? AND method<>?', tenant, body.ruleCode, 'expiry')
    const item = rule && owner(rule.scope, body.ownerId)
    if (!rule || !item) return error(404, '規則或對象不存在')
    if (method === 'POST' && (!rule.active || !ruleMatches(decoded(rule), facts(rule.scope, item)))) return error(400, '規則不適用於此對象')
    if (rule.method === 'since_last') return error(400, '此事項請錄入最近一次日期，不用標記完成')
    if (typeof body.period !== 'string' || !(rule.method === 'after_field' ? date(body.period) : /^(\d{4}|\d{4}-(0[1-9]|1[0-2]))$/.test(body.period))) return error(400, '期數無效')
    if (method === 'POST') {
      db.prepare('INSERT INTO rule_completions(tenant_id,code,owner_id,period,completed_by,completed_at) VALUES (?,?,?,?,?,?) ON CONFLICT(code,owner_id,period) DO UPDATE SET completed_by=excluded.completed_by,completed_at=excluded.completed_at').run(tenant, rule.code, body.ownerId, body.period, user.id, now())
      const cleared = clearProgress({ tenantId: tenant, ownerType: rule.scope, ownerId: body.ownerId, code: rule.code, period: body.period }) || clearProgress({ tenantId: tenant, ownerType: rule.scope, ownerId: body.ownerId, code: rule.code, period: '' })
      if (cleared && item.customer_id) {
        const cust = one('SELECT id,is_self FROM customers WHERE id=? AND tenant_id=?', item.customer_id, tenant)
        if (cust && !cust.is_self) notify({ tenantId: tenant, customerId: cust.id, kind: 'deadline_progress', title: `${rule.name}：已完成`, body: `${body.period} 期已辦妥。`, link: rule.scope === 'plate' ? `/pages/plate-detail/plate-detail?id=${body.ownerId}` : rule.scope === 'company' ? `/pages/company-detail/company-detail?id=${encodeURIComponent(body.ownerId)}` : '/pages/deadlines/deadlines', dedupeKey: `progress-done:${rule.scope}:${body.ownerId}:${rule.code}:${body.period}` })
      }
    }
    else db.prepare('DELETE FROM rule_completions WHERE tenant_id=? AND code=? AND owner_id=? AND period=?').run(tenant, rule.code, body.ownerId, body.period)
    // 按次收費的事項：管理者標記辦好後提示記一筆收費（由前端確認才建立）
    // 員工看不到收費，改為自動記一筆未收，由管理者核對（與員工結案工單一致）
    const price = method === 'POST' && item.customer_id ? priceFor(tenant, item.customer_id, rule.code, rule.scope === 'plate' ? item.route : '') : null
    const self = item.customer_id && one('SELECT is_self FROM customers WHERE id=?', item.customer_id)?.is_self
    const suggestion = price?.billing === 'per_time' && price.amount && !self ? { customerId: item.customer_id, kind: 'service', description: `${rule.name}（${body.period}）`, currency: price.currency, amount: price.amount, plateId: rule.scope === 'plate' ? item.id : null } : null
    if (suggestion && user.role !== 'admin') insertFee(tenant, { ...suggestion, periodKey: `done:${rule.code}:${item.id}:${body.period}`, notes: '員工標記辦好自動產生，請核對' }, user.id)
    return send(200, { ok: true, ...(suggestion && user.role === 'admin' ? { feeSuggestion: suggestion } : {}) })
  }
  // 一次標記多項「已辦好」：先逐項驗證（與單項相同的規則），全部合格才在同一交易內寫入
  if (path === '/api/rule-completions/batch' && method === 'POST') {
    const body = await parseBody(req)
    if (!isPlainObject(body) || !Array.isArray(body.items) || !body.items.length || body.items.length > 200) return error(400, '請選擇 1–200 項')
    const checked = []
    for (const [index, entry] of body.items.entries()) {
      const fail = message => error(400, `第 ${index + 1} 項：${message}`)
      if (!isPlainObject(entry) || typeof entry.ruleCode !== 'string' || typeof entry.ownerId !== 'string' || typeof entry.period !== 'string') return fail('內容無效')
      const rule = one('SELECT * FROM rules WHERE tenant_id=? AND code=? AND method<>?', tenant, entry.ruleCode, 'expiry')
      const item = rule && owner(rule.scope, entry.ownerId)
      if (!rule || !item) return fail('規則或對象不存在')
      if (!rule.active || !ruleMatches(decoded(rule), facts(rule.scope, item))) return fail('規則不適用於此對象')
      if (rule.method === 'since_last') return fail('此事項請錄入最近一次日期，不用標記完成')
      if (!(rule.method === 'after_field' ? date(entry.period) : /^(\d{4}|\d{4}-(0[1-9]|1[0-2]))$/.test(entry.period))) return fail('期數無效')
      checked.push({ rule, item, period: entry.period })
    }
    if (new Set(checked.map(entry => `${entry.rule.code}:${entry.item.id}:${entry.period}`)).size !== checked.length) return error(400, '同一項重複選擇')
    const feeSuggestions = []
    db.exec('BEGIN IMMEDIATE')
    try {
      const statement = db.prepare('INSERT INTO rule_completions(tenant_id,code,owner_id,period,completed_by,completed_at) VALUES (?,?,?,?,?,?) ON CONFLICT(code,owner_id,period) DO UPDATE SET completed_by=excluded.completed_by,completed_at=excluded.completed_at')
      for (const { rule, item, period } of checked) {
        statement.run(tenant, rule.code, item.id, period, user.id, now())
        clearProgress({ tenantId: tenant, ownerType: rule.scope, ownerId: item.id, code: rule.code, period })
        clearProgress({ tenantId: tenant, ownerType: rule.scope, ownerId: item.id, code: rule.code, period: '' })
        // 按次收費：與單項相同——員工自動記未收，管理者回傳建議由前端一次確認
        const price = item.customer_id ? priceFor(tenant, item.customer_id, rule.code, rule.scope === 'plate' ? item.route : '') : null
        const self = item.customer_id && one('SELECT is_self FROM customers WHERE id=?', item.customer_id)?.is_self
        const suggestion = price?.billing === 'per_time' && price.amount && !self ? { customerId: item.customer_id, kind: 'service', description: `${rule.name}（${period}）`, currency: price.currency, amount: price.amount, plateId: rule.scope === 'plate' ? item.id : null, periodKey: `done:${rule.code}:${item.id}:${period}` } : null
        if (suggestion && user.role !== 'admin') insertFee(tenant, { ...suggestion, notes: '員工標記辦好自動產生，請核對' }, user.id)
        else if (suggestion) feeSuggestions.push(suggestion)
      }
      db.exec('COMMIT')
    } catch (failure) { db.exec('ROLLBACK'); throw failure }
    return send(200, { completed: checked.length, feeSuggestions })
  }
  if (path === '/api/overview' && method === 'GET') {
    const days = url.searchParams.has('days') ? Number(url.searchParams.get('days')) : 90
    if (!integer(days, 7, 365)) return error(400, '天數須為 7–365')
    const { customers, plates, companies, owners } = deadlineOwners(tenant)
    const tracked = new Map(query('SELECT * FROM tracked_items WHERE tenant_id=?', tenant).map(item => [`${item.owner_type}:${item.owner_id}:${item.code}`, item]))
    const completions = new Set(query('SELECT * FROM rule_completions WHERE tenant_id=?', tenant).map(item => `${item.code}:${item.owner_id}:${item.period}`))
    const { rent, deadlines: rentDeadlines } = rentOverview(tenant)
    // 司機證件未填日期時只在司機列表顯示「待錄入」，不計入今日工作（大部分司機不會三種證件都有）
    // 已結束服務的客戶不出現在今日工作（到期事項已在 deadlineOwners 排除，這裏再排除租金和報帳）
    const ended = endedCustomerIds(tenant)
    const progressOf = buildProgressLookup(tenant)
    const deadlines = [...computeDeadlines({ rules: rules(), owners, tracked, completions, scopes: scopeMap(tenant), windowDays: days }).filter(item => item.level !== 'ok' && !(item.ownerType === 'driver' && item.level === 'missing')).map(item => ({ ...item, inProgress: progressOf(item) })), ...rentDeadlines, ...filingDeadlines(tenant)].filter(item => !ended.has(item.customerId))
    // 統一排序：逾期 → 需處理 → 即將到期 → 待錄入，同級按日期；租金與報帳項目和其他到期一起排
    const rank = { overdue: 0, due: 1, upcoming: 2, missing: 3 }
    deadlines.sort((a, b) => (rank[a.level] ?? 9) - (rank[b.level] ?? 9) || String(a.dueOn || '9999').localeCompare(String(b.dueOn || '9999')))
    // Items the client handles themselves are listed (for the client view) but never counted as our work.
    const ours = deadlines.filter(item => item.handler !== 'client')
    const counts = Object.fromEntries(['overdue','due','missing','upcoming'].map(level => [level, ours.filter(item => item.level === level).length]))
    const byUsage = Object.fromEntries([...new Set(plates.map(item => item.usage_status))].map(status => [status, plates.filter(item => item.usage_status === status).length]))
    return send(200, { deadlines, counts, rent, plates: { total: plates.length, byUsage }, customers: customers.map(item => {
      const entries = ours.filter(entry => entry.customerId === item.id), overdue = entries.filter(entry => entry.level === 'overdue').length, due = entries.filter(entry => entry.level === 'due').length, missing = entries.filter(entry => entry.level === 'missing').length
      const customerCompanies = companies.filter(company => company.customer_id === item.id)
      return { ...item, plates: plates.filter(plate => plate.customer_id === item.id).length, companies: customerCompanies.filter(company => company.status !== '已註銷').length, dissolvedCompanies: customerCompanies.filter(company => company.status === '已註銷').length, overdue, due, missing, health: overdue ? 'red' : due || missing ? 'amber' : 'green' }
    }) })
  }
  return error(404, '找不到此頁')
}
