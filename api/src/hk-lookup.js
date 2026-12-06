// 香港公司註冊處開放數據查詢（管理端與客戶端共用）
const clean = (value, max = 160) => String(value ?? '').trim().slice(0, max)
const convertDate = value => {
  const match = String(value || '').match(/^(\d{2})-(\d{2})-(\d{4})$/)
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null
}

export async function lookupHkCompany({ body = {}, fallbackBrn = '', fallbackName = '', fallbackNameEn = '' } = {}) {
  for (const key of ['registrationNo', 'name', 'nameEn']) {
    if (body[key] !== undefined && body[key] !== null && typeof body[key] !== 'string') {
      return { status: 400, error: '查詢條件無效' }
    }
  }
  const brn = body.registrationNo !== undefined ? clean(body.registrationNo, 32) : clean(fallbackBrn, 32)
  const name = body.name !== undefined ? clean(body.name, 160) : clean(fallbackName, 160)
  const nameEn = body.nameEn !== undefined ? clean(body.nameEn, 160) : clean(fallbackNameEn, 160)
  if (brn && !/^\d{8}$/.test(brn)) return { status: 400, error: '商業登記號碼須為 8 位數字' }
  if (!brn && !name && !nameEn) return { status: 400, error: '請先填寫 8 位商業登記號碼或公司名稱' }

  const endpoint = process.env.HK_COMPANY_LOOKUP_URL || 'https://data.cr.gov.hk/cr/api/api/v1/api_builder/json/local/search'
  const queryRegistry = async (key1, key2, key3) => {
    const lookupUrl = new URL(endpoint)
    lookupUrl.searchParams.set('query[0][key1]', key1)
    lookupUrl.searchParams.set('query[0][key2]', key2)
    lookupUrl.searchParams.set('query[0][key3]', key3)
    let response
    try {
      response = await fetch(lookupUrl, { signal: AbortSignal.timeout(10000), headers: { accept: 'application/json' } })
      // 香港公司註冊處開放數據接口在查無結果時會回傳 HTTP 400 HTML 頁，視為查無資料
      if (response.status === 400) return { records: [] }
      if (!response.ok) return { status: 502, error: `公司註冊處接口回應錯誤（HTTP ${response.status}）` }
    } catch (lookupError) {
      if (lookupError.name === 'TimeoutError' || lookupError.name === 'AbortError') return { status: 504, error: '公司註冊處查詢逾時，請稍後再試' }
      return { status: 502, error: '無法連線公司註冊處，請稍後再試' }
    }
    let payload
    try { payload = await response.json() } catch { return { status: 502, error: '公司註冊處回傳格式無法辨識' } }
    const records = []
    const collect = value => {
      if (Array.isArray(value)) value.forEach(collect)
      else if (value && typeof value === 'object') {
        if (value.Brn || value.Chinese_Company_Name || value.English_Company_Name) records.push(value)
        Object.values(value).forEach(collect)
      }
    }
    collect(payload)
    return { records }
  }

  const formatRecord = record => ({
    registrationNo: String(record.Brn || brn || '').trim(),
    name: record.Chinese_Company_Name || '',
    englishName: record.English_Company_Name || '',
    address: record.Address_of_Registered_Office || '',
    companyType: record.Company_Type || '',
    incorporatedOn: convertDate(record.Date_of_Incorporation),
    redomiciliationDate: convertDate(record['Re-domiciliation_Date'])
  })

  if (brn) {
    const result = await queryRegistry('Brn', 'equal', brn)
    if (result.error) return result
    const found = result.records.find(record => String(record.Brn || '').replace(/\D/g, '') === brn)
    if (!found) return { status: 404, error: '公司註冊處查無此存續公司，請人工核實' }
    const formatted = formatRecord(found)
    return { status: 200, data: { ...formatted, queryBy: 'brn', matches: [formatted] } }
  }

  const terms = [...new Set([name, nameEn].filter(Boolean))]
  let records = []
  for (const term of terms) {
    // data.cr.gov.hk 的 Comp_name 只支援 begins_with（傳 equal 會回 400）
    const result = await queryRegistry('Comp_name', 'begins_with', term)
    if (result.error) return result
    if (result.records.length) { records = result.records; break }
  }

  const seen = new Set()
  const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()
  const targets = new Set(terms.map(normalize))
  const matches = []
  for (const record of records) {
    const formatted = formatRecord(record)
    const key = formatted.registrationNo || `${formatted.name}|${formatted.englishName}`
    if (!key || seen.has(key)) continue
    seen.add(key)
    matches.push(formatted)
  }
  matches.sort((a, b) => {
    const aExact = targets.has(normalize(a.name)) || targets.has(normalize(a.englishName)) ? 0 : 1
    const bExact = targets.has(normalize(b.name)) || targets.has(normalize(b.englishName)) ? 0 : 1
    return aExact - bExact
  })
  const top = matches.slice(0, 20)
  if (!top.length) return { status: 404, error: '公司註冊處查無此存續公司，請人工核實' }
  return { status: 200, data: { ...top[0], queryBy: 'name', matches: top } }
}
