/* 核心逻辑自测：node scripts/selftest.mjs
   覆盖：多份名单合并预览的解析、按手机号去重计数、疑似重复提示、错误行报告。
   解析规则须与服务端 parseRosterText 一致（预览数与导入回执对得上）。 */
import assert from 'node:assert/strict'
import { parseRosterText, mergeRosterPreview } from '../src/utils/rosterMerge.js'

let passed = 0
function check(name, fn) {
  fn()
  passed += 1
  console.log(`  ✓ ${name}`)
}

console.log('名单解析（与服务端一致）')
check('表头跳过、逗号/Tab/中文逗号、+86 前缀归一', () => {
  const { items, errors } = parseRosterText(
    '姓名,单位,手机号\n张三,市教育局,13800138000\n李四\t第一中学\t+86 13900139000\n王五，第二中学，13700137000',
  )
  assert.equal(errors.length, 0)
  assert.deepEqual(items, [
    { name: '张三', org: '市教育局', phone: '13800138000' },
    { name: '李四', org: '第一中学', phone: '13900139000' },
    { name: '王五', org: '第二中学', phone: '13700137000' },
  ])
})
check('缺手机号的行进 errors 不进 items', () => {
  const { items, errors } = parseRosterText('赵六,第三中学\n钱七,第四中学,13600136000')
  assert.equal(items.length, 1)
  assert.equal(errors.length, 1)
  assert.equal(errors[0].reason, '缺少手机号')
  assert.equal(errors[0].line, 1)
})

console.log('多份合并去重预览（按手机号）')
const existing = [
  { name: '张三', org: '市教育局', phone: '13800138000' },
  { name: '李四', org: '第一中学', phone: '13900139000' },
]
const sourceA = '李四,第一中学,13900139000\n王五,第二中学,13700137000'
const sourceB = '王五,第二中学,13700137000\n赵六,第三中学,13600136000\n张三,市教育局,13500135000\n无号,某单位'
check('新增/重复计数（含与现有重复、份间重复）', () => {
  const r = mergeRosterPreview(existing, [sourceA, sourceB])
  // 解析 5 人：李四与现有重复、王五新增、王五份间重复、赵六新增、张三换号新增
  assert.equal(r.parsed, 5)
  assert.equal(r.added, 3)
  assert.equal(r.duplicates, 2)
  assert.deepEqual(r.perSource, [
    { source: 1, parsed: 2, added: 1, duplicates: 1, errors: 0 },
    { source: 2, parsed: 3, added: 2, duplicates: 1, errors: 1 },
  ])
  assert.deepEqual(r.addedItems.map((p) => p.name), ['王五', '赵六', '张三'])
})
check('同姓名+单位不同手机号 = 疑似重复提示但仍新增；错误行带份号', () => {
  const r = mergeRosterPreview(existing, [sourceA, sourceB])
  assert.equal(r.suspectItems.length, 1)
  assert.equal(r.suspectItems[0].name, '张三')
  assert.equal(r.errors.length, 1)
  assert.equal(r.errors[0].source, 2)
  assert.equal(r.errors[0].reason, '缺少手机号')
})
check('空输入新增为 0；多次导入同一份第二次全重复', () => {
  assert.equal(mergeRosterPreview(existing, ['', ' ']).added, 0)
  const first = mergeRosterPreview(existing, [sourceA])
  const after = [...existing, ...first.addedItems]
  const second = mergeRosterPreview(after, [sourceA])
  assert.equal(second.added, 0)
  assert.equal(second.duplicates, 2)
})

console.log(`\n全部通过：${passed} 组断言`)
