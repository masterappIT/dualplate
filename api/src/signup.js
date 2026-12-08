import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { db, hashPassword, verifyPassword, now, DEFAULT_TENANT } from './db.js'
import { seal } from './password-vault.js'
import { loginPhone, PHONE_RULE, passwordProblem } from './security.js'
import { startSelfManaged } from './service-mode.js'
import { contactView } from './support.js'

// 自管客戶自行申請（docs/requirements.md 5.6.2，2026-10-18 管理者決定）：現階段用申請審批制，短信註冊另排。
// 客戶填手機號碼、稱呼、密碼，勾選同意條款後提交；管理員可發送一次性確認連結（客戶點確認即自動開通，點非本人則自動拒絕），或聯絡申請人核實後手動批准。
// 審批中或被拒絕時，登入只顯示狀態，不能進入 app；被拒絕的申請 30 天後刪除。批准後開自管客戶和登入帳號，來源記「申請」。
db.exec(`CREATE TABLE IF NOT EXISTS signup_applications(id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, phone TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT, password_enc TEXT, terms_version INTEGER NOT NULL, status TEXT NOT NULL, ip TEXT, created_at TEXT NOT NULL, decided_at TEXT, decided_by TEXT, decided_by_name TEXT, reject_note TEXT, customer_id TEXT, channel TEXT);
CREATE INDEX IF NOT EXISTS idx_signup_applications_phone ON signup_applications(phone);
CREATE TABLE IF NOT EXISTS signup_confirm_links(id TEXT PRIMARY KEY, application_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, revoked_at TEXT, created_by TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_signup_confirm_links_app ON signup_confirm_links(application_id);`)
if (!db.prepare('PRAGMA table_info(signup_applications)').all().some(column => column.name === 'channel')) db.exec('ALTER TABLE signup_applications ADD COLUMN channel TEXT')

export const PENDING = '審批中', APPROVED = '已批准', REJECTED = '已拒絕'
export const CHANNELS = { ios_app: 'iOS App', android_app: 'Android App', h5: '網頁版', mp_weixin: '微信小程序' }
const KEEP_REJECTED_DAYS = 30, DAILY_LIMIT_PER_IP = 5, MAX_NAME = 40, MAX_NOTE = 200, CONFIRM_HOURS = 24
const tenantOf = () => process.env.DEFAULT_TENANT_ID || DEFAULT_TENANT
const isObject = value => value && typeof value === 'object' && !Array.isArray(value)
const daysAgo = days => new Date(Date.now() - days * 86400000).toISOString()
const hash = value => createHash('sha256').update(String(value)).digest('hex')
const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
const hkTime = value => value ? new Date(value).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : ''
const maskPhone = value => String(value || '').replace(/^\+(852|853)(\d{4})(\d{4})$/, '+$1 $2 ****').replace(/^\+86(\d{3})(\d{4})(\d{4})$/, '+86 $1 **** $3')
const publicBase = req => (process.env.PUBLIC_BASE_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || 'localhost'}`).replace(/\/$/, '')
const latestTerms = tenantId => db.prepare('SELECT version FROM terms_versions WHERE tenant_id=? ORDER BY version DESC LIMIT 1').get(tenantId)?.version || null
export const pendingText = '申請已收到，管理員批准後即可使用'
export const rejectedText = '申請未獲批准，如有疑問請聯絡我們'

// 被拒絕的申請保留 30 天後刪除（每次用到申請資料時順帶清理）
export function purgeRejected() {
  db.prepare('DELETE FROM signup_applications WHERE status=? AND decided_at<?').run(REJECTED, daysAgo(KEEP_REJECTED_DAYS))
}

// 登入時：手機號碼沒有帳號，但有申請且密碼正確，回傳要顯示的狀態；密碼不對或沒有申請回傳 null
export function applicationLogin(login, password) {
  if (!loginPhone(login)) return null
  purgeRejected()
  const row = db.prepare('SELECT * FROM signup_applications WHERE phone=? AND status IN (?,?) ORDER BY created_at DESC LIMIT 1').get(login, PENDING, REJECTED)
  if (!row?.password_hash || !verifyPassword(String(password || ''), row.password_hash)) return null
  return row.status === PENDING ? { code: 'SIGNUP_PENDING', error: pendingText } : { code: 'SIGNUP_REJECTED', error: rejectedText }
}

// 讀出申請內容；回傳 { phone, name, password, version, channel } 或 { error }
function readApplication(body, tenantId) {
  const keys = ['phone', 'name', 'password', 'acceptTerms', 'termsVersion', 'channel']
  if (!isObject(body) || Object.keys(body).some(key => !keys.includes(key))) return { error: '內容無效' }
  if (['phone', 'name', 'password'].some(key => body[key] !== undefined && typeof body[key] !== 'string')) return { error: '內容無效' }
  if (body.channel !== undefined && (typeof body.channel !== 'string' || !Object.hasOwn(CHANNELS, body.channel))) return { error: '內容無效' }
  const phone = loginPhone(body.phone)
  if (!phone) return { error: body.phone ? PHONE_RULE : '請填寫手機號碼' }
  const name = (body.name || '').trim()
  if (!name) return { error: '請填寫稱呼' }
  if (name.length > MAX_NAME) return { error: `稱呼不可超過 ${MAX_NAME} 個字` }
  const problem = passwordProblem(body.password, { phone })
  if (problem) return { error: problem }
  const version = latestTerms(tenantId)
  if (!version) return { error: '服務條款尚未發佈，暫時不能申請；請用 WhatsApp 或微信聯絡我們', status: 503 }
  if (body.acceptTerms !== true) return { error: '請先閱讀並同意服務條款及私隱聲明' }
  if (body.termsVersion !== version) return { error: '服務條款已更新，請重新閱讀後再提交', status: 409 }
  return { phone, name, password: body.password, version, channel: body.channel || null }
}

const applicationView = row => ({ id: row.id, phone: row.phone, name: row.name, status: row.status, channel: row.channel || null, channelLabel: CHANNELS[row.channel] || null, createdAt: row.created_at, decidedAt: row.decided_at, decidedByName: row.decided_by_name, rejectNote: row.reject_note, customerId: row.customer_id })

// 按註冊裝置組出確認訊息（包含確認連結）
export function confirmMessage(row, linkUrl) {
  const intro = row.channel === 'ios_app' || row.channel === 'android_app'
    ? '在「車牌管家」App 提交的註冊申請。請點擊以下連結確認此手機號碼屬於你本人，確認後帳戶會立即開通，並可跳回 App 登入：'
    : row.channel === 'mp_weixin'
      ? '在「車牌管家」微信小程序提交的註冊申請。請點擊以下連結確認此手機號碼屬於你本人，確認後帳戶會立即開通，回到微信小程序即可登入：'
      : '在「車牌管家」提交的註冊申請。請點擊以下連結確認此手機號碼屬於你本人，確認後帳戶會立即開通並可直接登入：'
  return `你好，${row.name}：\n我們收到你於 ${hkTime(row.created_at)} ${intro}\n${linkUrl}\n\n連結 ${CONFIRM_HOURS} 小時內有效；如非本人申請，請打開連結點「非本人申請」或直接回覆我們，謝謝。`
}

// 批准：開自管客戶（同名時加上手機末 4 位）和登入帳號，沿用申請時設定的密碼，記下申請時同意的條款版本。在交易內
function approve(user, row) {
  const taken = db.prepare('SELECT 1 FROM customers WHERE tenant_id=? AND name=?').get(user.tenant_id, row.name)
  const customerId = randomUUID(), userId = randomUUID()
  db.prepare('INSERT INTO customers(id,name,kind,phone,owner_id,tenant_id) VALUES (?,?,?,?,?,?)').run(customerId, taken ? `${row.name}（${row.phone.slice(-4)}）` : row.name, '個人', row.phone, user.id, user.tenant_id)
  startSelfManaged(user, customerId, '申請')
  db.prepare('INSERT INTO users(id,role,name,email,password_hash,password_enc,customer_id,tenant_id,phone) VALUES (?,?,?,?,?,?,?,?,?)').run(userId, 'customer', row.name, `${row.phone}@phone.invalid`, row.password_hash, row.password_enc, customerId, user.tenant_id, row.phone)
  db.prepare('INSERT OR IGNORE INTO terms_acceptances(id,tenant_id,user_id,customer_id,version,accepted_at,ip) VALUES (?,?,?,?,?,?,?)').run(randomUUID(), user.tenant_id, userId, customerId, row.terms_version, row.created_at, row.ip)
  db.prepare('UPDATE signup_applications SET status=?, decided_at=?, decided_by=?, decided_by_name=?, customer_id=?, password_hash=NULL, password_enc=NULL WHERE id=?').run(APPROVED, now(), user.id, user.name, customerId, row.id)
  db.prepare('UPDATE signup_confirm_links SET revoked_at=? WHERE application_id=? AND revoked_at IS NULL AND used_at IS NULL').run(now(), row.id)
  return customerId
}

// 查確認連結（回傳 { link, app } 或 null）；已使用但未被作廢的連結仍可查看最終結果頁
function lookupConfirmLink(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null
  purgeRejected()
  const link = db.prepare('SELECT * FROM signup_confirm_links WHERE token_hash=?').get(hash(token))
  if (!link || link.revoked_at) return null
  const app = db.prepare('SELECT * FROM signup_applications WHERE id=?').get(link.application_id)
  if (!app) return null
  if (!link.used_at && app.status === PENDING && link.expires_at < now()) return null
  return { link, app }
}

// 經確認連結完成確認（自動開通）或回報非本人（自動拒絕）
function decideByConfirmLink(token, action) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return { status: 404, error: '連結無效或已過期' }
  purgeRejected()
  db.exec('BEGIN IMMEDIATE')
  try {
    const link = db.prepare('SELECT * FROM signup_confirm_links WHERE token_hash=?').get(hash(token))
    if (!link || link.revoked_at) { db.exec('ROLLBACK'); return { status: 404, error: '連結無效或已過期' } }
    const app = db.prepare('SELECT * FROM signup_applications WHERE id=?').get(link.application_id)
    if (!app) { db.exec('ROLLBACK'); return { status: 404, error: '連結無效或已過期' } }
    if (link.used_at || app.status !== PENDING) { db.exec('ROLLBACK'); return { status: 409, error: `這份申請${app.status}`, app } }
    if (link.expires_at < now()) { db.exec('ROLLBACK'); return { status: 404, error: '連結已過期，請聯絡我們重新發送' } }
    const stamped = now()
    if (action === 'confirm') {
      if (db.prepare('SELECT 1 FROM users WHERE phone=?').get(app.phone)) {
        db.prepare('UPDATE signup_applications SET status=?, decided_at=?, decided_by=?, decided_by_name=?, reject_note=?, password_enc=NULL WHERE id=?').run(REJECTED, stamped, link.created_by, link.created_by_name, '這個手機號碼已有帳戶', app.id)
        db.prepare('UPDATE signup_confirm_links SET used_at=? WHERE id=?').run(stamped, link.id)
        db.exec('COMMIT')
        return { status: 409, error: '這個手機號碼已有帳戶，請直接登入', app: db.prepare('SELECT * FROM signup_applications WHERE id=?').get(app.id) }
      }
      db.prepare('UPDATE signup_confirm_links SET used_at=? WHERE id=?').run(stamped, link.id)
      approve({ id: link.created_by, name: `${link.created_by_name}（連結確認）`, tenant_id: app.tenant_id }, app)
    } else {
      db.prepare('UPDATE signup_applications SET status=?, decided_at=?, decided_by=?, decided_by_name=?, reject_note=?, password_enc=NULL WHERE id=?').run(REJECTED, stamped, link.created_by, '申請號碼持有人', '號碼持有人回報非本人', app.id)
      db.prepare('UPDATE signup_confirm_links SET used_at=? WHERE id=?').run(stamped, link.id)
      db.prepare('UPDATE signup_confirm_links SET revoked_at=? WHERE application_id=? AND id<>? AND revoked_at IS NULL AND used_at IS NULL').run(stamped, app.id, link.id)
    }
    db.exec('COMMIT')
    return { status: 200, app: db.prepare('SELECT * FROM signup_applications WHERE id=?').get(app.id) }
  } catch (error) { db.exec('ROLLBACK'); throw error }
}

// ── 公開確認頁（伺服器直接輸出精簡 HTML，防 WhatsApp 連結預覽誤觸：GET 只顯示、POST 才確認） ──
const confirmHtml = (title, body) => `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${html(title)} · 車牌管家</title><style>
:root{--jade:#0F5C4A;--jade-deep:#0B3B30;--paper:#F7F6F1;--ink:#14201B;--ink2:#4E5D55;--rule:#E2E1D8;--yellow:#F2C230;--red:#C2362A;--ok:#2E7D52}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:-apple-system,'PingFang TC','Microsoft JhengHei','Noto Sans TC',sans-serif;line-height:1.6}
.wrap{max-width:460px;margin:0 auto;padding:24px 16px 48px}.head{background:var(--jade-deep);color:#E3EFEA;border-radius:16px;padding:20px}.kicker{color:var(--yellow);font-size:12px;font-weight:800;letter-spacing:2px}
h1{margin:6px 0 2px;font-size:20px;color:#fff}.card{background:#fff;border:1px solid var(--rule);border-radius:14px;padding:18px;margin-top:14px}
.row{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid var(--rule);font-size:14px}.row:last-child{border:0}.muted{color:var(--ink2);font-size:13px}.num{font-variant-numeric:tabular-nums}
.btn,button{display:block;width:100%;margin-top:12px;padding:12px 16px;border:0;border-radius:10px;background:var(--jade);color:#fff;font:inherit;font-weight:700;text-align:center;text-decoration:none;cursor:pointer}
button.danger{background:#fff;color:var(--red);border:1px solid #E5B9B4}.badge{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:999px;font-size:22px;font-weight:800;margin-bottom:8px}
.badge.ok{background:#E5F2EA;color:var(--ok)}.badge.warn{background:#FBE9E7;color:var(--red)}.center{text-align:center}
</style></head><body><div class="wrap">${body}</div></body></html>`
const sendHtml = (res, status, title, body) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' }); res.end(confirmHtml(title, body)) }

function renderConfirmPage(token, app) {
  if (app.status === APPROVED) {
    const cta = app.channel === 'ios_app' || app.channel === 'android_app'
      ? '<p class="muted">請回到「車牌管家」App，使用此手機號碼及你申請時設定的密碼登入。</p>'
      : app.channel === 'mp_weixin'
        ? '<p class="muted">請回到微信小程序「車牌管家」，使用此手機號碼及你申請時設定的密碼登入。</p>'
        : '<a class="btn" href="/">立即前往登入</a>'
    return `<div class="card center"><div class="badge ok">✓</div><h1 style="color:var(--jade-deep)">帳戶已開通</h1><p class="muted">你好，${html(app.name)}。你的「車牌管家」自管帳戶已開通，現在可以使用申請時的手機號碼及密碼登入。登入後拍下批文卡即可建立牌照，系統會在到期前提醒你。</p>${cta}</div>`
  }
  if (app.status === REJECTED) {
    return `<div class="card center"><div class="badge warn">!</div><h1 style="color:var(--jade-deep)">已取消該筆申請</h1><p class="muted">感謝告知。我們已拒絕此註冊申請，不會為這個手機號碼開立帳戶。如有需要，歡迎隨時聯絡我們。</p></div>`
  }
  const sourceRow = CHANNELS[app.channel] ? `<div class="row"><span class="muted">註冊來源</span><b>${html(CHANNELS[app.channel])}</b></div>` : ''
  return `<div class="head"><div class="kicker">車牌管家</div><h1>確認註冊申請</h1><div class="muted" style="color:#CFE3DB">請確認以下申請是否由你本人提交</div></div>
<div class="card"><div class="row"><span class="muted">稱呼</span><b>${html(app.name)}</b></div><div class="row"><span class="muted">手機號碼</span><b class="num">${html(maskPhone(app.phone))}</b></div><div class="row"><span class="muted">申請時間</span><b class="num">${html(hkTime(app.created_at))}</b></div>${sourceRow}
<form method="post" action="/signup-confirm/${token}/confirm"><button type="submit">確認是本人申請，立即開通</button></form>
<form method="post" action="/signup-confirm/${token}/reject"><button type="submit" class="danger">非本人申請</button></form>
<p class="muted center" style="margin:12px 0 0">點擊按鈕後才會送出確認，連結隨即失效。</p></div>`
}

// 公開確認頁與 App 深層連結驗證檔（掛載於 /signup-confirm/:token、/open-app、/.well-known/*，不需登入）
export async function signupConfirmRoutes(req, res, url) {
  if (url.pathname === '/.well-known/apple-app-site-association') {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return true }
    const appId = (process.env.IOS_APP_ID || 'YU6GT6HQJ8.com.masterappinc.dualplate').trim()
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600' })
    res.end(JSON.stringify({ applinks: { details: [{ appIDs: [appId], components: [{ '/': '/signup-confirm/*' }, { '/': '/open-app' }] }] } }))
    return true
  }
  if (url.pathname === '/open-app') {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return true }
    const ua = String(req.headers['user-agent'] || '')
    const isIos = /iPhone|iPad|iPod/i.test(ua)
    const isAndroid = /Android/i.test(ua)
    const isWechat = /MicroMessenger/i.test(ua)
    let target = '/download/'
    if (isIos) {
      const row = db.prepare("SELECT download_url FROM client_versions WHERE platform='ios'").get()
      if (row?.download_url && /^https?:\/\//i.test(row.download_url.trim())) target = row.download_url.trim()
    } else if (isAndroid && !isWechat) {
      const row = db.prepare("SELECT download_url FROM client_versions WHERE platform='android'").get()
      if (row?.download_url && /^https?:\/\//i.test(row.download_url.trim())) target = row.download_url.trim()
    }
    res.writeHead(302, { location: target, 'cache-control': 'no-store' })
    res.end()
    return true
  }
  if (url.pathname === '/.well-known/assetlinks.json') {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return true }
    const pkg = (process.env.ANDROID_PACKAGE || 'com.masterappinc.dualplate').trim()
    // 預設為正式簽名金鑰（app/signing/android/dualplate-release.jks）公開憑證 SHA-256 指紋，可用環境變數覆寫或加多個指紋
    const raw = process.env.ANDROID_SHA256_CERT_FINGERPRINTS || 'FE:E7:DE:85:F2:C8:02:E7:65:D6:10:BF:FA:B0:65:07:77:DC:C8:5F:80:2C:7A:66:7E:C2:54:5D:BA:C5:24:F1'
    const fingerprints = raw.split(',').map(s => s.trim()).filter(Boolean)
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600' })
    res.end(JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fingerprints } }]))
    return true
  }
  const match = url.pathname.match(/^\/signup-confirm\/([^/]+)(?:\/(confirm|reject))?$/)
  if (!match) return false
  const token = match[1], action = match[2]
  if (!action) {
    if (req.method !== 'GET') return sendHtml(res, 405, '不支援此操作', '<div class="card center"><h1 style="color:var(--jade-deep)">不支援此操作</h1></div>'), true
    const found = lookupConfirmLink(token)
    if (!found) return sendHtml(res, 404, '連結無效', '<div class="card center"><div class="badge warn">!</div><h1 style="color:var(--jade-deep)">連結無效或已過期</h1><p class="muted">這條確認連結已失效或已過期，請聯絡我們重新發送。</p></div>'), true
    return sendHtml(res, 200, found.app.status === APPROVED ? '帳戶已開通' : found.app.status === REJECTED ? '已取消申請' : '確認註冊申請', renderConfirmPage(token, found.app)), true
  }
  if (req.method !== 'POST') return sendHtml(res, 405, '不支援此操作', '<div class="card center"><h1 style="color:var(--jade-deep)">請點擊頁面上的按鈕確認</h1></div>'), true
  const result = decideByConfirmLink(token, action)
  if (result.status === 404) return sendHtml(res, 404, '連結無效', `<div class="card center"><div class="badge warn">!</div><h1 style="color:var(--jade-deep)">${html(result.error)}</h1><p class="muted">請聯絡我們重新發送確認連結。</p></div>`), true
  res.writeHead(303, { location: `/signup-confirm/${token}`, 'cache-control': 'no-store' }); res.end(); return true
}

// 未登入：提交申請、看聯絡方式（審批中、被拒絕的畫面要顯示 WhatsApp／微信）、確認連結 JSON API（供 App 內深層連結使用）
export async function signupPublicRoutes(req, res, url, { json, fail, parseBody, clientIp }) {
  const path = url.pathname, method = req.method
  const confirmApi = path.match(/^\/api\/public\/signup-confirm\/([^/]+)(?:\/(confirm|reject))?$/)
  if (confirmApi) {
    const token = confirmApi[1], action = confirmApi[2]
    if (!action) {
      if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
      const found = lookupConfirmLink(token)
      if (!found) return fail(res, 404, '連結無效或已過期'), true
      const { link, app } = found
      return json(res, 200, { status: app.status, name: app.name, maskedPhone: maskPhone(app.phone), createdAt: app.created_at, channel: app.channel || null, channelLabel: CHANNELS[app.channel] || null, expiresAt: link.expires_at }), true
    }
    if (method !== 'POST') return fail(res, 405, '不支援此操作'), true
    const result = decideByConfirmLink(token, action)
    if (result.status !== 200) return fail(res, result.status, result.error), true
    return json(res, 200, { status: result.app.status, message: result.app.status === APPROVED ? '帳戶已開通' : '已取消該筆申請', channel: result.app.channel || null }), true
  }
  if (path !== '/api/public/signup' && path !== '/api/public/contact') return false
  if (path === '/api/public/contact') {
    if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
    return json(res, 200, contactView(tenantOf())), true
  }
  if (method !== 'POST') return fail(res, 405, '不支援此操作'), true
  const tenantId = tenantOf(), ip = clientIp(req)
  const body = await parseBody(req), input = readApplication(body, tenantId)
  if (input.error) return fail(res, input.status || 400, input.error), true
  purgeRejected()
  if (db.prepare('SELECT COUNT(*) count FROM signup_applications WHERE ip=? AND created_at>?').get(ip, daysAgo(1)).count >= DAILY_LIMIT_PER_IP) return fail(res, 429, '今天提交的申請太多，請明天再試，或用 WhatsApp、微信聯絡我們'), true
  db.exec('BEGIN IMMEDIATE')
  try {
    if (db.prepare('SELECT 1 FROM users WHERE phone=?').get(input.phone)) { db.exec('ROLLBACK'); return fail(res, 409, '這個手機號碼已有帳戶，請直接登入'), true }
    const earlier = db.prepare('SELECT status FROM signup_applications WHERE phone=? AND status IN (?,?)').get(input.phone, PENDING, REJECTED)
    if (earlier) { db.exec('ROLLBACK'); return fail(res, 409, earlier.status === PENDING ? `這個手機號碼已提交申請。${pendingText}` : rejectedText), true }
    db.prepare('INSERT INTO signup_applications(id,tenant_id,phone,name,password_hash,password_enc,terms_version,status,ip,created_at,channel) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(randomUUID(), tenantId, input.phone, input.name, hashPassword(input.password), seal(input.password), input.version, PENDING, ip, now(), input.channel)
    db.exec('COMMIT')
  } catch (error) { db.exec('ROLLBACK'); throw error }
  return json(res, 201, { status: PENDING, message: pendingText }), true
}

// 後台「註冊申請」：只限管理者
export async function signupRoutes(req, res, url, user, { json, fail, parseBody }) {
  const path = url.pathname, method = req.method
  const decide = path.match(/^\/api\/signup-applications\/([^/]+)\/(approve|reject|confirm-link)$/)
  if (path !== '/api/signup-applications' && !decide) return false
  if (user.role !== 'admin') return fail(res, 403, '無權限'), true
  purgeRejected()
  if (!decide) {
    if (method !== 'GET') return fail(res, 405, '不支援此操作'), true
    const rows = db.prepare('SELECT * FROM signup_applications WHERE tenant_id=? ORDER BY CASE status WHEN ? THEN 0 ELSE 1 END, COALESCE(decided_at, created_at) DESC LIMIT 200').all(user.tenant_id, PENDING)
    return json(res, 200, rows.map(applicationView)), true
  }
  if (method !== 'POST') return fail(res, 405, '不支援此操作'), true
  const row = db.prepare('SELECT * FROM signup_applications WHERE id=? AND tenant_id=?').get(decide[1], user.tenant_id)
  if (!row) return fail(res, 404, '申請不存在'), true
  if (decide[2] === 'confirm-link') {
    if (row.status !== PENDING) return fail(res, 409, `這份申請${row.status}`), true
    if (db.prepare('SELECT 1 FROM users WHERE phone=?').get(row.phone)) return fail(res, 409, '這個手機號碼已有帳戶（可能已由管理員邀請），請拒絕這份申請'), true
    const token = randomBytes(32).toString('hex'), expiresAt = new Date(Date.now() + CONFIRM_HOURS * 3600000).toISOString(), stamped = now()
    db.exec('BEGIN IMMEDIATE')
    try {
      const fresh = db.prepare('SELECT * FROM signup_applications WHERE id=?').get(row.id)
      if (fresh.status !== PENDING) { db.exec('ROLLBACK'); return fail(res, 409, `這份申請${fresh.status}`), true }
      db.prepare('UPDATE signup_confirm_links SET revoked_at=? WHERE application_id=? AND revoked_at IS NULL AND used_at IS NULL').run(stamped, row.id)
      db.prepare('INSERT INTO signup_confirm_links(id,application_id,token_hash,expires_at,created_by,created_by_name,created_at) VALUES (?,?,?,?,?,?,?)').run(randomUUID(), row.id, hash(token), expiresAt, user.id, user.name, stamped)
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
    const linkUrl = `${publicBase(req)}/signup-confirm/${token}`
    return json(res, 201, { url: linkUrl, expiresAt, message: confirmMessage(row, linkUrl), channel: row.channel || null, channelLabel: CHANNELS[row.channel] || null }), true
  }
  const body = await parseBody(req)
  if (decide[2] === 'approve') {
    if (Object.keys(body).some(key => key !== 'confirmed')) return fail(res, 400, '內容無效'), true
    if (body.confirmed !== true) return fail(res, 400, '請先聯絡申請人，確認手機號碼屬於本人'), true
  } else {
    if (Object.keys(body).some(key => key !== 'note') || body.note !== undefined && body.note !== null && typeof body.note !== 'string') return fail(res, 400, '內容無效'), true
    if ((body.note || '').trim().length > MAX_NOTE) return fail(res, 400, `原因不可超過 ${MAX_NOTE} 個字`), true
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const fresh = db.prepare('SELECT * FROM signup_applications WHERE id=?').get(row.id)
    if (fresh.status !== PENDING) { db.exec('ROLLBACK'); return fail(res, 409, `這份申請${fresh.status}`), true }
    if (decide[2] === 'approve') {
      if (db.prepare('SELECT 1 FROM users WHERE phone=?').get(fresh.phone)) { db.exec('ROLLBACK'); return fail(res, 409, '這個手機號碼已有帳戶（可能已由管理員邀請），請拒絕這份申請'), true }
      approve(user, fresh)
    } else {
      // 被拒絕：保留密碼校驗值，登入時才可只向本人顯示「未獲批准」；加密副本即時刪除
      const stamped = now()
      db.prepare('UPDATE signup_applications SET status=?, decided_at=?, decided_by=?, decided_by_name=?, reject_note=?, password_enc=NULL WHERE id=?').run(REJECTED, stamped, user.id, user.name, (body.note || '').trim() || null, fresh.id)
      db.prepare('UPDATE signup_confirm_links SET revoked_at=? WHERE application_id=? AND revoked_at IS NULL AND used_at IS NULL').run(stamped, fresh.id)
    }
    db.exec('COMMIT')
  } catch (error) { db.exec('ROLLBACK'); throw error }
  return json(res, 200, applicationView(db.prepare('SELECT * FROM signup_applications WHERE id=?').get(row.id))), true
}
