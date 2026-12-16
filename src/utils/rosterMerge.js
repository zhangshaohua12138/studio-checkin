/* 名单合并去重（前端预览逻辑，可独立测试）。
   解析规则与服务端 parseRosterText 保持一致：一行一人「姓名,单位,手机号」，
   分隔符认 Tab / 逗号 / 中文逗号 / 分号 / 空格，表头自动跳过，手机号必填。
   去重身份以手机号为准（名单内签到靠手机号匹配，与服务端一致）；
   同姓名+同单位但手机号不同只提示「疑似重复」，不拦截导入。
   真正落库仍走服务端逐份导入接口，最终新增/重复数以服务端回执为准。 */

export function normalizePhone(v) {
  return String(v || '').replace(/[\s\-()]/g, '').replace(/^\+86/, '')
}

export function validPhone(phone) {
  return /^1[3-9]\d{9}$/.test(phone) || /^\+?\d{6,15}$/.test(phone)
}

function cleanStr(v, max) {
  if (typeof v !== 'string') return ''
  return v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max)
}

/** 解析一份名单文本 → { items: [{name, org, phone}], errors: [{line, text, reason}] } */
export function parseRosterText(text) {
  const items = []
  const errors = []
  const lines = String(text || '').split(/\r?\n/)
  lines.forEach((raw, idx) => {
    const line = raw.trim()
    if (!line) return
    if (/^(姓名|名字|name)/i.test(line) && /手机|电话|phone/i.test(line)) return // 表头
    let parts
    if (line.includes('\t')) parts = line.split('\t')
    else if (/[,，;；]/.test(line)) parts = line.split(/[,，;；]/)
    else parts = line.split(/\s{2,}|\s+/)
    parts = parts.map((p) => p.trim()).filter((p, i, arr) => p !== '' || (i > 0 && i < arr.length - 1))
    let phone = ''
    const rest = []
    for (const p of parts) {
      const np = normalizePhone(p)
      if (!phone && validPhone(np) && /\d{6,}/.test(np)) phone = np
      else rest.push(p)
    }
    const name = cleanStr(rest[0] || '', 40)
    const org = cleanStr(rest.slice(1).join(' ') || '', 80)
    if (!name) {
      errors.push({ line: idx + 1, text: raw.slice(0, 80), reason: '缺少姓名' })
      return
    }
    if (!phone) {
      errors.push({ line: idx + 1, text: raw.slice(0, 80), reason: '缺少手机号' })
      return
    }
    if (!validPhone(phone)) {
      errors.push({ line: idx + 1, text: raw.slice(0, 80), reason: '手机号格式不正确' })
      return
    }
    items.push({ name, org, phone })
  })
  return { items, errors }
}

function normKeyPart(s) {
  return String(s || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()
}

/**
 * 多份名单合并预览：对照现有名单 + 各份之间去重。
 * @param {{name:string,org?:string,phone?:string}[]} existing 现有名单
 * @param {string[]} texts 多份名单文本
 * @returns {{added:number, duplicates:number, parsed:number,
 *            addedItems:object[], duplicateItems:object[], suspectItems:object[],
 *            errors:object[], perSource:object[]}}
 */
export function mergeRosterPreview(existing, texts) {
  const base = Array.isArray(existing) ? existing : []
  const seenPhones = new Set(base.map((r) => normalizePhone(r.phone)).filter(Boolean))
  const seenNameOrg = new Set(
    base.filter((r) => r.name && r.org).map((r) => `${normKeyPart(r.name)}|${normKeyPart(r.org)}`),
  )
  const addedItems = []
  const duplicateItems = []
  const suspectItems = []
  const errors = []
  const perSource = []
  let parsed = 0

  ;(Array.isArray(texts) ? texts : []).forEach((text, si) => {
    const { items, errors: errs } = parseRosterText(text)
    errs.forEach((e) => errors.push({ ...e, source: si + 1 }))
    let added = 0
    let duplicates = 0
    for (const item of items) {
      parsed += 1
      if (seenPhones.has(item.phone)) {
        duplicates += 1
        duplicateItems.push({ ...item, source: si + 1 })
        continue
      }
      const nameOrgKey = item.org ? `${normKeyPart(item.name)}|${normKeyPart(item.org)}` : ''
      if (nameOrgKey && seenNameOrg.has(nameOrgKey)) {
        suspectItems.push({ ...item, source: si + 1 })
      }
      seenPhones.add(item.phone)
      if (nameOrgKey) seenNameOrg.add(nameOrgKey)
      added += 1
      addedItems.push({ ...item, source: si + 1 })
    }
    perSource.push({ source: si + 1, parsed: items.length, added, duplicates, errors: errs.length })
  })

  return {
    added: addedItems.length,
    duplicates: duplicateItems.length,
    parsed,
    addedItems,
    duplicateItems,
    suspectItems,
    errors,
    perSource,
  }
}
