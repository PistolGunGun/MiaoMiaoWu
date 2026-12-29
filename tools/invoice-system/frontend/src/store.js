import { reactive } from 'vue'
import { http } from './api'

/** 全局登录态（由主站反代注入，前端只做展示与「是否管理员」判断）。 */
export const store = reactive({
  me: { id: 0, name: '', role: 'guest', is_admin: false },
  loaded: false,
})

export async function loadMe() {
  if (store.loaded) return store.me
  try {
    const { data } = await http.get('/me')
    Object.assign(store.me, data)
    store.loaded = true
  } catch {
    /* 未登录/未走反代时由拦截器提示，这里保持静默 */
  }
  return store.me
}

/** 状态 → 展示文案与标签色。 */
export const STATUS_MAP = {
  queued: { label: '排队中', type: 'info' },
  processing: { label: '处理中', type: 'warning' },
  needs_review: { label: '待核对', type: 'warning' },
  done: { label: '已完成', type: 'success' },
  duplicated: { label: '重复', type: 'info' },
  failed: { label: '失败', type: 'danger' },
  red_flush: { label: '已冲红', type: 'danger' },
  // 已并入原票的红字发票：不在列表中单独显示，也不出现在筛选选项里
  red_offset: { label: '红字冲销', type: 'info', hidden: true },
}

// 允许手动切换的状态（不包含 queued/processing 这种内部运行态）
export const MANUAL_STATUS_OPTIONS = [
  { value: 'done', label: '已完成' },
  { value: 'needs_review', label: '待核对' },
  { value: 'duplicated', label: '重复' },
  { value: 'failed', label: '失败' },
  { value: 'red_flush', label: '已冲红' },
]

/** 游客：外部只读账号，发票相关敏感信息统一显示为 **** */
export const MASK = '****'
export const isGuest = () => store.me.role === 'guest'
/** 敏感文本：游客返回 ****，其余原样（空值仍显示 -） */
export const maskText = (value) => (isGuest() ? MASK : value || '-')

export const statusLabel = (s) => STATUS_MAP[s]?.label || s || '-'

/** 非终态：后端还在跑 OCR，字段迟早会填上，空值应显示「识别中」。
 * 终态（needs_review / done / failed / duplicated）空值才显示「-」。 */
export const PENDING_STATUSES = new Set(['queued', 'processing'])
export const isPending = (s) => PENDING_STATUSES.has(s)

export function fmtMoney(v) {
  if (v === null || v === undefined || v === '') return '-'
  const n = Number(v)
  return Number.isFinite(n) ? n.toFixed(2) : '-'
}

export function fmtSize(bytes) {
  if (!bytes) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
