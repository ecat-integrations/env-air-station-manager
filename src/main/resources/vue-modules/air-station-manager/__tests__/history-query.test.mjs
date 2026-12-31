// ASM 历史查询时间范围 / 网格窗口 / 全窗曲线 tick 纯函数单测（node 原生 assert 直跑）。
//   cd vue-modules/air-station-manager && node __tests__/history-query.test.mjs
process.env.TZ = 'Asia/Shanghai'
import assert from 'node:assert/strict'
import {
  ASM_STEP_MS, validateHistoryRange, historyRangeLimitHint,
  alignGridMs, filterUnfinishedBucketMs, buildGridWindow,
  gridPageIndex, gridSegment, pageTicksDesc, allTicksAsc,
  todayRangeInputs, shiftRangeByDays, isTodayRange, toLocalInputSeconds,
} from '../utils/historyQuery.js'

let passed = 0
let failed = 0
function test(name, fn) {
  try {
    fn()
    passed++
    console.log('  ok - ' + name)
  } catch (e) {
    failed++
    console.error('  FAIL - ' + name + ': ' + e.message)
  }
}

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date(2026, 11, 31, 12, 0, 0).getTime()
const at = (ms) => toLocalInputSeconds(new Date(ms))

console.log('validateHistoryRange / hint:')

test('分钟：跨度恰 31 天可通过，多 1 秒拒绝', () => {
  const s = NOW - 60 * DAY
  assert.equal(validateHistoryRange('MINUTE', at(s), at(s + 31 * DAY)), '')
  assert.match(validateHistoryRange('MINUTE', at(s), at(s + 31 * DAY + 1000)), /不能超过 31 天/)
})

test('5 分钟：跨度恰 31 天可通过，多 1 秒拒绝', () => {
  const s = NOW - 60 * DAY
  assert.equal(validateHistoryRange('FIVE_MIN', at(s), at(s + 31 * DAY)), '')
  assert.match(validateHistoryRange('FIVE_MIN', at(s), at(s + 31 * DAY + 1000)), /不能超过 31 天/)
})

test('小时：跨度恰 400 天可通过，多 1 秒拒绝', () => {
  const s = NOW - 500 * DAY
  assert.equal(validateHistoryRange('HOUR', at(s), at(s + 400 * DAY)), '')
  assert.match(validateHistoryRange('HOUR', at(s), at(s + 400 * DAY + 1000)), /不能超过 400 天/)
})

test('基础校验与上限说明文案', () => {
  assert.equal(validateHistoryRange('HOUR', '', ''), '请选择开始和结束时间')
  assert.equal(validateHistoryRange('HOUR', 'bad', at(NOW)), '时间格式无效')
  assert.equal(validateHistoryRange('HOUR', at(NOW), at(NOW)), '开始时间须早于结束时间')
  assert.equal(historyRangeLimitHint('MINUTE'), '单次跨度不超过 31 天')
  assert.equal(historyRangeLimitHint('FIVE_MIN'), '单次跨度不超过 31 天')
  assert.equal(historyRangeLimitHint('HOUR'), '单次跨度不超过 400 天')
})

console.log('\n模式对齐网格：')

test('FRONT=floor 左沿；BACK=ceil 右沿（已对齐时刻归自身桶）', () => {
  const step = ASM_STEP_MS.HOUR
  const t = new Date(2026, 11, 31, 13, 0, 0).getTime()
  assert.equal(alignGridMs(t, step, 'FRONT'), t)
  assert.equal(alignGridMs(t, step, 'BACK'), t)
  const mid = t + 25 * 60 * 1000
  assert.equal(alignGridMs(mid, step, 'FRONT'), t)
  assert.equal(alignGridMs(mid, step, 'BACK'), t + step)
})

test('非对齐查询窗边界桶按重叠区间纳入', () => {
  const day = (h, m) => new Date(2026, 11, 30, h, m, 0)
  const now = new Date(2026, 11, 31, 12, 0, 0).getTime()
  // 过去时段 12:25–13:25：BACK 含 14:00 右沿桶；FRONT 含 12:00 左沿桶
  const back = buildGridWindow(at(day(12, 25).getTime()), at(day(13, 25).getTime()), 'HOUR', 200, 'BACK', now)
  assert.equal(back.firstMs, day(13, 0).getTime())
  assert.equal(back.lastMs, day(14, 0).getTime())
  assert.equal(back.total, 2)
  const front = buildGridWindow(at(day(12, 25).getTime()), at(day(13, 25).getTime()), 'HOUR', 200, 'FRONT', now)
  assert.equal(front.firstMs, day(12, 0).getTime())
  assert.equal(front.lastMs, day(13, 0).getTime())
  assert.equal(front.total, 2)
})

test('未来结束时刻按 now 封顶，HOUR 过滤未结束桶', () => {
  const now = new Date(2026, 11, 31, 13, 25, 0).getTime()
  const today = todayRangeInputs(new Date(now))
  // BACK：floor? ceil(13:25)=14:00 但 14:00 桶未结束 → 回退 13:00
  const back = buildGridWindow(today.start, today.end, 'HOUR', 200, 'BACK', now)
  assert.equal(back.firstMs, new Date(2026, 11, 31, 0, 0, 0).getTime())
  assert.equal(back.lastMs, new Date(2026, 11, 31, 13, 0, 0).getTime())
  // FRONT：last=13:00 桶结束 14:00>now → 回退 12:00
  const front = buildGridWindow(today.start, today.end, 'HOUR', 200, 'FRONT', now)
  assert.equal(front.lastMs, new Date(2026, 11, 31, 12, 0, 0).getTime())
})

test('MINUTE/FIVE_MIN 保留当前进行中桶槽位（不过滤）', () => {
  const now = new Date(2026, 11, 31, 13, 25, 30).getTime()
  const w = buildGridWindow(at(now - 10 * 60 * 1000), at(now + 60 * 1000), 'MINUTE', 200, 'BACK', now)
  assert.equal(w.lastMs, Math.ceil(now / 60000) * 60000)
})

test('HOUR 未结束桶过滤边界：bucketEnd==now 不回退', () => {
  const step = ASM_STEP_MS.HOUR
  const now = new Date(2026, 11, 31, 13, 0, 0).getTime()
  assert.equal(filterUnfinishedBucketMs(now, 'HOUR', 'BACK', now), now)
  assert.equal(filterUnfinishedBucketMs(now, 'HOUR', 'FRONT', now), now - step)
})

console.log('\n分页 / 段 / 全窗 tick:')

test('网格分页倒序切页且段边界不重不漏', () => {
  const win = buildGridWindow('2026-12-30T00:00:00', '2026-12-30T05:00:00', 'HOUR', 2, 'FRONT', new Date(2026, 11, 31).getTime())
  assert.equal(win.total, 6)
  assert.equal(win.pages, 3)
  const p1 = pageTicksDesc(win, 1)
  assert.deepEqual(p1.map((t) => new Date(t).getHours()), [5, 4])
  const p3 = pageTicksDesc(win, 3)
  assert.deepEqual(p3.map((t) => new Date(t).getHours()), [1, 0])
  // 页段 [lo, hi+step) 覆盖本页全部桶标
  for (const k of [1, 2, 3]) {
    const seg = gridSegment(win, k)
    assert.equal(seg.loMs, Math.min(...pageTicksDesc(win, k)))
    assert.equal(seg.hiMs, Math.max(...pageTicksDesc(win, k)))
  }
  const all = allTicksAsc(win)
  assert.equal(all.length, win.total)
  assert.equal(all[0], win.firstMs)
  assert.equal(all[all.length - 1], win.lastMs)
})

test('无桶窗口（当前未结束小时 FRONT）返回 null 不崩', () => {
  const now = new Date(2026, 11, 31, 0, 30, 0)
  const w = buildGridWindow(at(now.getTime()), at(now.getTime() + 30 * 60 * 1000), 'HOUR', 200, 'FRONT', now.getTime())
  assert.equal(w, null)
})

console.log('\n默认时间窗 + 快捷平移:')

test('默认窗 = 今天 0 点 → 次日 0 点', () => {
  const now = new Date(2026, 11, 31, 15, 30, 0)
  const r = todayRangeInputs(now)
  assert.equal(r.start, '2026-12-31T00:00:00')
  assert.equal(r.end, '2027-01-01T00:00:00')
  assert.equal(isTodayRange(r.start, r.end, now), true)
})

test('按日平移保持时长并跨年进位', () => {
  const r = shiftRangeByDays('2026-12-31T00:00:00', '2027-01-01T00:00:00', 1)
  assert.deepEqual(r, { start: '2027-01-01T00:00:00', end: '2027-01-02T00:00:00' })
  assert.equal(isTodayRange(r.start, r.end, new Date(2026, 11, 31, 12, 0, 0)), false)
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
