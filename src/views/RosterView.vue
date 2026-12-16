<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { CircleCheck, Delete, Search, Upload, UserFilled } from '@element-plus/icons-vue'
import { api } from '../api.js'

const props = defineProps({ eventId: { type: String, required: true } })
const emit = defineEmits(['unauthorized'])

const roster = ref([])
const stats = ref({ rosterCount: 0, checkinCount: 0, rosterChecked: 0, rate: null })
const loading = ref(false)
const importing = ref(false)
const keyword = ref('')
const importText = ref('')
const importResult = ref(null)
const onlyUnchecked = ref(false)

const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return roster.value.filter((r) => {
    if (onlyUnchecked.value && r.checkedIn) return false
    if (!q) return true
    return (
      r.name.toLowerCase().includes(q) ||
      (r.org || '').toLowerCase().includes(q) ||
      (r.phone || '').includes(q)
    )
  })
})
const uncheckedCount = computed(() => roster.value.filter((r) => !r.checkedIn).length)

async function load() {
  loading.value = true
  try {
    const data = await api.listRoster(props.eventId)
    roster.value = data.roster
    stats.value = data.stats
  } catch (e) {
    if (e.status === 401) emit('unauthorized')
    else ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function doImport() {
  if (!importText.value.trim()) {
    ElMessage.warning('请先粘贴名单')
    return
  }
  importing.value = true
  try {
    const data = await api.importRoster(props.eventId, importText.value)
    importResult.value = data
    ElMessage.success(`导入完成：新增 ${data.added} 人，跳过重复 ${data.skipped} 人`)
    if (!data.errors?.length) importText.value = ''
    await load()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    importing.value = false
  }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm(`从名单中删除「${row.name}」吗？已签到记录不受影响。`, '删除名单', {
      type: 'warning',
      confirmButtonText: '确定删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await api.deleteRosterItem(props.eventId, row.id)
    ElMessage.success('已删除')
    await load()
  } catch (e) {
    ElMessage.error(e.message)
  }
}

async function clearAll() {
  try {
    await ElMessageBox.confirm(
      `清空全部 ${roster.value.length} 条预导入名单吗？已签到记录不受影响，此操作无法恢复。`,
      '清空名单',
      { type: 'warning', confirmButtonText: '确定清空', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await api.clearRoster(props.eventId)
    ElMessage.success('名单已清空')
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
        <span class="stat-icon orange"><el-icon><UserFilled /></el-icon></span>
        <div><div class="stat-value">{{ stats.rosterCount }}</div><div class="stat-label">名单总人数</div></div>
      </div>
      <div class="stat-card">
        <span class="stat-icon green"><el-icon><CircleCheck /></el-icon></span>
        <div><div class="stat-value">{{ stats.rosterChecked }}</div><div class="stat-label">名单内已签到</div></div>
      </div>
      <div class="stat-card">
        <span class="stat-icon pink"><el-icon><UserFilled /></el-icon></span>
        <div><div class="stat-value">{{ uncheckedCount }}</div><div class="stat-label">名单内未签到</div></div>
      </div>
    </div>

    <div class="roster-grid">
      <el-card>
        <template #header><span class="sec-title">粘贴导入名单</span></template>
        <p class="muted small hint">
          一行一人，格式：<code>姓名,单位,手机号</code>。也可以直接从 Excel 复制三列粘贴（Tab 分隔）。
          单位可空，手机号必填（名单内签到靠手机号匹配，须与报名一致）。重复（同手机号）会自动跳过。
        </p>
        <el-input
          v-model="importText"
          type="textarea"
          :rows="10"
          placeholder="张三,市教育局,13800138000&#10;李四,第一中学,13900139000"
        />
        <div class="import-actions">
          <el-button type="primary" :icon="Upload" :loading="importing" @click="doImport">导入名单</el-button>
          <span class="muted small">支持逗号 / 中文逗号 / Tab / 空格分隔，表头行自动跳过</span>
        </div>
        <el-alert
          v-if="importResult"
          :type="importResult.errors?.length ? 'warning' : 'success'"
          :closable="false"
          show-icon
          style="margin-top: 14px"
          :title="`新增 ${importResult.added} 人 · 跳过重复 ${importResult.skipped} 人${importResult.errors?.length ? ` · ${importResult.errors.length} 行有问题` : ''}`"
        >
          <ul v-if="importResult.errors?.length" class="error-list">
            <li v-for="err in importResult.errors" :key="err.line">
              第 {{ err.line }} 行：{{ err.reason }}（{{ err.text }}）
            </li>
          </ul>
        </el-alert>
      </el-card>

      <el-card>
        <template #header>
          <div class="card-head">
            <span class="sec-title">名单列表</span>
            <el-button v-if="roster.length" size="small" type="danger" plain :icon="Delete" @click="clearAll">
              清空名单
            </el-button>
          </div>
        </template>
        <div class="toolbar">
          <el-input
            v-model="keyword"
            placeholder="搜索姓名 / 单位 / 手机号"
            clearable
            :prefix-icon="Search"
            style="width: 260px"
          />
          <el-switch v-model="onlyUnchecked" active-text="只看未签到" />
        </div>
        <el-table v-loading="loading" :data="filtered" max-height="560" empty-text="名单还是空的，在左侧粘贴导入">
          <el-table-column type="index" label="#" width="52" />
          <el-table-column prop="name" label="姓名" min-width="100" />
          <el-table-column prop="org" label="单位" min-width="150">
            <template #default="{ row }">{{ row.org || '—' }}</template>
          </el-table-column>
          <el-table-column prop="phone" label="手机号" width="140">
            <template #default="{ row }">{{ row.phone || '—' }}</template>
          </el-table-column>
          <el-table-column label="签到" width="92">
            <template #default="{ row }">
              <el-tag v-if="row.checkedIn" type="success" effect="light" size="small">已签到</el-tag>
              <el-tag v-else type="info" effect="light" size="small">未签到</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80" fixed="right">
            <template #default="{ row }">
              <el-button link type="danger" @click="remove(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </div>
  </div>
</template>

<style scoped>
.roster-grid {
  display: grid;
  grid-template-columns: minmax(320px, 5fr) minmax(360px, 7fr);
  gap: 18px;
  align-items: start;
}
@media (max-width: 1080px) {
  .roster-grid { grid-template-columns: 1fr; }
}
.hint { margin: 0 0 12px; line-height: 1.7; }
.hint code {
  background: #eef5ff;
  border-radius: 5px;
  padding: 1px 6px;
  color: #2f7bff;
}
.import-actions {
  margin-top: 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}
.card-head { display: flex; align-items: center; justify-content: space-between; }
.error-list { margin: 6px 0 0; padding-left: 18px; line-height: 1.7; }
</style>
