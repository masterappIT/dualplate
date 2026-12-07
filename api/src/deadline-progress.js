import { db } from './db.js'

const ACTIVE_STATUSES = ['待開始', '新要求', '進行中', '待收件', '待客戶提供', '待客戶配合']
const CLIENT_STATUS = {
  '待開始': '已收到',
  '新要求': '已收到',
  '進行中': '辦理中',
  '待收件': '辦理中',
  '待客戶提供': '需要你提供資料',
  '待客戶配合': '需要你提供資料',
  '已完成': '已完成',
  '已取消': '已取消'
}

export function parseLinkedItems(raw) {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(item => item && typeof item === 'object' && typeof item.ownerType === 'string' && typeof item.ownerId === 'string' && typeof item.code === 'string')
  } catch {
    return []
  }
}

function legacyMatch(request, ownerType, ownerId, code) {
  if (request.service_code === 'renewal' && ownerType === 'plate' && request.plate_asset_id === ownerId && ['approval', 'hk_crp', 'mo_permit'].includes(code)) return true
  if (request.service_code === 'filing' && ownerType === 'plate' && request.plate_asset_id === ownerId && ['customs_filing', 'new_card_filing'].includes(code)) return true
  if (request.service_code === 'inspection' && ownerType === 'vehicle' && request.vehicle_id === ownerId && ['inspection', 'mo_inspection'].includes(code)) return true
  return false
}

export function buildProgressLookup(tenantId, { customerId = null } = {}) {
  const placeholders = ACTIVE_STATUSES.map(() => '?').join(',')
  const requests = customerId
    ? db.prepare(`SELECT r.id, r.customer_id, r.plate_asset_id, r.vehicle_id, r.service_code, r.status, r.stage, r.title, r.linked_items_json, r.updated_at FROM requests r JOIN customers c ON c.id=r.customer_id WHERE c.tenant_id=? AND r.customer_id=? AND r.status IN (${placeholders}) ORDER BY r.updated_at DESC`).all(tenantId, customerId, ...ACTIVE_STATUSES)
    : db.prepare(`SELECT r.id, r.customer_id, r.plate_asset_id, r.vehicle_id, r.service_code, r.status, r.stage, r.title, r.linked_items_json, r.updated_at FROM requests r JOIN customers c ON c.id=r.customer_id WHERE c.tenant_id=? AND r.status IN (${placeholders}) ORDER BY r.updated_at DESC`).all(tenantId, ...ACTIVE_STATUSES)
  const parsedRequests = requests.map(row => ({ ...row, linkedItems: parseLinkedItems(row.linked_items_json) }))
  const lightRows = db.prepare('SELECT owner_type, owner_id, code, period, note, started_at, updated_at FROM deadline_progress WHERE tenant_id=?').all(tenantId)
  const lightMap = new Map(lightRows.map(row => [`${row.owner_type}:${row.owner_id}:${row.code}:${row.period || ''}`, row]))

  return function inProgressFor(item, { forClient = false } = {}) {
    const code = item.ruleCode || item.code
    if (!code || !item.ownerType || !item.ownerId) return null
    const matchedRequest = parsedRequests.find(request => {
      if (request.linkedItems.length) {
        return request.linkedItems.some(entry => entry.ownerType === item.ownerType && entry.ownerId === item.ownerId && entry.code === code)
      }
      return legacyMatch(request, item.ownerType, item.ownerId, code)
    })
    if (matchedRequest) {
      return {
        kind: 'work_order',
        requestId: matchedRequest.id,
        status: forClient ? (CLIENT_STATUS[matchedRequest.status] || matchedRequest.status) : matchedRequest.status,
        stage: matchedRequest.stage || '',
        ...(forClient ? {} : { title: matchedRequest.title })
      }
    }
    const period = item.period || ''
    const light = lightMap.get(`${item.ownerType}:${item.ownerId}:${code}:${period}`)
    if (light) {
      return {
        kind: 'light',
        note: light.note || '',
        startedAt: light.started_at,
        updatedAt: light.updated_at
      }
    }
    return null
  }
}

export function clearProgress({ tenantId, ownerType, ownerId, code, period = null }) {
  if (!tenantId || !ownerType || !ownerId || !code) return false
  if (period === null) {
    return db.prepare('DELETE FROM deadline_progress WHERE tenant_id=? AND owner_type=? AND owner_id=? AND code=?').run(tenantId, ownerType, ownerId, code).changes > 0
  }
  return db.prepare('DELETE FROM deadline_progress WHERE tenant_id=? AND owner_type=? AND owner_id=? AND code=? AND period=?').run(tenantId, ownerType, ownerId, code, period).changes > 0
}
