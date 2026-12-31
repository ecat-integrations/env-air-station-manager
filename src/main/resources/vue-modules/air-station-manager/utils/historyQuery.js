// ASM 历史查询时间范围与网格算术（vue-free 纯函数，node 可单测）。
//
// 时间范围上限（与后端 AsmHistoryQueryService / SDK 窗口上限同口径）：
//   - 单次跨度：MINUTE/FIVE_MIN ≤ 31 天；HOUR ≤ 400 天。
//
// 网格边界按区间模式对齐：FRONT 桶标=左沿（floor 到网格）、BACK 桶标=右沿（ceil 到网格，
// 已对齐时刻落自身桶）；结束时刻超过 now 时按 now 截断；HOUR 粒度过滤未结束桶（MINUTE/FIVE_MIN 保留
// 当前进行中桶槽位）。所有桶标落在 [firstMs, lastMs] 网格点上，页面分页/曲线/导出共用。

const DAY_MS = 24 * 60 * 60 * 1000

/** 粒度 → 桶宽（毫秒，与后端 AsmStatGranularity.interval 同定义）。 */
export const ASM_STEP_MS = Object.freeze({
  MINUTE: 60 * 1000,
  FIVE_MIN: 5 * 60 * 1000,
  HOUR: 3600 * 1000,
})

/** 单次查询跨度上限（毫秒，与后端窗口上限同口径）。 */
export const HISTORY_SPAN_LIMIT_MS = Object.freeze({
  MINUTE: 31 * DAY_MS,
  FIVE_MIN: 31 * DAY_MS,
  HOUR: 400 * DAY_MS,
})

const GRANULARITY_LABELS = Object.freeze({
  MINUTE: '分钟',
  FIVE_MIN: '5 分钟',
  HOUR: '小时',
})

/**
 * 时间字段问号里的查询上限说明。
 * @param {string} granularity MINUTE / FIVE_MIN / HOUR
 * @returns {string}
 */
export function historyRangeLimitHint(granularity) {
  const span = HISTORY_SPAN_LIMIT_MS[granularity]
  return span ? `单次跨度不超过 ${Math.round(span / DAY_MS)} 天` : ''
}

function spanExceededMessage(granularity, spanMs) {
  const days = Math.round(spanMs / DAY_MS)
  return `${GRANULARITY_LABELS[granularity] || granularity}数据单次查询跨度不能超过 ${days} 天`
}

/**
 * 时间范围校验：非空 / 开始早于结束 / 单次跨度上限。
 * @param {string} granularity MINUTE / FIVE_MIN / HOUR
 * @param {string} start datetime-local 串
 * @param {string} end datetime-local 串
 * @returns {string} 空串=通过，非空=错误文案
 */
export function validateHistoryRange(granularity, start, end) {
  if (!start || !end) return '请选择开始和结束时间'
  const s = new Date(start).getTime()
  const e = new Date(end).getTime()
  if (Number.isNaN(s) || Number.isNaN(e)) return '时间格式无效'
  if (s >= e) return '开始时间须早于结束时间'
  const spanLimit = HISTORY_SPAN_LIMIT_MS[granularity]
  if (spanLimit && (e - s) > spanLimit) return spanExceededMessage(granularity, spanLimit)
  return ''
}

/** 时刻对齐到网格桶标：FRONT=floor（左沿）；BACK=ceil（右沿，已对齐时刻归自身桶）。 */
export function alignGridMs(ms, stepMs, mode) {
  return mode === 'FRONT'
    ? Math.floor(ms / stepMs) * stepMs
    : Math.ceil(ms / stepMs) * stepMs
}

/** HOUR 未结束桶过滤：桶结束时刻 > now 则回退一格（MINUTE/FIVE_MIN 不过滤）。 */
export function filterUnfinishedBucketMs(lastMs, granularity, mode, nowMs) {
  if (granularity !== 'HOUR') return lastMs
  const bucketEnd = mode === 'BACK' ? lastMs : lastMs + ASM_STEP_MS.HOUR
  return bucketEnd > nowMs ? lastMs - ASM_STEP_MS.HOUR : lastMs
}

/**
 * 等间隔网格窗口（列表分页、曲线、导出共用的唯一窗口模型）。
 * 首尾按 mode 对齐到桶标，结束时刻按 now 封顶（未来时段不出现空桶），HOUR 过滤未结束桶。
 *
 * @param {string} startStr 查询起（datetime-local 壁钟串）
 * @param {string} endStr 查询止（同上）
 * @param {string} granularity MINUTE / FIVE_MIN / HOUR
 * @param {number} pageSize 每页 tick 数
 * @param {string} mode BACK / FRONT
 * @param {number} [nowMs] 虚拟时钟（毫秒）
 * @returns {{firstMs:number,lastMs:number,stepMs:number,pageSize:number,total:number,pages:number}|null}
 *          null = 窗口内无桶（不足一个步长或当前未结束桶被过滤）
 */
export function buildGridWindow(startStr, endStr, granularity, pageSize, mode = 'BACK', nowMs = Date.now()) {
  const stepMs = ASM_STEP_MS[granularity]
  const startMs = new Date(startStr).getTime()
  const endMs = new Date(endStr).getTime()
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || !(stepMs > 0) || !(pageSize > 0)) return null
  const endCappedMs = endMs > nowMs ? nowMs : endMs
  const firstMs = alignGridMs(startMs, stepMs, mode)
  let lastMs = alignGridMs(endCappedMs, stepMs, mode)
  lastMs = filterUnfinishedBucketMs(lastMs, granularity, mode, nowMs)
  if (lastMs < firstMs) return null
  const total = Math.round((lastMs - firstMs) / stepMs) + 1
  return { firstMs, lastMs, stepMs, pageSize, total, pages: Math.ceil(total / pageSize) }
}

/** 网格第 k 页（1 起，倒序切页：第 1 页=最新段）的 tick 序号区间 [fromIdx,toIdx]（全集升序 0 基含两端）。 */
export function gridPageIndex(win, pageNum) {
  const page = Math.min(Math.max(pageNum, 1), win.pages)
  const n = win.pageSize
  return {
    fromIdx: Math.max(0, win.total - page * n),
    toIdx: Math.min(win.total - (page - 1) * n - 1, win.total - 1),
  }
}

/** 网格第 k 页 → 后端查询窗 [start,end)：段末 tick 的桶标落入 [start,end) 前闭后开区间。 */
export function gridSegment(win, pageNum) {
  const { fromIdx, toIdx } = gridPageIndex(win, pageNum)
  const loMs = win.firstMs + fromIdx * win.stepMs
  const hiMs = win.firstMs + toIdx * win.stepMs
  return { loMs, hiMs, start: toLocalInputSeconds(new Date(loMs)), end: toLocalInputSeconds(new Date(hiMs + win.stepMs)) }
}

/** 本页 tick ms（降序，表格/导出一致「最新在前」）。 */
export function pageTicksDesc(win, pageNum) {
  const { fromIdx, toIdx } = gridPageIndex(win, pageNum)
  const ticks = []
  for (let i = toIdx; i >= fromIdx; i--) ticks.push(win.firstMs + i * win.stepMs)
  return ticks
}

/** 全查询窗 tick ms（升序，曲线轴旧→新）。 */
export function allTicksAsc(win) {
  const ticks = []
  for (let i = 0; i < win.total; i++) ticks.push(win.firstMs + i * win.stepMs)
  return ticks
}

// ==================== 默认时间窗 + 按日快捷平移 ====================

function pad(n) {
  return String(n).padStart(2, '0')
}

/** Date → datetime-local 秒级本地壁钟串（不依赖外部 datetime util，保持纯函数可单测）。 */
export function toLocalInputSeconds(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** 今天 00:00:00 → 次日 00:00:00（本地壁钟；后端结束时刻会按 now 封顶）。 */
export function todayRangeInputs(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0)
  return { start: toLocalInputSeconds(start), end: toLocalInputSeconds(end) }
}

/** 起止同时平移 delta 个日历日（保持时长；跨月/跨年由 Date 构造自动进位）。 */
export function shiftRangeByDays(startStr, endStr, delta) {
  const shift = (s) => {
    const d = new Date(s)
    if (!s || Number.isNaN(d.getTime())) return s || ''
    return toLocalInputSeconds(new Date(
      d.getFullYear(), d.getMonth(), d.getDate() + delta,
      d.getHours(), d.getMinutes(), d.getSeconds()))
  }
  return { start: shift(startStr), end: shift(endStr) }
}

/** 当前窗是否「今天 0 点 → 次日 0 点」（允许秒级误差 < 1s）。 */
export function isTodayRange(startStr, endStr, now = new Date()) {
  const s = new Date(startStr).getTime()
  const e = new Date(endStr).getTime()
  if (Number.isNaN(s) || Number.isNaN(e)) return false
  const r = todayRangeInputs(now)
  return Math.abs(s - new Date(r.start).getTime()) < 1000
    && Math.abs(e - new Date(r.end).getTime()) < 1000
}
