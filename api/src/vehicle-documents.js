import { db, id, now } from './db.js'
import { logChanges, logPlateChanges } from './client-edits.js'
import { vehicleFacts } from './plate-facts.js'
import { ruleMatches } from './rules.js'
import { documentFields, fieldLabels, recognizeVehicleDocument } from './vehicle-ocr.js'

// 車輛證件（負責人 2026-10-17，管理者確認）：車輛綁定內地行駛證與香港車輛牌照／澳門車輛登記文件。
// 上傳原件相片 → 辨識 → 只填入車輛資料中仍是空白的欄位（不覆蓋已有資料），香港車輛牌照的有效期寫入到期日；
// 各證件與車輛資料的車架號碼、車牌互相比對，不一致時提示。每類證件只保留最新一張（同批文卡）。
// 保險單只存相片作原件，不辨識（各保險公司版式不同），到期日照常在到期日區填寫。
db.exec(`CREATE TABLE IF NOT EXISTS vehicle_documents(vehicle_id TEXT NOT NULL, kind TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, fields_json TEXT NOT NULL DEFAULT '{}', uploaded_by TEXT, uploaded_by_name TEXT, uploaded_at TEXT NOT NULL, PRIMARY KEY(vehicle_id, kind), FOREIGN KEY(vehicle_id) REFERENCES vehicles(id))`)

const insuranceLabel = vehicle => vehicle.route === '粵澳' ? '澳門汽車保險單' : '香港汽車保險單'
export const documentKinds = {
  cn_licence: { label: () => '內地行駛證', hint: '有車輛識別代號的主頁', recognize: true, primary: true, applies: () => true },
  cn_licence_back: { label: () => '內地行駛證副頁', hint: '檢驗記錄那一頁，只存原件', recognize: false, applies: () => true },
  hk_licence: { label: () => '香港車輛牌照', hint: '牌費行車證，印有有效期', recognize: true, primary: true, applies: vehicle => vehicle.origin === '香港' },
  hk_registration: { label: () => '香港車輛登記文件（牌簿）', hint: '印有首次登記日期、製造年份', recognize: true, applies: vehicle => vehicle.origin === '香港' },
  mo_registration: { label: () => '澳門車輛登記文件', hint: '印有車牌、車架號碼', recognize: true, primary: true, applies: vehicle => vehicle.origin === '澳門' },
  local_insurance: { label: insuranceLabel, hint: '只存原件，到期日在到期項目填寫', recognize: false, applies: () => true },
  cn_ctpl: { label: () => '內地交強險保單', hint: '只存原件，到期日在到期項目填寫', recognize: false, applies: () => true }
}
// 辨識出的值可以填進車輛資料的哪一欄（只在該欄空白時）
const vehicleColumns = { vin: ['vin', '車架號碼'], brand: ['brand', '品牌'], model: ['model', '型號'], manufacturedYear: ['manufactured_year', '製造年份'], firstRegisteredOn: ['first_registered_on', '首次登記日期'] }
// 內地行駛證的註冊日期是內地註冊，不是港澳首次註冊，不填進車輛資料
const fillable = { cn_licence: ['vin'], hk_licence: ['vin'], hk_registration: ['vin', 'brand', 'model', 'manufacturedYear', 'firstRegisteredOn'], mo_registration: ['vin', 'brand', 'model', 'manufacturedYear', 'firstRegisteredOn'] }
const MAX_BYTES = 3500000
const MAX_PDF_BYTES = 5 * 1024 * 1024

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const one = (sql, ...params) => db.prepare(sql).get(...params)
const all = (sql, ...params) => db.prepare(sql).all(...params)
const sameText = value => String(value ?? '').normalize('NFKC').toUpperCase().replace(/[\s\-–—·.]/g, '').replace(/粤/g, '粵')

// 員工、管理者可看同一租戶的車輛；客戶只可看自己的。其他一律當作不存在（404）。
function vehicleFor(user, vehicleId) {
  const vehicle = one('SELECT v.*, c.tenant_id FROM vehicles v JOIN customers c ON c.id=v.customer_id WHERE v.id=?', vehicleId)
  if (!vehicle || vehicle.tenant_id !== user.tenant_id) return null
  if (['admin', 'staff'].includes(user.role)) return vehicle
  return user.role === 'customer' && user.customer_id === vehicle.customer_id ? vehicle : null
}
const kindsFor = vehicle => Object.entries(documentKinds).filter(([, kind]) => kind.applies(vehicle))
const parseFields = row => { try { const value = JSON.parse(row?.fields_json || '{}'); return isObject(value) ? value : {} } catch { return {} } }

// 車架號碼、車牌互相比對：同一部車的各份證件和車輛資料應該一致
export function documentChecks(vehicle, rows) {
  const checks = []
  const read = (kind, key) => { const status = parseFields(rows.find(row => row.kind === kind))?.fieldStatus?.[key]; return status && status.status !== 'failed' && status.value ? status.value : '' }
  const vins = [['車輛資料', vehicle.vin], ...rows.filter(row => documentKinds[row.kind]?.recognize).map(row => [documentKinds[row.kind].label(vehicle), read(row.kind, 'vin')])].filter(([, value]) => value)
  if (new Set(vins.map(([, value]) => sameText(value))).size > 1) checks.push({ code: 'vin_mismatch', text: `車架號碼不一致：${vins.map(([name, value]) => `${name} ${value}`).join('、')}，請核對是否同一部車` })
  const mainland = read('cn_licence', 'plate')
  const plate = one('SELECT mainland_plate FROM plate_assets WHERE vehicle_id=? ORDER BY updated_at DESC LIMIT 1', vehicle.id)
  if (mainland && plate?.mainland_plate && sameText(mainland) !== sameText(plate.mainland_plate)) checks.push({ code: 'mainland_plate_mismatch', text: `內地行駛證車牌 ${mainland} 與牌照的內地車牌 ${plate.mainland_plate} 不一致` })
  for (const kind of ['hk_licence', 'hk_registration', 'mo_registration']) {
    const local = read(kind, 'plate')
    if (local && vehicle.plate && sameText(local) !== sameText(vehicle.plate)) checks.push({ code: `${kind}_plate_mismatch`, text: `${documentKinds[kind].label(vehicle)}車牌 ${local} 與車輛車牌 ${vehicle.plate} 不一致` })
  }
  return checks
}

const DATE_FIELD_KEYS = new Set(['registeredOn', 'issuedOn', 'expiresOn', 'firstRegisteredOn'])
function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
const fieldTypeOf = key => DATE_FIELD_KEYS.has(key) ? 'date' : key === 'manufacturedYear' ? 'year' : 'text'

function documentsView(vehicle) {
  const rows = all('SELECT vehicle_id, kind, mime, fields_json, uploaded_by_name, uploaded_at FROM vehicle_documents WHERE vehicle_id=?', vehicle.id)
  return {
    vehicleId: vehicle.id,
    retired: !!vehicle.retired_on,
    documents: kindsFor(vehicle).map(([code, kind]) => {
      const row = rows.find(item => item.kind === code), stored = parseFields(row)
      const fieldDefs = kind.recognize ? (documentFields[code] || []).map(spec => ({ key: spec.key, label: fieldLabels[spec.key] || spec.key, type: fieldTypeOf(spec.key) })) : []
      const fields = kind.recognize && row ? Object.entries(stored.fieldStatus || {}).map(([key, status]) => ({ key, label: fieldLabels[key] || key, value: status.value || '', status: status.status })) : []
      return { kind: code, label: kind.label(vehicle), hint: kind.hint, recognizable: kind.recognize, primary: !!kind.primary, uploaded: !!row, mime: row?.mime || '', uploadedAt: row?.uploaded_at || null, uploadedByName: row?.uploaded_by_name || '', fields, fieldDefs }
    }),
    checks: documentChecks(vehicle, rows)
  }
}

// 只填空白欄（或手動修正時若車輛欄位正好仍是此證件先前的舊值，一併更正）；香港車輛牌照有效期：沒有記錄時填入，已有記錄而新讀出的日期較遲且清楚（ok）或等於舊值時更新。
function applyRecognized({ vehicle, kind, recognized, user, previousFields = null }) {
  const applied = [], changes = []
  for (const key of fillable[kind] || []) {
    const status = recognized.fieldStatus[key]
    if (!status || status.status === 'failed' || !status.value) continue
    const [column, label] = vehicleColumns[key]
    const current = vehicle[column]
    const hasCurrent = current !== null && current !== undefined && String(current).trim() !== ''
    const prevValue = previousFields?.[key] ? String(previousFields[key]).trim() : ''
    const matchesPrev = hasCurrent && prevValue && sameText(current) === sameText(prevValue)
    if (hasCurrent && (!matchesPrev || sameText(current) === sameText(status.value))) continue
    const value = column === 'manufactured_year' ? Number(status.value) : status.value
    db.prepare(`UPDATE vehicles SET ${column}=? WHERE id=?`).run(value, vehicle.id)
    applied.push({ field: key, label, value: String(status.value) })
    changes.push({ field: key, label, before: current, after: String(status.value), isDate: column === 'first_registered_on' })
  }
  const expiry = kind === 'hk_licence' ? recognized.fieldStatus.expiresOn : null
  if (expiry?.value && expiry.status !== 'failed') {
    const rule = one("SELECT * FROM rules WHERE tenant_id=? AND code='hk_licence' AND scope='vehicle' AND method='expiry' AND active=1", vehicle.tenant_id)
    const decoded = rule && { ...rule, match: JSON.parse(rule.match_json || '{}') }
    const current = one("SELECT expires_on FROM tracked_items WHERE tenant_id=? AND owner_type='vehicle' AND owner_id=? AND code='hk_licence'", vehicle.tenant_id, vehicle.id)?.expires_on || ''
    const prevExpiry = previousFields?.expiresOn ? String(previousFields.expiresOn).trim() : ''
    const canUpdateExpiry = !current || (expiry.status === 'ok' && expiry.value > current) || (prevExpiry && current === prevExpiry && expiry.value !== current)
    if (decoded && ruleMatches(decoded, vehicleFacts(vehicle)) && canUpdateExpiry) {
      db.prepare('INSERT INTO tracked_items(tenant_id,owner_type,owner_id,code,expires_on,notes,updated_by,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(owner_type,owner_id,code) DO UPDATE SET expires_on=excluded.expires_on,updated_by=excluded.updated_by,updated_at=excluded.updated_at').run(vehicle.tenant_id, 'vehicle', vehicle.id, 'hk_licence', expiry.value, '', user.id, now())
      applied.push({ field: 'date:hk_licence', label: rule.name, value: expiry.value })
      changes.push({ field: 'date:hk_licence', label: rule.name, before: current, after: expiry.value, isDate: true })
    }
  }
  // 客戶上傳而自動填入的資料，同樣列入「客戶更新待核對」
  if (user.role === 'customer' && changes.length) logChanges({ tenantId: vehicle.tenant_id, customerId: vehicle.customer_id, user, entityType: 'vehicle', entityId: vehicle.id, entityLabel: vehicle.plate, changes })
  return applied
}

// 牌照還沒有車輛記錄時（從批文卡建檔或匯入的牌照都沒有），按港澳車牌建立並綁定，之後才可上傳車輛證件。
// 同客戶、同路線已有同車牌而沒綁到別的牌照的車，直接綁定，不重複建立。
function plateFor(user, plateId) {
  const plate = one('SELECT p.*, c.tenant_id FROM plate_assets p JOIN customers c ON c.id=p.customer_id WHERE p.id=?', plateId)
  if (!plate || plate.tenant_id !== user.tenant_id) return null
  if (['admin', 'staff'].includes(user.role)) return plate
  return user.role === 'customer' && user.customer_id === plate.customer_id ? plate : null
}
function registerVehicle(user, plate) {
  if (plate.vehicle_id) return { error: [409, '這個牌照已綁定車輛'] }
  if (plate.installation_status === '未上牌') return { error: [400, '這個牌照未上牌，沒有車輛；上牌後再登記'] }
  const local = String(plate.local_plate || '').trim().toUpperCase()
  if (!local) return { error: [400, '請先填寫港澳車牌'] }
  const origin = plate.route === '粵澳' ? '澳門' : '香港'
  const same = value => String(value || '').toUpperCase().replace(/[\s\-]/g, '')
  const existing = all('SELECT * FROM vehicles WHERE customer_id=? AND route=? AND retired_on IS NULL', plate.customer_id, plate.route)
    .find(vehicle => same(vehicle.plate) === same(local) && !one('SELECT id FROM plate_assets WHERE vehicle_id=? AND id<>?', vehicle.id, plate.id))
  db.exec('BEGIN IMMEDIATE')
  try {
    const vehicleId = existing?.id || id()
    if (!existing) db.prepare('INSERT INTO vehicles(id,customer_id,route,origin,type,plate) VALUES (?,?,?,?,?,?)').run(vehicleId, plate.customer_id, plate.route, origin, '私家車', local)
    db.prepare("UPDATE plate_assets SET vehicle_id=?, installation_status=CASE WHEN installation_status='待核對' THEN '已上牌' ELSE installation_status END, updated_at=? WHERE id=?").run(vehicleId, now(), plate.id)
    if (user.role === 'customer') logPlateChanges({ tenantId: plate.tenant_id, user, before: plate, after: one('SELECT * FROM plate_assets WHERE id=?', plate.id) })
    db.exec('COMMIT')
    return { vehicle: one('SELECT * FROM vehicles WHERE id=?', vehicleId), created: !existing }
  } catch (error) { db.exec('ROLLBACK'); throw error }
}

export async function vehicleDocumentRoutes(req, res, url, user, { json, fail, parseBody }) {
  const path = url.pathname, method = req.method
  const registerMatch = path.match(/^\/api\/plate-assets\/([^/]+)\/vehicle$/)
  if (registerMatch) {
    if (method !== 'POST') return fail(res, 405, '不支援此操作'), true
    const plate = plateFor(user, decodeURIComponent(registerMatch[1]))
    if (!plate) return fail(res, 404, '兩地牌不存在'), true
    const result = registerVehicle(user, plate)
    if (result.error) return fail(res, ...result.error), true
    return json(res, result.created ? 201 : 200, result), true
  }
  const listMatch = path.match(/^\/api\/vehicles\/([^/]+)\/documents$/)
  const kindMatch = path.match(/^\/api\/vehicles\/([^/]+)\/documents\/([^/]+)$/)
  const imageMatch = path.match(/^\/api\/vehicles\/([^/]+)\/documents\/([^/]+)\/image$/)
  if (!listMatch && !kindMatch && !imageMatch) return false
  const vehicle = vehicleFor(user, decodeURIComponent((listMatch || kindMatch || imageMatch)[1]))
  if (!vehicle) return fail(res, 404, '車輛不存在'), true

  if (listMatch) {
    if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
    return json(res, 200, documentsView(vehicle)), true
  }
  const code = decodeURIComponent((kindMatch || imageMatch)[2])
  const kind = Object.hasOwn(documentKinds, code) ? documentKinds[code] : null
  if (!kind || !kind.applies(vehicle)) return fail(res, 404, '這部車沒有此類證件'), true

  if (imageMatch) {
    if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
    const row = one('SELECT mime, data FROM vehicle_documents WHERE vehicle_id=? AND kind=?', vehicle.id, code)
    if (!row) return fail(res, 404, '尚未上傳此證件'), true
    res.writeHead(200, { 'content-type': row.mime, 'content-disposition': 'inline', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' })
    return res.end(Buffer.from(row.data)), true
  }

  if (method === 'PATCH') {
    if (vehicle.retired_on) return fail(res, 400, '這部車已換走，保留作記錄，不可再修改證件'), true
    if (!kind.recognize) return fail(res, 400, '此類證件沒有可修改的欄位'), true
    const row = one('SELECT fields_json FROM vehicle_documents WHERE vehicle_id=? AND kind=?', vehicle.id, code)
    if (!row) return fail(res, 404, '尚未上傳此證件'), true
    const body = await parseBody(req)
    if (!isObject(body) || !isObject(body.fields)) return fail(res, 400, '請提供要修改的欄位'), true
    const specs = documentFields[code] || []
    const stored = parseFields(row)
    const previousFields = Object.fromEntries(specs.map(spec => [spec.key, stored.fields?.[spec.key] || stored.fieldStatus?.[spec.key]?.value || '']))
    const nextFields = {}, nextStatus = {}
    const maxYear = new Date().getFullYear() + 1
    for (const spec of specs) {
      if (Object.hasOwn(body.fields, spec.key)) {
        const raw = body.fields[spec.key]
        if (raw !== null && raw !== undefined && typeof raw !== 'string' && typeof raw !== 'number') return fail(res, 400, `${fieldLabels[spec.key] || spec.key}格式不正確`), true
        const val = String(raw ?? '').trim()
        if (val.length > 60) return fail(res, 400, `${fieldLabels[spec.key] || spec.key}不可超過 60 個字`), true
        if (val && DATE_FIELD_KEYS.has(spec.key) && !isValidIsoDate(val)) return fail(res, 400, `${fieldLabels[spec.key] || spec.key}須為有效的 YYYY-MM-DD 日期`), true
        if (val && spec.key === 'manufacturedYear' && (!/^\d{4}$/.test(val) || Number(val) < 1950 || Number(val) > maxYear)) return fail(res, 400, '製造年份格式不正確'), true
        nextFields[spec.key] = val
        nextStatus[spec.key] = val ? { value: val, status: 'ok', confidence: 100, manual: true } : { value: '', status: 'empty', confidence: 0, manual: true }
      } else {
        const prev = stored.fieldStatus?.[spec.key]
        nextFields[spec.key] = stored.fields?.[spec.key] || prev?.value || ''
        nextStatus[spec.key] = prev || { value: '', status: 'empty', confidence: 0 }
      }
    }
    const nextRecognized = { fields: nextFields, fieldStatus: nextStatus }
    let applied = []
    db.exec('BEGIN IMMEDIATE')
    try {
      const fresh = { ...one('SELECT * FROM vehicles WHERE id=?', vehicle.id), tenant_id: vehicle.tenant_id }
      db.prepare('UPDATE vehicle_documents SET fields_json=? WHERE vehicle_id=? AND kind=?').run(JSON.stringify(nextRecognized), vehicle.id, code)
      applied = applyRecognized({ vehicle: fresh, kind: code, recognized: nextRecognized, user, previousFields })
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
    const updated = one('SELECT * FROM vehicles WHERE id=?', vehicle.id)
    return json(res, 200, { kind: code, updated: true, fieldStatus: nextStatus, applied, vehicle: updated, ...documentsView({ ...updated, tenant_id: vehicle.tenant_id }) }), true
  }

  if (method !== 'POST') return fail(res, 405, '不支援此操作'), true
  if (vehicle.retired_on) return fail(res, 400, '這部車已換走，保留作記錄，不可再上傳證件'), true
  const body = await parseBody(req)
  if (!isObject(body) || typeof body.image !== 'string') return fail(res, 400, '請上傳 JPG、PNG 圖片或 PDF 文件'), true
  const matched = /^data:(image\/(?:jpeg|png)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(body.image)
  if (!matched) return fail(res, 400, '請上傳 JPG、PNG 圖片或 PDF 文件'), true
  const mime = matched[1], isPdf = mime === 'application/pdf'
  const bytes = Buffer.from(matched[2], 'base64')
  const limit = isPdf ? MAX_PDF_BYTES : MAX_BYTES
  if (!bytes.length || bytes.length > limit) return fail(res, 400, isPdf ? 'PDF 文件不可超過 5 MB' : '圖片不可超過 3.5 MB'), true
  const signature = isPdf ? bytes.subarray(0, 4).toString('latin1') === '%PDF'
    : mime === 'image/png' ? bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    : bytes[0] === 0xff && bytes[1] === 0xd8
  if (!signature) return fail(res, 400, isPdf ? 'PDF 檔案內容與格式不符，請重新選擇' : '圖片內容與格式不符，請重新拍攝'), true

  let recognized = { fields: {}, fieldStatus: {} }, recognitionFailed = false
  if (kind.recognize && !isPdf) {
    try { recognized = await recognizeVehicleDocument(bytes, code) } catch (error) { recognitionFailed = true; console.error('Vehicle document OCR failed:', error.message) }
  }
  let applied = []
  db.exec('BEGIN IMMEDIATE')
  try {
    // 辨識期間車輛可能被改過，重新讀取再填
    const fresh = { ...one('SELECT * FROM vehicles WHERE id=?', vehicle.id), tenant_id: vehicle.tenant_id }
    db.prepare('INSERT INTO vehicle_documents(vehicle_id,kind,mime,data,fields_json,uploaded_by,uploaded_by_name,uploaded_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(vehicle_id,kind) DO UPDATE SET mime=excluded.mime,data=excluded.data,fields_json=excluded.fields_json,uploaded_by=excluded.uploaded_by,uploaded_by_name=excluded.uploaded_by_name,uploaded_at=excluded.uploaded_at')
      .run(vehicle.id, code, mime, bytes, JSON.stringify(recognized), user.id, user.name || '', now())
    if (kind.recognize && !isPdf && !recognitionFailed) applied = applyRecognized({ vehicle: fresh, kind: code, recognized, user })
    db.exec('COMMIT')
  } catch (error) { db.exec('ROLLBACK'); throw error }
  const updated = one('SELECT * FROM vehicles WHERE id=?', vehicle.id)
  return json(res, 200, { kind: code, mime, uploaded: true, recognitionFailed, fieldStatus: recognized.fieldStatus, applied, vehicle: updated, ...documentsView({ ...updated, tenant_id: vehicle.tenant_id }) }), true
}
