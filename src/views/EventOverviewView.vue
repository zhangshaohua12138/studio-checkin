<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { CircleCheck, Edit, Refresh, Tickets, UserFilled, Warning } from '@element-plus/icons-vue'
import { api, fmtDateTime, signUrl } from '../api.js'
import QrCard from '../components/QrCard.vue'
import EventFormDialog from '../components/EventFormDialog.vue'

const props = defineProps({ eventId: { type: String, required: true } })
const emit = defineEmits(['navigate', 'unauthorized', 'event-updated'])

const event = ref(null)
const loading = ref(false)
const dialogOpen = ref(false)
let timer = null

const url = computed(() => (event.value ? signUrl(event.value.token) : ''))
const rateText = computed(() =>
  event.value?.stats.rate === null || event.value?.stats.rate === undefined
    ? '—'
    : `${event.value.stats.rate}%`,
)

async function load(silent = false) {
  if (!silent) loading.value = true
  try {
    const data = await api.listEvents()
    const found = data.events.find((e) => e.id === props.eventId)
    if (!found) {
      ElMessage.error('活动不存在，可能已被删除')
      emit('navigate', 'events')
      return
    }
    event.value = found
    emit('event-updated', found)
  } catch (e) {
    if (e.status === 401) emit('unauthorized')
    else if (!silent) ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  load()
  timer = setInterval(() => {
    if (!document.hidden) load(true)
  }, 5000)
})
onBeforeUnmount(() => clearInterval(timer))

async function toggle() {
  const next = event.value.status === 'open' ? 'closed' : 'open'
  try {
    const data = await api.updateEvent(event.value.id, { ...event.value, status: next })
    event.value = data.event
    emit('event-updated', data.event)
    ElMessage.success(next === 'open' ? '签到已开启，扫码即可签到' : '签到已关闭')
  } catch (e) {
    ElMessage.error(e.message)
  }
}

async function regenerate() {
  try {
    await ElMessageBox.confirm(
      '更换后，旧二维码和旧链接立即失效，需要重新下载/打印新二维码。确定更换吗？',
      '更换签到链接',
      { type: 'warning', confirmButtonText: '确定更换', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    const data = await api.regenerateToken(event.value.id)
    event.value = data.event
    ElMessage.success('签到链接已更换，请使用新二维码')
  } catch (e) {
    ElMessage.error(e.message)
  }
}
</script>

<template>
  <div v-loading="loading">
    <template v-if="event">
      <div class="stat-grid">
        <div class="stat-card">
          <span class="stat-icon pink"><el-icon><Tickets /></el-icon></span>
          <div><div class="stat-value">{{ event.stats.checkinCount }}</div><div class="stat-label">已签到人数</div></div>
        </div>
        <div class="stat-card">
          <span class="stat-icon orange"><el-icon><UserFilled /></el-icon></span>
          <div><div class="stat-value">{{ event.stats.rosterCount }}</div><div class="stat-label">预导入名单</div></div>
        </div>
        <div class="stat-card">
          <span class="stat-icon green"><el-icon><CircleCheck /></el-icon></span>
          <div><div class="stat-value">{{ rateText }}</div><div class="stat-label">名单签到率</div></div>
        </div>
        <div class="stat-card">
          <span class="stat-icon blue"><el-icon><Warning /></el-icon></span>
          <div>
            <div class="stat-value" style="font-size: 20px">{{ event.status === 'open' ? '开启中' : '已关闭' }}</div>
            <div class="stat-label">{{ event.mode === 'roster' ? '名单内签到' : '自由签到' }}</div>
          </div>
        </div>
      </div>

      <div class="overview-grid">
        <el-card>
          <template #header><span class="sec-title">签到二维码</span></template>
          <el-alert
            v-if="event.status !== 'open'"
            type="warning"
            :closable="false"
            show-icon
            title="签到当前已关闭，扫码会提示无法签到。开启后再投放二维码。"
            style="margin-bottom: 16px"
          />
          <el-alert
            v-else-if="event.mode === 'roster' && event.stats.rosterCount === 0"
            type="warning"
            :closable="false"
            show-icon
            title="本场是名单内签到，但名单还是空的，请先到「预导入名单」导入。"
            style="margin-bottom: 16px"
          />
          <QrCard :url="url" :title="event.name" :subtitle="event.location ? `${event.location} · 请扫码签到` : '请用手机扫码完成签到'" />
        </el-card>

        <el-card>
          <template #header>
            <div class="card-head">
              <span class="sec-title">活动信息</span>
              <el-button size="small" :icon="Edit" @click="dialogOpen = true">编辑</el-button>
            </div>
          </template>
          <el-descriptions :column="1" border>
            <el-descriptions-item label="活动名称">{{ event.name }}</el-descriptions-item>
            <el-descriptions-item label="地点">{{ event.location || '—' }}</el-descriptions-item>
            <el-descriptions-item label="开始时间">{{ fmtDateTime(event.startAt) }}</el-descriptions-item>
            <el-descriptions-item label="结束时间">{{ fmtDateTime(event.endAt) }}</el-descriptions-item>
            <el-descriptions-item label="签到模式">
              {{ event.mode === 'roster' ? '名单内签到（手机号须与报名一致）' : '自由签到（同手机号防重复）' }}
            </el-descriptions-item>
            <el-descriptions-item label="活动说明">{{ event.description || '—' }}</el-descriptions-item>
          </el-descriptions>
          <div class="actions">
            <el-button :type="event.status === 'open' ? 'warning' : 'success'" @click="toggle">
              {{ event.status === 'open' ? '关闭签到' : '开启签到' }}
            </el-button>
            <el-button @click="emit('navigate', 'records')">查看签到记录</el-button>
            <el-button @click="emit('navigate', 'roster')">预导入名单</el-button>
            <el-button :icon="Refresh" @click="regenerate">更换链接</el-button>
          </div>
          <p class="muted small tip">
            签到链接含不可猜的随机 token，不要把链接发到公开渠道；如已泄露，点「更换链接」使旧二维码失效。
            本页数据每 5 秒自动刷新。
          </p>
        </el-card>
      </div>

      <EventFormDialog v-model="dialogOpen" :event="event" @saved="load()" />
    </template>
  </div>
</template>

<style scoped>
.overview-grid {
  display: grid;
  grid-template-columns: minmax(min(340px, 100%), 5fr) minmax(min(320px, 100%), 7fr);
  gap: 18px;
  align-items: stretch;
}
.overview-grid > .el-card {
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.overview-grid :deep(.el-card__body) {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.overview-grid :deep(.qr-card) { margin: auto 0; }
@media (max-width: 980px) {
  .overview-grid { grid-template-columns: 1fr; }
  .overview-grid > .el-card { height: auto; }
}
.card-head { display: flex; align-items: center; justify-content: space-between; }
.actions { margin-top: auto; padding-top: 16px; display: flex; flex-wrap: wrap; gap: 10px; }
.tip { margin-top: 14px; line-height: 1.7; }
</style>
