<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { CircleCheck, Delete, Plus, Search, Upload, UserFilled } from '@element-plus/icons-vue'
import { api } from '../api.js'
import { mergeRosterPreview } from '../utils/rosterMerge.js'

const props = defineProps({ eventId: { type: String, required: true } })
const emit = defineEmits(['unauthorized'])

const roster = ref([])
const stats = ref({ rosterCount: 0, checkinCount: 0, rosterChecked: 0, rate: null })
const loading = ref(false)
const importing = ref(false)
const keyword = ref('')
const importTexts = ref(['']) // 多份名单：一份一个框，合并去重后逐份导入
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

/* 合并预览：对照现有名单与各份之间，按手机号去重（同姓名+单位不同号只提示疑似重复） */
const mergePreview = computed(() =>
  mergeRosterPreview(roster.value, importTexts.value.filter((t) => t.trim())),
)
const hasImportInput = computed(() => importTexts.value.some((t) => t.trim()))

function addImportSource(text = '') {
  importTexts.value.push(text)
}
function removeImportSource(i) {
  importTexts.value.splice(i, 1)
  if (!importTexts.value.length) importTexts.value.push('')
}
function onImportFiles(file) {
  const raw = file?.raw
  if (!raw) return
  const reader = new FileReader()
  reader.onload = () => {
    const text = String(reader.result || '')
    const emptyIdx = importTexts.value.findIndex((t) => !t.trim())
    if (emptyIdx >= 0) importTexts.value[emptyIdx] = text
    else importTexts.value.push(text)
    ElMessage.success(`已加入「${raw.name}」，看下方预览确认导入`)
  }
  reader.onerror = () => ElMessage.error(`文件「${raw.name}」读取失败，请确认是 CSV / TXT 文本文件。`)
  reader.readAsText(raw, 'utf-8')
}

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
  const texts = importTexts.value.filter((t) => t.trim())
  if (!texts.length) {
    ElMessage.warning('请先粘贴名单')
    return
  }
  importing.value = true
  // 逐份导入：服务端按手机号去重（含与已导入各份之间），逐份回执汇总成总报告
  const report = { added: 0, skipped: 0, errors: [], perSource: [] }
  try {
    for (let i = 0; i < texts.length; i++) {
      const data = await api.importRoster(props.eventId, texts[i])
      report.added += data.added || 0
      report.skipped += data.skipped || 0
      ;(data.errors || []).forEach((e) => report.errors.push({ ...e, source: i + 1 }))
      report.perSource.push({ source: i + 1, added: data.added || 0, skipped: data.skipped || 0 })
    }
    importResult.value = report
    ElMessage.success(
      `合并导入完成：新增 ${report.added} 人，跳过重复 ${report.skipped} 人`,
    )
    if (!report.errors.length) importTexts.value = ['']
    await load()
  } catch (e) {
    if (e.status === 401) emit('unauthorized')
    else if (report.perSource.length) {
      importResult.value = report
      ElMessage.error(`第 ${report.perSource.length + 1} 份导入失败：${e.message}（前面已导入的保留）`)
      await load()
    } else ElMessage.error(e.message)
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
        <template #header><span class="sec-title">合并导入多份名单</span></template>
        <p class="muted small hint">
          一行一人，格式：<code>姓名,单位,手机号</code>。也可以直接从 Excel 复制三列粘贴（Tab 分隔）。
          单位可空，手机号必填（名单内签到靠手机号匹配，须与报名一致）。
          多个单位的名单一份贴一个框（或一次导入多个文件），合并时按手机号自动去重，
          与现有名单重复的也会跳过；导入前先看预览，导入后有新增 / 重复报告。
        </p>
        <div v-for="(text, i) in importTexts" :key="i" class="import-source">
          <div class="import-source-head">
            <span>第 {{ i + 1 }} 份名单</span>
            <el-button
              v-if="importTexts.length > 1"
              link
              type="danger"
              :icon="Delete"
              @click="removeImportSource(i)"
            >
              移除
            </el-button>
          </div>
          <el-input
            v-model="importTexts[i]"
            type="textarea"
            :rows="6"
            placeholder="张三,市教育局,13800138000&#10;李四,第一中学,13900139000"
          />
        </div>
        <div class="import-actions">
          <el-button :icon="Plus" @click="addImportSource()">再加一份</el-button>
          <el-upload
            :auto-upload="false"
            :show-file-list="false"
            multiple
            accept=".csv,.txt,.tsv"
            :on-change="onImportFiles"
          >
            <el-button :icon="Upload">导入多个名单文件</el-button>
          </el-upload>
          <span class="muted small">支持逗号 / 中文逗号 / Tab / 空格分隔，表头行自动跳过</span>
        </div>
        <el-alert
          v-if="hasImportInput"
          :type="mergePreview.added ? 'info' : 'warning'"
          :closable="false"
          show-icon
          style="margin-top: 14px"
          :title="`合并预览：共解析 ${mergePreview.parsed} 人 · 新增 ${mergePreview.added} 人 · 重复 ${mergePreview.duplicates} 人${mergePreview.suspectItems.length ? ` · 疑似重复 ${mergePreview.suspectItems.length} 人（同姓名+单位、手机号不同，仍会导入）` : ''}${mergePreview.errors.length ? ` · ${mergePreview.errors.length} 行有问题` : ''}`"
        >
          <div v-if="mergePreview.duplicateItems.length" class="preview-dups">
            重复将跳过：{{
              mergePreview.duplicateItems.map((p) => `${p.name}（${p.phone}）`).join('、')
            }}
          </div>
          <ul v-if="mergePreview.errors.length" class="error-list">
            <li v-for="(err, i) in mergePreview.errors" :key="i">
              第 {{ err.source }} 份第 {{ err.line }} 行：{{ err.reason }}（{{ err.text }}）
            </li>
          </ul>
        </el-alert>
        <div class="import-actions import-submit">
          <el-button
            type="primary"
            :icon="Upload"
            :loading="importing"
            :disabled="!hasImportInput"
            @click="doImport"
          >
            合并导入{{ hasImportInput ? `（新增 ${mergePreview.added} 人）` : '' }}
          </el-button>
        </div>
        <el-alert
          v-if="importResult"
          :type="importResult.errors?.length ? 'warning' : 'success'"
          :closable="false"
          show-icon
          style="margin-top: 14px"
          :title="`导入报告：新增 ${importResult.added} 人 · 跳过重复 ${importResult.skipped} 人${importResult.errors?.length ? ` · ${importResult.errors.length} 行有问题` : ''}`"
        >
          <div v-if="importResult.perSource?.length > 1" class="preview-dups">
            {{
              importResult.perSource
                .map((p) => `第 ${p.source} 份：新增 ${p.added}、重复 ${p.skipped}`)
                .join('；')
            }}
          </div>
          <ul v-if="importResult.errors?.length" class="error-list">
            <li v-for="(err, i) in importResult.errors" :key="i">
              第 {{ err.source || 1 }} 份第 {{ err.line }} 行：{{ err.reason }}（{{ err.text }}）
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
        <el-table v-loading="loading" :data="filtered" class="roster-table">
          <template #empty>
            <el-empty description="名单还是空的，在左侧粘贴导入" :image-size="72" />
          </template>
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
  align-items: stretch;
}
.roster-grid > .el-card { height: 100%; display: flex; flex-direction: column; min-width: 0; }
.roster-grid :deep(.el-card__body) { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.roster-table { flex: 1; min-height: 0; }
.import-submit { margin-top: auto; padding-top: 14px; }
@media (max-width: 1080px) {
  .roster-grid { grid-template-columns: minmax(0, 1fr); }
  .roster-grid > .el-card { height: auto; }
  .roster-table { max-height: 560px; }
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
.import-source { margin-bottom: 12px; }
.import-source-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #42566b;
}
.preview-dups { margin-top: 4px; font-size: 12.5px; line-height: 1.7; }
</style>
