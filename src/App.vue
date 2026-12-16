<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import LoginView from './views/LoginView.vue'
import SignView from './views/SignView.vue'
import EventsView from './views/EventsView.vue'
import EventOverviewView from './views/EventOverviewView.vue'
import RecordsView from './views/RecordsView.vue'
import RosterView from './views/RosterView.vue'
import AdminLayout from './layout/AdminLayout.vue'
import { api, getToken, setToken } from './api.js'

/* 路由（hash 模式，部署子路径下不依赖服务端 rewrite）：
   #/s/:token            手机签到页（公开）
   #/events              活动管理
   #/event/:id/overview  活动概览 · 二维码
   #/event/:id/records   签到记录
   #/event/:id/roster    预导入名单
   管理端未登录时先过密钥登录页（服务端校验）。 */

function parseHash() {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const parts = raw.split('/').filter(Boolean)
  if (parts[0] === 's' && parts[1]) return { name: 'sign', token: decodeURIComponent(parts[1]) }
  if (parts[0] === 'event' && parts[1]) {
    const page = ['overview', 'records', 'roster'].includes(parts[2]) ? parts[2] : 'overview'
    return { name: page, eventId: decodeURIComponent(parts[1]) }
  }
  return { name: 'events' }
}

const route = ref(parseHash())
const authed = ref(Boolean(getToken()))
const currentEventName = ref('')

const TITLES = {
  events: '活动管理',
  overview: '活动概览',
  records: '签到记录',
  roster: '预导入名单',
}
const title = computed(() => TITLES[route.value.name] || '扫码签到')

function navigate(page, eventId = route.value.eventId) {
  let hash = '#/events'
  if (page !== 'events' && eventId) hash = `#/event/${encodeURIComponent(eventId)}/${page}`
  if (window.location.hash !== hash) window.location.hash = hash
  else route.value = parseHash()
}

function onHashChange() {
  route.value = parseHash()
  if (route.value.name === 'events') currentEventName.value = ''
}

async function verifySession() {
  if (!getToken()) {
    authed.value = false
    return
  }
  try {
    await api.me()
    authed.value = true
    // 直达/刷新活动子页时补当前活动名（菜单分组与面包屑）
    if (route.value.eventId && !currentEventName.value) {
      const data = await api.listEvents()
      const found = data.events.find((e) => e.id === route.value.eventId)
      if (found) currentEventName.value = found.name
    }
  } catch {
    authed.value = false
  }
}

function onLogin() {
  authed.value = true
  if (route.value.name === 'sign') navigate('events')
}

async function onLogout() {
  try {
    await api.logout()
  } catch { /* 服务端会话可能已过期，本地照样清掉 */ }
  setToken('')
  authed.value = false
  ElMessage.success('已退出登录')
}

function onUnauthorized() {
  setToken('')
  authed.value = false
  ElMessage.warning('登录已过期，请重新输入密钥')
}

function openEvent(ev) {
  currentEventName.value = ev.name
  navigate('overview', ev.id)
}

onMounted(() => {
  // 兼容 /s/:token 形式的直达链接（服务端也会 302 到 hash 版）
  const m = window.location.pathname.match(/\/s\/([^/]+)\/?$/)
  if (m && !window.location.hash) {
    window.location.hash = `#/s/${m[1]}`
  }
  window.addEventListener('hashchange', onHashChange)
  if (route.value.name !== 'sign') verifySession()
})
onBeforeUnmount(() => window.removeEventListener('hashchange', onHashChange))
</script>

<template>
  <SignView v-if="route.name === 'sign'" :key="route.token" :token="route.token" />
  <LoginView v-else-if="!authed" @login="onLogin" />
  <AdminLayout
    v-else
    :active="route.name"
    :title="title"
    :event-id="route.eventId || ''"
    :event-name="currentEventName"
    @navigate="(page) => navigate(page)"
    @logout="onLogout"
  >
    <EventsView v-if="route.name === 'events'" @open-event="openEvent" @unauthorized="onUnauthorized" />
    <EventOverviewView
      v-else-if="route.name === 'overview'"
      :key="route.eventId"
      :event-id="route.eventId"
      @navigate="(page) => navigate(page)"
      @unauthorized="onUnauthorized"
      @event-updated="(ev) => (currentEventName = ev.name)"
    />
    <RecordsView
      v-else-if="route.name === 'records'"
      :key="route.eventId"
      :event-id="route.eventId"
      @unauthorized="onUnauthorized"
    />
    <RosterView
      v-else-if="route.name === 'roster'"
      :key="route.eventId"
      :event-id="route.eventId"
      @unauthorized="onUnauthorized"
    />
  </AdminLayout>
</template>
