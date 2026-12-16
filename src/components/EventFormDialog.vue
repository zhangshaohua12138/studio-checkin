<script setup>
import { reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../api.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  event: { type: Object, default: null }, // null = 新建
})
const emit = defineEmits(['update:modelValue', 'saved'])

const form = reactive({
  name: '',
  description: '',
  location: '',
  startAt: '',
  endAt: '',
  mode: 'free',
  status: 'open',
})
const saving = ref(false)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    const ev = props.event
    form.name = ev?.name || ''
    form.description = ev?.description || ''
    form.location = ev?.location || ''
    form.startAt = ev?.startAt || ''
    form.endAt = ev?.endAt || ''
    form.mode = ev?.mode || 'free'
    form.status = ev?.status || 'open'
  },
)

async function save() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写活动名称')
    return
  }
  saving.value = true
  try {
    const payload = { ...form, name: form.name.trim() }
    const data = props.event
      ? await api.updateEvent(props.event.id, payload)
      : await api.createEvent(payload)
    ElMessage.success(props.event ? '活动已保存' : '活动已创建')
    emit('saved', data.event)
    emit('update:modelValue', false)
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="event ? '编辑活动' : '新建活动'"
    width="min(560px, 92vw)"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-form label-width="86px" @submit.prevent="save">
      <el-form-item label="活动名称" required>
        <el-input v-model="form.name" maxlength="80" placeholder="如：2026 年度工作会议" />
      </el-form-item>
      <el-form-item label="地点">
        <el-input v-model="form.location" maxlength="120" placeholder="如：市会议中心 3 号厅" />
      </el-form-item>
      <el-form-item label="开始时间">
        <el-date-picker
          v-model="form.startAt"
          type="datetime"
          value-format="YYYY-MM-DDTHH:mm:ss"
          placeholder="可选"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="结束时间">
        <el-date-picker
          v-model="form.endAt"
          type="datetime"
          value-format="YYYY-MM-DDTHH:mm:ss"
          placeholder="可选"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="签到模式">
        <el-radio-group v-model="form.mode">
          <el-radio value="free">自由签到</el-radio>
          <el-radio value="roster">名单内签到</el-radio>
        </el-radio-group>
        <p class="mode-hint">
          {{
            form.mode === 'roster'
              ? '只有预导入名单里的人（手机号须与报名一致）能签到；请在「预导入名单」里先导入。'
              : '任何人扫码填姓名、单位、手机号即可签到，同一手机号不能重复签到。'
          }}
        </p>
      </el-form-item>
      <el-form-item label="签到状态">
        <el-switch
          v-model="form.status"
          active-value="open"
          inactive-value="closed"
          active-text="开启"
          inactive-text="关闭"
        />
      </el-form-item>
      <el-form-item label="活动说明">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          maxlength="500"
          show-word-limit
          placeholder="显示在手机签到页上，可选"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">
        {{ event ? '保存' : '创建活动' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.mode-hint {
  margin: 6px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: #7d90a6;
}
</style>
