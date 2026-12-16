<script setup>
import { Calendar, DataBoard, List, UserFilled } from '@element-plus/icons-vue'

defineProps({
  active: { type: String, required: true },
  collapsed: { type: Boolean, default: false },
  eventId: { type: String, default: '' },
  eventName: { type: String, default: '' },
})
const emit = defineEmits(['select'])
</script>

<template>
  <div>
    <el-menu
      class="side-menu"
      :default-active="active"
      :collapse="collapsed"
      :collapse-transition="false"
      @select="(index) => emit('select', index)"
    >
      <el-menu-item index="events">
        <el-icon><Calendar /></el-icon>
        <template #title>活动管理</template>
      </el-menu-item>
      <template v-if="eventId">
        <div v-if="!collapsed" class="menu-group-label">{{ eventName || '当前活动' }}</div>
        <el-menu-item index="overview">
          <el-icon><DataBoard /></el-icon>
          <template #title>活动概览 · 二维码</template>
        </el-menu-item>
        <el-menu-item index="records">
          <el-icon><List /></el-icon>
          <template #title>签到记录</template>
        </el-menu-item>
        <el-menu-item index="roster">
          <el-icon><UserFilled /></el-icon>
          <template #title>预导入名单</template>
        </el-menu-item>
      </template>
    </el-menu>
    <p v-if="!collapsed" class="menu-hint">
      {{ eventId ? '左侧为当前活动的子页；切换活动请回「活动管理」。' : '点开一场活动后，这里会出现概览、记录与名单。' }}
    </p>
  </div>
</template>

<style scoped>
.side-menu {
  border-right: 0;
  background: transparent;
}
.side-menu:not(.el-menu--collapse) {
  width: 100%;
}
.menu-group-label {
  margin: 16px 12px 6px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #8fb3e8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.menu-hint {
  margin: 18px 12px 0;
  font-size: 12px;
  line-height: 1.7;
  color: #a9b8ca;
}
</style>
