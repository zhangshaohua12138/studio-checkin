/* 接口封装：全部走相对路径，部署在任意子路径（如 /checkin/）下都能用。
   密钥只在登录时发给服务端校验，前端不保存密钥、包里也没有密钥；
   本地只存服务端签发的会话令牌。 */

const TOKEN_KEY = 'studio-checkin-session'

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}
export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch { /* 隐私模式等场景下忽略，会话只活在本次页面 */ }
}

function apiUrl(path) {
  // 以当前页面目录为基准：/checkin/ + api/... → /checkin/api/...
  return new URL(`api/${path.replace(/^\/+/, '')}`, window.location.href).toString()
}

/** 当前部署目录的完整地址（去掉 index.html），用于拼签到链接。 */
export function appBaseUrl() {
  const url = new URL(window.location.href)
  url.hash = ''
  url.search = ''
  url.pathname = url.pathname.replace(/index\.html$/, '')
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return url.toString()
}
export function signUrl(token) {
  return `${appBaseUrl()}#/s/${token}`
}

export class ApiError extends Error {
  constructor(status, data) {
    super(data?.message || `请求失败（${status}）`)
    this.status = status
    this.code = data?.code || ''
    this.data = data || {}
  }
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`
  let res
  try {
    res = await fetch(apiUrl(path), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, { message: '网络连接失败，请检查网络后重试。' })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && auth) setToken('')
    throw new ApiError(res.status, data)
  }
  return data
}

export const api = {
  login: (key) => request('admin/login', { method: 'POST', body: { key }, auth: false }),
  logout: () => request('admin/logout', { method: 'POST', body: {} }),
  me: () => request('admin/me'),
  listEvents: () => request('admin/events'),
  createEvent: (payload) => request('admin/events', { method: 'POST', body: payload }),
  updateEvent: (id, payload) =>
    request(`admin/events/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteEvent: (id) => request(`admin/events/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  regenerateToken: (id) =>
    request(`admin/events/${encodeURIComponent(id)}/regenerate-token`, { method: 'POST', body: {} }),
  listCheckins: (id, q = '') =>
    request(`admin/events/${encodeURIComponent(id)}/checkins${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  deleteCheckin: (id, cid) =>
    request(`admin/events/${encodeURIComponent(id)}/checkins/${encodeURIComponent(cid)}`, { method: 'DELETE' }),
  listRoster: (id) => request(`admin/events/${encodeURIComponent(id)}/roster`),
  importRoster: (id, text) =>
    request(`admin/events/${encodeURIComponent(id)}/roster/import`, { method: 'POST', body: { text } }),
  deleteRosterItem: (id, rid) =>
    request(`admin/events/${encodeURIComponent(id)}/roster/${encodeURIComponent(rid)}`, { method: 'DELETE' }),
  clearRoster: (id) => request(`admin/events/${encodeURIComponent(id)}/roster`, { method: 'DELETE' }),
  publicEvent: (token) => request(`public/events/${encodeURIComponent(token)}`, { auth: false }),
  checkin: (token, payload) =>
    request(`public/events/${encodeURIComponent(token)}/checkin`, { method: 'POST', body: payload, auth: false }),

  /** 导出 CSV：带鉴权头拉取后触发下载。 */
  async exportCsv(id, q = '') {
    const path = `admin/events/${encodeURIComponent(id)}/export.csv${q ? `?q=${encodeURIComponent(q)}` : ''}`
    const res = await fetch(apiUrl(path), {
      headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new ApiError(res.status, data)
    }
    const blob = await res.blob()
    const disposition = res.headers.get('Content-Disposition') || ''
    const m = disposition.match(/filename\*=UTF-8''([^;]+)/)
    const filename = m ? decodeURIComponent(m[1]) : '签到记录.csv'
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
}

export function fmtDateTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
export function fmtTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
