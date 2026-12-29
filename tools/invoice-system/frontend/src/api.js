import axios from 'axios'
import { ElMessage } from 'element-plus'

/**
 * 接口基地址。
 *
 * 生产环境走主站 /invoice/ 反代，页面地址是 /invoice/#/list —— hash 路由不会改变
 * pathname，所以拿 pathname 去掉末尾斜杠再加上 /api，就得到 /invoice/api。
 * 本机直接访问 127.0.0.1:3490 时 pathname 是 /，得到 /api。
 */
export const API_BASE = `${location.pathname.replace(/\/+$/, '')}/api`

export const http = axios.create({ baseURL: API_BASE, timeout: 120000 })

http.interceptors.response.use(
  (res) => res,
  async (err) => {
    let detail = err.message || '请求失败'
    // 下载类接口用 blob 响应，错误体也是 blob，需要读回来
    if (err.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text()
        const body = JSON.parse(text)
        detail = body.detail || body.error || detail
      } catch {
        /* 忽略解析失败 */
      }
    } else if (err.response?.data?.detail) {
      detail = err.response.data.detail
    } else if (err.response?.data?.error) {
      // 主站反代拦截游客写请求时返回的是 error 字段，不是 detail
      detail = err.response.data.error
    }
    // 游客是只读账号：403 统一提示，避免露出 axios 的英文默认文案
    if (err.response?.status === 403) detail = '游客账号无权修改'
    ElMessage.error(typeof detail === 'string' ? detail : '请求失败')
    return Promise.reject(err)
  },
)

/** 从 Content-Disposition 里取文件名（后端用 filename*=UTF-8''xxx 形式）。 */
function filenameFrom(res, fallback) {
  const cd = res.headers?.['content-disposition'] || ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)
  if (star) {
    try {
      return decodeURIComponent(star[1])
    } catch {
      /* 继续走 fallback */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(cd)
  if (plain) return plain[1]
  return fallback
}

/** 保存 blob 到本地（不经过后端二次转发）。 */
export function saveBlob(res, fallbackName) {
  const name = filenameFrom(res, fallbackName)
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // 让浏览器有机会开始下载再释放
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return name
}

export async function downloadOne(id, name) {
  const res = await http.get(`/invoices/${id}/download`, { responseType: 'blob' })
  saveBlob(res, name || `invoice-${id}.pdf`)
}

export async function downloadZip(ids) {
  const res = await http.post('/download/zip', ids, { responseType: 'blob' })
  saveBlob(res, '发票.zip')
}

export async function exportExcel(params) {
  const res = await http.get('/export.xlsx', { params, responseType: 'blob' })
  saveBlob(res, '发票导出.xlsx')
}
