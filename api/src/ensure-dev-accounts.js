import { db, id, hashPassword, DEFAULT_TENANT } from './db.js'

if (process.env.NODE_ENV === 'production') {
  console.error('禁止在正式環境執行本機開發帳號腳本')
  process.exit(1)
}

const ADMIN_USERNAME = 'admin'
const ADMIN_PASSWORD = 'AdminDemo123!'
const CLIENT_EMAIL = 'customer@demo.local'
const CLIENT_PASSWORD = 'CustomerDemo123!'

// 1. 固定本機管理員帳號
const existingAdmin = db.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE AND tenant_id=?").get(ADMIN_USERNAME, DEFAULT_TENANT)
if (existingAdmin) {
  db.prepare("UPDATE users SET password_hash=?, active=1, role='admin' WHERE id=?").run(hashPassword(ADMIN_PASSWORD), existingAdmin.id)
} else {
  db.prepare('INSERT INTO users(id,role,name,email,password_hash,customer_id,username,tenant_id,active) VALUES (?,?,?,?,?,?,?,?,1)')
    .run(id(), 'admin', '本機管理員', 'admin@demo.local', hashPassword(ADMIN_PASSWORD), null, ADMIN_USERNAME, DEFAULT_TENANT)
}

// 2. 固定本機客戶帳號（優先綁定已有牌照的非自用客戶，否則建立示範客戶）
let customer = db.prepare(`
  SELECT c.id, c.name FROM customers c
  WHERE c.tenant_id=? AND COALESCE(c.is_self, 0)=0
  ORDER BY (SELECT COUNT(*) FROM plate_assets p WHERE p.customer_id=c.id) DESC, c.name ASC
  LIMIT 1
`).get(DEFAULT_TENANT)

if (!customer) {
  const customerId = id()
  db.prepare("INSERT INTO customers(id,name,kind,contact,phone,email,tenant_id) VALUES (?,?,?,?,?,?,?)")
    .run(customerId, '陳先生（本機示範）', '個人', '陳先生', '+852 9123 4567', CLIENT_EMAIL, DEFAULT_TENANT)
  customer = { id: customerId, name: '陳先生（本機示範）' }
}

const existingClient = db.prepare("SELECT id FROM users WHERE email=? COLLATE NOCASE AND tenant_id=?").get(CLIENT_EMAIL, DEFAULT_TENANT)
if (existingClient) {
  db.prepare("UPDATE users SET password_hash=?, active=1, role='customer', customer_id=? WHERE id=?")
    .run(hashPassword(CLIENT_PASSWORD), customer.id, existingClient.id)
} else {
  db.prepare('INSERT INTO users(id,role,name,email,password_hash,customer_id,username,tenant_id,active) VALUES (?,?,?,?,?,?,?,?,1)')
    .run(id(), 'customer', customer.name, CLIENT_EMAIL, hashPassword(CLIENT_PASSWORD), customer.id, null, DEFAULT_TENANT)
}

console.log('本機開發帳號已就緒：')
console.log(`- 管理端 (http://localhost:5174): ${ADMIN_USERNAME} / ${ADMIN_PASSWORD}`)
console.log(`- 客戶端 (http://localhost:5173): ${CLIENT_EMAIL} / ${CLIENT_PASSWORD}（綁定客戶：${customer.name}）`)
