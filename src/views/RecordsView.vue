<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { CircleCheck, Download, Refresh, Search, Tickets, UserFilled } from '@element-plus/icons-vue'
import { api, fmtDateTime, fmtTime } from '../api.js'

const props = defineProps({ eventId: { type: String, required: true } })
const emit = defineEmits(['unauthorized'])

const records = ref([])
const stats = ref({ rosterCount: 0, checkinCount: 0, rosterChecked: 0, rate: null })
const loading = ref(false)
const exporting = ref(false)
const keyword = ref('')
const autoRefresh = ref(true)
const lastUpdated = ref('')
const knownIds = ref(new Set())
const freshIds = ref(new Set())
let timer = null
let searchTimer = null

const rateText = computed(() => (stats.value.rate === null ? '—' : `${stats.value.rate}%`))

async function load(silent = false) {
  if (!silent) loading.value = true
  try {
    const data = await api.listCheckins(props.eventId, keyword.value.trim())
    const fresh = new Set()
    if (knownIds.value.size) {
      for (const r of data.checkins) if (!knownIds.value.has(r.id)) fresh.add(r.id)
    }
    records.value = data.checkins
    stats.value = data.stats
    knownIds.value = new Set(data.checkins.map((r) => r.id))
    if (fresh.size) {
      freshIds.value = fresh
      setTimeout(() => (freshIds.value = new Set()), 4000)
    }
    lastUpdated.value = fmtTime(new Date().toISOString())
  } catch (e) {
    if (e.status === 401) emit('unauthorized')
    else if (!silent) ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}

watch(keyword, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => load(), 300)
})

onMounted(() => {
  load()
  timer = setInterval(() => {
    if (autoRefresh.value && !document.hidden) load(true)
  }, 3000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  clearTimeout(searchTimer)
})

async function exportCsv() {
  exporting.value = true
  try {
    await api.exportCsv(props.eventId, keyword.value.trim())
    ElMessage.success('签到记录已导出')
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    exporting.value = false
  }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm(
      `删除「${row.name}」的签到记录后，该手机号可以重新签到。确定删除吗？`,
      '删除签到记录',
      { type: 'warning', confirmButtonText: '确定删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await api.deleteCheckin(props.eventId, row.id)
    ElMessage.success('记录已删除')
    await load()
  } catch (e) {
    ElMessage.error(e.message)
  }
}

function rowClass({ row }) {
  return freshIds.value.has(row.id) ? 'fresh-row' : ''
}
</script>

<template>
  <div>
    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-icon pink"><el-icon><Tickets /></el-icon></span>
        <div><div class="stat-value">{{ stats.checkinCount }}</div><div class="stat-label">已签到人数</div></div>
      </div>
      <div class="stat-card">
        <span class="stat-icon orange"><el-icon><UserFilled /></el-icon></span>
        <div><div class="stat-value">{{ stats.rosterCount }}</div><div class="stat-label">预导入名单</div></div>
      </div>
      <div class="stat-card">
        <span class="stat-icon green"><el-icon><CircleCheck /></el-icon></span>
        <div><div class="stat-value">{{ rateText }}</div><div class="stat-label">名单签到率</div></div>
      </div>
    </div>

    <el-card>
      <template #header>
        <div class="card-head">
          <span class="sec-title">签到记录</span>
          <span class="muted small">
            <span class="live-dot" :class="{ off: !autoRefresh }"></span>
            {{ autoRefresh ? '实时更新中（每 3 秒）' : '已暂停自动刷新' }}
            <template v-if="lastUpdated"> · 上次 {{ lastUpdated }}</template>
          </span>
        </div>
      </template>

      <div class="toolbar">
        <el-input
          v-model="keyword"
          placeholder="搜索姓名 / 单位 / 手机号"
          clearable
          :prefix-icon="Search"
          style="width: min(280px, 100%)"
        />
        <el-switch v-model="autoRefresh" active-text="自动刷新" />
        <span class="spacer"></span>
        <el-button :icon="Refresh" @click="load()">刷新</el-button>
        <el-button type="primary" :icon="Download" :loading="exporting" @click="exportCsv">
          导出 CSV{{ keyword ? '（当前搜索）' : '' }}
        </el-button>
      </div>

      <el-table v-loading="loading" :data="records" :row-class-name="rowClass">
        <template #empty>
          <el-empty description="还没有签到记录，把活动二维码投到大屏或打印出来即可开始" :image-size="72" />
        </template>
        <el-table-column type="index" label="#" width="56" />
        <el-table-column prop="name" label="姓名" min-width="120" />
        <el-table-column prop="org" label="单位" min-width="180">
          <template #default="{ row }">{{ row.org || '—' }}</template>
        </el-table-column>
        <el-table-column prop="phone" label="手机号" width="150" />
        <el-table-column label="名单内" width="90">
          <template #default="{ row }">
            <el-tag v-if="row.rosterId" type="success" effect="light" size="small">是</el-tag>
            <span v-else class="muted">否</span>
          </template>
        </el-table-column>
        <el-table-column label="签到时间" width="180">
          <template #default="{ row }">{{ fmtDateTime(row.checkedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <p class="muted small" style="margin-top: 12px">
        共 {{ records.length }} 条{{ keyword ? '（搜索结果）' : '' }}。导出文件为 UTF-8 CSV，Excel 可直接打开。
      </p>
    </el-card>
  </div>
</template>

<style scoped>
.card-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
.live-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #1fa36b;
  margin-right: 6px;
  animation: pulse 1.6s ease-in-out infinite;
}
.live-dot.off { background: #b6c2d2; animation: none; }
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
:deep(.fresh-row) { background: #e9f7ef !important; }
</style>
