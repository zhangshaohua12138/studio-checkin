<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { api, fmtDateTime, fmtTime } from '../api.js'

/* 手机签到页：#/s/:token。填姓名/单位/手机号，成功页与重复友好提示。 */
const props = defineProps({ token: { type: String, required: true } })

const state = ref('loading') // loading | form | success | duplicate | closed | notfound | error
const event = ref(null)
const errorMsg = ref('')
const result = ref(null)
const submitting = ref(false)
const form = reactive({ name: '', org: '', phone: '' })
const fieldError = reactive({ name: '', phone: '' })

const remembered = (() => {
  try {
    return JSON.parse(localStorage.getItem('studio-checkin-profile') || 'null')
  } catch {
    return null
  }
})()
if (remembered) {
  form.name = remembered.name || ''
  form.org = remembered.org || ''
  form.phone = remembered.phone || ''
}

const eventTime = computed(() => {
  if (!event.value?.startAt) return ''
  const start = fmtDateTime(event.value.startAt)
  return event.value.endAt ? `${start} — ${fmtDateTime(event.value.endAt)}` : start
})

async function load() {
  state.value = 'loading'
  try {
    const data = await api.publicEvent(props.token)
    event.value = data.event
    if (data.event?.name) document.title = `${data.event.name} · 扫码签到`
    state.value = data.event.status === 'open' ? 'form' : 'closed'
  } catch (e) {
    errorMsg.value = e.message
    state.value = e.status === 404 ? 'notfound' : 'error'
  }
}
onMounted(load)

function validate() {
  fieldError.name = form.name.trim() ? '' : '请填写姓名'
  const phone = form.phone.replace(/[\s-]/g, '')
  fieldError.phone = /^1[3-9]\d{9}$/.test(phone) || /^\+?\d{6,15}$/.test(phone)
    ? ''
    : '请填写正确的手机号'
  return !fieldError.name && !fieldError.phone
}

async function submit() {
  if (submitting.value || !validate()) return
  submitting.value = true
  errorMsg.value = ''
  try {
    const data = await api.checkin(props.token, {
      name: form.name.trim(),
      org: form.org.trim(),
      phone: form.phone.trim(),
    })
    result.value = data.checkin
    try {
      localStorage.setItem(
        'studio-checkin-profile',
        JSON.stringify({ name: form.name.trim(), org: form.org.trim(), phone: form.phone.trim() }),
      )
    } catch { /* ignore */ }
    state.value = 'success'
  } catch (e) {
    if (e.code === 'ALREADY_CHECKED_IN') {
      result.value = e.data.checkin || null
      errorMsg.value = e.message
      state.value = 'duplicate'
    } else if (e.code === 'EVENT_CLOSED') {
      errorMsg.value = e.message
      state.value = 'closed'
    } else {
      errorMsg.value = e.message
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="sign-page">
    <div class="sign-hero">
      <div class="brand">
        <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="4" y="4" width="10" height="10" rx="2" fill="#fff" />
          <rect x="18" y="4" width="10" height="10" rx="2" fill="#bcd9ff" />
          <rect x="4" y="18" width="10" height="10" rx="2" fill="#bcd9ff" />
          <rect x="18.8" y="18.8" width="8.4" height="8.4" rx="2" fill="none" stroke="#fff" stroke-width="2.2" />
        </svg>
        <span>扫码签到</span>
      </div>
      <template v-if="event">
        <h1 class="event-name">{{ event.name }}</h1>
        <p v-if="event.location" class="event-meta">📍 {{ event.location }}</p>
        <p v-if="eventTime" class="event-meta">🕐 {{ eventTime }}</p>
        <p v-if="event.description" class="event-desc">{{ event.description }}</p>
      </template>
      <h1 v-else class="event-name">活动签到</h1>
    </div>

    <div class="sign-card">
      <!-- 加载 -->
      <div v-if="state === 'loading'" class="state-block">
        <div class="spinner" aria-hidden="true"></div>
        <p>正在加载活动信息…</p>
      </div>

      <!-- 签到表单 -->
      <form v-else-if="state === 'form'" @submit.prevent="submit" novalidate>
        <p v-if="event?.mode === 'roster'" class="mode-tip">
          本场为名单内签到，请填写报名时使用的手机号。
        </p>
        <label class="field">
          <span>姓名 <em>*</em></span>
          <input
            v-model="form.name"
            type="text"
            autocomplete="name"
            placeholder="请输入您的姓名"
            maxlength="40"
          />
          <small v-if="fieldError.name" class="field-error">{{ fieldError.name }}</small>
        </label>
        <label class="field">
          <span>单位</span>
          <input
            v-model="form.org"
            type="text"
            autocomplete="organization"
            placeholder="请输入您所在的单位"
            maxlength="80"
          />
        </label>
        <label class="field">
          <span>手机号 <em>*</em></span>
          <input
            v-model="form.phone"
            type="tel"
            inputmode="tel"
            autocomplete="tel"
            placeholder="请输入手机号"
            maxlength="20"
          />
          <small v-if="fieldError.phone" class="field-error">{{ fieldError.phone }}</small>
        </label>
        <p v-if="errorMsg" class="form-error" role="alert">{{ errorMsg }}</p>
        <button type="submit" class="submit-btn" :disabled="submitting">
          {{ submitting ? '签到中…' : '确认签到' }}
        </button>
        <p class="privacy">信息仅用于本场活动签到统计，请放心填写。</p>
      </form>

      <!-- 成功 -->
      <div v-else-if="state === 'success'" class="state-block">
        <div class="state-icon success" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </div>
        <h2>签到成功</h2>
        <p class="state-text">
          {{ result?.name }}，欢迎参加{{ event?.name ? `「${event.name}」` : '本次活动' }}。
        </p>
        <p v-if="result?.checkedAt" class="state-sub">签到时间 {{ fmtTime(result.checkedAt) }}</p>
        <p class="state-sub">请按现场指引就座，祝活动顺利。</p>
      </div>

      <!-- 重复 -->
      <div v-else-if="state === 'duplicate'" class="state-block">
        <div class="state-icon duplicate" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </div>
        <h2>您已经签到过了</h2>
        <p class="state-text">{{ errorMsg }}</p>
        <p v-if="result?.checkedAt" class="state-sub">
          {{ result.name }} · 首次签到 {{ fmtTime(result.checkedAt) }}
        </p>
        <p class="state-sub">无需重复操作，请按现场指引就座。</p>
      </div>

      <!-- 关闭 / 不存在 / 出错 -->
      <div v-else class="state-block">
        <div class="state-icon warn" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M12 7v6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" /><circle cx="12" cy="17" r="1.6" fill="currentColor" /></svg>
        </div>
        <h2>{{ state === 'closed' ? '签到未开启' : state === 'notfound' ? '链接不存在' : '加载失败' }}</h2>
        <p class="state-text">
          {{
            errorMsg ||
            (state === 'closed'
              ? '本场签到尚未开启或已经结束，如有疑问请联系现场工作人员。'
              : '请确认二维码是否正确，或联系现场工作人员。')
          }}
        </p>
        <button v-if="state === 'error'" type="button" class="submit-btn" @click="load">重新加载</button>
      </div>
    </div>

    <p class="sign-foot">工作室 · 扫码签到</p>
  </div>
</template>

<style scoped>
.sign-page {
  min-height: 100vh;
  min-height: 100dvh;
  background:
    radial-gradient(560px 300px at 110% -6%, rgba(165, 205, 255, 0.55), transparent 62%),
    linear-gradient(165deg, #eaf3ff 0%, #f4f9ff 48%, #e9f2ff 100%);
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
  font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
}
.sign-hero {
  background:
    radial-gradient(420px 180px at 92% -30%, rgba(255, 255, 255, 0.3), transparent 65%),
    linear-gradient(135deg, #2f7bff 0%, #3b8cff 55%, #4a9bff 100%);
  color: #fff;
  padding: calc(20px + env(safe-area-inset-top)) 22px 64px;
  border-radius: 0 0 28px 28px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #dbeafe;
}
.brand-mark { width: 24px; height: 24px; }
.event-name {
  margin: 20px 0 0;
  font-size: 26px;
  line-height: 1.35;
  font-weight: 800;
  word-break: break-word;
}
.event-meta { margin: 8px 0 0; font-size: 15.5px; color: #dbeafe; }
.event-desc { margin: 10px 0 0; font-size: 15px; line-height: 1.7; color: #eaf2ff; }
.sign-card {
  margin: -40px 16px 0;
  background: #fff;
  border-radius: 20px;
  padding: 24px 20px 20px;
  box-shadow: 0 18px 44px -18px rgba(47, 123, 255, 0.35);
  position: relative;
}
@media (min-width: 640px) {
  .sign-card { max-width: 520px; margin-left: auto; margin-right: auto; }
  .sign-hero { text-align: center; }
  .brand { justify-content: center; }
}
.mode-tip {
  margin: 0 0 16px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff7e8;
  color: #9a6a14;
  font-size: 14.5px;
  line-height: 1.6;
}
.field { display: block; margin-bottom: 16px; }
.field span {
  display: block;
  margin-bottom: 8px;
  font-size: 15.5px;
  font-weight: 600;
  color: #33445c;
}
.field em { color: #e7548c; font-style: normal; }
.field input {
  width: 100%;
  height: 50px;
  padding: 0 14px;
  font-size: 16px; /* ≥16px 避免 iOS 聚焦自动缩放 */
  color: #1d2b3a;
  background: #fbfdff;
  border: 1.5px solid #dbe7f7;
  border-radius: 12px;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  -webkit-appearance: none;
  appearance: none;
}
.field input:focus {
  border-color: #2f7bff;
  box-shadow: 0 0 0 3px rgba(47, 123, 255, 0.14);
  background: #fff;
}
.field input::placeholder { color: #b6c2d2; }
.field-error { display: block; margin-top: 6px; color: #d93a5e; font-size: 14px; }
.form-error {
  margin: 0 0 14px;
  padding: 11px 13px;
  border-radius: 10px;
  background: #fff0f3;
  color: #c2274b;
  font-size: 15px;
  line-height: 1.65;
}
.submit-btn {
  width: 100%;
  height: 52px;
  border: 0;
  border-radius: 14px;
  background: linear-gradient(135deg, #3b8cff, #2f7bff);
  color: #fff;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.12em;
  cursor: pointer;
  box-shadow: 0 10px 22px -8px rgba(47, 123, 255, 0.65);
  font-family: inherit;
}
.submit-btn:active { transform: translateY(1px); }
.submit-btn:disabled { opacity: 0.65; }
.privacy { margin: 14px 0 0; text-align: center; font-size: 13.5px; color: #7d90a6; }
.state-block { text-align: center; padding: 14px 4px 8px; }
.state-block h2 { margin: 16px 0 8px; font-size: 22px; color: #1d2b3a; }
.state-text { margin: 0; font-size: 16px; line-height: 1.75; color: #42566b; }
.state-sub { margin: 8px 0 0; font-size: 14.5px; color: #5b7ba3; }
.state-block .submit-btn { margin-top: 20px; }
.state-icon {
  width: 72px;
  height: 72px;
  margin: 0 auto;
  border-radius: 50%;
  display: grid;
  place-items: center;
}
.state-icon svg { width: 36px; height: 36px; }
.state-icon.success { background: #e2f6ec; color: #1fa36b; }
.state-icon.duplicate { background: #e3efff; color: #2f7bff; }
.state-icon.warn { background: #fff0dd; color: #e8890c; }
.spinner {
  width: 38px;
  height: 38px;
  margin: 8px auto 14px;
  border-radius: 50%;
  border: 4px solid #dbeafe;
  border-top-color: #2f7bff;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.sign-foot {
  margin: 22px 0 0;
  text-align: center;
  font-size: 12px;
  letter-spacing: 0.18em;
  color: #a9b8ca;
}
</style>
