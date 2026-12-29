/**
 * 与米奇妙妙屋主站同步界面风格。
 *
 * 主站在 <html data-theme="rog"> 上切换深色电竞风格，并把选择写进 localStorage.qs_theme。
 * 发票系统是同源 iframe 内嵌页，所以三条通道都接：
 *  1) 启动时直接读 localStorage（首帧就是正确主题）
 *  2) 监听 storage 事件（主站自身改 localStorage 时，同源的其他文档会收到）
 *  3) 监听 postMessage（主站如果选择主动通知，也兼容）
 */

const THEME_KEY = 'qs_theme'

export function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'rog' ? 'rog' : 'classic'
  } catch {
    return 'classic'
  }
}

export function applyTheme(theme) {
  const rog = theme === 'rog'
  document.documentElement.setAttribute('data-theme', rog ? 'rog' : 'classic')
  const cs = document.querySelector('meta[name="color-scheme"]')
  if (cs) cs.setAttribute('content', rog ? 'dark' : 'light')
  const tc = document.querySelector('meta[name="theme-color"]')
  if (tc) tc.setAttribute('content', rog ? '#000000' : '#f5f5f7')
}

export function initTheme() {
  applyTheme(readTheme())
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY) applyTheme(e.newValue === 'rog' ? 'rog' : 'classic')
  })
  window.addEventListener('message', (e) => {
    const data = e && e.data
    if (data && data.type === 'qs-theme') applyTheme(data.theme === 'rog' ? 'rog' : 'classic')
  })
}
