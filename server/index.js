#!/usr/bin/env node
/**
 * 扫码签到后端 —— Node 原生 http，零第三方依赖。
 *
 * 环境变量：
 *   PORT        监听端口，默认 8102
 *   HOST        监听地址，默认 127.0.0.1（只给本机反代；直连测试可设 0.0.0.0）
 *   ACCESS_KEY  管理密钥（服务端校验，前端包里没有）。未设置时随机生成并打印到日志，
 *               正式部署必须注入固定值，否则每次重启密钥都会变。
 *   DATA_FILE   JSON 数据文件，默认 <项目根>/data/db.json
 *   BASE_PATH   部署子路径，如 /checkin。反代若已剥掉前缀可不设；设了则两种都兼容。
 *   SESSION_DAYS 登录会话有效天数，默认 7
 *
 * 部署形态：本进程同时托管前端 dist/ 静态文件与 /api 接口，
 * 反代把 https://<域名>/checkin/ 转到 http://127.0.0.1:8102/ 即可。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist')

const PORT = Number(process.env.PORT || 8102)
const HOST = process.env.HOST || '127.0.0.1'
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '')
const DATA_FILE = process.env.DATA_FILE
  ? path.resolve(process.env.DATA_FILE)
  : path.join(ROOT, 'data', 'db.json')
const SESSION_MS = Math.max(1, Number(process.env.SESSION_DAYS || 7)) * 24 * 3600 * 1000

let ACCESS_KEY = process.env.ACCESS_KEY || ''
if (!ACCESS_KEY) {
  ACCESS_KEY = crypto.randomBytes(12).toString('base64url')
  console.warn('[checkin] 警告：未设置 ACCESS_KEY，已随机生成本次运行的密钥（重启即变）：')
  console.warn(`[checkin]   ACCESS_KEY=${ACCESS_KEY}`)
  console.warn('[checkin] 正式部署请通过环境变量注入固定密钥。')
}

/* ------------------------------------------------------------------ 数据层 */

function emptyDb() {
  return { version: 1, events: [] }
}

function loadDb() {
  if (!fs.existsSync(DATA_FILE)) return emptyDb()
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
    if (!parsed || !Array.isArray(parsed.events)) throw new Error('数据结构不对')
    return parsed
  } catch (err) {
    // 主文件损坏：先留证，再依次尝试备份轮转文件
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const corrupt = `${DATA_FILE}.corrupt-${stamp}`
    try { fs.renameSync(DATA_FILE, corrupt) } catch { /* ignore */ }
    console.error(`[checkin] 数据文件损坏（${err.message}），已改名保留：${corrupt}`)
    for (let i = 1; i <= 5; i++) {
      const bak = `${DATA_FILE}.bak.${i}`
      if (!fs.existsSync(bak)) continue
      try {
        const parsed = JSON.parse(fs.readFileSync(bak, 'utf8'))
        if (parsed && Array.isArray(parsed.events)) {
          console.error(`[checkin] 已从备份恢复：${bak}`)
          return parsed
        }
      } catch { /* 继续试下一份 */ }
    }
    console.error('[checkin] 无可用备份，以空数据启动。')
    return emptyDb()
  }
}

const db = loadDb()

let lastBackupAt = 0
function rotateBackups() {
  // 备份轮转最多每 10 秒一次，避免签到高峰时频繁拷贝；原子写本身每次都做。
  const now = Date.now()
  if (now - lastBackupAt < 10_000) return
  if (!fs.existsSync(DATA_FILE)) return
  lastBackupAt = now
  try {
    for (let i = 5; i >= 2; i--) {
      const src = `${DATA_FILE}.bak.${i - 1}`
      if (fs.existsSync(src)) fs.renameSync(src, `${DATA_FILE}.bak.${i}`)
    }
    fs.copyFileSync(DATA_FILE, `${DATA_FILE}.bak.1`)
  } catch (err) {
    console.error('[checkin] 备份轮转失败：', err.message)
  }
}

function saveDb() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
  rotateBackups()
  const tmp = `${DATA_FILE}.tmp-${process.pid}`
  const payload = JSON.stringify(db, null, 2)
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, payload)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, DATA_FILE) // 同目录 rename 是原子替换
}

// 从备份恢复后主文件不存在：立即落盘一份，避免下次启动再走恢复流程
if (!fs.existsSync(DATA_FILE) && db.events.length) {
  try { saveDb() } catch (err) { console.error('[checkin] 恢复落盘失败：', err.message) }
}

/* ------------------------------------------------------------------ 工具 */

const nowIso = () => new Date().toISOString()
const uid = () => crypto.randomBytes(9).toString('base64url')
const eventToken = () => crypto.randomBytes(18).toString('base64url') // 144bit，不可猜

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest()
}
function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b))
}
function cleanStr(v, max) {
  if (typeof v !== 'string') return ''
  return v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max)
}
function normalizePhone(v) {
  return String(v || '').replace(/[\s\-()]/g, '').replace(/^\+86/, '')
}
function validPhone(phone) {
  return /^1[3-9]\d{9}$/.test(phone) || /^\+?\d{6,15}$/.test(phone)
}
function fmtTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/* ------------------------------------------------------------------ 会话 */

const sessions = new Map() // sha256(token) hex -> expiresAt
function createSession() {
  const token = crypto.randomBytes(32).toString('base64url')
  sessions.set(sha256(token).toString('hex'), Date.now() + SESSION_MS)
  return token
}
function checkSession(req) {
  const auth = req.headers.authorization || ''
  const m = auth.match(/^Bearer\s+(.+)$/i)
  if (!m) return false
  const key = sha256(m[1].trim()).toString('hex')
  const exp = sessions.get(key)
  if (!exp) return false
  if (exp < Date.now()) {
    sessions.delete(key)
    return false
  }
  return true
}
function dropSession(req) {
  const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)
  if (m) sessions.delete(sha256(m[1].trim()).toString('hex'))
}

/* ------------------------------------------------------------------ 限流 */

const buckets = new Map() // key -> {count, resetAt}
function rateLimit(key, limit, windowMs) {
  const now = Date.now()
  let b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs }
    buckets.set(key, b)
  }
  b.count += 1
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k)
  }
  return b.count <= limit
}
function clientIp(req) {
  // 只在本机反代场景下信任 X-Forwarded-For 的第一段；直连时该头可伪造，
  // 但限流是防刷的软措施，且管理接口另有密钥校验，可接受。
  const xff = req.headers['x-forwarded-for']
  if (typeof xff === 'string' && xff) return xff.split(',')[0].trim()
  return req.socket.remoteAddress || 'unknown'
}

/* ------------------------------------------------------------------ HTTP 基础 */

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}
function sendError(res, status, code, message, extra = {}) {
  sendJson(res, status, { ok: false, code, message, ...extra })
}

const MAX_BODY = 2 * 1024 * 1024
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(Object.assign(new Error('JSON 格式不正确'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; base-uri 'self'; form-action 'self'",
  )
}

/* ------------------------------------------------------------------ 领域逻辑 */

function eventStats(ev) {
  const rosterCount = ev.roster.length
  const checkinCount = ev.checkins.length
  const rosterChecked = ev.checkins.filter((c) => c.rosterId).length
  return {
    rosterCount,
    checkinCount,
    rosterChecked,
    rate: rosterCount ? Math.round((rosterChecked / rosterCount) * 1000) / 10 : null,
  }
}
function publicEvent(ev) {
  return {
    id: ev.id,
    token: ev.token,
    name: ev.name,
    description: ev.description,
    location: ev.location,
    startAt: ev.startAt,
    endAt: ev.endAt,
    mode: ev.mode,
    status: ev.status,
    createdAt: ev.createdAt,
    updatedAt: ev.updatedAt,
    stats: eventStats(ev),
  }
}
function findEvent(id) {
  return db.events.find((e) => e.id === id)
}
function findEventByToken(token) {
  return db.events.find((e) => e.token === token)
}

function parseEventInput(body, base = {}) {
  const name = cleanStr(body.name ?? base.name, 80)
  if (!name) return { error: '活动名称不能为空' }
  const mode = body.mode ?? base.mode ?? 'free'
  if (!['free', 'roster'].includes(mode)) return { error: '签到模式不正确' }
  const status = body.status ?? base.status ?? 'open'
  if (!['open', 'closed'].includes(status)) return { error: '活动状态不正确' }
  const startAt = cleanStr(body.startAt ?? base.startAt ?? '', 40)
  const endAt = cleanStr(body.endAt ?? base.endAt ?? '', 40)
  if (startAt && Number.isNaN(Date.parse(startAt))) return { error: '开始时间格式不正确' }
  if (endAt && Number.isNaN(Date.parse(endAt))) return { error: '结束时间格式不正确' }
  if (startAt && endAt && Date.parse(endAt) < Date.parse(startAt)) {
    return { error: '结束时间不能早于开始时间' }
  }
  return {
    value: {
      name,
      description: cleanStr(body.description ?? base.description ?? '', 500),
      location: cleanStr(body.location ?? base.location ?? '', 120),
      startAt,
      endAt,
      mode,
      status,
    },
  }
}

/** 解析粘贴导入的名单：一行一人，列分隔支持 Tab / 逗号 / 中文逗号 / 分号 / 多空格。
 *  列顺序：姓名, 单位, 手机号（单位可空）。也兼容只有姓名+手机号。 */
function parseRosterText(text) {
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
    // 手机号可能在任意一列：先抽出来，剩下的第一列姓名、第二列单位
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
      // 名单以手机号为身份标识（名单内签到靠它匹配、防重复），缺手机号的行不收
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

function csvEscape(v) {
  const s = String(v ?? '')
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/* ------------------------------------------------------------------ 路由 */

async function handleApi(req, res, pathname, query) {
  const method = req.method
  const ip = clientIp(req)

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'studio-checkin', time: nowIso() })
  }

  /* ---- 公开签到 ---- */
  const pubMatch = pathname.match(/^\/api\/public\/events\/([^/]+)(\/checkin)?$/)
  if (pubMatch) {
    const token = decodeURIComponent(pubMatch[1])
    const ev = findEventByToken(token)
    if (!ev) return sendError(res, 404, 'EVENT_NOT_FOUND', '签到链接不存在或已失效，请确认二维码是否正确。')
    if (method === 'GET' && !pubMatch[2]) {
      return sendJson(res, 200, {
        ok: true,
        event: {
          name: ev.name,
          description: ev.description,
          location: ev.location,
          startAt: ev.startAt,
          endAt: ev.endAt,
          mode: ev.mode,
          status: ev.status,
          checkinCount: ev.checkins.length,
        },
      })
    }
    if (method === 'POST' && pubMatch[2]) {
      if (!rateLimit(`checkin:${ip}`, 30, 60_000)) {
        return sendError(res, 429, 'RATE_LIMITED', '操作太频繁，请稍后再试。')
      }
      const body = await readBody(req)
      const name = cleanStr(body.name, 40)
      const org = cleanStr(body.org, 80)
      const phone = normalizePhone(body.phone)
      if (!name) return sendError(res, 400, 'INVALID_INPUT', '请填写姓名。')
      if (!phone || !validPhone(phone)) return sendError(res, 400, 'INVALID_INPUT', '请填写正确的手机号。')
      if (ev.status !== 'open') {
        return sendError(res, 403, 'EVENT_CLOSED', '本场签到尚未开启或已经结束，如有疑问请联系现场工作人员。')
      }

      let rosterEntry = null
      if (ev.mode === 'roster') {
        rosterEntry =
          ev.roster.find((r) => r.phone && r.phone === phone) ||
          ev.roster.find((r) => !r.phone && r.name === name) ||
          null
        if (!rosterEntry) {
          const nameExists = ev.roster.some((r) => r.name === name)
          return sendError(
            res,
            403,
            'NOT_ON_ROSTER',
            nameExists
              ? '名单中有同名记录，但手机号与报名时不一致，请核对后重试，或联系现场工作人员。'
              : '未在预报名名单中找到您，本场为名单内签到。如需现场登记，请联系工作人员。',
          )
        }
        const dupByRoster = ev.checkins.find((c) => c.rosterId === rosterEntry.id)
        if (dupByRoster) {
          return sendError(res, 409, 'ALREADY_CHECKED_IN', '您已经签到过了，无需重复签到。', {
            checkin: { name: dupByRoster.name, checkedAt: dupByRoster.checkedAt },
          })
        }
      }
      const dupByPhone = ev.checkins.find((c) => c.phone === phone)
      if (dupByPhone) {
        return sendError(res, 409, 'ALREADY_CHECKED_IN', '该手机号已经签到过了，无需重复签到。', {
          checkin: { name: dupByPhone.name, checkedAt: dupByPhone.checkedAt },
        })
      }

      const record = {
        id: uid(),
        name: rosterEntry ? rosterEntry.name : name,
        org: org || (rosterEntry ? rosterEntry.org : ''),
        phone,
        rosterId: rosterEntry ? rosterEntry.id : null,
        source: 'qr',
        checkedAt: nowIso(),
      }
      ev.checkins.push(record)
      ev.updatedAt = nowIso()
      saveDb()
      return sendJson(res, 201, {
        ok: true,
        message: '签到成功',
        checkin: { name: record.name, org: record.org, checkedAt: record.checkedAt },
        event: { name: ev.name },
        checkinCount: ev.checkins.length,
      })
    }
    return sendError(res, 405, 'METHOD_NOT_ALLOWED', '方法不允许')
  }

  /* ---- 管理端 ---- */
  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!rateLimit(`login:${ip}`, 10, 5 * 60_000)) {
      return sendError(res, 429, 'RATE_LIMITED', '登录尝试太频繁，请 5 分钟后再试。')
    }
    const body = await readBody(req)
    const key = typeof body.key === 'string' ? body.key : ''
    if (!key || !safeEqual(key, ACCESS_KEY)) {
      return sendError(res, 401, 'INVALID_KEY', '密钥不正确，请重新输入。')
    }
    return sendJson(res, 200, { ok: true, token: createSession(), expiresInDays: SESSION_MS / 86400000 })
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!rateLimit(`admin:${ip}`, 600, 60_000)) {
      return sendError(res, 429, 'RATE_LIMITED', '请求太频繁，请稍后再试。')
    }
    if (!checkSession(req)) {
      return sendError(res, 401, 'UNAUTHORIZED', '登录已过期，请重新输入密钥。')
    }
    if (pathname === '/api/admin/logout' && method === 'POST') {
      dropSession(req)
      return sendJson(res, 200, { ok: true })
    }
    if (pathname === '/api/admin/me' && method === 'GET') {
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/admin/events' && method === 'GET') {
      const list = [...db.events]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(publicEvent)
      return sendJson(res, 200, { ok: true, events: list })
    }
    if (pathname === '/api/admin/events' && method === 'POST') {
      const body = await readBody(req)
      const { value, error } = parseEventInput(body)
      if (error) return sendError(res, 400, 'INVALID_INPUT', error)
      const ev = {
        id: uid(),
        token: eventToken(),
        ...value,
        roster: [],
        checkins: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      }
      db.events.push(ev)
      saveDb()
      return sendJson(res, 201, { ok: true, event: publicEvent(ev) })
    }

    const evMatch = pathname.match(/^\/api\/admin\/events\/([^/]+)(?:\/(.+))?$/)
    if (evMatch) {
      const ev = findEvent(decodeURIComponent(evMatch[1]))
      if (!ev) return sendError(res, 404, 'EVENT_NOT_FOUND', '活动不存在。')
      const sub = evMatch[2] || ''

      if (!sub && method === 'GET') {
        return sendJson(res, 200, { ok: true, event: publicEvent(ev) })
      }
      if (!sub && (method === 'PUT' || method === 'PATCH')) {
        const body = await readBody(req)
        const { value, error } = parseEventInput(body, ev)
        if (error) return sendError(res, 400, 'INVALID_INPUT', error)
        Object.assign(ev, value, { updatedAt: nowIso() })
        saveDb()
        return sendJson(res, 200, { ok: true, event: publicEvent(ev) })
      }
      if (!sub && method === 'DELETE') {
        db.events = db.events.filter((e) => e.id !== ev.id)
        saveDb()
        return sendJson(res, 200, { ok: true })
      }
      if (sub === 'regenerate-token' && method === 'POST') {
        ev.token = eventToken()
        ev.updatedAt = nowIso()
        saveDb()
        return sendJson(res, 200, { ok: true, event: publicEvent(ev) })
      }

      if (sub === 'checkins' && method === 'GET') {
        const q = (query.get('q') || '').trim().toLowerCase()
        let list = [...ev.checkins].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
        if (q) {
          list = list.filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              c.org.toLowerCase().includes(q) ||
              c.phone.includes(q),
          )
        }
        return sendJson(res, 200, { ok: true, checkins: list, stats: eventStats(ev) })
      }
      const delCheckin = sub.match(/^checkins\/([^/]+)$/)
      if (delCheckin && method === 'DELETE') {
        const before = ev.checkins.length
        ev.checkins = ev.checkins.filter((c) => c.id !== decodeURIComponent(delCheckin[1]))
        if (ev.checkins.length === before) return sendError(res, 404, 'NOT_FOUND', '记录不存在。')
        ev.updatedAt = nowIso()
        saveDb()
        return sendJson(res, 200, { ok: true, stats: eventStats(ev) })
      }
      if (sub === 'export.csv' && method === 'GET') {
        const q = (query.get('q') || '').trim().toLowerCase()
        let list = [...ev.checkins].sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
        if (q) {
          list = list.filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              c.org.toLowerCase().includes(q) ||
              c.phone.includes(q),
          )
        }
        const rows = [
          ['序号', '姓名', '单位', '手机号', '签到时间', '来源', '名单内'],
          ...list.map((c, i) => [
            i + 1,
            c.name,
            c.org,
            c.phone,
            fmtTime(c.checkedAt),
            c.source === 'qr' ? '扫码' : c.source,
            c.rosterId ? '是' : '否',
          ]),
        ]
        const csv = '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n'
        const filename = `${ev.name.replace(/[\\/:*?"<>|]/g, '_')}-签到记录.csv`
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          'Cache-Control': 'no-store',
        })
        return res.end(csv)
      }

      if (sub === 'roster' && method === 'GET') {
        const checkedIds = new Set(ev.checkins.map((c) => c.rosterId).filter(Boolean))
        const list = ev.roster.map((r) => ({ ...r, checkedIn: checkedIds.has(r.id) }))
        return sendJson(res, 200, { ok: true, roster: list, stats: eventStats(ev) })
      }
      if (sub === 'roster/import' && method === 'POST') {
        const body = await readBody(req)
        let items = []
        let errors = []
        if (Array.isArray(body.items)) {
          items = body.items.map((it) => ({
            name: cleanStr(it?.name, 40),
            org: cleanStr(it?.org, 80),
            phone: normalizePhone(it?.phone),
          })).filter((it) => it.name)
        } else {
          ;({ items, errors } = parseRosterText(body.text || ''))
        }
        if (!items.length && !errors.length) {
          return sendError(res, 400, 'INVALID_INPUT', '没有可导入的名单，请按「姓名,单位,手机号」一行一人粘贴。')
        }
        let added = 0
        let skipped = 0
        for (const it of items) {
          const dup = ev.roster.some(
            (r) =>
              (it.phone && r.phone === it.phone) ||
              (!it.phone && r.name === it.name && r.org === it.org),
          )
          if (dup) {
            skipped += 1
            continue
          }
          ev.roster.push({ id: uid(), ...it, createdAt: nowIso() })
          added += 1
        }
        ev.updatedAt = nowIso()
        saveDb()
        return sendJson(res, 200, {
          ok: true,
          added,
          skipped,
          errors,
          stats: eventStats(ev),
        })
      }
      if (sub === 'roster' && method === 'DELETE') {
        ev.roster = []
        ev.updatedAt = nowIso()
        saveDb()
        return sendJson(res, 200, { ok: true, stats: eventStats(ev) })
      }
      const delRoster = sub.match(/^roster\/([^/]+)$/)
      if (delRoster && method === 'DELETE') {
        const before = ev.roster.length
        ev.roster = ev.roster.filter((r) => r.id !== decodeURIComponent(delRoster[1]))
        if (ev.roster.length === before) return sendError(res, 404, 'NOT_FOUND', '名单记录不存在。')
        ev.updatedAt = nowIso()
        saveDb()
        return sendJson(res, 200, { ok: true, stats: eventStats(ev) })
      }
    }
    return sendError(res, 404, 'NOT_FOUND', '接口不存在。')
  }

  return sendError(res, 404, 'NOT_FOUND', '接口不存在。')
}

/* ------------------------------------------------------------------ 静态文件 */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

function serveStatic(req, res, pathname) {
  // 手机签到短链 /s/:token → 转 hash 路由（相对跳转，兼容任意子路径部署）
  const signMatch = pathname.match(/^\/s\/([^/]+)\/?$/)
  if (signMatch) {
    res.writeHead(302, { Location: `../#/s/${signMatch[1]}` })
    return res.end()
  }
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  try { rel = decodeURIComponent(rel) } catch { /* keep raw */ }
  const filePath = path.normalize(path.join(DIST, rel))
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403); return res.end('Forbidden')
  }
  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      const ext = path.extname(filePath).toLowerCase()
      const isAsset = rel.startsWith('assets/')
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': isAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      })
      if (req.method === 'HEAD') return res.end()
      return fs.createReadStream(filePath).pipe(res)
    }
    // SPA 回退：非文件路径一律回 index.html（前端 hash 路由接管）
    const indexPath = path.join(DIST, 'index.html')
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' })
      if (req.method === 'HEAD') return res.end()
      return fs.createReadStream(indexPath).pipe(res)
    }
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('前端尚未构建：请先在项目目录执行 npm install && npm run build')
  })
}

/* ------------------------------------------------------------------ 启动 */

const server = http.createServer(async (req, res) => {
  securityHeaders(res)
  try {
    const url = new URL(req.url || '/', 'http://localhost')
    let pathname = url.pathname
    // BASE_PATH 兼容：反代没剥前缀时在这里剥掉
    if (BASE_PATH && (pathname === BASE_PATH || pathname.startsWith(BASE_PATH + '/'))) {
      pathname = pathname.slice(BASE_PATH.length) || '/'
    }
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname, url.searchParams)
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, pathname)
    } else {
      sendError(res, 405, 'METHOD_NOT_ALLOWED', '方法不允许')
    }
  } catch (err) {
    console.error('[checkin] 请求处理出错：', err)
    if (!res.headersSent) {
      sendError(res, err.status || 500, 'SERVER_ERROR', err.status ? err.message : '服务器内部错误，请稍后再试。')
    } else {
      res.end()
    }
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[checkin] 扫码签到服务已启动 http://${HOST}:${PORT}/`)
  console.log(`[checkin] 数据文件：${DATA_FILE}（活动 ${db.events.length} 个）`)
  if (BASE_PATH) console.log(`[checkin] BASE_PATH=${BASE_PATH}`)
})
