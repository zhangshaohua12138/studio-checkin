<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Calendar, CircleCheck, Plus, Refresh, Tickets, UserFilled } from '@element-plus/icons-vue'
import { api, fmtDateTime } from '../api.js'
import EventFormDialog from '../components/EventFormDialog.vue'

const emit = defineEmits(['open-event', 'unauthorized'])

const events = ref([])
const loading = ref(false)
const keyword = ref('')
const dialogOpen = ref(false)
const editing = ref(null)

const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (!q) return events.value
  return events.value.filter(
    (e) => e.name.toLowerCase().includes(q) || (e.location || '').toLowerCase().includes(q),
  )
})
const totals = computed(() => ({
  events: events.value.length,
  open: events.value.filter((e) => e.status === 'open').length,
  checkins: events.value.reduce((s, e) => s + e.stats.checkinCount, 0),
  roster: events.value.reduce((s, e) => s + e.stats.rosterCount, 0),
}))

async function load() {
  loading.value = true
  try {
    const data = await api.listEvents()
    events.value = data.events
  } catch (e) {
    if (e.status === 401) emit('unauthorized')
    else ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
onMounted(load)

function create() {
  editing.value = null
  dialogOpen.value = true
}
function edit(ev) {
  editing.value = ev
  dialogOpen.value = true
}
async function onSaved(ev) {
  await load()
  if (!editing.value) emit('open-event', ev) // 新建后直接进概览拿二维码
}
async function toggle(ev) {
  const next = ev.status === 'open' ? 'closed' : 'open'
  try {
    await api.updateEvent(ev.id, { ...ev, status: next })
    ElMessage.success(next === 'open' ? '签到已开启' : '签到已关闭')
    await load()
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function remove(ev) {
  try {
    await ElMessageBox.confirm(
      `删除活动「${ev.name}」后，其签到记录（${ev.stats.checkinCount} 条）与名单将一并删除，无法恢复。确定删除吗？`,
      '删除活动',
      { type: 'warning', confirmButtonText: '确定删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await api.deleteEvent(ev.id)
    ElMessage.success('活动已删除')
    await load()
  } catch (e) {
    ElMessage.error(e.message)
  }
}
</script>

<template>
  <div>
    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-icon blue"><el-icon><Calendar /></el-icon></span>
        <div><div class="stat-value">{{ totals.events }}</div><div class="stat-label">活动总数</div></div>
      </div>
      <div class="stat-card">
        <span class="stat-icon green"><el-icon><CircleCheck /></el-icon></span>
        <div><div class="stat-value">{{ totals.open }}</div><div class="stat-label">签到开启中</div></div>
      </div>
      <div class="stat-card">
        <span class="stat-icon pink"><el-icon><Tickets /></el-icon></span>
        <div><div class="stat-value">{{ totals.checkins }}</div><div class="stat-label">累计签到人次</div></div>
      </div>
      <div class="stat-card">
        <span class="stat-icon orange"><el-icon><UserFilled /></el-icon></span>
        <div><div class="stat-value">{{ totals.roster }}</div><div class="stat-label">预导入名单人数</div></div>
      </div>
    </div>

    <el-card>
      <template #header>
        <div class="card-head">
          <span class="sec-title">活动列表</span>
          <div class="head-actions">
            <el-input v-model="keyword" placeholder="搜索活动名称 / 地点" clearable style="width: 220px" />
            <el-button :icon="Refresh" @click="load">刷新</el-button>
            <el-button type="primary" :icon="Plus" @click="create">新建活动</el-button>
          </div>
        </div>
      </template>

      <el-table v-loading="loading" :data="filtered">
        <template #empty>
          <el-empty description="还没有活动，创建第一场开始签到" :image-size="72">
            <el-button type="primary" :icon="Plus" @click="create">新建活动</el-button>
          </el-empty>
        </template>
        <el-table-column label="活动" min-width="220">
          <template #default="{ row }">
            <button type="button" class="event-name" @click="emit('open-event', row)">{{ row.name }}</button>
            <div class="muted small">
              {{ row.location || '未填地点' }}
              <template v-if="row.startAt"> · {{ fmtDateTime(row.startAt) }}</template>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="模式" width="120">
          <template #default="{ row }">
            <el-tag :type="row.mode === 'roster' ? 'warning' : 'success'" effect="light">
              {{ row.mode === 'roster' ? '名单内签到' : '自由签到' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="row.status === 'open' ? 'success' : 'info'" effect="light">
              {{ row.status === 'open' ? '开启中' : '已关闭' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="签到 / 名单" width="150">
          <template #default="{ row }">
            <strong>{{ row.stats.checkinCount }}</strong>
            <span class="muted"> / {{ row.stats.rosterCount }}</span>
            <span v-if="row.stats.rate !== null" class="muted small">（{{ row.stats.rate }}%）</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="336" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="emit('open-event', row)">概览 / 二维码</el-button>
            <el-button link type="primary" @click="edit(row)">编辑</el-button>
            <el-button link :type="row.status === 'open' ? 'warning' : 'success'" @click="toggle(row)">
              {{ row.status === 'open' ? '关闭签到' : '开启签到' }}
            </el-button>
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <EventFormDialog v-model="dialogOpen" :event="editing" @saved="onSaved" />
  </div>
</template>

<style scoped>
.card-head {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}
.head-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.head-actions .el-button { white-space: nowrap; flex: none; }
@media (max-width: 640px) {
  .head-actions { width: 100%; }
  .head-actions .el-input { flex: 1 1 180px; width: auto !important; }
}
.event-name {
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  font-weight: 700;
  color: #1d2b3a;
  cursor: pointer;
  text-align: left;
}
.event-name:hover { color: #2f7bff; }
</style>
