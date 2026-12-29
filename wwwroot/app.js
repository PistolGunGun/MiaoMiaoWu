/* ============================================================
   米奇妙妙屋 · 前端逻辑（原生 JS，无构建）
   ============================================================ */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const money = (n) => {
  if (n === null || n === undefined || n === '') return '—';
  const v = Number(n);
  if (Number.isNaN(v)) return '—';
  return '¥' + v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const pct = (n) => (n === null || n === undefined ? '—' : (Number(n) * 100).toFixed(1) + '%');
const int = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('zh-CN'));

const ICONS = {
  tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.6 13.4 12 22l-9-9 8.6-8.6a2 2 0 0 1 1.4-.6H20a2 2 0 0 1 2 2v6.2a2 2 0 0 1-.6 1.4Z"/><circle cx="16.5" cy="7.5" r="1.4"/></svg>',
  table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 15h18M9 9.5V20M15 9.5V20"/></svg>',
  cpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/></svg>',
  tuning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 4v16M12 4v10M19 4v16"/><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="10" r="2.2"/><circle cx="19" cy="14" r="2.2"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6 1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09A1.65 1.65 0 0 0 19.4 15Z"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5.5a3 3 0 0 1 0 5.8M18 20a6 6 0 0 0-2-4.5"/></svg>',
  history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v4.5h4.5"/><path d="M12 7.5V12l3 1.8"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5A2.5 2.5 0 0 1 6.5 2.5H20v17H6.5A2.5 2.5 0 0 0 4 22V5Z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3v18h18"/><path d="M6.5 15.5 10 11l3 3.2 4.5-6.2"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 3h14v18l-2.3-1.6-2.3 1.6-2.4-1.6L9.6 21 7.3 19.4 5 21V3Z"/><path d="M9 8h6M9 12h6"/></svg>',
  bot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 7V4"/><circle cx="12" cy="3.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="9" cy="12.6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12.6" r="1.2" fill="currentColor" stroke="none"/><path d="M9.6 16h4.8"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v11"/><path d="m7.5 10 4.5 4.5L16.5 10"/><path d="M4 18.5h16"/></svg>',
};

/* ── 状态 ─────────────────────────────────────────────── */
const state = {
  me: null,
  perms: [],
  settings: {},
  categories: [],
  parts: [],
  configs: [],
  pick: {},
};

const can = (p) => state.perms.includes(p);

/* ── 游客权限统一拦截 ──────────────────────────────────
 * 两层防护：
 *   1. 视觉层：渲染时给 [data-guard="xxx"] 元素动态加 .no-perm
 *      → CSS 灰化 + cursor:not-allowed + pointer-events:none
 *   2. 事件层：document 捕获阶段 click 拦截，点到但没权限 → toast 并阻止
 *      → 覆盖任何动态插入的按钮（innerHTML 拼接那种）
 *   3. 后端兜底：所有 Guard 不变（前端拦截是 UX 友好，不是安全边界）
 */
// 权限 token → 中文提示（toast 时更清楚）
const GUARD_LABEL = {
  'parts.write': '配件增删改',
  'parts.stock': '库存变更',
  'configs.write': '配置保存',
  'settings.write': '参数设置',
  'users.write': '账号管理',
  'stock.read': '库存查看',
  'cost.read': '成本价查看',
  'profit.read': '毛利查看',
  'audit.read': '操作记录',
  'custom.write': '自配试算保存',
  // 嵌入页访问（细粒度）
  'goofish.read': '闲鱼监控',
  'invoice.read': '发票管理',
  'tutorial.read': '聚水潭教程',
};

/** 当前登录账号是否为游客（只读账号，敏感名称统一打码） */
const isGuestUser = () => !!(state.me && state.me.role === 'guest');

/** 无权限提示：游客说清身份，其余角色用通用文案（权限可按账号单独配置，不再按角色硬编码） */
function guardMsg() {
  return state.me && state.me.role === 'guest' ? '游客账号无权修改' : '没有该操作权限';
}

// document 捕获阶段拦截——覆盖任何动态插入的按钮
document.addEventListener('click', (e) => {
  let el = e.target;
  while (el && el !== document) {
    const g = el.getAttribute && el.getAttribute('data-guard');
    if (g) {
      if (!can(g)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        // 不要 toast 已 disabled 按钮的点击（它们本来就发不出事件）
        if (el.disabled !== true) toast(guardMsg(), 'err');
        return;
      }
      break;
    }
    el = el.parentElement;
  }
}, true);

// 给 root 内所有 [data-guard="xxx"] 动态加 .no-perm class（渲染后调用）
function applyGuards(root = document) {
  if (!state.me) return;
  // 权限可能按账号单独配置（管理员可给任意账号开关），所以统一以服务端返回的 permissions 为准
  $$('[data-guard]', root).forEach((el) => {
    const perm = el.getAttribute('data-guard');
    const ok = can(perm);
    el.classList.toggle('no-perm', !ok);
    el.disabled = !ok;
    if (!ok) el.title = guardMsg() + (GUARD_LABEL[perm] ? '：' + GUARD_LABEL[perm] : '');
    else el.removeAttribute('title');
  });
}

/* ── 网络 ─────────────────────────────────────────────── */
// 同一账号可能在本机 + 公网手机同时登录：用本地存储的客户端 ID 区分设备，
// 这样「自配」的「使用中」能跨设备正常显示，而不是被当成同一个人。
function clientId() {
  let id = '';
  try { id = localStorage.getItem('qs_client_id') || ''; } catch { /* 隐私模式 */ }
  if (!id) {
    id = (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem('qs_client_id', id); } catch { /* ignore */ }
  }
  return id;
}

async function api(method, path, body) {
  const headers = body !== undefined ? { 'Content-Type': 'application/json' } : {};
  headers['X-Client-Id'] = clientId();
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
  }
  if (res.status === 401) {
    // 登录接口的 401 是账号密码错误，不能当成“登录已过期”去清空表单
    if (path === '/api/login') throw new Error((data && data.error) || '登录失败');
    showLogin();
    throw new Error((data && data.error) || '登录已过期，请重新登录');
  }
  if (!res.ok) {
    // 游客是只读账号：所有 403 统一成同一句提示，不暴露内部权限规则
    if (res.status === 403 && state.me && state.me.role === 'guest') throw new Error('游客账号无权修改');
    throw new Error((data && data.error) || ('请求失败：' + res.status));
  }
  return data;
}

/* ── 提示与弹窗 ───────────────────────────────────────── */
function toast(msg, type = 'ok') {
  const root = $('#toastRoot');
  const node = document.createElement('div');
  node.className = 'toast ' + (type === 'err' ? 'err' : type === 'ok' ? 'ok' : '');
  node.textContent = msg;
  root.appendChild(node);
  setTimeout(() => { node.style.transition = 'opacity .25s'; node.style.opacity = '0'; }, 2400);
  setTimeout(() => node.remove(), 2800);
}

function openModal(title, bodyHtml, { wide = false, footer = '' } = {}) {
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="modal-mask">
      <div class="modal ${wide ? 'wide' : ''}">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button class="icon-btn" data-close type="button">✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>
    </div>`;
  $$('[data-close]', root).forEach((b) => b.addEventListener('click', closeModal));
  const mask = $('.modal-mask', root);
  mask.addEventListener('mousedown', (e) => { if (e.target === mask) closeModal(); });
  return root;
}

function closeModal() { $('#modalRoot').innerHTML = ''; }

document.addEventListener('keydown', (e) => {
  const inEditable = /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
  if (e.key === 'Escape') closeModal();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && document.querySelector('#sheetSave')) {
    e.preventDefault();
    saveSheet();
  }
  // Ctrl+F 搜索配件（不在输入框里时接管，否则让浏览器原生查找）
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f' && !inEditable) {
    e.preventDefault();
    const cur = currentPageId;
    if (cur === 'parts') {
      const box = document.querySelector('#partsSearch');
      if (box) { box.focus(); box.select(); toast('已聚焦配件搜索框'); }
    } else {
      location.hash = '#/parts';
      setTimeout(() => {
        const box = document.querySelector('#partsSearch');
        if (box) { box.focus(); box.select(); toast('已跳转到配件库并聚焦搜索'); }
      }, 50);
    }
  }
  // Ctrl+N 新建配置（不在输入框里时）
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'n' && !inEditable) {
    e.preventDefault();
    location.hash = '#/sheet';
    setTimeout(() => openConfigEditor(null), 80);
  }
  // Ctrl+Shift+R 手动触发同步
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    triggerManualSync();
  }
});

async function triggerManualSync() {
  if (!state.me) { toast('请先登录', 'err'); return; }
  try {
    toast('正在触发聚水潭同步…');
    const r = await api('POST', '/api/sync/trigger');
    toast(r && r.triggeredAt
      ? '已触发同步，请等待 Edge 扩展执行（通常 15 秒内开始）'
      : '已触发同步');
  } catch (e) { toast(e.message || '触发同步失败', 'err'); }
}

/* ── 登录 ─────────────────────────────────────────────── */
const LOGIN_KEY = 'qs_login_v1';
const encPwd = (s) => btoa(unescape(encodeURIComponent(s)));
const decPwd = (s) => { try { return decodeURIComponent(escape(atob(s))); } catch { return ''; } };
function loadLoginPrefs() {
  try { return JSON.parse(localStorage.getItem(LOGIN_KEY) || 'null'); } catch { return null; }
}
function saveLoginPrefs(p) {
  try { p ? localStorage.setItem(LOGIN_KEY, JSON.stringify(p)) : localStorage.removeItem(LOGIN_KEY); } catch { /* ignore */ }
}
let autoLoginTried = false;

function showLogin() {
  stopHealthWatch();
  // 会话过期后必须停掉后台轮询，否则 4~5 秒一次的 401 会反复清空登录表单
  stopAuditWatch();
  stopCustomWatch();
  closeModal();
  $('#appView').hidden = true;
  $('#loginView').hidden = false;

  // 登录框始终保持空白，不自动填入账号密码；自动登录在后台直接用保存的凭据
  const form = $('#loginForm');
  form.username.value = '';
  form.password.value = '';
  $('#loginError').textContent = '';

  const p = loadLoginPrefs();
  if (p) {
    $('#rememberPwd').checked = !!p.remember;
    $('#autoLogin').checked = !!p.auto;
  }
  maybeAutoLogin();
}

function maybeAutoLogin() {
  if (autoLoginTried) return;
  const p = loadLoginPrefs();
  if (!p || !p.auto || !p.remember) return;
  const pass = decPwd(p.p || '');
  if (!p.u || !pass) return;

  autoLoginTried = true;
  const form = $('#loginForm');
  form.username.value = p.u;
  form.password.value = pass;
  form.requestSubmit();
}

$('#autoLogin').addEventListener('change', (e) => {
  if (e.target.checked) $('#rememberPwd').checked = true;
});
$('#rememberPwd').addEventListener('change', (e) => {
  if (!e.target.checked) $('#autoLogin').checked = false;
});

/* ── 服务健康提示 ─────────────────────────────────────── */
let healthTimer = null;

async function refreshHealth() {
  const el = $('#healthChip');
  if (!el) return;
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const s = data.sync || {};
    el.classList.add('ok');
    el.classList.remove('bad');
    el.title = s.last ? '最近聚水潭同步：' + s.last : '尚无聚水潭同步记录';
    $('.hc-text', el).textContent = s.last ? '服务正常 · 同步 ' + s.last.slice(5, 16) : '服务正常';
  } catch {
    el.classList.remove('ok');
    el.classList.add('bad');
    el.title = '无法连接服务';
    $('.hc-text', el).textContent = '服务异常';
  }
}

function startHealthWatch() {
  stopHealthWatch();
  refreshHealth();
  healthTimer = setInterval(refreshHealth, 60000);
}

function stopHealthWatch() {
  if (healthTimer) { clearInterval(healthTimer); healthTimer = null; }
}

function showApp() {
  $('#loginView').hidden = true;
  $('#appView').hidden = false;
  const u = state.me;
  const name = u.displayName || u.username || '';
  $('#sideUser').innerHTML = `
    <div class="su-name" title="${esc(name)}">${esc(name)}</div>
    <div class="su-role">${esc(u.roleLabel || '—')}</div>`;
  $('#brandName').textContent = state.settings.companyName || '米奇妙妙屋';
  document.title = state.settings.companyName || '米奇妙妙屋';
  startHealthWatch();
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const btn = $('#loginBtn');
  const remember = $('#rememberPwd').checked;
  const auto = $('#autoLogin').checked;
  const username = form.username.value.trim();
  const password = form.password.value;
  $('#loginError').textContent = '';
  btn.disabled = true;
  btn.textContent = '登录中…';
  try {
    await api('POST', '/api/login', { username, password });
    if (remember) saveLoginPrefs({ u: username, p: encPwd(password), remember: true, auto });
    else saveLoginPrefs(null);
    autoLoginTried = true;
    form.reset();
    await boot(true);
  } catch (err) {
    $('#loginError').textContent = err.message;
    if (auto) {
      $('#loginForm').password.value = '';
      const p = loadLoginPrefs();
      // 自动登录用的旧密码失效了：清掉，避免每次打开都重试错误密码
      if (p && decPwd(p.p || '') === password) {
        p.auto = false;
        p.remember = false;
        p.p = '';
        saveLoginPrefs(p);
        $('#rememberPwd').checked = false;
      } else if (p) {
        p.auto = false;
        saveLoginPrefs(p);
      }
      $('#autoLogin').checked = false;
    }
  } finally {
    btn.disabled = false;
    btn.textContent = '登 录';
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  if (currentPageId === 'custom') releaseCustomLock();
  stopAuditWatch();
  try { await api('POST', '/api/logout'); } catch { /* ignore */ }
  const p = loadLoginPrefs();
  if (p) { p.auto = false; saveLoginPrefs(p); }
  state.me = null;
  state.perms = [];
  showLogin();
  closeModal();
});

/* ── 导航 ─────────────────────────────────────────────── */
// 所有页面都对登录账号可见（游客也能进），页内的写操作按钮再由 data-guard 禁用；
// 敏感数值（成本/库存/毛利等）在页内用 *** 打码，而不是把列或入口直接隐藏。
const NAV = [
  { id: 'sheet', label: '配置表', icon: 'table', perm: () => can('configs.read') || isGuestUser() },
  { id: 'custom', label: '自配', icon: 'tuning', perm: () => can('custom.write') || isGuestUser() },
  { id: 'goofish', label: '闲鱼监控', icon: 'tag', perm: () => can('goofish.read') },
  { id: 'invoice', label: '发票管理', icon: 'receipt', perm: () => can('invoice.read') },
  { id: 'aibot', label: 'AI助手', icon: 'bot', perm: () => can('aibot.read') },
  { id: 'parts', label: '配件库', icon: 'cpu', perm: () => can('parts.read') || isGuestUser() },
  { id: 'stocktrend', label: '库存曲线', icon: 'chart', perm: () => can('stock.read') || isGuestUser() },
  { id: 'settings', label: '参数设置', icon: 'gear', perm: () => can('settings.write') || isGuestUser() },
  { id: 'users', label: '账号管理', icon: 'users', perm: () => can('users.write') },
  { id: 'audit', label: '操作记录', icon: 'history', perm: () => can('audit.read') || isGuestUser(), reveal: true },
  { id: 'tutorial', label: '聚水潭教程', icon: 'book', perm: () => can('tutorial.read') },
];

// 窄屏底部只保留 5 个高频页，其余收进最右的「更多」九宫格
const NAV_PRIMARY = ['sheet', 'custom', 'parts', 'goofish'];

function navItemHtml(n) {
  const locked = !n.perm();
  return `<a class="nav-item${locked ? ' nav-locked' : ''}" data-page="${n.id}">${ICONS[n.icon] || ''}<span>${esc(n.label)}</span></a>`;
}

function buildNav() {
  const nav = $('#nav');
  // 带 reveal 的项（如操作记录）即使没权限也显示，点击后由 route() 提示无权查看
  const items = NAV.filter((n) => n.perm() || n.reveal);
  if (!isNarrow()) {
    nav.innerHTML = items.map(navItemHtml).join('');
    return;
  }
  const primary = NAV_PRIMARY.map((id) => items.find((n) => n.id === id)).filter(Boolean);
  nav.innerHTML = primary.map(navItemHtml).join('')
    + `<button class="nav-item nav-more" type="button" data-page="more">${ICONS.grid || ''}<span>更多</span></button>`;
}

function openMoreSheet() {
  const items = NAV.filter((n) => (n.perm() || n.reveal) && !NAV_PRIMARY.includes(n.id));
  const grid = items.map((n) => `
    <a class="more-item${n.perm() ? '' : ' nav-locked'}" data-page="${n.id}">
      <span class="more-ico">${ICONS[n.icon] || ''}</span>
      <span class="more-label">${esc(n.label)}</span>
    </a>`).join('');
  openModal('更多', `<div class="more-grid">${grid}</div>`,
    { footer: '<button class="btn danger" id="moreLogout" type="button">退出登录</button>' });
  $$('.more-item', $('#modalRoot')).forEach((a) => a.addEventListener('click', closeModal));
  const lo = $('#moreLogout');
  if (lo) lo.addEventListener('click', () => { closeModal(); $('#logoutBtn').click(); });
}

// 「更多」是按钮不是链接，单独接管点击
$('#nav').addEventListener('click', (e) => {
  if (e.target.closest('.nav-more')) { e.preventDefault(); openMoreSheet(); }
});

// 导航项不写 href：避免鼠标悬停时浏览器状态栏露出完整入口地址。
// 点击仍然走 hash 路由，键盘/中键等非主要路径不受影响。
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-page]');
  if (!a) return;
  const page = a.dataset.page;
  if (!page || page === 'more') return;
  e.preventDefault();
  if (a.closest('.modal-mask')) closeModal();
  location.hash = '#/' + page;
});

const TITLES = {
  sheet: ['配置表', '内部调整配置 · 实时看利润'],
  custom: ['自配', '自选配件试算 · 3 份对比利润'],
  goofish: ['闲鱼监控', '闲鱼智能监控 · 独立服务内嵌'],
  invoice: ['发票管理', '上传归档 · 自动识别 · 分类检索 · 批量导出'],
  aibot: ['AI助手', '飞书群机器人 · DeepSeek 对话 · 配置与记录'],
  parts: ['配件库', '编码 · 规格 · 成本 · 库存（聚水潭同步）'],
  settings: ['参数设置', '计价口径与系统参数'],
  users: ['账号管理', '成员与权限'],
  audit: ['操作记录', '谁在什么时候改了什么（仅管理员可见）'],
  tutorial: ['聚水潭教程', '关键词搜索 · 图片指引'],
};

let currentPageId = '';

/* ── 闲鱼智能监控：独立分页 ───────────────────────────── */
// 独立进程监听 8000，由 QuoteSystem 的 /gf 反向代理同源转发。
let goofishStatusTimer = null;
function gfFromNow(d) {
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
  if (diff < 604800) return Math.floor(diff / 86400) + ' 天前';
  return d.toLocaleString();
}
async function refreshGoofishStatus() {
  const el = $('#gfStatus');
  if (!el) return;
  try {
    // 必须带上同源 cookie：/gf 代理现在要求登录，omit 会拿到 401 被误判成「无响应」
    const data = await fetch('/gf/api/dashboard/summary', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null));
    if (!data?.summary) {
      el.innerHTML = `<span class="badge bad">监控服务无响应</span>`;
      return;
    }
    const s = data.summary;
    const runCount = s.running_tasks || 0;
    const total = s.enabled_tasks || 0;
    const last = s.last_updated_at ? new Date(s.last_updated_at.replace(' ', 'T')) : null;
    const runBadge = runCount > 0
      ? `<span class="badge ok">● 运行中 ${runCount}/${total}</span>`
      : total > 0
        ? `<span class="badge soft">● 空闲 ${total} 个任务</span>`
        : `<span class="badge soft">无启用任务</span>`;
    const lastTxt = last && !isNaN(last)
      ? `最近扫描 ${gfFromNow(last)}`
      : '尚未扫描';
    el.innerHTML = `${runBadge} <span class="muted">${lastTxt}</span> · 已采集 <strong>${s.scanned_items || 0}</strong> 条`;
  } catch {
    el.innerHTML = `<span class="badge bad">监控服务离线</span>`;
  }
}

/* 内嵌页（闲鱼监控 / 发票管理 / AI助手）跟随界面风格：
   同源代理（/gf、/invoice、/aibot），加载完成后直接往子文档注入样式，
   切回经典主题时再移除，不改动对应服务的源码。 */

/* 与主题无关的底样式：始终注入。
   隐藏子页面自带的表头（主站已有标题区），并预留滚动条位置。 */
const FRAME_BASE_CSS = {
  invoice: `
/* 发票管理是自研 Vue 应用（/invoice）：自带完整样式与双主题，
   主站不需要往里注入任何皮肤，只固定滚动条位置，避免内容变化时横向抖动。 */
html{scrollbar-gutter:stable}
`,
  aibot: `
/* AI助手是自研子应用（/aibot）：自己读取 localStorage.qs_theme 切换双主题，
   主站不注入皮肤，只固定滚动条位置，避免内容变化时横向抖动。 */
html{scrollbar-gutter:stable}
`,
};

const FRAME_THEME_CSS = {
  goofish: `
:root{--background:0 0% 0%;--foreground:0 0% 92%;--card:0 0% 4%;--card-foreground:0 0% 94%;
--popover:0 0% 5%;--popover-foreground:0 0% 94%;--primary:352 100% 35%;--primary-foreground:0 0% 100%;
--secondary:0 0% 8%;--secondary-foreground:0 0% 90%;--muted:0 0% 12%;--muted-foreground:0 0% 78%;
--accent:352 100% 14%;--accent-foreground:0 0% 98%;--destructive:356 95% 50%;--destructive-foreground:0 0% 100%;
--border:0 0% 18%;--input:0 0% 18%;--ring:352 100% 45%;--radius:0px}
html{color-scheme:dark;background:#000}
body{background:#000 !important;color:hsl(0 0% 92%)}
*{box-shadow:none !important}
html::after{content:"";position:fixed;top:0;left:0;right:0;height:3px;z-index:2147483647;pointer-events:none;
background:linear-gradient(90deg,#6d0008,#B20012 32%,#ff3350 50%,#B20012 68%,#6d0008)}
/* 页面里写死白底的 Tailwind 类：统一压成低透明白 */
:is([class*="bg-white"],[class*="bg-slate-50"],[class*="bg-slate-100"],[class*="bg-[#fbfbfd]"]){background-color:rgba(255,255,255,.06) !important}
[class*="app-surface"]{background-color:rgba(255,255,255,.05) !important}
header[class*="bg-white"],header[class*="bg-slate-50"]{background-color:rgba(0,0,0,.72) !important}
aside[class*="bg-white"],aside[class*="bg-slate-50"]{background-color:rgba(255,255,255,.04) !important}
:is([class*="text-slate-9"],[class*="text-slate-8"],[class*="text-gray-9"],[class*="text-gray-8"],[class*="text-black"]){color:#f2f2f5 !important}
:is([class*="text-slate-7"],[class*="text-slate-6"],[class*="text-gray-7"],[class*="text-gray-6"]){color:#d8dade !important}
:is([class*="text-slate-5"],[class*="text-slate-4"],[class*="text-slate-3"],[class*="text-gray-5"],[class*="text-gray-4"],[class*="text-gray-3"]){color:#c3c7cd !important}
/* 浅色语义底（50/100/200 档）在纯黑上会变成"亮字压亮底"，换成同色相低透明 */
:is([class*="bg-red-50"],[class*="bg-red-100"],[class*="bg-red-200"],[class*="bg-rose-50"],[class*="bg-rose-100"]){background-color:rgba(244,63,94,.18) !important}
:is([class*="bg-amber-50"],[class*="bg-amber-100"],[class*="bg-amber-200"],[class*="bg-yellow-50"],[class*="bg-yellow-100"],[class*="bg-orange-50"],[class*="bg-orange-100"]){background-color:rgba(245,158,11,.18) !important}
:is([class*="bg-emerald-50"],[class*="bg-emerald-100"],[class*="bg-emerald-200"],[class*="bg-green-50"],[class*="bg-green-100"],[class*="bg-green-200"]){background-color:rgba(16,185,129,.18) !important}
:is([class*="bg-blue-50"],[class*="bg-blue-100"],[class*="bg-blue-200"],[class*="bg-indigo-50"],[class*="bg-indigo-100"],[class*="bg-sky-50"],[class*="bg-sky-100"],[class*="bg-cyan-50"]){background-color:rgba(59,130,246,.18) !important}
:is([class*="bg-violet-50"],[class*="bg-violet-100"],[class*="bg-purple-50"],[class*="bg-purple-100"],[class*="bg-fuchsia-50"]){background-color:rgba(139,92,246,.18) !important}
:is([class*="bg-slate-200"],[class*="bg-slate-300"],[class*="bg-gray-200"],[class*="bg-zinc-200"]){background-color:rgba(255,255,255,.1) !important}
/* 语义色 600/700 档在纯黑上发暗，按色相提亮（红仍是红、绿仍是绿） */
:is([class*="text-red-6"],[class*="text-red-7"],[class*="text-rose-6"],[class*="text-rose-7"]){color:#ff7f7f !important}
:is([class*="text-amber-6"],[class*="text-amber-7"],[class*="text-yellow-6"],[class*="text-yellow-7"],[class*="text-orange-6"],[class*="text-orange-7"]){color:#ffc266 !important}
:is([class*="text-emerald-6"],[class*="text-emerald-7"],[class*="text-green-6"],[class*="text-green-7"]){color:#5fe3a1 !important}
:is([class*="text-blue-6"],[class*="text-blue-7"],[class*="text-indigo-6"],[class*="text-sky-6"],[class*="text-cyan-6"]){color:#85b4ff !important}
:is([class*="text-violet-6"],[class*="text-violet-7"],[class*="text-purple-6"],[class*="text-fuchsia-6"]){color:#c5a6ff !important}
:is(input,textarea){color:#f2f2f5 !important}
:is(input,textarea)::placeholder{color:#9aa0a7 !important}
body{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
:is([class*="border-slate"],[class*="border-black"]){border-color:rgba(255,255,255,.15) !important}
::-webkit-scrollbar-thumb{background:rgba(178,0,18,.55)}
::-webkit-scrollbar-thumb:hover{background:rgba(214,0,22,.75)}
`,
  invoice: `
/* 发票管理子应用自己读取 localStorage.qs_theme 切 ROG 深色风格，
   主站不再注入皮肤，避免两套规则互相覆盖。 */
`,
  aibot: `
/* AI助手子应用自己读取 localStorage.qs_theme 切 ROG 深色风格，
   主站不再注入皮肤，避免两套规则互相覆盖。 */
`,
};

const frameThemeState = new WeakMap();

// 解析计算后的颜色字符串为 [r,g,b,a]
function frameRGB(css) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/.exec(css || '');
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] == null ? 1 : Number(m[4])];
}

// WCAG 相对亮度与对比度，用来判断文字是否看得清
function frameLum(rgb) {
  const f = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}

function frameContrast(a, b) {
  const l1 = frameLum(a);
  const l2 = frameLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// 判断计算后的背景色是否"接近白"（含半透明白）
function frameIsWhite(css) {
  const c = frameRGB(css);
  return !!c && c[3] > 0.5 && c[0] > 225 && c[1] > 225 && c[2] > 225;
}

function syncFrameTheme(frame, key) {
  if (!frame) return;
  try {
    const doc = frame.contentDocument;
    if (!doc || !doc.head) return;
    const on = document.documentElement.getAttribute('data-theme') === 'rog';
    const old = doc.getElementById('qs-theme-rog');
    const state = frameThemeState.get(doc);

    // 与主题无关的底样式：隐藏子页面自带表头 + 统一基础观感（两套风格都要）
    const baseCss = FRAME_BASE_CSS[key];
    if (baseCss) {
      let base = doc.getElementById('qs-embed-css');
      if (!base) {
        base = doc.createElement('style');
        base.id = 'qs-embed-css';
        doc.head.appendChild(base);
      }
      base.textContent = baseCss;
    }

    // 切回经典：撤掉注入的主题样式，并把改过的内联样式逐条还原（表头隐藏保留）
    if (!on) {
      if (old) old.remove();
      if (state) {
        if (state.mo) state.mo.disconnect();
        state.touched.forEach(([el, prop, prev]) => {
          if (prev) el.style.setProperty(prop, prev);
          else el.style.removeProperty(prop);
          delete el.__qsRogDone;
          delete el.__qsRogText;
        });
        frameThemeState.delete(doc);
      }
      return;
    }

    let el = old;
    if (!el) {
      el = doc.createElement('style');
      el.id = 'qs-theme-rog';
      doc.head.appendChild(el);
    }
    el.textContent = FRAME_THEME_CSS[key] || '';

    if (state || !doc.body) return;

    // 运行时兜底：
    // 1) 写死的近白实底块直接压成深色（内联 !important 优先级最高），小色块不动；
    // 2) 文字按「与真实背景的对比度」统一校正：不足 4.5:1 就沿自身色相提亮/压暗，
    //    红色仍是红、绿色仍是绿，只调亮度，避免状态色被抹平。
    const touched = [];
    const darkenBox = (node) => {
      if (!node || node.nodeType !== 1 || node.__qsRogDone) return;
      const r = node.getBoundingClientRect();
      if (r.width * r.height < 2000) return;
      const bg = doc.defaultView.getComputedStyle(node).backgroundColor;
      if (!frameIsWhite(bg)) return;
      node.__qsRogDone = true;
      touched.push([node, 'background-color', node.style.getPropertyValue('background-color')]);
      node.style.setProperty('background-color', '#0b0b0c', 'important');
    };
    // 自身色往上找第一个不透明背景，作为对比度基准
    const effectiveBg = (node) => {
      let n = node;
      while (n && n.nodeType === 1) {
        const c = frameRGB(doc.defaultView.getComputedStyle(n).backgroundColor);
        if (c && c[3] > 0.5) return c;
        n = n.parentElement;
      }
      return [0, 0, 0, 1];
    };
    const brightenText = (node) => {
      if (!node || node.nodeType !== 1 || node.__qsRogText) return;
      let hasText = false;
      for (const n of node.childNodes) {
        if (n.nodeType === 3 && n.nodeValue.trim()) { hasText = true; break; }
      }
      if (!hasText) return;
      const cs = doc.defaultView.getComputedStyle(node);
      const fg = frameRGB(cs.color);
      if (!fg) return;
      // 完全透明/近透明（渐变文字用 background-clip 那种）不参与校正
      if (fg[3] < 0.15) return;
      const bg = effectiveBg(node);
      let op = Number(cs.opacity);
      if (Number.isNaN(op)) op = 1;
      // 半透明文字叠在深底上，实际亮度会被拉低（text-muted/80 这类），先按合成后的颜色算
      const eff = () => [
        bg[0] + (fg[0] - bg[0]) * op,
        bg[1] + (fg[1] - bg[1]) * op,
        bg[2] + (fg[2] - bg[2]) * op,
        1,
      ];
      const TARGET = 7; // 中文小字笔画密，按 AAA 的 7:1 校准
      let changed = false;
      if (op < 0.92 && frameContrast(eff(), bg) < TARGET) {
        touched.push([node, 'opacity', node.style.getPropertyValue('opacity')]);
        node.style.setProperty('opacity', '1', 'important');
        op = 1;
        changed = true;
      }
      if (frameContrast(eff(), bg) < TARGET) {
        const toLight = frameLum(bg) < 0.5;
        let out = fg.slice();
        for (let i = 0; i < 12 && frameContrast(out, bg) < TARGET; i++) {
          out = toLight
            ? [out[0] + (255 - out[0]) * 0.22, out[1] + (255 - out[1]) * 0.22, out[2] + (255 - out[2]) * 0.22, 1]
            : [out[0] * 0.78, out[1] * 0.78, out[2] * 0.78, 1];
        }
        touched.push([node, 'color', node.style.getPropertyValue('color')]);
        node.style.setProperty('color', `rgb(${out.slice(0, 3).map((v) => Math.round(v)).join(',')})`, 'important');
        changed = true;
      }
      if (changed) node.__qsRogText = true;
    };
    const scan = (node) => {
      darkenBox(node);
      if (key === 'goofish') brightenText(node);
    };
    doc.querySelectorAll('body *').forEach(scan);
    const mo = new MutationObserver((list) => {
      list.forEach((m) => {
        if (m.type !== 'childList') return;
        m.addedNodes.forEach((n) => {
          scan(n);
          if (n.querySelectorAll) n.querySelectorAll('*').forEach(scan);
        });
      });
    });
    mo.observe(doc.body, { childList: true, subtree: true });
    frameThemeState.set(doc, { mo, touched });
  } catch { /* 跨域或文档尚未就绪时跳过 */ }
}

function syncAllFrameThemes() {
  syncFrameTheme($('#gfFrame'), 'goofish');
  syncFrameTheme($('#invoiceFrame'), 'invoice');
  syncFrameTheme($('#aibotFrame'), 'aibot');
}

// 内嵌页首帧先隐藏，等样式注入完成再淡入：
// 否则子页面会先按自身浅色布局画一帧，再被隐藏表头/压深背景改动，看起来像抖一下。
function bindFrameReveal(frame, key) {
  if (!frame) return;
  frame.addEventListener('load', () => {
    frame.dataset.ready = '1';
    syncFrameTheme(frame, key);
    requestAnimationFrame(() => requestAnimationFrame(() => frame.classList.remove('frame-loading')));
  });
}

/* 内嵌页常驻：切走时停到屏幕外的池子里（仍留在文档中，不卸载、不重新请求），
   切回来直接挂回原位。第二次进入起是零加载，不会再有转圈/延迟。 */
let framePoolEl = null;
function framePool() {
  if (!framePoolEl) {
    framePoolEl = document.createElement('div');
    framePoolEl.id = 'framePool';
    framePoolEl.className = 'frame-pool';
    document.body.appendChild(framePoolEl);
  }
  return framePoolEl;
}
function parkFrames(root) {
  if (!root) return;
  const frames = root.querySelectorAll('.gf-frame');
  if (!frames.length) return;
  const pool = framePool();
  frames.forEach((f) => {
    // 停车位是整屏 fixed 容器：若让 iframe 跟着撑满，子文档会按整屏宽度重排，
    // 挂回原位时再缩回来，居中内容看起来会「往左靠一下」。停车前把当前尺寸锁成 px。
    const r = f.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      f.style.width = `${r.width}px`;
      f.style.height = `${r.height}px`;
    }
    pool.appendChild(f);
  });
}

// 挂回页面：复用已加载过的 iframe。先按锁定尺寸挂上再解除内联尺寸，
// 并隐藏一帧等子文档按最终宽度重排完再淡入，避免画出一帧旧宽度造成横向抽动。
function mountFrame(host, frame) {
  if (!host || !frame) return;
  if (host.lastElementChild !== frame) {
    // 首次挂载（还没 load）交给 bindFrameReveal 的 load 回调去揭示，
    // 这里只处理已经就绪的二次挂载，否则会提前露出未注入样式的浅色首帧。
    const ready = frame.dataset.ready === '1';
    frame.classList.add('frame-loading');
    host.appendChild(frame);
    frame.style.width = '';
    frame.style.height = '';
    if (ready) requestAnimationFrame(() => requestAnimationFrame(() => frame.classList.remove('frame-loading')));
    return;
  }
  if (frame.dataset.ready === '1') frame.classList.remove('frame-loading');
}

let goofishFrameEl = null;
function ensureGoofishFrame() {
  if (goofishFrameEl) return goofishFrameEl;
  const f = document.createElement('iframe');
  f.id = 'gfFrame';
  f.className = 'gf-frame frame-loading';
  f.title = '闲鱼智能监控';
  // 首次加载带时间戳穿透缓存：内嵌页改版后浏览器仍可能命中旧入口 HTML
  f.src = `/gf/?t=${Date.now()}`;
  bindFrameReveal(f, 'goofish');
  goofishFrameEl = f;
  return f;
}

function pageGoofish() {
  $('#main').innerHTML = `
    <div class="gf-page">
      <div id="gfStatus" class="gf-status">
        <span class="badge soft">监控状态加载中…</span>
      </div>
    </div>`;
  mountFrame($('.gf-page'), ensureGoofishFrame());
  refreshGoofishStatus();
  if (goofishStatusTimer) clearInterval(goofishStatusTimer);
  goofishStatusTimer = setInterval(refreshGoofishStatus, 30_000);
}

/* ── 发票管理：独立分页 ───────────────────────────────── */
// 自研服务：Vue 3 + Element Plus 前端 / FastAPI 后端（127.0.0.1:3490），
// 由主站 /invoice 反代同源转发；登录态由反代注入身份头带入，iframe 内不用再登录。
// 子应用自己读 localStorage.qs_theme 切换经典/ROG 风格，主站不需要注入皮肤。
const INVOICE_EMBED_VERSION = 1;
const invoiceUrl = () => `/invoice/?v=${INVOICE_EMBED_VERSION}`;

let invoiceFrameEl = null;
function ensureInvoiceFrame() {
  if (invoiceFrameEl) return invoiceFrameEl;
  const f = document.createElement('iframe');
  f.id = 'invoiceFrame';
  f.className = 'gf-frame frame-loading';
  f.title = '发票管理';
  f.src = invoiceUrl();
  bindFrameReveal(f, 'invoice');
  invoiceFrameEl = f;
  return f;
}

function pageEmbed(frame) {
  $('#main').innerHTML = '<div class="gf-page"></div>';
  mountFrame($('.gf-page'), frame);
}

function pageInvoice() {
  pageEmbed(ensureInvoiceFrame());
}

/* ── AI助手：独立分页 ───────────────────────────────────── */
// 复用飞书机器人服务（tools/feishu-invoice-bot，控制台 127.0.0.1:8090），
// 由主站 /aibot 反代同源转发；子应用自己读 localStorage.qs_theme 切换双主题。
let aibotFrameEl = null;
function ensureAibotFrame() {
  if (aibotFrameEl) return aibotFrameEl;
  const f = document.createElement('iframe');
  f.id = 'aibotFrame';
  f.className = 'gf-frame frame-loading';
  f.title = 'AI助手';
  f.src = '/aibot/';
  bindFrameReveal(f, 'aibot');
  aibotFrameEl = f;
  return f;
}

function pageAibot() {
  pageEmbed(ensureAibotFrame());
}

// 手机端断点：与 styles.css 里的 @media (max-width: 860px) 保持一致
const mqNarrow = window.matchMedia('(max-width: 860px)');
const isNarrow = () => mqNarrow.matches;

// 横竖屏切换/窗口缩放跨过断点时，重建导航（桌面全量 ↔ 手机 5+更多）
mqNarrow.addEventListener('change', () => { buildNav(); if (currentPageId) route(); });

/* ── 发票子应用预取 ──────────────────────────────────────
 * 发票是独立 Vue 应用，第一次点开要下载并解析几百 KB JS，容易卡一下。
 * 登录后空闲时把它的 index.html 与 assets 预取进浏览器缓存
 * （后端对带 hash 的资源下发 immutable 缓存头），首次点击基本秒开。
 * 只预取、不执行，失败也不影响正常使用。
 */
let invoiceWarmScheduled = false;
async function warmInvoiceApp() {
  try {
    const res = await fetch('/invoice/', { credentials: 'same-origin' });
    if (!res.ok) return;
    const html = await res.text();
    const files = Array.from(
      html.matchAll(/(?:src|href)="\.?\/(assets\/[^"]+)"/g),
      (m) => '/invoice/' + m[1],
    );
    await Promise.all(files.map((u) => fetch(u, { credentials: 'same-origin' }).catch(() => {})));
  } catch { /* 预取失败忽略 */ }
}

async function route() {
  if (!state.me) return;
  // 登录后空闲时预取发票子应用，避免第一次点开「发票管理」时卡顿
  if (!invoiceWarmScheduled) {
    invoiceWarmScheduled = true;
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 1200));
    idle(() => warmInvoiceApp(), { timeout: 3000 });
  }
  const raw = location.hash.replace(/^#\/?/, '');
  const pageId = (raw.split('?')[0] || '');
  let def = NAV.find((n) => n.id === pageId);
  if (def && !def.perm()) {
    // 入口是可见的（reveal），但当前账号没有权限：明确提示「无权查看」，再回到有权限的页面
    toast(`无权查看「${def.label}」`, 'err');
    def = null;
  }
  if (!def || !def.perm()) def = NAV.find((n) => n.perm());
  // 把 hash 同步为实际展示的页面，避免刷新/缩放时反复弹出提示
  if (location.hash !== `#/${def.id}`) {
    try { history.replaceState(null, '', `#/${def.id}`); } catch { /* 老浏览器忽略 */ }
  }

  if (currentPageId === 'custom' && def.id !== 'custom') releaseCustomLock();
  if (def.id !== 'audit') stopAuditWatch();
  if (def.id !== 'goofish' && goofishStatusTimer) {
    clearInterval(goofishStatusTimer); goofishStatusTimer = null;
  }
  currentPageId = def.id;
  // 独立服务整页沉浸：隐藏顶部页头，让内嵌页面占满工作区
  const embedIds = ['goofish', 'aibot'];
  document.body.classList.toggle('no-topbar', def.id === 'sheet' || def.id === 'custom');
  document.body.classList.toggle('embed-page', embedIds.includes(def.id));

  // 高亮当前页；当前页被收进「更多」时，高亮「更多」按钮
  const inPrimary = NAV_PRIMARY.includes(def.id);
  $$('#nav .nav-item').forEach((a) => {
    const p = a.dataset.page;
    a.classList.toggle('active', p === def.id || (p === 'more' && !inPrimary));
  });
  // 窄屏底部导航可横向滚动：把当前页滚到可见区域；切页后回到顶部
  if (isNarrow()) {
    const activeNav = $('#nav .nav-item.active');
    if (activeNav) {
      try { activeNav.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch { /* 老浏览器忽略 */ }
    }
    window.scrollTo(0, 0);
  }
  const [title, sub] = TITLES[def.id] || ['', ''];
  $('#pageTitle').textContent = title;
  $('#pageSub').textContent = sub;

  // 每次切换页面都换一个干净的 main 节点，避免旧页面的事件监听残留
  const old = $('#main');
  parkFrames(old); // 先把内嵌页救到停车位，避免随旧 main 一起被销毁
  const main = old.cloneNode(false);
  old.replaceWith(main);
  main.innerHTML = '<div class="loading">加载中…</div>';
  try {
    await PAGES[def.id](raw);
    playPageEnter(main);
  } catch (err) {
    if (err && err.message && err.message.includes('登录已过期')) return;
    main.innerHTML = `<div class="panel"><div class="panel-body">加载失败：${esc(err.message || err)}</div></div>`;
    playPageEnter(main);
  }
}

// Apple 式分区切换：新页面淡入并轻微上浮，替代瞬间直切。
// 动画挂在 #main 自身，页面内部的局部刷新不会重复播放。
// Apple 式分区切换：新页面淡入，标题轻微下落。
// 用 Web Animations 而不是 CSS 类：连续切页时先取消上一段动画，
// 不会因为动画叠加/强制重排产生抽动；只动 opacity，不缩放文本。
function playPageEnter(main) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ease = 'cubic-bezier(.22, 1, .36, 1)';
  const run = (el, frames, duration) => {
    if (!el || typeof el.animate !== 'function') return;
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(frames, { duration, easing: ease, fill: 'none' });
  };
  run(main, [{ opacity: 0 }, { opacity: 1 }], 300);
  run($('.topbar-title'), [{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }], 320);
}

window.addEventListener('hashchange', route);
window.addEventListener('pagehide', () => { if (currentPageId === 'custom') releaseCustomLock(); });
window.addEventListener('resize', () => { if (currentPageId === 'custom') paintCustomMasks(); });

// 桌面 / 手机宽度切换时重绘配置表（表格 ↔ 卡片），桌面端不受影响
mqNarrow.addEventListener('change', () => {
  if (currentPageId === 'sheet') renderSheetPage(sheetState);
  else if (currentPageId === 'custom') renderSheetPage(customState, { custom: true });
});


function openConfigEditor(cfg) {
  const items = cfg ? cfg.items.map((i) => ({ partId: i.partId, qty: i.qty })) : [];
  const body = `
    <div class="form-grid">
      <label class="field"><span>配置名称 *</span>
        <input id="cfgName" value="${esc(cfg?.name || '')}" placeholder="例如：套九 · 办公高配" /></label>
      <label class="field"><span>代号</span>
        <input id="cfgCode" value="${esc(cfg?.code || '')}" placeholder="选填" /></label>
      <label class="field"><span>到手价 *</span>
        <input id="cfgPrice" type="number" step="0.01" value="${cfg?.sellPrice ?? ''}" /></label>
      <label class="field"><span>备注</span>
        <input id="cfgNote" value="${esc(cfg?.note || '')}" placeholder="选填" /></label>
      <label class="field"><span>赠品成本（留空用全局参数）</span>
        <input id="cfgGift" type="number" step="0.01" value="${cfg?.giftCost ?? ''}" /></label>
      <label class="field"><span>代发费（留空用全局参数）</span>
        <input id="cfgDrop" type="number" step="0.01" value="${cfg?.dropshipFee ?? ''}" /></label>
    </div>

    <div class="panel" style="margin-top:16px">
      <div class="panel-head"><h3>配件清单</h3><span class="muted" id="cfgItemCount"></span></div>
      <div class="panel-body">
        <div class="toolbar">
          <select id="itemCat"></select>
          <select id="itemPart" style="flex:1;min-width:180px"></select>
          <input id="itemQty" type="number" min="1" value="1" style="width:76px" />
          <button class="btn" id="addItem" type="button">添加</button>
        </div>
        <div id="itemEditor"></div>
      </div>
    </div>`;

  const root = openModal(cfg ? '编辑配置模板' : '新建配置模板', body, {
    wide: true,
    footer: '<button class="btn" data-close type="button">取消</button><button class="btn primary" id="saveCfg" type="button">保存</button>',
  });

  const catSel = $('#itemCat', root);
  const partSel = $('#itemPart', root);
  catSel.innerHTML = state.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');

  const fillParts = () => {
    const cid = Number(catSel.value);
    const list = state.parts.filter((p) => p.categoryId === cid && p.active !== false);
    partSel.innerHTML = list.map((p) =>
      `<option value="${p.id}">${esc(p.name)}${p.spec ? ' · ' + esc(p.spec) : ''}${p.cost != null ? ' · ' + money(p.cost) : ''}</option>`
    ).join('') || '<option value="">该分类暂无配件</option>';
  };
  fillParts();
  catSel.addEventListener('change', fillParts);

  const renderEditor = () => {
    const box = $('#itemEditor', root);
    if (!items.length) {
      box.innerHTML = '<div class="items-empty">还没有配件</div>';
    } else {
      box.innerHTML = `<table class="data"><thead><tr><th>配件</th><th>分类</th><th class="right">成本</th>
        <th class="center">数量</th><th class="right">小计</th><th></th></tr></thead><tbody>
        ${items.map((it, idx) => {
          const p = state.parts.find((x) => x.id === it.partId);
          if (!p) return '';
          return `<tr>
            <td>${esc(p.name)}<span class="cell-sub">${esc(p.spec || '')}</span></td>
            <td>${esc(p.category)}</td>
            <td class="right">${money(p.cost)}</td>
            <td class="center">${it.qty}</td>
            <td class="right">${p.cost != null ? money(p.cost * it.qty) : '—'}</td>
            <td class="right"><button class="icon-btn" data-del="${idx}" type="button">✕</button></td>
          </tr>`;
        }).join('')}
      </tbody></table>`;
      $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => {
        items.splice(Number(b.dataset.del), 1);
        renderEditor();
      }));
    }
    $('#cfgItemCount', root).textContent = items.length + ' 项';
  };
  renderEditor();

  $('#addItem', root).addEventListener('click', () => {
    const pid = Number(partSel.value);
    const qty = Math.max(1, Number($('#itemQty', root).value) || 1);
    if (!pid) return toast('请选择配件', 'err');
    const found = items.find((i) => i.partId === pid);
    if (found) found.qty += qty;
    else items.push({ partId: pid, qty });
    renderEditor();
  });

  $('#saveCfg', root).addEventListener('click', async () => {
    const name = $('#cfgName', root).value.trim();
    if (!name) return toast('请填写配置名称', 'err');
    if (!items.length) return toast('请至少添加一个配件', 'err');
    const giftRaw = $('#cfgGift', root).value.trim();
    const dropRaw = $('#cfgDrop', root).value.trim();
    const payload = {
      code: $('#cfgCode', root).value.trim(),
      name,
      sellPrice: Number($('#cfgPrice', root).value) || 0,
      giftCost: giftRaw === '' ? null : Number(giftRaw),
      dropshipFee: dropRaw === '' ? null : Number(dropRaw),
      note: $('#cfgNote', root).value.trim(),
      items,
    };
    try {
      if (cfg) await api('PUT', '/api/configs/' + cfg.id, payload);
      else await api('POST', '/api/configs', payload);
      closeModal();
      toast('已保存');
      route();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

/* ══════════════════════════════════════════════════════
   配件库
   ══════════════════════════════════════════════════════ */
async function pageParts() {
  const [cats, parts, pending] = await Promise.all([
    api('GET', '/api/categories?'),
    api('GET', '/api/parts?all=1'),
    api('GET', '/api/sync/pending'),
  ]);
  state.categories = cats;
  state.parts = parts;

  const admin = can('parts.write');
  const canCost = can('cost.read');
  const canStock = can('stock.read');

  const filterCat = state.pick.filterCat || 0;
  // showScope: 'all' | 'active' | 'inactive' —— 停用行始终可见，用户可选筛选范围
  const showScope = state.pick.showScope || 'all';
  const pendingMap = new Map((pending.items || []).map((x) => [x.id, x]));

  $('#main').innerHTML = `
    <div class="toolbar">
      <select id="filterCat">
        <option value="0">全部分类</option>
        ${cats.map((c) => `<option value="${c.id}" ${filterCat === c.id ? 'selected' : ''}>${esc(c.name)}（${c.partCount}）</option>`).join('')}
      </select>
      <input type="search" id="partSearch2" placeholder="搜索名称 / 编码 / 规格" />
      <label class="check-inline" title="筛选停用状态">
        <select id="showScope">
          <option value="all" ${showScope === 'all' ? 'selected' : ''}>全部</option>
          <option value="active" ${showScope === 'active' ? 'selected' : ''}>仅启用</option>
          <option value="inactive" ${showScope === 'inactive' ? 'selected' : ''}>仅停用</option>
        </select>
      </label>
      <span class="spacer"></span>
      ${canStock ? '<span class="muted">库存由聚水潭同步更新</span>' : ''}
      ${admin ? `<button class="btn" id="catBtn" type="button">分类管理</button>
        <button class="btn primary" id="newPart" type="button">＋ 新增配件</button>` : ''}
    </div>
    ${(pending.items || []).length ? `
    <section class="panel pending-panel">
      <div class="pending-head">
        <div>
          <strong>聚水潭待匹配 ${pending.items.length} 条</strong>
          <span class="muted">${pending.updatedAt ? '最近同步 ' + esc(pending.updatedAt) : ''}</span>
        </div>
        <button class="btn sm ghost" id="pendingToggle" type="button">收起</button>
      </div>
      <div class="pending-list" id="pendingList">
        ${pending.items.map((x) => `
          <div class="pending-row">
            <div class="pending-main">
              <span class="mono">${esc(x.sku || '—')}</span>
              ${x.bindSku && x.bindSku !== x.sku ? `<span class="mono muted">款式 ${esc(x.bindSku)}</span>` : ''}
              <span class="cell-strong">${isGuestUser() ? '***' : esc(x.name || '—')}</span>
              ${x.category ? `<span class="muted">${esc(x.category)}</span>` : ''}
              ${x.kind === 'ambiguous' ? '<span class="badge warn">需确认</span>' : ''}
              ${x.candidates ? `<span class="pending-cand">候选：${isGuestUser() ? '***' : esc(x.candidates)}</span>` : ''}
            </div>
            ${admin ? `<div class="pending-acts">
              <button class="btn sm" data-pact="bind" data-id="${x.id}" type="button">绑定已有</button>
              <button class="btn sm primary" data-pact="create" data-id="${x.id}" type="button">新建配件</button>
              <button class="btn sm ghost" data-pact="ignore" data-id="${x.id}" type="button">忽略</button>
            </div>` : ''}
          </div>`).join('')}
      </div>
    </section>` : ''}
    <section class="panel">
      <div class="table-wrap">
        <table class="data">
          <thead><tr>
            <th>编码</th><th>配件名称</th><th>分类</th>
            <th class="right">成本价</th>
            <th class="right">库存</th>
            <th>更新时间</th>${admin ? '<th class="right">操作</th>' : ''}
          </tr></thead>
          <tbody id="partsBody"></tbody>
        </table>
      </div>
    </section>`;

  const renderRows = () => {
    const catId = Number($('#filterCat').value);
    const kw = $('#partSearch2').value.trim().toLowerCase();
    // 停用行始终可见 —— 只在用户主动选了 active/inactive 才过滤
    const list = state.parts.filter((p) =>
      (!catId || p.categoryId === catId)
      && (!kw || (p.name + ' ' + (p.spec || '') + ' ' + (p.code || '')).toLowerCase().includes(kw))
      && (showScope === 'all' ? true : showScope === 'active' ? p.active : !p.active))
      // 排序：启用在前，停用在后，再按名称
      .sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name, 'zh-CN'));

    // 列始终显示：无成本/库存权限的账号（游客）看到 ***，而不是整列消失
    const cols = 3 + 2 + 1 + (admin ? 1 : 0);
    // 游客：配件名称也视为内部信息，打码显示
    const maskName = isGuestUser();
    $('#partsBody').innerHTML = list.map((p) => `
      <tr class="${p.active ? '' : 'row-inactive'}">
        <td class="mono">${esc(p.code || '—')}</td>
        <td>
          ${maskName
            ? '<span class="cell-strong">***</span>'
            : `<span class="cell-strong">${esc(p.name)}</span><span class="cell-sub">${esc(p.spec || '')}</span>`}
          ${p.active ? '' : '<span class="badge bad">已停用</span>'}
          ${p.active && p.lowStock ? '<span class="badge bad">库存不足</span>' : ''}
        </td>
        <td>${esc(p.category)}</td>
        <td class="right">${canCost && p.cost != null ? money(p.cost) : '***'}</td>
        <td class="right ${canStock && p.stock != null && p.lowStock ? 'cell-warn' : ''}">${canStock && p.stock != null ? int(p.stock) : '***'}</td>
        <td class="muted">${esc(p.updatedAt || '—')}</td>
        ${admin ? `<td class="right">
          <button class="btn sm" data-act="edit" data-id="${p.id}" type="button">编辑</button>
          <button class="btn sm ${p.active ? 'danger' : 'ghost'}" data-act="toggle" data-id="${p.id}" type="button">${p.active ? '停用' : '启用'}</button>
        </td>` : ''}
      </tr>`).join('') || `<tr><td class="empty" colspan="${cols}">没有配件</td></tr>`;
  };
  renderRows();

  $('#filterCat').addEventListener('change', renderRows);
  $('#partSearch2').addEventListener('input', renderRows);
  $('#showScope')?.addEventListener('change', (e) => {
    state.pick.showScope = e.target.value;
    renderRows();
  });

  if (admin) {
    $('#newPart').addEventListener('click', () => openPartEditor(null));
    $('#catBtn').addEventListener('click', () => openCategoryDialog());
  }

  if ($('#pendingToggle')) {
    $('#pendingToggle').addEventListener('click', (e) => {
      const list = $('#pendingList');
      const hidden = list.hidden;
      list.hidden = !hidden;
      e.target.textContent = hidden ? '收起' : '展开';
    });
  }

  $('#main').addEventListener('click', async (e) => {
    const pbtn = e.target.closest('[data-pact]');
    if (pbtn) {
      const item = pendingMap.get(Number(pbtn.dataset.id));
      if (!item) return;
      if (pbtn.dataset.pact === 'bind') {
        openBindPicker(item);
      } else if (pbtn.dataset.pact === 'create') {
        openPartEditor(null, {
          code: item.sku || '',
          name: item.name || '',
          categoryId: guessCategoryId(item.category),
          pending: item,
        });
      } else if (pbtn.dataset.pact === 'ignore') {
        if (!confirm(`忽略「${item.name || item.sku}」？以后同步不再提示这一条。`)) return;
        try {
          await api('DELETE', '/api/sync/pending/' + item.id + '?sku=' + encodeURIComponent(item.bindSku || item.sku || ''));
          toast('已忽略');
          route();
        } catch (err) { toast(err.message, 'err'); }
      }
      return;
    }

    const btn = e.target.closest('[data-act]');
    if (!btn || !btn.dataset.id) return;
    const part = state.parts.find((p) => p.id === Number(btn.dataset.id));
    if (btn.dataset.act === 'edit') {
      openPartEditor(part);
    } else if (btn.dataset.act === 'toggle') {
      const willActive = !part.active;
      if (!confirm(willActive ? `确定启用「${part.name}」？启用后将出现在配置表、自配和库存预警里。` : `确定停用「${part.name}」？停用后不再参与配置表、自配和库存预警。`)) return;
      try {
        const r = await api('PUT', `/api/parts/${part.id}/toggle`);
        part.active = r.active;
        toast(willActive ? '已启用' : '已停用');
        renderRows();
      } catch (err) { toast(err.message, 'err'); }
    }
  });

  // ── 游客权限：统一标记写操作按钮并应用视觉/交互禁用 ──
  const r = $('#main') || document;
  $('#newPart')?.setAttribute('data-guard', 'parts.write');
  $('#catBtn')?.setAttribute('data-guard', 'parts.write');
  $$('[data-act="edit"]', r).forEach((b) => b.setAttribute('data-guard', 'parts.write'));
  $$('[data-act="toggle"]', r).forEach((b) => b.setAttribute('data-guard', 'parts.write'));
  $$('[data-pact="ignore"]', r).forEach((b) => b.setAttribute('data-guard', 'parts.write'));
  $$('[data-pact="create"]', r).forEach((b) => b.setAttribute('data-guard', 'parts.write'));
  $$('#bindList [data-bind]', r).forEach((b) => b.setAttribute('data-guard', 'parts.write'));
  applyGuards(r);
}

function guessCategoryId(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return state.categories[0]?.id || 0;
  const hit = state.categories.find((c) => {
    const n = String(c.name || '').toLowerCase();
    return n && (n === t || t.includes(n) || n.includes(t));
  });
  return hit ? hit.id : (state.categories[0]?.id || 0);
}

function openBindPicker(item) {
  const active = state.parts.filter((p) => p.active !== false);
  const body = `
    <p class="muted" style="margin-bottom:10px">聚水潭商品：
      <span class="mono">${esc(item.sku || '—')}</span> ${esc(item.name || '')}</p>
    <label class="field"><span>搜索配件，点「绑定」后会把该配件编码改为 ${esc(item.bindSku || item.sku || '（空）')}</span>
      <input id="bindSearch" placeholder="名称 / 编码 / 规格" autocomplete="off" /></label>
    <div id="bindList" class="bind-list"></div>`;
  const root = openModal('绑定到已有配件', body);

  const paint = () => {
    const kw = $('#bindSearch', root).value.trim().toLowerCase();
    const list = active.filter((p) =>
      !kw || (p.name + ' ' + (p.code || '') + ' ' + (p.spec || '')).toLowerCase().includes(kw)).slice(0, 80);
    const box = $('#bindList', root);
    box.innerHTML = list.map((p) => `
      <div class="bind-row">
        <div>
          <span class="cell-strong">${esc(p.name)}</span>
          <span class="cell-sub">${esc(p.code || '—')} ${esc(p.spec || '')}</span>
        </div>
        <button class="btn sm primary" data-bind="${p.id}" type="button">绑定</button>
      </div>`).join('') || '<div class="items-empty">没有匹配的配件</div>';
  };
  paint();
  $('#bindSearch', root).addEventListener('input', paint);

  $('#bindList', root).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bind]');
    if (!b) return;
    try {
      await api('POST', `/api/sync/pending/${item.id}/bind`, { partId: Number(b.dataset.bind), sku: item.bindSku || item.sku || '' });
      closeModal();
      toast('已绑定，下次同步即可匹配');
      route();
    } catch (err) { toast(err.message, 'err'); }
  });
}

function openPartEditor(part, opts = {}) {
  const initCat = opts.categoryId || part?.categoryId || 0;
  const body = `
    <div class="form-grid">
      <label class="field"><span>分类 *</span>
        <select id="pCat">${state.categories.map((c) =>
          `<option value="${c.id}" ${initCat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field"><span>编码</span>
        <input id="pCode" value="${esc(part?.code || opts.code || '')}" placeholder="自动生成可留空" /></label>
      <label class="field"><span>名称 *</span>
        <input id="pName" value="${esc(part?.name || opts.name || '')}" placeholder="例如：i5-12400F" /></label>
      <label class="field"><span>规格</span>
        <div class="input-with-btn">
          <input id="pSpec" value="${esc(part?.spec || opts.spec || '')}" placeholder="例如：6核12线程" />
          <button type="button" class="btn-mini" id="lookupSpec" title="联网查找规格">🔍</button>
        </div>
        <div id="specSuggest" class="spec-suggest"></div></label>
      <label class="field"><span>成本价（元）</span>
        <input id="pCost" type="number" step="0.01" value="${part?.cost ?? 0}" /></label>
      <label class="field full"><span>备注</span>
        <input id="pNote" value="${esc(part?.note || '')}" /></label>
    </div>`;
  // 停用的配件在编辑弹窗里额外提供「彻底删除」入口；启用中的不允许硬删，避免误操作
  const isInactive = part && part.active === false;
  const deleteBtn = isInactive
    ? '<button class="btn danger" id="deletePart" type="button" title="从库里彻底移除（需确认）">彻底删除</button>'
    : '';
  const root = openModal(part ? '编辑配件' : (opts.pending ? '新建配件（来自聚水潭）' : '新增配件'), body, {
    footer: deleteBtn + '<button class="btn" data-close type="button">取消</button><button class="btn primary" id="savePart" type="button">保存</button>',
  });

  // 联网查规格候选
  $('#lookupSpec', root).addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    if (btn.disabled) return; // 防连点：抓取慢，避免重复发起外部请求
    const name = $('#pName', root).value.trim();
    const code = $('#pCode', root).value.trim();
    if (!name) return toast('请先填写配件名称', 'err');
    const box = $('#specSuggest', root);
    btn.disabled = true;
    box.innerHTML = '<span class="loading">联网查找中…（首次约 5-15 秒）</span>';
    try {
      const r = await api('POST', `/api/parts/${part?.id || 0}/lookup-spec?name=${encodeURIComponent(name)}&code=${encodeURIComponent(code)}`);
      // 没 part id 也能查（新建时走 /api/parts/0/lookup-spec?name=...）
      const cands = r.candidates || [];
      if (cands.length === 0) {
        box.innerHTML = '<span class="muted">没找到规格候选，试试改个关键词</span>';
        return;
      }
      box.innerHTML = cands.map((c, i) =>
        `<button type="button" class="spec-chip" data-idx="${i}" title="${esc(c.snippet || '')}">${esc(c.spec)}<span class="src">${esc(c.source)}</span></button>`
      ).join('');
      box.querySelectorAll('.spec-chip').forEach(b =>
        b.addEventListener('click', () => {
          $('#pSpec', root).value = cands[Number(b.dataset.idx)].spec;
          box.innerHTML = '';
        }));
    } catch (err) {
      box.innerHTML = '<span class="err">查找失败：' + esc(err.message) + '</span>';
    } finally {
      btn.disabled = false;
    }
  });

  $('#savePart', root).addEventListener('click', async () => {
    const payload = {
      categoryId: Number($('#pCat', root).value),
      code: $('#pCode', root).value.trim(),
      name: $('#pName', root).value.trim(),
      spec: $('#pSpec', root).value.trim(),
      cost: Number($('#pCost', root).value) || 0,
      // 库存只由聚水潭同步写入：编辑时沿用当前值，新增时为 0
      stock: part ? part.stock : 0,
      note: $('#pNote', root).value.trim(),
    };
    if (!payload.name) return toast('请填写配件名称', 'err');
    try {
      if (part) {
        await api('PUT', '/api/parts/' + part.id, payload);
      } else {
        const created = await api('POST', '/api/parts', payload);
        // 从待匹配新建配件后，必须走「绑定」建立对应关系；
        // 不能调 DELETE（那是「忽略」，会把该聚水潭编码永久排除同步）
        if (opts.pending) {
          const bindSku = opts.pending.bindSku || opts.pending.sku || '';
          await api('POST', `/api/sync/pending/${opts.pending.id}/bind`, { partId: created.id, sku: bindSku });
        }
      }
      closeModal();
      toast(opts.pending ? '已创建并匹配' : '已保存');
      route();
    } catch (err) { toast(err.message, 'err'); }
  });

  // 停用配件的硬删除：二次确认后调用 DELETE 接口
  $('#deletePart', root)?.addEventListener('click', async () => {
    const ok = window.confirm(`确定要从库里彻底移除「${part.name}」吗？\n此操作不可逆：SKU 绑定会断开、库存流水会清除、配置表里的残留引用会一并移除。`);
    if (!ok) return;
    try {
      const res = await api('DELETE', '/api/parts/' + part.id);
      closeModal();
      const n = Number(res && res.configRefs ? res.configRefs : 0);
      toast(n > 0 ? `已彻底删除（同时从 ${n} 套配置表中移除）` : '已彻底删除');
      route();
    } catch (err) { toast(err.message, 'err'); }
  });

  // 模态框内的写操作按钮也要拦截
  $('#savePart', root)?.setAttribute('data-guard', 'parts.write');
  $('#deletePart', root)?.setAttribute('data-guard', 'parts.write');
  $('#lookupSpec', root)?.setAttribute('data-guard', 'parts.read');
  $$('[data-catsave], [data-catdel]', root).forEach((b) => b.setAttribute('data-guard', 'parts.write'));
  $('#addCat', root)?.setAttribute('data-guard', 'parts.write');
  applyGuards(root);
}

function openCategoryDialog() {
  const body = `<div id="catEditor"></div>
    <div class="toolbar" style="margin-top:12px">
      <input id="newCatName" placeholder="新分类名称" style="flex:1" />
      <button class="btn" id="addCat" type="button">添加分类</button>
    </div>`;
  const root = openModal('分类管理', body);
  const render = () => {
    $('#catEditor', root).innerHTML = `<table class="data"><thead><tr><th>分类</th><th>配件数</th><th></th></tr></thead><tbody>
      ${state.categories.map((c) => `<tr>
        <td><input value="${esc(c.name)}" data-catname="${c.id}" style="max-width:200px" /></td>
        <td>${c.partCount}</td>
        <td class="right"><button class="btn sm" data-catsave="${c.id}" type="button">保存</button>
        <button class="btn sm danger" data-catdel="${c.id}" type="button">删除</button></td>
      </tr>`).join('')}
    </tbody></table>`;
    $$('[data-catsave]', root).forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.dataset.catsave);
      const name = $(`[data-catname="${id}"]`, root).value.trim();
      if (!name) return toast('名称不能为空', 'err');
      try {
        await api('PUT', '/api/categories/' + id, { name });
        toast('已保存');
        const fresh = await api('GET', '/api/categories');
        state.categories = fresh;
        render();
      } catch (err) { toast(err.message, 'err'); }
    }));
    $$('[data-catdel]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('确定删除该分类？')) return;
      try {
        await api('DELETE', '/api/categories/' + Number(b.dataset.catdel));
        state.categories = await api('GET', '/api/categories');
        render();
        toast('已删除');
      } catch (err) { toast(err.message, 'err'); }
    }));
  };
  render();

  $('#addCat', root).addEventListener('click', async () => {
    const name = $('#newCatName', root).value.trim();
    if (!name) return toast('请填写分类名称', 'err');
    try {
      await api('POST', '/api/categories', { name });
      state.categories = await api('GET', '/api/categories');
      $('#newCatName', root).value = '';
      render();
      toast('已添加');
    } catch (err) { toast(err.message, 'err'); }
  });
}

/* ══════════════════════════════════════════════════════
   参数设置
   ══════════════════════════════════════════════════════ */
async function pageSettings() {
  const data = await api('GET', '/api/settings');
  const cats = await api('GET', '/api/categories');
  const groups = data.groups;
  const meta = data.meta;
  const values = data.values;
  const globalTh = Number(values.low_stock_threshold || 0);

  // 没有参数设置权限的账号（游客）：参数照常列出，但值统一打码、不可编辑
  const masked = !can('settings.write');

  const renderField = (m) => {
    if (masked) return `<div class="s-input"><span class="masked-value">****</span></div>`;
    const raw = values[m.key] ?? m.defaultValue ?? '';
    if (m.type === 'bool') {
      return `<div class="s-input">
        <label class="switch"><input type="checkbox" data-key="${m.key}" ${raw === '1' ? 'checked' : ''} /><i></i></label>
        <span class="muted">${raw === '1' ? '已启用' : '已关闭'}</span>
      </div>`;
    }
    if (m.type === 'select') {
      const opts = String(m.options || '').split(',').map((s) => s.split('|')).filter((a) => a[0]);
      return `<div class="s-input"><select data-key="${m.key}" data-type="select">
        ${opts.map(([v, l]) => `<option value="${esc(v)}" ${raw === v ? 'selected' : ''}>${esc(l || v)}</option>`).join('')}
      </select></div>`;
    }
    if (m.type === 'percent') {
      return `<div class="s-input">
        <input type="number" step="0.01" data-key="${m.key}" data-type="percent" value="${(Number(raw) * 100).toFixed(2).replace(/\.00$/, '')}" />
        <span class="suffix">%</span></div>`;
    }
    if (m.type === 'money') {
      return `<div class="s-input">
        <input type="number" step="0.01" data-key="${m.key}" data-type="money" value="${raw}" />
        <span class="suffix">元</span></div>`;
    }
    if (m.type === 'int') {
      return `<div class="s-input">
        <input type="number" step="1" data-key="${m.key}" data-type="int" value="${raw}" />
        <span class="suffix">${esc(m.unit || '')}</span></div>`;
    }
    if (m.type === 'textarea') {
      return `<div class="s-input" style="max-width:100%">
        <textarea data-key="${m.key}" data-type="text" style="min-height:64px">${esc(raw)}</textarea></div>`;
    }
    return `<div class="s-input"><input type="text" data-key="${m.key}" data-type="text" value="${esc(raw)}" /></div>`;
  };

  $('#main').innerHTML = `
    <div class="toolbar">
      <span class="muted">${masked ? '游客账号只能查看，参数值已打码。' : '所有计价参数即时生效。'}</span>
      <span class="spacer"></span>
      <button class="btn primary" id="saveSettings" type="button"${masked ? ' disabled' : ''}>保存全部参数</button>
    </div>
    ${groups.map((g) => `
      <section class="panel settings-group">
        <div class="panel-head"><h3>${esc(g)}</h3></div>
        ${meta.filter((m) => m.group === g).map((m) => `
          <div class="settings-row">
            <div>
              <div class="s-label">${esc(m.label)}</div>
              ${m.help ? `<div class="s-help">${esc(m.help)}</div>` : ''}
            </div>
            <div>${renderField(m)}</div>
          </div>`).join('')}
      </section>`).join('')}
    <section class="panel settings-group">
      <div class="panel-head"><h3>分类库存预警阈值</h3>
        <div class="muted" style="font-size:12px;margin-left:12px">全局默认 <strong>${masked ? '****' : globalTh}</strong>，留空或 0 表示沿用全局</div>
        <span class="spacer"></span>
        <button class="btn sm primary" id="saveCatTh" type="button"${masked ? ' disabled' : ''}>保存分类阈值</button>
      </div>
      <div class="table-wrap" style="padding:8px 16px">
        <table class="data" style="max-width:560px">
          <thead><tr><th>分类</th><th class="right">独立阈值</th><th class="right">实际生效</th></tr></thead>
          <tbody>${cats.map((c) => `
            <tr>
              <td>${esc(c.name)} <span class="muted">(${c.partCount})</span></td>
              <td class="right">
                ${masked
                  ? '<span class="masked-value">****</span>'
                  : `<input type="number" min="0" step="1" data-catth="${c.id}" value="${c.threshold ?? ''}" placeholder="默认 ${c.effectiveThreshold}"
                  style="width:84px;padding:4px 8px;border:1px solid var(--border);border-radius:4px;background:var(--bg-inv)" />`}
              </td>
              <td class="right"><span class="badge soft" id="eff-${c.id}">${masked ? '****' : c.effectiveThreshold}</span></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;

  $('#main').addEventListener('change', (e) => {
    const input = e.target.closest('[data-key]');
    if (input && input.type === 'checkbox') {
      const label = input.closest('.s-input').querySelector('.muted');
      if (label) label.textContent = input.checked ? '已启用' : '已关闭';
    }
  });

  // 分类阈值输入：实时更新"实际生效"列
  $('#main').addEventListener('input', (e) => {
    const thInput = e.target.closest('[data-catth]');
    if (!thInput) return;
    const catId = Number(thInput.dataset.catth);
    const cat = cats.find((c) => c.id === catId);
    if (!cat) return;
    const v = thInput.value.trim();
    const n = v === '' || v === '0' ? null : Number(v);
    const eff = n == null ? globalTh : n;
    const badge = $('#eff-' + catId);
    if (badge) badge.textContent = eff;
  });

  $('#saveSettings').addEventListener('click', async () => {
    const payload = {};
    $$('[data-key]').forEach((input) => {
      const key = input.dataset.key;
      const type = input.dataset.type;
      if (type === 'percent') payload[key] = String((Number(input.value) || 0) / 100);
      else if (input.type === 'checkbox') payload[key] = input.checked ? '1' : '0';
      else payload[key] = input.value;
    });
    try {
      await api('PUT', '/api/settings', payload);
      const me = await api('GET', '/api/me');
      state.settings = me.settings;
      toast('参数已保存');
    } catch (err) { toast(err.message, 'err'); }
  });

  // 保存分类阈值
  $('#saveCatTh').addEventListener('click', async () => {
    try {
      for (const input of $$('[data-catth]')) {
        const catId = Number(input.dataset.catth);
        const v = input.value.trim();
        const n = v === '' || v === '0' ? null : Number(v);
        await api('PUT', `/api/categories/${catId}`, { threshold: n, setThreshold: true });
      }
      toast('分类阈值已保存');
    } catch (err) { toast(err.message, 'err'); }
  });

  // 游客在导航层已被 settings.write 权限挡掉，这里加 guard 兜底
  $('#saveSettings')?.setAttribute('data-guard', 'settings.write');
  $('#saveCatTh')?.setAttribute('data-guard', 'parts.write');
  applyGuards($('#main') || document);
}

/* ══════════════════════════════════════════════════════
   账号管理
   ══════════════════════════════════════════════════════ */

/** 单个账号的权限开关弹窗：按功能分组，可单独授予/回收，也可恢复角色默认。 */
async function openPermModal(u) {
  let meta = [];
  try {
    meta = await api('GET', '/api/permissions');
  } catch (err) {
    toast(err.message, 'err');
    return;
  }
  const current = new Set(u.permissions || []);
  const groups = ['查看', '编辑', '管理'];

  const body = `
    <div class="muted" style="margin-bottom: 12px; font-size: 12.5px; line-height: 1.7">
      账号：<strong>${esc(u.displayName)}（${esc(u.username)}）</strong> · 角色：${esc(u.roleLabel)}<br />
      ${u.permCustom ? '当前使用单独配置的权限。' : '当前沿用角色默认权限。'}保存后对该账号立即生效。
    </div>
    ${groups.map((g) => {
      const items = meta.filter((m) => m.group === g);
      if (!items.length) return '';
      return `<div class="perm-group">
        <div class="perm-group-title">${esc(g)}</div>
        ${items.map((m) => {
          const locked = u.role === 'admin' && m.key === 'users.write';
          return `<label class="perm-row">
            <input type="checkbox" data-permkey="${m.key}" ${current.has(m.key) || locked ? 'checked' : ''} ${locked ? 'disabled' : ''} />
            <span class="perm-name">${esc(m.label)}</span>
            <span class="perm-key">${esc(m.key)}</span>
            ${locked ? '<span class="perm-tip">管理员必留</span>' : ''}
          </label>`;
        }).join('')}
      </div>`;
    }).join('')}`;

  const root = openModal(`权限设置 · ${u.displayName || u.username}`, body, {
    footer: `
      <button class="btn" data-perm-reset type="button">恢复角色默认</button>
      <span class="spacer"></span>
      <button class="btn" data-close type="button">取消</button>
      <button class="btn primary" data-perm-save type="button">保存</button>`,
  });

  $('[data-perm-save]', root).addEventListener('click', async () => {
    const perms = $$('[data-permkey]', root).filter((el) => el.checked).map((el) => el.dataset.permkey);
    try {
      await api('PUT', `/api/users/${u.id}/permissions`, { permissions: perms });
      closeModal();
      toast('权限已更新');
      route();
    } catch (err) { toast(err.message, 'err'); }
  });

  $('[data-perm-reset]', root).addEventListener('click', async () => {
    try {
      await api('PUT', `/api/users/${u.id}/permissions`, { permissions: null });
      closeModal();
      toast('已恢复角色默认权限');
      route();
    } catch (err) { toast(err.message, 'err'); }
  });
}

async function pageUsers() {
  const users = await api('GET', '/api/users');
  const meId = state.me.id;

  const rows = users.map((u) => `
    <tr>
      <td class="mono">${esc(u.username)}</td>
      <td>${esc(u.displayName)}</td>
      <td><span class="badge ${u.role === 'admin' ? 'soft' : ''}">${esc(u.roleLabel)}</span></td>
      <td>${u.active ? '<span class="badge ok">启用</span>' : '<span class="badge bad">停用</span>'}</td>
      <td class="muted">${esc(u.createdAt)}</td>
      <td class="right">
        <button class="btn sm" data-edit="${u.id}" type="button">编辑</button>
        <button class="btn sm" data-perm="${u.id}" type="button" title="${u.permCustom ? '已单独配置权限' : '按角色默认权限'}">权限${u.permCustom ? ' •' : ''}</button>
        <button class="btn sm" data-pwd="${u.id}" type="button">重置密码</button>
      </td>
    </tr>`).join('');

  $('#main').innerHTML = `
    <div class="toolbar">
      <span class="muted">角色决定默认权限；点「权限」可以给单个账号单独开关（支持单独授予或回收），保存后立即生效。</span>
      <span class="spacer"></span>
      <button class="btn primary" id="newUser" type="button">＋ 新增账号</button>
    </div>
    <section class="panel">
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>账号</th><th>姓名</th><th>角色</th><th>状态</th><th>创建时间</th><th class="right">操作</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;

  const roleLabel = (r) => r === 'admin' ? '管理员' : r === 'sales' ? '销售客服' : r === 'warehouse' ? '仓管' : r === 'guest' ? '游客' : r;
  const roleOptions = (sel) => ['admin', 'sales', 'warehouse', 'guest'].map((r) =>
    `<option value="${r}" ${sel === r ? 'selected' : ''}>${roleLabel(r)}</option>`).join('');

  $('#newUser').addEventListener('click', () => {
    const body = `<div class="form-grid">
      <label class="field"><span>账号 *</span><input id="uName" placeholder="登录账号" /></label>
      <label class="field"><span>姓名</span><input id="uDisplay" placeholder="显示名称" /></label>
      <label class="field"><span>初始密码 *</span><input id="uPwd" type="text" placeholder="至少 4 位" /></label>
      <label class="field"><span>角色</span><select id="uRole">${roleOptions('sales')}</select></label>
    </div>`;
    const root = openModal('新增账号', body, {
      footer: '<button class="btn" data-close type="button">取消</button><button class="btn primary" id="doUser" type="button">创建</button>',
    });
    $('#doUser', root).addEventListener('click', async () => {
      try {
        await api('POST', '/api/users', {
          username: $('#uName', root).value.trim(),
          displayName: $('#uDisplay', root).value.trim(),
          password: $('#uPwd', root).value,
          role: $('#uRole', root).value,
        });
        closeModal();
        toast('账号已创建');
        route();
      } catch (err) { toast(err.message, 'err'); }
    });
  });

  $('#main').addEventListener('click', (e) => {
    const permBtn = e.target.closest('[data-perm]');
    if (permBtn) {
      const u = users.find((x) => x.id === Number(permBtn.dataset.perm));
      if (u) openPermModal(u);
      return;
    }
    const edit = e.target.closest('[data-edit]');
    if (edit) {
      const u = users.find((x) => x.id === Number(edit.dataset.edit));
      const body = `<div class="form-grid">
        <label class="field"><span>账号</span><input value="${esc(u.username)}" disabled /></label>
        <label class="field"><span>姓名</span><input id="euDisplay" value="${esc(u.displayName)}" /></label>
        <label class="field"><span>角色</span><select id="euRole" ${u.id === meId ? 'disabled' : ''}>${roleOptions(u.role)}</select></label>
        <label class="field"><span>状态</span>
          <select id="euActive" ${u.id === meId ? 'disabled' : ''}>
            <option value="1" ${u.active ? 'selected' : ''}>启用</option>
            <option value="0" ${u.active ? '' : 'selected'}>停用</option>
          </select></label>
      </div>
      ${u.id === meId ? '<p class="muted" style="margin-top:8px">不能修改自己的角色和状态。</p>' : ''}`;
      const root = openModal('编辑账号', body, {
        footer: '<button class="btn" data-close type="button">取消</button><button class="btn primary" id="doEdit" type="button">保存</button>',
      });
      $('#doEdit', root).addEventListener('click', async () => {
        try {
          await api('PUT', '/api/users/' + u.id, {
            displayName: $('#euDisplay', root).value.trim(),
            role: u.id === meId ? u.role : $('#euRole', root).value,
            active: u.id === meId ? true : $('#euActive', root).value === '1',
          });
          closeModal();
          toast('已保存');
          route();
        } catch (err) { toast(err.message, 'err'); }
      });
      return;
    }

    const pwd = e.target.closest('[data-pwd]');
    if (pwd) {
      const u = users.find((x) => x.id === Number(pwd.dataset.pwd));
      const body = `<p class="muted" style="margin-bottom:10px">为「${esc(u.displayName)}（${esc(u.username)}）」设置新密码，该账号已登录的会话会失效。</p>
        <label class="field"><span>新密码 *</span><input id="np" type="text" placeholder="至少 4 位" /></label>`;
      const root = openModal('重置密码', body, {
        footer: '<button class="btn" data-close type="button">取消</button><button class="btn primary" id="doPwd" type="button">确定</button>',
      });
      $('#doPwd', root).addEventListener('click', async () => {
        try {
          await api('POST', `/api/users/${u.id}/password`, { password: $('#np', root).value });
          closeModal();
          toast('密码已重置');
        } catch (err) { toast(err.message, 'err'); }
      });
    }
  });

  // 账号管理页：整页都是 users.write 专属（游客进不来，这里加 guard 兜底）
  const ur = $('#main') || document;
  $('#newUser')?.setAttribute('data-guard', 'users.write');
  $$('[data-edit]', ur).forEach((b) => b.setAttribute('data-guard', 'users.write'));
  $$('[data-pwd]', ur).forEach((b) => b.setAttribute('data-guard', 'users.write'));
  applyGuards(ur);
}

/* ══════════════════════════════════════════════════════
   配置表（与 Excel「配置利润」同版式，内部调配置用）
   ══════════════════════════════════════════════════════ */
const SHEET_FIXED_ROWS = [
  { label: '处理器', cat: 'CPU' },
  { label: '主板', cat: '主板' },
  { label: '内存', cat: '内存' },
  { label: '硬盘', cat: '硬盘', dup: 0 },
  { label: '硬盘', cat: '硬盘', dup: 1 },
  { label: '显卡', cat: '显卡' },
  { label: '电源', cat: '电源' },
  { label: '散热器', cat: '散热器' },
  { label: '机箱', cat: '机箱' },
  { label: '显示器', cat: '显示器' },
];

// 与表格固定汇总行同名的分类不允许再生成行，否则会出现两条同名行
const SHEET_SYSTEM_LABELS = ['其他', '赠品', '代发费', '税费', '运费', '主机成本', '单主机到手价',
  '退货费用损失', '退货率', '获客成本', '人工成本', '平台扣点', '最终利润'];
const SHEET_FIXED_LABELS = new Set(SHEET_FIXED_ROWS.map((r) => r.label));

// 分类能否生成一行（分类名与固定行/汇总行重名时不再生成）
function canBeSheetRow(cat) {
  return !SHEET_FIXED_LABELS.has(cat) && !SHEET_SYSTEM_LABELS.includes(cat);
}

const sheetState = { params: null, parts: [], categories: [], rows: [], configs: [] };
// 自配试算：固定 3 列，数据存服务器，局域网共用
const customState = { params: null, parts: [], categories: [], rows: [], configs: [] };
const customSaveTimers = {};

// 把服务器返回的一份表套到本地对象上（配件被删/换品类时留空）
function applyServerSlot(cfg, s) {
  if (s && s.name) cfg.name = s.name;
  cfg.sellPrice = Number(s && s.sellPrice) || 0;
  cfg.giftCost = s && s.giftCost != null ? Number(s.giftCost) : null;
  cfg.dropshipFee = s && s.dropshipFee != null ? Number(s.dropshipFee) : null;
  cfg.cells = customState.rows.map(() => ({ partId: 0, qty: 0 }));
  // 按配件分类回填，而不是按旧行下标：行增减（如去掉「其他」行）后也不会错位
  const taken = new Set();
  ((s && s.cells) || []).forEach((cell) => {
    const p = sheetPart(customState, Number(cell && cell.partId) || 0);
    if (!p) return;
    const ri = customState.rows.findIndex((row, idx) => !taken.has(idx) && row.cat === p.category);
    if (ri < 0) return;  // 该分类已无对应行（如「其他」）→ 忽略，不再计入
    const qty = Number(cell.qty);
    cfg.cells[ri] = { partId: p.id, qty: Number.isFinite(qty) ? qty : 1 };
    taken.add(ri);
  });
}

async function loadCustomSheets() {
  const data = await api('GET', '/api/custom');
  const slots = data.slots || [];
  customState.configs = [0, 1, 2, 3, 4].map((i) => {
    const cfg = {
      id: 0,
      code: '',
      name: '自配 ' + (i + 1),
      sellPrice: 0,
      giftCost: null,
      dropshipFee: null,
      cells: customState.rows.map(() => ({ partId: 0, qty: 0 })),
    };
    applyServerSlot(cfg, slots[i]);
    return cfg;
  });
}

function queueCustomSave(ci) {
  clearTimeout(customSaveTimers[ci]);
  customSaveTimers[ci] = setTimeout(() => saveCustomColumn(ci), 400);
}

async function saveCustomColumn(ci) {
  // 自配保存会真正写入数据库，需要 configs.write；只读角色（游客）直接跳过，
  // 避免防抖回调不断发请求再被后端 403 拒绝刷日志
  if (!can('configs.write')) return;
  const cfg = customState.configs[ci];
  if (!cfg) return;
  try {
    await api('PUT', '/api/custom/' + ci, {
      name: cfg.name,
      sellPrice: cfg.sellPrice,
      giftCost: cfg.giftCost,
      dropshipFee: cfg.dropshipFee,
      cells: cfg.cells.map((c) => ({ partId: c.partId, qty: c.qty })),
    });
  } catch (err) {
    toast(err.message || '自配保存失败', 'err');
  }
}

// ── 配置表低库存提醒 ────────────────────────────────────
const LOW_STOCK_MUTE_KEY = 'qs_lowstock_mute_until';
let lowStockMutedThisSession = false;
let lowStockWarnedSig = '';

function lowStockMuted() {
  if (lowStockMutedThisSession) return true;
  try { return Number(localStorage.getItem(LOW_STOCK_MUTE_KEY) || 0) > Date.now(); } catch { return false; }
}

// 显卡按名称判断所属公司（英伟达 / AMD），其它配件仍显示规格
function gpuVendor(name) {
  const n = (name || '').toUpperCase().replace(/\s+/g, '');
  if (/^(RX|R9|R7|R5|VEGA|RADEON|HD\d)/.test(n)) return 'AMD';
  if (/(GTX|RTX|GTS|TITAN|QUADRO|TESLA|CMP)/.test(n) || /^\d{2}HX/.test(n)) return '英伟达';
  if (/^(10|16|20|30|40)\d{2}/.test(n)) return '英伟达';
  if (/^\d{4}XT/.test(n)) return 'AMD';
  return '';
}

function partNote(p) {
  if (!p) return '';
  if (p.category === '显卡') {
    const v = gpuVendor(p.name);
    if (v) return v;
  }
  return p.spec || '';
}

function lowStockThresholdOf(p) {
  const globalThreshold = Number(state.settings && state.settings.lowStockThreshold) || 0;
  // 分类阈值优先；旧数据或异常值回落到全局阈值，0 表示该分类不提醒
  if (p && p.lowStockThreshold !== null && p.lowStockThreshold !== undefined && p.lowStockThreshold !== '') {
    const value = Number(p.lowStockThreshold);
    if (Number.isFinite(value)) return value;
  }
  return globalThreshold;
}

// 「无内存 / 无硬盘 / 无显卡」这类成本为 0 的占位件不参与库存提醒
function isPlaceholderPart(p) {
  return !!p && /^无/.test(String(p.name || '').trim()) && !Number(p.cost || 0);
}

function lowStockItems(S) {
  const map = new Map();
  // 库存读不到（无权限）时不参与提醒，避免把 null 当成 0
  const put = (p) => {
    if (!p || p.stock === null || p.stock === undefined) return null;
    const threshold = lowStockThresholdOf(p);
    if (threshold <= 0 || Number(p.stock) >= threshold) return null;
    if (!map.has(p.id)) {
      map.set(p.id, { id: p.id, name: p.name, note: partNote(p), cat: p.category || '', stock: Number(p.stock), threshold, used: [] });
    }
    return map.get(p.id);
  };
  // 只提醒配置表里真正在用的配件：仓库里的闲置换件、停用件不参与预警
  S.configs.forEach((cfg) => {
    cfg.cells.forEach((cell, ri) => {
      if (!cell || cell.partId <= 0 || cell.qty <= 0) return;
      const p = sheetPart(S, cell.partId);
      if (isPlaceholderPart(p)) return;
      const prev = put(p);
      if (!prev) return;
      const row = S.rows[ri];
      if (row && !prev.used.includes(row.label)) prev.used.push(row.label);
    });
  });
  return Array.from(map.values());
}

function checkLowStock(S) {
  if (!S || S === customState || lowStockMuted()) return;
  const items = lowStockItems(S);
  if (!items.length) return;
  // 同一批物料只提醒一次；出现新的低库存物料时再弹
  const sig = items.map((i) => `${i.id}:${i.threshold}`).sort().join(',');
  if (sig === lowStockWarnedSig) return;
  lowStockWarnedSig = sig;
  showLowStockModal(items);
}

function showLowStockModal(items) {
  // 预览以「存图」那张汇总图为准：物料多时列表太长，直接给一张图看全貌，
  // 点图片即可保存/复制。库存为 0 的条目在图里整行标红。
  let canvas = null;
  let dataUrl = '';
  try {
    canvas = buildLowStockImage(items);
    dataUrl = canvas.toDataURL('image/png');
  } catch (err) {
    toast('生成预览失败：' + err.message, 'err');
  }
  const zeroCount = items.filter((p) => Number(p.stock) <= 0).length;

  const root = openModal('库存不足提醒', `
    <p class="muted" style="margin:0 0 12px">共 <b>${items.length}</b> 项物料库存低于各自分类的预警值${zeroCount ? `，其中 <b class="lowstock-zero">${zeroCount}</b> 项已无库存` : ''}。点图片可保存或复制。</p>
    ${dataUrl ? `<div class="lowstock-preview"><img id="lowStockShot" src="${dataUrl}" alt="库存不足提醒"></div>` : ''}`, {
    footer: `
      <button class="btn" id="lowStockImg" type="button" title="保存为图片，可直接粘贴发送">存图</button>
      <button class="btn" id="lowStock24" type="button">24 小时不再提示</button>
      <button class="btn primary" id="lowStockOnce" type="button">此次不再提示</button>`,
  });

  const save = () => { if (canvas) copyOrDownloadImage(canvas, '库存不足提醒'); };
  const shot = $('#lowStockShot', root);
  if (shot) shot.addEventListener('click', save);
  $('#lowStockImg', root).addEventListener('click', save);

  $('#lowStock24', root).addEventListener('click', () => {
    try { localStorage.setItem(LOW_STOCK_MUTE_KEY, String(Date.now() + 24 * 3600 * 1000)); } catch { /* ignore */ }
    lowStockMutedThisSession = true;
    closeModal();
  });
  $('#lowStockOnce', root).addEventListener('click', () => {
    lowStockMutedThisSession = true;
    closeModal();
  });
}

// 自配占用锁：3 份表按列独立锁定，同一列只允许一个人编辑
const customLock = { slots: [{}, {}, {}], timer: 0, acquiring: {} };

function slotOf(ci) {
  return customLock.slots[ci] || { locked: false, self: false, holder: '' };
}
function slotEditable(ci) {
  const s = slotOf(ci);
  return !(s.locked && !s.self);
}

function stopCustomWatch() {
  if (customLock.timer) { clearInterval(customLock.timer); customLock.timer = 0; }
}

function releaseCustomLock() {
  stopCustomWatch();
  try { fetch('/api/custom/leave', { method: 'POST', keepalive: true, headers: { 'X-Client-Id': clientId() } }); } catch { /* ignore */ }
}

function applySlots(st) {
  if (!st || !Array.isArray(st.slots)) return false;
  const changed = st.slots.some((s, i) => {
    const o = customLock.slots[i] || {};
    return !!s.locked !== !!o.locked || !!s.self !== !!o.self || (s.holder || '') !== (o.holder || '');
  });
  customLock.slots = st.slots;
  return changed;
}

async function acquireSlot(ci) {
  // 只读账号（游客）没有 custom.write：不参与占锁，避免每次进页面都弹无权限
  if (!can('custom.write')) return;
  if (customLock.acquiring[ci]) return;
  if (slotOf(ci).self) return;
  customLock.acquiring[ci] = true;
  const before = slotEditable(ci);
  try {
    const st = await api('POST', '/api/custom/enter', { slot: ci });
    applySlots(st);
    if (before && !slotEditable(ci)) {
      toast((slotOf(ci).holder || '他人') + ' 使用中…', 'err');
      renderSheetPage(customState, { custom: true });
    }
  } catch { /* 锁接口异常不阻断试算 */ }
  customLock.acquiring[ci] = false;
}

function startCustomWatch() {
  stopCustomWatch();
  // 只读账号（游客）不占锁、不心跳，页面静态展示即可
  if (!can('custom.write')) return;
  customLock.timer = setInterval(async () => {
    if (!location.hash.includes('/custom')) { stopCustomWatch(); return; }
    try {
      const before = customLock.slots.map((s) => !!(s && s.locked));
      const st = await api('POST', '/api/custom/heartbeat');
      if (!applySlots(st)) return;

      // 别人用完某一份表后，把那一列的数据重新拉一遍，及时看到对方的最新填写
      const freed = customLock.slots.map((s, i) => before[i] && slotEditable(i));
      if (freed.some(Boolean)) {
        const data = await api('GET', '/api/custom');
        const slots = data.slots || [];
        freed.forEach((f, i) => { if (f && customState.configs[i]) applyServerSlot(customState.configs[i], slots[i]); });
      }
      renderSheetPage(customState, { custom: true });
    } catch { /* 网络抖动忽略 */ }
  }, 4000);
}

const sheetPart = (S, id) => S.parts.find((p) => p.id === id);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function sheetTotals(cfg, S) {
  const P = S.params || {};
  let partsCost = 0;
  let monitorCost = 0;
  let hasMonitor = false;
  cfg.cells.forEach((cell) => {
    const p = sheetPart(S, cell.partId);
    if (!p || !(cell.qty > 0)) return;
    if (p.category === '显示器') {
      monitorCost += p.cost * cell.qty;
      hasMonitor = true;
    } else {
      partsCost += p.cost * cell.qty;
    }
  });
  partsCost = r2(partsCost);
  monitorCost = r2(monitorCost);

  const gift = cfg.giftCost === null || cfg.giftCost === undefined ? P.giftPrice || 0 : Number(cfg.giftCost);
  const drop = cfg.dropshipFee === null || cfg.dropshipFee === undefined ? P.dropshipFee || 0 : Number(cfg.dropshipFee);
  const shipping = Number(P.shippingFee) || 0;
  const price = Number(cfg.sellPrice) || 0;
  const tax = r2(price * (P.taxRate || 0));
  const gross = r2(price - partsCost - gift - drop - shipping - tax);
  const retFixed = P.returnFixedLoss || 0;
  const retVar = r2(price * (P.returnRate || 0));
  const acq = P.acquisitionMode === 'percent'
    ? r2(price * (P.acquisitionRate || 0))
    : (P.acquisitionCost || 0);
  const labor = P.laborCost || 0;
  const platform = r2(price * (P.platformRate || 0));
  const net = r2(gross - retFixed - retVar - acq - labor - platform);
  // 「最终利润（包含显示器）」按参数「显示器估算成本」扣减（默认 100 元），不随显示器实际采购成本变化
  const est = Number(P.monitorEstimate);
  const netWithMonitor = r2(net - (Number.isFinite(est) ? est : 100));

  return {
    partsCost, gift, drop, shipping, price, tax, gross, retFixed, retVar, acq, labor, platform, net,
    monitorCost, hasMonitor, netWithMonitor,
    grossMargin: price > 0 ? gross / price : 0,
    netMargin: price > 0 ? net / price : 0,
  };
}

function normalizeSheetConfig(c, S) {
  const cfg = {
    id: c.id,
    code: c.code || '',
    name: c.name || '',
    sellPrice: Number(c.sellPrice) || 0,
    giftCost: c.giftCost === undefined ? null : c.giftCost,
    dropshipFee: c.dropshipFee === undefined ? null : c.dropshipFee,
    updatedAt: c.updatedAt || '',
    dirty: false,
    cells: S.rows.map(() => ({ partId: 0, qty: 0 })),
    extraItems: [],
  };
  const byCat = {};
  (c.items || []).forEach((it, idx) => {
    const p = sheetPart(S, it.partId);
    if (!p) return;
    (byCat[p.category] = byCat[p.category] || []).push({ it, idx });
  });
  const used = new Set();
  S.rows.forEach((row, ri) => {
    const list = byCat[row.cat] || [];
    const entry = row.dup === undefined ? list[0] : list[row.dup];
    if (entry) {
      cfg.cells[ri] = { partId: entry.it.partId, qty: entry.it.qty || 1 };
      used.add(entry.idx);
    }
  });
  // 表里没有对应行的配件（如同类第 3 件、已停用配件）原样保留，保存时不能丢
  cfg.extraItems = (c.items || [])
    .filter((_, idx) => !used.has(idx))
    .map((it) => ({ partId: it.partId, qty: it.qty || 1 }));
  return cfg;
}

async function pageSheet() {
  const data = await api('GET', '/api/sheet');
  sheetState.params = data.params;
  sheetState.parts = data.parts;
  sheetState.categories = data.categories;

  const known = new Set(SHEET_FIXED_ROWS.map((r) => r.cat));
  const extra = [];
  data.configs.forEach((c) => (c.items || []).forEach((it) => {
    const p = sheetPart(sheetState, it.partId);
    if (p && !known.has(p.category) && canBeSheetRow(p.category) && !extra.includes(p.category)) extra.push(p.category);
  }));

  sheetState.rows = SHEET_FIXED_ROWS.concat(extra.map((cat) => ({ label: cat, cat })));
  sheetState.configs = data.configs.map((c) => normalizeSheetConfig(c, sheetState));

  renderSheetPage(sheetState);
}

async function pageCustom() {
  const data = await api('GET', '/api/sheet');
  customState.params = data.params;
  customState.parts = data.parts;
  customState.categories = data.categories;

  const known = new Set(SHEET_FIXED_ROWS.map((r) => r.cat));
  const extra = [];
  data.parts.forEach((p) => {
    if (!known.has(p.category) && canBeSheetRow(p.category) && !extra.includes(p.category)) extra.push(p.category);
  });
  customState.rows = SHEET_FIXED_ROWS.concat(extra.map((cat) => ({ label: cat, cat })));

  // 从服务器加载 3 份表（局域网共用，刷新不清空）
  try { localStorage.removeItem('qs_custom_v1_' + (state.me ? state.me.id : '0')); } catch { /* 清理旧版本本机缓存 */ }
  await loadCustomSheets();

  let st = { slots: [{}, {}, {}] };
  try { st = await api('POST', '/api/custom/heartbeat'); } catch { /* 锁接口异常不影响试算 */ }
  applySlots(st);
  renderSheetPage(customState, { custom: true });
  startCustomWatch();
}

function sheetPartCell(S, cfg, ci, ri, row, ro) {
  const cell = cfg.cells[ri];
  const p = sheetPart(S, cell.partId);
  // cost / stock 可能因权限被后端置为 null：此时显示 *** 而不是 0
  const cost = p && p.cost != null ? p.cost * (cell.qty || 0) : null;
  const stock = p && p.stock != null ? p.stock : null;
  // 游客：配置表 / 自配里的配件名称同样打码
  const nameText = p ? (isGuestUser() ? '***' : p.name) : '';
  return `<td class="part-cell">
      <input class="part-input" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list"
        data-ci="${ci}" data-ri="${ri}" data-role="part" value="${esc(nameText)}" placeholder="—"${ro} />
      <input class="cell-qty" type="number" min="0" step="1" value="${cell.qty || ''}" data-ci="${ci}" data-ri="${ri}" data-role="qty"${ro} />
    </td>
    <td class="r" data-d="${ci}:${ri}:cost">${p ? (cost === null ? '***' : money(cost)) : '—'}</td>
    <td class="r ${stock !== null && cell.qty > stock ? 'cell-bad' : ''}" data-d="${ci}:${ri}:stock">${p ? (stock === null ? '***' : stock) : '—'}</td>`;
}

/* ── 配件输入匹配：可键入名称/编码，仅在当前分类内匹配 ── */
let partPick = null;
let partPickBound = false;

function ensurePartMenu() {
  let menu = $('#partMenu');
  if (menu) return menu;
  menu = document.createElement('div');
  menu.id = 'partMenu';
  menu.className = 'part-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  menu.addEventListener('click', (e) => {
    const opt = e.target.closest('.part-opt');
    if (!opt || !partPick) return;
    const part = partPick.items[Number(opt.dataset.idx)];
    if (part) choosePart(part);
  });
  document.body.appendChild(menu);
  if (!partPickBound) {
    partPickBound = true;
    document.addEventListener('mousedown', (e) => {
      if (!partPick) return;
      if (e.target.closest('#partMenu') || (e.target.classList && e.target.classList.contains('part-input'))) return;
      closePartPick();
    });
    const reposition = () => { if (partPick) placePartPick(); };
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
  }
  return menu;
}

function partCandidates(S, cat, q) {
  const kw = (q || '').trim().toLowerCase();
  const all = S.parts.filter((p) => p.category === cat);
  if (!kw) return all.slice(0, 200);
  const head = [];
  const tail = [];
  all.forEach((p) => {
    const name = (p.name || '').toLowerCase();
    const code = (p.code || '').toLowerCase();
    if (name.startsWith(kw) || code.startsWith(kw)) head.push(p);
    else if (name.includes(kw) || code.includes(kw)) tail.push(p);
  });
  return head.concat(tail).slice(0, 200);
}

function placePartPick() {
  const menu = $('#partMenu');
  if (!partPick || !menu || menu.hidden) return;
  const r = partPick.input.getBoundingClientRect();
  menu.style.minWidth = Math.min(Math.max(r.width, 260), 420) + 'px';
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = r.left;
  let top = r.bottom + 6;
  if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top = top + 'px';
}

function renderPartPick(q) {
  if (!partPick) return;
  const menu = ensurePartMenu();
  const cfg = partPick.S.configs[partPick.ci];
  const cell = cfg && cfg.cells[partPick.ri];
  partPick.items = cell ? partCandidates(partPick.S, partPick.S.rows[partPick.ri].cat, q) : [];
  partPick.active = -1;
  menu.innerHTML = partPick.items.length
    ? partPick.items.map((p, i) => `
      <div class="part-opt${cell && p.id === cell.partId ? ' selected' : ''}" role="option" data-idx="${i}">
        <span class="nm">${esc(p.name)}</span>
        ${p.code ? `<span class="code">${esc(p.code)}</span>` : ''}
      </div>`).join('')
    : '<div class="part-empty">该分类下没有匹配的配件</div>';
  menu.hidden = false;
  placePartPick();
}

function openPartPick(input, S, opts) {
  const ci = Number(input.dataset.ci);
  const ri = Number(input.dataset.ri);
  if (!S.configs[ci] || !S.rows[ri]) return;
  partPick = { input, S, opts, ci, ri, items: [], active: -1 };
  renderPartPick('');
}

function setPartPickActive(i) {
  if (!partPick || !partPick.items.length) return;
  partPick.active = Math.max(0, Math.min(i, partPick.items.length - 1));
  $$('#partMenu .part-opt').forEach((el, k) => el.classList.toggle('active', k === partPick.active));
  const el = $$('#partMenu .part-opt')[partPick.active];
  if (el) el.scrollIntoView({ block: 'nearest' });
}

function closePartPick() {
  partPick = null;
  const menu = $('#partMenu');
  if (menu) { menu.hidden = true; menu.innerHTML = ''; }
}

function choosePart(part) {
  if (!partPick) return;
  const cfg = partPick.S.configs[partPick.ci];
  const cell = cfg && cfg.cells[partPick.ri];
  if (!cell) return;
  cell.partId = part ? part.id : 0;
  if (part && !cell.qty) cell.qty = 1;
  const td = partPick.input.closest('td, .m-part');
  const qty = td && td.querySelector('.cell-qty');
  if (qty && cell.qty) qty.value = cell.qty;
  partPick.input.value = part ? part.name : '';
  const st = partPick;
  closePartPick();
  refreshSheet(st.S);
  if (st.opts && st.opts.custom) queueCustomSave(st.ci);
  else markSheetDirty(st.S, st.ci);
}

function resolvePartInput(input, S, opts) {
  const ci = Number(input.dataset.ci);
  const ri = Number(input.dataset.ri);
  const cfg = S.configs[ci];
  if (!cfg || !cfg.cells[ri]) return;
  const cell = cfg.cells[ri];
  const cur = sheetPart(S, cell.partId);
  const q = input.value.trim();
  if (!q) {
    if (cell.partId !== 0) {
      cell.partId = 0;
      refreshSheet(S);
      if (opts && opts.custom) queueCustomSave(ci);
      else markSheetDirty(S, ci);
    }
    return;
  }
  const cat = S.rows[ri] ? S.rows[ri].cat : '';
  let hit = S.parts.find((p) => p.category === cat &&
    ((p.name || '').trim().toLowerCase() === q.toLowerCase() ||
     ((p.code || '').trim().toLowerCase() === q.toLowerCase())));
  // 没有精确同名时，若筛选结果唯一，则直接采用该配件
  if (!hit) {
    const cands = partCandidates(S, cat, q);
    if (cands.length === 1) hit = cands[0];
  }
  if (hit) {
    if (hit.id !== cell.partId) {
      cell.partId = hit.id;
      if (!cell.qty) cell.qty = 1;
      const td = input.closest('td, .m-part');
      const qty = td && td.querySelector('.cell-qty');
      if (qty) qty.value = cell.qty;
      refreshSheet(S);
      if (opts && opts.custom) queueCustomSave(ci);
      else markSheetDirty(S, ci);
    }
    input.value = hit.name;
  } else {
    input.value = cur ? cur.name : '';
  }
}

/* 手机端：每套配置一张卡片，只保留配件名 / 数量 / 到手价，其余计算行折叠 */
function sheetCardsHtml(S, { custom, editable, roFor, P, acqLabel }) {
  const fee = (label, inner) => `<div class="m-fee-row"><span>${label}</span>${inner}</div>`;
  const auto = (ci, label, key) => fee(label, `<b data-t="${ci}:${key}">—</b>`);

  return S.configs.map((c, ci) => {
    const customWritable = !custom || can('custom.write');
    const locked = custom && !(slotEditable(ci) && customWritable);
    const acts = `<button type="button" data-act="img" data-ci="${ci}">存图</button> ` + (custom
      ? (slotEditable(ci) && customWritable ? `<button type="button" data-act="clear" data-ci="${ci}">清空</button>` : '')
      : (editable
        ? `<button type="button" data-act="copy" data-ci="${ci}">复制</button>
           ${c.id > 0 ? `<button type="button" data-act="off" data-ci="${ci}">停用</button>` : '<span class="badge warn">未保存</span>'}`
        : ''));

    const rows = S.rows.map((row, ri) => {
      const cell = c.cells[ri];
      const p = sheetPart(S, cell.partId);
      const cost = p && p.cost != null ? p.cost * (cell.qty || 0) : null;
      const stock = p && p.stock != null ? p.stock : null;
      const bad = stock !== null && (cell.qty || 0) > stock;
      return `<div class="m-row">
        <span class="m-label">${esc(row.label)}</span>
        <div class="m-part">
          <input class="part-input" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list"
            data-ci="${ci}" data-ri="${ri}" data-role="part" value="${p ? esc(p.name) : ''}" placeholder="—"${roFor(ci)} />
          <input class="cell-qty" type="number" min="0" step="1" inputmode="numeric"
            value="${cell.qty || ''}" data-ci="${ci}" data-ri="${ri}" data-role="qty"${roFor(ci)} />
        </div>
        <span class="m-meta">
          <b data-d="${ci}:${ri}:cost">${p ? (cost === null ? '***' : money(cost)) : '—'}</b>
          ${!p ? '<i>—</i>' : (stock === null ? '<span class="m-stock"><i data-d="' + ci + ':' + ri + ':stock">***</i></span>'
            : `<span class="m-stock">存 <i data-d="${ci}:${ri}:stock" class="${bad ? 'cell-bad' : ''}">${stock}</i></span>`)}
        </span>
      </div>`;
    }).join('');

    return `<section class="m-card${locked ? ' m-locked' : ''}">
      <div class="m-card-head">
        ${locked ? `<span class="lock-tip">${esc(slotOf(ci).holder || '他人')} 使用中…</span>` : ''}
        <input class="cfg-name" data-ci="${ci}" data-role="name" value="${esc(c.name)}"${roFor(ci)} />
        <div class="m-acts">${acts}</div>
      </div>
      <div class="m-rows">${rows}</div>
      <div class="m-money">
        <label class="m-price"><span>到手价</span>
          <input class="cell-price" type="number" step="0.01" min="0" inputmode="decimal"
            value="${c.sellPrice || ''}" data-ci="${ci}" data-role="price" placeholder="0.00"${roFor(ci)} />
        </label>
        <div class="m-net">
          <span>最终利润</span>
          <b data-t="${ci}:net">—</b>
          <i data-t="${ci}:netMargin">—</i>
        </div>
        <div class="m-net m-net-monitor">
          <span title="按固定 100 元估算显示器成本，与实际所选显示器价格无关">最终利润（包含显示器）</span>
          <b data-t="${ci}:netWithMonitor">—</b>
        </div>
      </div>
      <details class="m-more">
        <summary>费用与利润明细</summary>
        <div class="m-fees">
          ${fee(esc(P.giftName || '赠品'), `<input class="cell-money" type="number" step="0.01" inputmode="decimal"
            placeholder="${P.giftPrice}" value="${c.giftCost ?? ''}" data-ci="${ci}" data-role="gift"${roFor(ci)} />`)}
          ${fee('代发费', `<input class="cell-money" type="number" step="0.01" inputmode="decimal"
            placeholder="${P.dropshipFee}" value="${c.dropshipFee ?? ''}" data-ci="${ci}" data-role="drop"${roFor(ci)} />`)}
          ${auto(ci, '税费', 'tax')}
          ${auto(ci, '运费', 'shipping')}
          ${auto(ci, '主机成本', 'partsCost')}
          ${auto(ci, '单主机毛利', 'gross')}
          ${auto(ci, '毛利率', 'grossMargin')}
          ${auto(ci, '退货费用损失', 'retFixed')}
          ${auto(ci, '退货率', 'retVar')}
          ${auto(ci, acqLabel, 'acq')}
          ${auto(ci, '人工成本', 'labor')}
          ${auto(ci, '平台扣点', 'platform')}
        </div>
      </details>
    </section>`;
  }).join('');
}

// 费用明细（赠品/代发费/税费/运费/退货）默认折叠，避免主表被次要行冲淡
let sheetDetailOpen = false;

function renderSheetPage(S, opts = {}) {
  closePartPick();
  const custom = !!opts.custom;
  const editable = can('configs.write');
  // 自配保存用 custom.write（销售/仓管/管理员），游客只读
  const customWritable = can('custom.write');
  const roFor = (ci) => (custom
    ? (slotEditable(ci) && customWritable ? '' : ' disabled')
    : (editable ? '' : ' disabled'));
  const P = S.params || {};
  const acqLabel = P.acquisitionMode === 'percent'
    ? `获客成本（${+(P.acquisitionRate * 100).toFixed(2)}%）`
    : '获客成本（固定）';

  const monitorRi = S.rows.findIndex((row) => row.cat === '显示器');

  const hint = custom
    ? '自选配件试算：改动自动保存到服务器，局域网共用，不影响配置表。每份表可分别使用，标「使用中」的那份暂时只读。'
    : (editable
      ? '改配件 / 数量 / 到手价即时重算；赠品、代发费留空则取「参数设置」里的默认值。Ctrl+S 保存，只提交有改动的配置。'
      : '只读查看：当前账号没有编辑配置表的权限。');

  const mobile = isNarrow();

  // ── 单卡版：每张 cfg 渲染一张独立 .sheet-card > table ──
  const buildOneCard = (cfg, ci) => {
    const ro = roFor(ci);

    // 配件行
    const rowsTrs = S.rows.map((row, ri) => {
      if (row.cat === '显示器') return '';
      return `<tr><th class="rowhead">${esc(row.label)}</th>${sheetPartCell(S, cfg, ci, ri, row, ro)}</tr>`;
    }).join('');
    // 显示器行
    const monitorTr = monitorRi >= 0
      ? `<tr class="monitor-row"><th class="rowhead">显示器</th>${sheetPartCell(S, cfg, ci, monitorRi, S.rows[monitorRi], ro)}</tr>`
      : '';

    // 单卡费用行：放在独立的 .fee-panel 里（div 可做 max-height 过渡，table 行做不到平滑高度动画）
    const giftTr = `<tr class="fee-row"><th class="rowhead">赠品</th>
      <td class="part-cell muted">${esc(P.giftName || '赠品')}</td>
      <td class="r"><input class="cell-money" type="number" step="0.01" placeholder="${P.giftPrice}"
        value="${cfg.giftCost ?? ''}" data-ci="${ci}" data-role="gift"${ro} /></td>
      <td class="r muted">—</td></tr>`;
    const dropTr = `<tr class="fee-row"><th class="rowhead">代发费</th>
      <td class="part-cell muted">散料</td>
      <td class="r"><input class="cell-money" type="number" step="0.01" placeholder="${P.dropshipFee}"
        value="${cfg.dropshipFee ?? ''}" data-ci="${ci}" data-role="drop"${ro} /></td>
      <td class="r muted">—</td></tr>`;
    const autoTr = (label, key, cls = '') =>
      `<tr class="${cls}"><th class="rowhead">${label}</th><td class="grp"></td><td class="r" data-t="${ci}:${key}"></td><td class="r muted">—</td></tr>`;
    const autoFeeTr = (label, key) =>
      `<tr><th class="rowhead">${label}</th><td class="grp"></td><td class="r" data-t="${ci}:${key}"></td><td class="r muted">—</td></tr>`;
    const priceTr = `<tr class="price-row"><th class="rowhead">单主机到手价</th>
      <td class="part-cell"><input class="cell-price" type="number" step="0.01" min="0"
        value="${cfg.sellPrice || ''}" data-ci="${ci}" data-role="price" placeholder="0.00"${ro} /></td>
      <td class="r" data-t="${ci}:gross"></td><td class="r" data-t="${ci}:grossMargin"></td></tr>`;
    const netTr = `<tr class="net-row"><th class="rowhead">最终利润</th>
      <td class="grp"></td><td class="r" data-t="${ci}:net"></td><td class="r" data-t="${ci}:netMargin"></td></tr>`;
    const netMonitorTr = `<tr class="net-row"><th class="rowhead" title="按固定 100 元估算显示器成本，与实际所选显示器价格无关">含显示器</th>
      <td class="grp"></td><td class="r" data-t="${ci}:netWithMonitor"></td><td class="r muted">—</td></tr>`;

    // 费用 toggle 行（单卡版，colspan=4 覆盖 rowhead + 3 数据列）
    // 文字固定"费用明细"，展开/折叠状态由 .chev CSS 旋转 + 按钮 lift 传达
    const feeToggleTr = `<tr class="detail-toggle-row">
      <th class="rowhead">费用明细</th>
      <td class="grp"></td>
      <td class="r"></td>
      <td class="r"><button type="button" class="detail-toggle" data-ci="${ci}" title="展开/收起费用明细"><span class="chev">▸</span></button></td>
    </tr>`;

    const cfgHead = `<th colspan="4" class="cfg-head">
      <div class="cfg-title">
        ${custom && customWritable && !slotEditable(ci)
          ? `<span class="lock-tip">${esc(slotOf(ci).holder || '他人')} 使用中…</span>`
          : ''}
        <input class="cfg-name" data-ci="${ci}" data-role="name" value="${esc(cfg.name)}"${ro} />
        <button type="button" title="保存为图片，可直接粘贴发送" data-act="img" data-ci="${ci}">存图</button>
        ${custom && slotEditable(ci) && customWritable ? `<button type="button" title="清空这份表" data-act="clear" data-ci="${ci}">清空</button>` : ''}
        ${editable && !custom ? `<button type="button" title="复制该配置" data-act="copy" data-ci="${ci}">复制</button>
        ${cfg.id > 0 ? `<button type="button" title="停用该配置" data-act="off" data-ci="${ci}">停用</button>` : '<span class="badge warn">未保存</span>'}` : ''}
      </div>
    </th>`;

    // 三段式：主表(到费用开关) → 费用面板(div，可平滑展开) → 净收表
    // 两段表格用相同 colgroup，列宽完全对齐，视觉上仍是一张表
    const colgroup = `<colgroup>
          <col style="width:116px">
          <col style="width:220px">
          <col style="width:108px">
          <col style="width:84px">
        </colgroup>`;

    return `<div class="sheet-card" data-ci="${ci}">
      <table class="sheet">
        ${colgroup}
        <thead>
          <tr>${cfgHead}</tr>
          <tr><th class="sub">项目</th><th class="sub">配件</th><th class="sub">成本</th><th class="sub">库存</th></tr>
        </thead>
        <tbody class="sheet-main">
          ${rowsTrs}
          ${autoTr('主机成本', 'partsCost', 'sum-row')}
          ${priceTr}
          ${monitorTr}
          ${autoTr(acqLabel, 'acq')}
          ${autoTr('人工成本', 'labor')}
          ${autoTr('平台扣点', 'platform')}
          ${feeToggleTr}
        </tbody>
      </table>
      <div class="fee-panel${sheetDetailOpen ? ' open' : ''}">
        <table class="sheet">
          ${colgroup}
          <tbody>
            ${giftTr}${dropTr}
            ${autoFeeTr('税费', 'tax')}${autoFeeTr('运费', 'shipping')}
            ${autoFeeTr('退货费用损失', 'retFixed')}${autoFeeTr('退货率', 'retVar')}
          </tbody>
        </table>
      </div>
      <table class="sheet">
        ${colgroup}
        <tbody>
          ${netTr}
          ${netMonitorTr}
        </tbody>
      </table>
    </div>`;
  };

  const desktopCardsHtml = `<div class="sheet-cards" id="sheetScroll">
      ${S.configs.map((cfg, ci) => buildOneCard(cfg, ci)).join('')}
    </div>
    <div class="sheet-foot-hint"><span class="kbd">Alt</span>+滚轮横向移动 · 点击费用明细展开</div>`;

  const cardsHtml = `<div class="m-cards" id="sheetScroll">
      ${sheetCardsHtml(S, { custom, editable, roFor, P, acqLabel })}
    </div>
    <div class="m-tip">点配件名搜索替换 · 下方“费用与利润明细”可展开</div>`;

  $('#main').innerHTML = `
    <div class="sheet-toolbar">
      <div class="sheet-hint">${hint}</div>
      <span class="spacer"></span>
      ${editable && !custom ? '<button class="btn" id="sheetAdd" type="button">＋ 新增一列</button>' : ''}
      <button class="btn" id="sheetExport" type="button">导出 CSV</button>
      ${editable && !custom ? '<button class="btn primary" id="sheetSave" type="button">保存修改</button>' : ''}
    </div>
    ${mobile ? cardsHtml : desktopCardsHtml}`;

  // 费用明细折叠开关：动效由 .fee-panel 的 max-height/opacity 过渡完成（表格行无法做平滑高度动画）
  let feeAnimTimer = 0;
  const panels = document.querySelectorAll('#main .fee-panel');
  const syncPanelHeights = () => {
    panels.forEach((panel) => {
      panel.style.setProperty('--fee-h', panel.scrollHeight + 'px');
    });
  };
  if (sheetDetailOpen) syncPanelHeights();
  document.querySelectorAll('#main .detail-toggle').forEach((btn) => {
    btn.dataset.open = sheetDetailOpen ? 'true' : 'false';
    btn.addEventListener('click', () => {
      sheetDetailOpen = !sheetDetailOpen;
      clearTimeout(feeAnimTimer);
      panels.forEach((panel) => {
        if (sheetDetailOpen) {
          panel.style.setProperty('--fee-h', panel.scrollHeight + 'px');
          panel.classList.add('open');
        } else {
          // 先钉住当前实际高度，再从该高度过渡到 0，避免从默认最大值开始导致"先卡一段"
          panel.style.setProperty('--fee-h', panel.scrollHeight + 'px');
          void panel.offsetHeight;
          panel.classList.remove('open');
        }
      });
      document.querySelectorAll('#main .detail-toggle').forEach((b) => {
        b.dataset.open = sheetDetailOpen ? 'true' : 'false';
      });
      if (custom) {
        requestAnimationFrame(paintCustomMasks);
        feeAnimTimer = setTimeout(() => {
          syncPanelHeights();
          paintCustomMasks();
        }, 320);
      }
    });
  });

  bindSheet(S, { custom });
  refreshSheet(S);
  if (custom) requestAnimationFrame(paintCustomMasks);
  else checkLowStock(S);
}

// 自配：把被他人占用的配置卡片整体暗化
function paintCustomMasks() {
  const scroll = $('#sheetScroll');
  if (!scroll) return;
  scroll.querySelectorAll('.col-mask').forEach((x) => x.remove());
  if (currentPageId !== 'custom') return;

  // 卡片版：.sheet-card[data-ci] 直接定位
  const cards = scroll.querySelectorAll('.sheet-card');
  if (cards.length > 0) {
    cards.forEach((card) => {
      const ci = +card.dataset.ci;
      if (slotEditable(ci)) return;
      const mask = document.createElement('div');
      mask.className = 'col-mask';
      mask.style.position = 'absolute';
      mask.style.left = card.offsetLeft + 'px';
      mask.style.top = card.offsetTop + 'px';
      mask.style.width = card.offsetWidth + 'px';
      mask.style.height = card.offsetHeight + 'px';
      mask.innerHTML = `<span class="col-mask-text">${esc(slotOf(ci).holder || '他人')} 使用中…</span>`;
      scroll.appendChild(mask);
    });
    return;
  }

  // 大表版：找 thead th.cfg-head（每个 th 对应一套配置），盖到整张表高度
  const table = scroll.querySelector('table.sheet');
  if (!table) return;
  const tableHeight = table.offsetHeight;
  const tableTop = table.offsetTop;
  const cfgHeads = table.querySelectorAll('thead th.cfg-head');
  cfgHeads.forEach((th) => {
    const ci = +th.dataset.ci;
    if (slotEditable(ci)) return;
    const mask = document.createElement('div');
    mask.className = 'col-mask';
    mask.style.position = 'absolute';
    mask.style.left = th.offsetLeft + 'px';
    mask.style.top = tableTop + 'px';
    mask.style.width = th.offsetWidth + 'px';
    mask.style.height = tableHeight + 'px';
    mask.innerHTML = `<span class="col-mask-text">${esc(slotOf(ci).holder || '他人')} 使用中…</span>`;
    scroll.appendChild(mask);
  });
}

function clearCustomColumn(ci) {
  if (!slotEditable(ci)) {
    toast('这份表正被他人使用，暂时不能清空', 'err');
    return;
  }
  const cfg = customState.configs[ci];
  if (!cfg) return;
  if (!confirm(`确定清空「${cfg.name}」这份表？清空后不可恢复。`)) return;

  cfg.sellPrice = 0;
  cfg.giftCost = null;
  cfg.dropshipFee = null;
  cfg.cells = customState.rows.map(() => ({ partId: 0, qty: 0 }));
  saveCustomColumn(ci);
  renderSheetPage(customState, { custom: true });
  toast('已清空');
}

function setSheetCell(ci, key, text, cls) {
  const el = document.querySelector(`[data-t="${ci}:${key}"]`);
  if (!el) return;
  el.textContent = text;
  if (cls !== undefined) el.className = 'r ' + cls;
}

// 只有配置表需要手动保存；标记改动列，保存时只提交这些列，避免整表覆盖别人的修改
function markSheetDirty(S, ci) {
  if (S !== sheetState) return;
  const cfg = S.configs[ci];
  if (cfg) cfg.dirty = true;
}

function refreshSheet(S) {
  // 无成本/库存权限（如游客）时，后端已把这些字段置为 null，
  // 这里统一显示 ***，避免用 0 计算出一个虚假的「利润」误导人。
  const hideCost = !can('cost.read');
  // 毛利独立受 profit.read 控制（可以只有成本、没有毛利）
  const hideProfit = !can('profit.read');
  const hideStock = !can('stock.read');
  const COST_KEYS = ['tax', 'shipping', 'partsCost', 'retFixed', 'retVar', 'acq', 'labor', 'platform'];
  const PROFIT_KEYS = ['gross', 'grossMargin', 'net', 'netMargin', 'netWithMonitor'];

  S.configs.forEach((cfg, ci) => {
    const t = sheetTotals(cfg, S);
    const costVals = {
      tax: money(t.tax),
      shipping: money(t.shipping),
      partsCost: money(t.partsCost),
      retFixed: money(t.retFixed),
      retVar: money(t.retVar),
      acq: money(t.acq),
      labor: money(t.labor),
      platform: money(t.platform),
    };
    COST_KEYS.forEach((k) => setSheetCell(ci, k, hideCost ? '***' : costVals[k],
      k === 'partsCost' ? 'sum' : ''));
    if (hideProfit) {
      PROFIT_KEYS.forEach((k) => setSheetCell(ci, k, '***'));
    } else {
      setSheetCell(ci, 'gross', money(t.gross), t.gross >= 0 ? 'cell-ok' : 'cell-bad');
      setSheetCell(ci, 'grossMargin', pct(t.grossMargin), 'muted');
      setSheetCell(ci, 'net', money(t.net), 'net ' + (t.net >= 0 ? 'cell-ok' : 'cell-bad'));
      setSheetCell(ci, 'netMargin', pct(t.netMargin), 'muted');
      setSheetCell(ci, 'netWithMonitor', t.hasMonitor ? money(t.netWithMonitor) : '无显示器',
        t.hasMonitor ? ('net ' + (t.netWithMonitor >= 0 ? 'cell-ok' : 'cell-bad')) : 'muted');
    }

    S.rows.forEach((row, ri) => {
      const cell = cfg.cells[ri];
      const p = sheetPart(S, cell.partId);
      const costEl = document.querySelector(`[data-d="${ci}:${ri}:cost"]`);
      const stockEl = document.querySelector(`[data-d="${ci}:${ri}:stock"]`);
      if (costEl) costEl.textContent = p ? (hideCost || p.cost == null ? '***' : money(p.cost * (cell.qty || 0))) : '—';
      if (stockEl) {
        stockEl.textContent = p ? (hideStock || p.stock == null ? '***' : p.stock) : '—';
        stockEl.classList.toggle('cell-bad', !hideStock && p != null && p.stock != null && cell.qty > p.stock);
      }
    });
  });
}

function bindSheet(S, opts = {}) {
  const scroll = $('#sheetScroll');

  // 自配：点进某一列时按列申请占用，避免多人同时改同一份表
  scroll.addEventListener('focusin', (e) => {
    if (!opts.custom) return;
    const ci = Number(e.target.dataset.ci);
    if (!Number.isNaN(ci)) acquireSlot(ci);
  });
  scroll.addEventListener('pointerdown', (e) => {
    if (!opts.custom) return;
    const ci = Number(e.target.dataset.ci);
    if (!Number.isNaN(ci)) acquireSlot(ci);
  });

  // 配件搜索：聚焦展开同分类候选，键入过滤，回车/点击选中
  scroll.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('part-input') || el.disabled) return;
    // 光标放末尾，不自动全选（全选会被浏览器 selection 高亮盖成满蓝）
    try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {}
    openPartPick(el, S, opts);
  });

  scroll.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('part-input')) return;
    if (!partPick || partPick.input !== el) openPartPick(el, S, opts);
    else renderPartPick(el.value);
  });

  scroll.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('part-input') || !partPick || partPick.input !== el) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPartPickActive(partPick.active + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPartPickActive(partPick.active - 1);
    } else if (e.key === 'Enter') {
      if (!partPick.items.length) return;
      e.preventDefault();
      if (partPick.active >= 0) {
        choosePart(partPick.items[partPick.active]);
      } else {
        const cfg = S.configs[Number(el.dataset.ci)];
        const cell = cfg && cfg.cells[Number(el.dataset.ri)];
        const cur = cell ? sheetPart(S, cell.partId) : null;
        const typed = el.value.trim();
        // 只有真的输入了筛选词才默认选第一项，避免空输入时误改
        if (typed && (!cur || typed !== cur.name)) choosePart(partPick.items[0]);
        else closePartPick();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      const cfg = S.configs[Number(el.dataset.ci)];
      const cell = cfg && cfg.cells[Number(el.dataset.ri)];
      const p = cell ? sheetPart(S, cell.partId) : null;
      el.value = p ? p.name : '';
      closePartPick();
    }
  });

  scroll.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('part-input')) return;
    setTimeout(() => {
      if (partPick && partPick.input === el) closePartPick();
      resolvePartInput(el, S, opts);
    }, 120);
  });

  scroll.addEventListener('scroll', () => { if (partPick) placePartPick(); }, { passive: true });

  // Alt + 滚轮：惯性横向滚动（每格滚轮给一个冲量，按摩擦衰减，类似触控板）
  let vel = 0;
  let rafId = 0;
  let lastTs = 0;

  // 静止后对齐整像素，保证文字锐利
  const settle = () => {
    const x = scroll.scrollLeft;
    const r = Math.round(x);
    if (Math.abs(x - r) > 0.02) scroll.scrollLeft = r;
  };

  const frame = (ts) => {
    const dt = lastTs ? Math.min(ts - lastTs, 40) : 16.7;
    lastTs = ts;

    const before = scroll.scrollLeft;
    if (vel !== 0) scroll.scrollLeft = before + vel * dt;
    const moved = scroll.scrollLeft - before;
    // 已到边界：立刻卸掉速度，避免贴边抖动
    if (Math.abs(vel) > 0.01 && Math.abs(moved) < 0.01) vel = 0;

    vel *= Math.pow(0.86, dt / 16.7);

    if (Math.abs(vel) < 0.02) {
      vel = 0;
      rafId = 0;
      lastTs = 0;
      settle();
      return;
    }
    rafId = requestAnimationFrame(frame);
  };

  scroll.addEventListener('wheel', (e) => {
    if (!e.altKey || e.ctrlKey) return;
    const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (!raw) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? raw * 34 : raw;
    vel = Math.max(-4.5, Math.min(vel + px * 0.012, 4.5));
    if (!rafId) rafId = requestAnimationFrame(frame);
  }, { passive: false });

  scroll.addEventListener('change', (e) => {
    const el = e.target;
    const ci = Number(el.dataset.ci);
    if (Number.isNaN(ci) || !S.configs[ci]) return;
    if (opts.custom) acquireSlot(ci);
    const cfg = S.configs[ci];

    if (el.dataset.role === 'qty') {
      const ri = Number(el.dataset.ri);
      cfg.cells[ri].qty = Math.max(0, Number(el.value) || 0);
      refreshSheet(S);
      markSheetDirty(S, ci);
    }
    if (opts.custom) queueCustomSave(ci);
  });

  scroll.addEventListener('input', (e) => {
    const el = e.target;
    const ci = Number(el.dataset.ci);
    if (Number.isNaN(ci) || !S.configs[ci]) return;
    if (opts.custom) acquireSlot(ci);
    const cfg = S.configs[ci];

    if (el.dataset.role === 'price') {
      cfg.sellPrice = Number(el.value) || 0;
      refreshSheet(S);
    } else if (el.dataset.role === 'gift') {
      cfg.giftCost = el.value === '' ? null : Number(el.value);
      refreshSheet(S);
    } else if (el.dataset.role === 'drop') {
      cfg.dropshipFee = el.value === '' ? null : Number(el.value);
      refreshSheet(S);
    } else if (el.dataset.role === 'name') {
      cfg.name = el.value;
    }
    if (['price', 'gift', 'drop', 'name'].includes(el.dataset.role)) markSheetDirty(S, ci);
    if (opts.custom) queueCustomSave(ci);
  });

  scroll.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const ci = Number(btn.dataset.ci);
    const cfg = S.configs[ci];

    if (btn.dataset.act === 'copy') {
      copySheetColumn(S, ci);
    } else if (btn.dataset.act === 'img') {
      saveSheetImage(S, ci);
    } else if (btn.dataset.act === 'clear') {
      clearCustomColumn(ci);
    } else if (btn.dataset.act === 'off') {
      if (!cfg.id) return;
      if (!confirm(`确定停用「${cfg.name}」？停用后不再出现在配置表与配置列表。`)) return;
      try {
        await api('DELETE', '/api/configs/' + cfg.id);
        toast('已停用');
        route();
      } catch (err) { toast(err.message, 'err'); }
    }
  });

  if ($('#sheetAdd')) $('#sheetAdd').addEventListener('click', () => {
    S.configs.push({
      id: 0,
      code: '',
      name: '新配置 ' + (S.configs.length + 1),
      sellPrice: 0,
      giftCost: null,
      dropshipFee: null,
      cells: S.rows.map(() => ({ partId: 0, qty: 0 })),
      extraItems: [],
    });
    markSheetDirty(S, S.configs.length - 1);
    renderSheetPage(S);
  });

  $('#sheetExport').addEventListener('click', () => exportSheetCsv(S));
  if ($('#sheetSave')) $('#sheetSave').addEventListener('click', saveSheet);

  // 配置表页：保存/新增/删除配置列都是写操作
  $('#sheetSave')?.setAttribute('data-guard', 'configs.write');
  $('#sheetAdd')?.setAttribute('data-guard', 'configs.write');
  // 配置表每行的删除按钮在动态渲染的表格里，统一用 document 作用域安全查找
  try { $$('[data-del-cfg]').forEach((b) => b.setAttribute('data-guard', 'configs.write')); } catch {}
  // 工具栏里的同步触发按钮
  $('#syncTrigger')?.setAttribute('data-guard', 'parts.write');
  applyGuards($('#main') || document);
}

function copySheetColumn(S, ci) {
  const src = S.configs[ci];
  S.configs.push({
    id: 0,
    code: '',
    name: (src.name || '配置') + ' 副本',
    sellPrice: src.sellPrice,
    giftCost: src.giftCost,
    dropshipFee: src.dropshipFee,
    cells: src.cells.map((c) => ({ ...c })),
    extraItems: (src.extraItems || []).map((c) => ({ ...c })),
  });
  markSheetDirty(S, S.configs.length - 1);
  renderSheetPage(S);
  toast('已复制为最后一列，记得保存');
}

/* ── 配置表 → 图片（项目/配件/数量），生成后直接进剪贴板 ── */
// 存图配色跟随当前界面风格：经典浅色 / ROG 深色（黑底 + 白字 + 品牌红）
function imageTone() {
  const rog = document.documentElement.getAttribute('data-theme') === 'rog';
  if (!rog) {
    return {
      rog: false, bg: '#fff', head: '#f5f5f7', title: '#1d1d1f', sub: '#86868b', date: '#a1a1a6',
      th: '#6e6e73', label: '#424245', bad: '#dc2626', zeroBg: '#fef2f2',
      lineStrong: '#e5e5ea', line: '#ececf0', headLine: '#e5e5ea', radius: 12, accent: null,
    };
  }
  return {
    rog: true, bg: '#000000', head: '#0d0d0f', title: '#ffffff', sub: '#b3b3b3', date: '#8f8f93',
    th: '#8f8f93', label: '#d7d7d9', bad: '#ff5a4d', zeroBg: 'rgba(255,90,77,.16)',
    lineStrong: 'rgba(255,255,255,.22)', line: 'rgba(255,255,255,.10)', headLine: '#B20012',
    radius: 0, accent: '#B20012',
  };
}

function buildSheetImage(S, ci) {
  const cfg = S.configs[ci];
  const items = [];
  S.rows.forEach((row, ri) => {
    const cell = cfg.cells[ri] || {};
    const p = sheetPart(S, cell.partId);
    const qty = Number(cell.qty) || 0;
    if (!p && !qty) return;
    items.push({ label: row.label, name: p ? p.name : '—', qty: qty || '' });
  });
  if (!items.length) items.push({ label: '—', name: '（空配置）', qty: '' });

  const DPR = 2;
  const W = 720;
  const PAD = 32;
  const HEAD_H = 42;
  const ROW_H = 44;
  const TOP = 112;
  const tableW = W - PAD * 2;
  const tableH = HEAD_H + items.length * ROW_H;
  const H = TOP + tableH + 40;

  const canvas = document.createElement('canvas');
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  const g = canvas.getContext('2d');
  g.scale(DPR, DPR);
  g.textBaseline = 'middle';

  const FONT = '-apple-system, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';
  const company = state.settings.companyName || '米奇妙妙屋';
  const title = (cfg.name || '配置').trim() || '配置';
  const date = new Date().toLocaleDateString('zh-CN');

  const fit = (text, max) => {
    let s = String(text ?? '');
    if (g.measureText(s).width <= max) return s;
    while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
    return s + '…';
  };
  const roundRect = (x, y, w, h, r) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };

  const C = imageTone();
  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);

  // 标题区（ROG 深色下左侧加品牌红竖条）
  const titleX = C.accent ? PAD + 14 : PAD;
  if (C.accent) { g.fillStyle = C.accent; g.fillRect(PAD, 33, 4, 22); }
  g.fillStyle = C.title;
  g.font = `600 23px ${FONT}`;
  g.fillText(fit(title, tableW - 60), titleX, 44);
  g.fillStyle = C.sub;
  g.font = `400 12.5px ${FONT}`;
  g.fillText(fit(`${company} · 配置明细`, tableW - 80), PAD, 72);
  g.fillStyle = C.date;
  const dw = g.measureText(date).width;
  g.fillText(date, W - PAD - dw, 72);

  // 表格
  const x0 = PAD;
  const colItem = 148;
  const colQty = 64;
  const x1 = x0 + colItem;
  const nameW = x0 + tableW - colQty - 12 - (x1 + 10);

  g.save();
  roundRect(x0, TOP, tableW, tableH, C.radius);
  g.clip();
  g.fillStyle = C.head;
  g.fillRect(x0, TOP, tableW, HEAD_H);

  g.font = `400 13px ${FONT}`;
  g.fillStyle = C.th;
  g.fillText('项目', x0 + 18, TOP + HEAD_H / 2);
  g.fillText('配件', x1 + 10, TOP + HEAD_H / 2);
  const qh = '数量';
  g.fillText(qh, x0 + tableW - 18 - g.measureText(qh).width, TOP + HEAD_H / 2);

  g.strokeStyle = C.headLine;
  g.lineWidth = C.rog ? 2 : 1;
  g.beginPath();
  g.moveTo(x0, TOP + HEAD_H + 0.5);
  g.lineTo(x0 + tableW, TOP + HEAD_H + 0.5);
  g.stroke();

  g.strokeStyle = C.line;
  items.forEach((it, i) => {
    const y = TOP + HEAD_H + i * ROW_H;
    if (i > 0) {
      g.beginPath();
      g.moveTo(x0, y + 0.5);
      g.lineTo(x0 + tableW, y + 0.5);
      g.stroke();
    }
    const cy = y + ROW_H / 2;
    g.fillStyle = C.label;
    g.font = `400 13.5px ${FONT}`;
    g.fillText(fit(it.label, colItem - 26), x0 + 18, cy);
    g.fillStyle = C.title;
    g.font = `400 14px ${FONT}`;
    g.fillText(fit(it.name, nameW), x1 + 10, cy);
    if (it.qty !== '') {
      const q = String(it.qty);
      g.fillText(q, x0 + tableW - 18 - g.measureText(q).width, cy);
    }
  });
  g.restore();

  g.strokeStyle = C.lineStrong;
  g.lineWidth = 1;
  roundRect(x0 + 0.5, TOP + 0.5, tableW - 1, tableH - 1, C.radius);
  g.stroke();

  // 记录逻辑尺寸：预览时按 1 倍显示，避免被拉伸
  canvas.dataset.cssW = W;
  canvas.dataset.cssH = H;
  return canvas;
}

async function saveSheetImage(S, ci) {
  // 图片里会画成本与利润，无成本权限的账号不允许生成
  if (!can('cost.read')) { toast('当前账号无成本查看权限，无法生成配置表图片', 'err'); return; }
  const cfg = S.configs[ci];
  if (!cfg) return;
  const name = ((cfg.name || '配置').trim() || '配置').replace(/[\\/:*?"<>|]/g, '_');
  let canvas;
  try {
    canvas = buildSheetImage(S, ci);
  } catch (err) {
    toast('生成图片失败：' + err.message, 'err');
    return;
  }
  // 先弹大图预览窗，用户看完再决定复制或下载
  openImagePreview(canvas, name);
}

// 存图大图预览：贴合图片尺寸的预览窗，点击图片缩放，底部提供「复制」「下载」按钮
function openImagePreview(canvas, name) {
  const src = canvas.toDataURL('image/png');
  const title = (name || '图片预览') + ' · 大图预览';
  const root = openModal(title, `
    <div class="tut-zoom" id="imgPreviewBox"><img id="imgPreviewImg" src="${esc(src)}" alt="${esc(name || '')}" draggable="false" /></div>
    <div class="tut-view-bar">
      <button class="btn sm" type="button" id="imgPreviewFit">适应窗口</button>
      <button class="btn sm" type="button" id="imgPreviewActual">原始大小</button>
      <span class="muted">点击图片放大 / 缩小</span>
    </div>`, {
    wide: true,
    footer: `
      <button class="btn" id="imgPreviewCopy" type="button">复制图片</button>
      <button class="btn primary" id="imgPreviewDownload" type="button">下载图片</button>
      <button class="btn" data-close type="button">关闭</button>`,
  });
  const modal = $('.modal', root);
  if (modal) modal.classList.add('tut-modal');

  const box = $('#imgPreviewBox', root);
  const img = $('#imgPreviewImg', root);
  // 逻辑尺寸（画布按 2 倍 DPR 绘制，展示时按 1 倍走，避免被拉伸/虚化）
  const cssW = Number(canvas.dataset.cssW) || Math.round(canvas.width / 2);
  const cssH = Number(canvas.dataset.cssH) || Math.round(canvas.height / 2);
  const maxH = Math.max(220, window.innerHeight - 260);
  const fitZoom = Math.min(1, Math.max(0.3, maxH / cssH));
  let zoom = fitZoom;

  const syncModalWidth = () => {
    if (!modal) return;
    const pad = 26; // modal-body 左右内边距 + 边框
    const w = Math.min(Math.round(window.innerWidth * 0.94), Math.round(cssW * zoom) + pad);
    modal.style.width = Math.max(320, w) + 'px';
  };

  const applyZoom = (center) => {
    const cx = box.scrollWidth ? (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth : 0.5;
    const cy = box.scrollHeight ? (box.scrollTop + box.clientHeight / 2) / box.scrollHeight : 0.5;
    zoom = Math.max(0.2, Math.min(4, zoom));
    // 用像素宽度等比缩放：宽高比由浏览器保持，永远不会被拉伸
    img.style.width = Math.round(cssW * zoom) + 'px';
    img.style.height = 'auto';
    img.classList.toggle('zoomed', zoom > 1);
    syncModalWidth();
    if (center && zoom > 1) {
      box.scrollLeft = cx * box.scrollWidth - box.clientWidth / 2;
      box.scrollTop = cy * box.scrollHeight - box.clientHeight / 2;
    }
  };
  applyZoom(false);

  img.addEventListener('click', () => { zoom = zoom > 1 ? fitZoom : Math.max(2, fitZoom * 2); applyZoom(true); });
  $('#imgPreviewFit', root).addEventListener('click', () => { zoom = fitZoom; applyZoom(false); });
  $('#imgPreviewActual', root).addEventListener('click', () => { zoom = 1; applyZoom(true); });
  $('#imgPreviewCopy', root).addEventListener('click', () => { copyOrDownloadImage(canvas, name); });
  $('#imgPreviewDownload', root).addEventListener('click', () => {
    const a = document.createElement('a');
    a.download = name + '.png';
    a.href = src;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('图片已下载');
  });
}

// 把图片复制到剪贴板（支持则直接粘贴发送），失败时下载
async function copyOrDownloadImage(canvas, name) {
  // 1) 安全环境（localhost / https）：标准剪贴板 API，写入真实的 PNG
  if (navigator.clipboard && window.ClipboardItem && window.isSecureContext) {
    try {
      const blobPromise = new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('生成图片失败'))), 'image/png');
      });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
      toast('图片已复制，可直接粘贴发送');
      return;
    } catch (err) { /* 继续尝试下一种方式 */ }
  }

  // 2) 局域网 http（非安全来源）没有 Clipboard API：用选区 + execCommand 复制图片
  if (await copyImageBySelection(canvas)) {
    toast('图片已复制，可直接粘贴发送');
    return;
  }

  // 3) 仍失败：下载图片兜底
  const a = document.createElement('a');
  a.download = name + '.png';
  a.href = canvas.toDataURL('image/png');
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast('当前浏览器无法直接复制，已下载图片', 'err');
}

// 库存不足提醒存图：与配置表「存图」同样的样式，便于直接粘贴到群里
function buildLowStockImage(items) {
  const DPR = 2;
  const W = 520;
  const PAD = 28;
  const HEAD_H = 42;
  const ROW_H = 44;
  const TOP = 112;
  const tableW = W - PAD * 2;
  const rowCount = Math.max(items.length, 1);
  const H = TOP + HEAD_H + rowCount * ROW_H + 40;

  const canvas = document.createElement('canvas');
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  const g = canvas.getContext('2d');
  g.scale(DPR, DPR);
  g.textBaseline = 'middle';

  const FONT = '-apple-system, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';
  const company = state.settings.companyName || '米奇妙妙屋';
  const date = new Date().toLocaleDateString('zh-CN');

  const fit = (text, max) => {
    let s = String(text ?? '');
    if (g.measureText(s).width <= max) return s;
    while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
    return s + '…';
  };
  const roundRect = (x, y, w, h, r) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };

  const C = imageTone();
  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);

  // 标题区（ROG 深色下左侧加品牌红竖条）
  const titleX = C.accent ? PAD + 14 : PAD;
  if (C.accent) { g.fillStyle = C.accent; g.fillRect(PAD, 33, 4, 22); }
  g.fillStyle = C.title;
  g.font = `600 23px ${FONT}`;
  g.fillText('库存不足提醒', titleX, 44);
  g.fillStyle = C.sub;
  g.font = `400 12.5px ${FONT}`;
  const zeroCount = items.filter((p) => Number(p.stock) <= 0).length;
  const subtitle = `${company} · 共 ${items.length} 项低于各自分类预警值${zeroCount ? `（${zeroCount} 项无库存）` : ''}`;
  g.fillText(fit(subtitle, tableW - 80), PAD, 72);
  g.fillStyle = C.date;
  const dw = g.measureText(date).width;
  g.fillText(date, W - PAD - dw, 72);

  // 表格：物料自适应，分类与库存依次左对齐排列
  const x0 = PAD;
  const catX = x0 + tableW - 168;       // 分类列起点（左对齐）
  const stockX = x0 + tableW - 88;      // 库存列起点
  const nameW = catX - 14 - (x0 + 18);  // 物料可用宽度
  const catW = stockX - 10 - catX;      // 分类可用宽度

  g.save();
  roundRect(x0, TOP, tableW, HEAD_H + rowCount * ROW_H, C.radius);
  g.clip();
  g.fillStyle = C.head;
  g.fillRect(x0, TOP, tableW, HEAD_H);

  g.font = `400 13px ${FONT}`;
  g.fillStyle = C.th;
  g.fillText('物料', x0 + 18, TOP + HEAD_H / 2);
  g.fillText('分类', catX, TOP + HEAD_H / 2);
  g.fillText('当前库存', x0 + tableW - 18 - g.measureText('当前库存').width, TOP + HEAD_H / 2);

  g.strokeStyle = C.headLine;
  g.lineWidth = C.rog ? 2 : 1;
  g.beginPath();
  g.moveTo(x0, TOP + HEAD_H + 0.5);
  g.lineTo(x0 + tableW, TOP + HEAD_H + 0.5);
  g.stroke();

  g.strokeStyle = C.line;
  items.forEach((p, i) => {
    const y = TOP + HEAD_H + i * ROW_H;
    // 库存为 0（已无货）整行标红：底色 + 红字加粗，一眼能挑出来
    const zero = Number(p.stock) <= 0;
    if (zero) {
      g.fillStyle = C.zeroBg;
      g.fillRect(x0, y, tableW, ROW_H);
    }
    if (i > 0) {
      g.beginPath();
      g.moveTo(x0, y + 0.5);
      g.lineTo(x0 + tableW, y + 0.5);
      g.stroke();
    }
    const cy = y + ROW_H / 2;
    g.fillStyle = zero ? C.bad : C.title;
    g.font = `${zero ? 600 : 400} 13.5px ${FONT}`;
    g.fillText(fit(p.name, nameW), x0 + 18, cy);
    g.fillStyle = zero ? C.bad : C.th;
    g.font = `400 13px ${FONT}`;
    g.fillText(fit(p.used.join(' / ') || p.cat || '—', catW), catX, cy);
    // 库存数字只有为 0 时才标红加粗，其余用常规色，避免整列全红
    g.fillStyle = zero ? C.bad : C.title;
    g.font = `${zero ? 600 : 400} 14px ${FONT}`;
    const q = String(p.stock);
    g.fillText(q, x0 + tableW - 18 - g.measureText(q).width, cy);
  });
  g.restore();

  g.strokeStyle = C.lineStrong;
  g.lineWidth = 1;
  roundRect(x0 + 0.5, TOP + 0.5, tableW - 1, HEAD_H + rowCount * ROW_H - 1, C.radius);
  g.stroke();

  // 记录逻辑尺寸：预览时按 1 倍显示，避免被拉伸
  canvas.dataset.cssW = W;
  canvas.dataset.cssH = H;
  return canvas;
}

// 把图片塞进隐形可编辑区，选中后用 execCommand 复制；局域网 http 下也可用
async function copyImageBySelection(canvas) {
  let box;
  try {
    const img = new Image();
    img.src = canvas.toDataURL('image/png');
    if (!img.complete) {
      await img.decode().catch(() => new Promise((res) => {
        img.onload = res;
        img.onerror = res;
      }));
    }
    box = document.createElement('div');
    box.contentEditable = 'true';
    box.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;';
    box.appendChild(img);
    document.body.appendChild(box);
    const range = document.createRange();
    range.selectNodeContents(box);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const ok = document.execCommand('copy');
    sel.removeAllRanges();
    return ok;
  } catch (err) {
    return false;
  } finally {
    if (box) box.remove();
  }
}

async function saveSheet() {
  const btn = $('#sheetSave');
  const dirty = sheetState.configs.filter((c) => c.dirty);
  if (!dirty.length) {
    toast('没有改动需要保存');
    return;
  }
  btn.disabled = true;
  try {
    // 只提交改动过的配置列；updatedAt 用于服务端校验是否已被别的电脑改过
    const payload = {
      configs: dirty.map((c) => ({
        id: c.id,
        code: c.code,
        name: (c.name || '').trim(),
        sellPrice: Number(c.sellPrice) || 0,
        giftCost: c.giftCost,
        dropshipFee: c.dropshipFee,
        updatedAt: c.updatedAt || '',
        items: c.cells.filter((x) => x.partId > 0 && x.qty > 0)
          .map((x) => ({ partId: x.partId, qty: x.qty }))
          .concat(c.extraItems || []),
      })),
    };
    if (payload.configs.some((c) => !c.name)) {
      toast('配置名称不能为空', 'err');
      return;
    }
    await api('POST', '/api/sheet/save', payload);
    toast('已保存');
    await pageSheet();
  } catch (err) {
    toast(err.message, 'err');
    // 其他电脑已修改：读取最新数据，避免继续拿旧快照覆盖
    if (String(err.message || '').includes('已被其他电脑修改')) await pageSheet();
  } finally {
    btn.disabled = false;
  }
}

function exportSheetCsv(S) {
  // 导出内容含成本/库存/利润，无成本权限的账号（如游客）不允许导出，避免把打码信息绕出来
  if (!can('cost.read')) { toast('当前账号无成本查看权限，无法导出配置表', 'err'); return; }
  const cell = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [];
  lines.push(['项目'].concat(S.configs.flatMap((c) => [c.name, '成本', '库存'])).map(cell).join(','));

  S.rows.forEach((row, ri) => {
    if (row.cat === '显示器') return;
    const cols = [row.label];
    S.configs.forEach((cfg) => {
      const c = cfg.cells[ri];
      const p = sheetPart(S, c.partId);
      cols.push(p ? p.name + (c.qty > 1 ? '*' + c.qty : '') : '');
      cols.push(p ? r2(p.cost * c.qty) : 0);
      cols.push(p ? p.stock : '');
    });
    lines.push(cols.map(cell).join(','));
  });

  const total = (label, key, fmt) => {
    lines.push([label].concat(S.configs.flatMap((cfg) => {
      const t = sheetTotals(cfg, S);
      return ['', fmt(t[key]), ''];
    })).map(cell).join(','));
  };
  total('赠品', 'gift', (v) => v);
  total('代发费', 'drop', (v) => v);
  total('税费', 'tax', (v) => v);
  total('运费', 'shipping', (v) => v);
  total('主机成本', 'partsCost', (v) => v);
  total('单主机到手价', 'price', (v) => v);
  const monitorRi = S.rows.findIndex((row) => row.cat === '显示器');
  if (monitorRi >= 0) {
    const cols = ['显示器'];
    S.configs.forEach((cfg) => {
      const c = cfg.cells[monitorRi];
      const p = sheetPart(S, c.partId);
      cols.push(p ? p.name + (c.qty > 1 ? '*' + c.qty : '') : '');
      cols.push(p ? r2(p.cost * c.qty) : 0);
      cols.push(p ? p.stock : '');
    });
    lines.push(cols.map(cell).join(','));
  }
  total('退货费用损失', 'retFixed', (v) => v);
  total('退货率', 'retVar', (v) => v);
  total('获客成本', 'acq', (v) => v);
  total('人工成本', 'labor', (v) => v);
  total('平台扣点', 'platform', (v) => v);
  total('最终利润', 'net', (v) => v);
  lines.push(['最终利润（包含显示器）'].concat(S.configs.flatMap((cfg) => {
    const t = sheetTotals(cfg, S);
    return ['', t.hasMonitor ? t.netWithMonitor : '无显示器', ''];
  })).map(cell).join(','));

  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (S === customState ? '自配试算_' : '配置表_') + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('已导出 CSV');
}

/* ══════════════════════════════════════════════════════
   操作记录（局域网共用同一份，自动刷新）
   ══════════════════════════════════════════════════════ */
let auditTimer = 0;
let auditSig = '';

function stopAuditWatch() {
  if (auditTimer) { clearInterval(auditTimer); auditTimer = 0; }
}

function auditSigOf(data) {
  const items = data.items || [];
  return `${data.total}|${items.length}|${items[0] ? items[0].id : 0}`;
}

function auditRowsHtml(items) {
  if (!items.length) return '<div class="panel-body muted">暂无操作记录</div>';
  const tone = (a) => {
    if (a.includes('失败') || a.includes('删除') || a.includes('停用')) return 'bad';
    if (a.includes('登录')) return 'soft';
    if (a.includes('库存')) return 'warn';
    if (a.includes('同步') || a.includes('聚水')) return 'info';
    if (a.includes('参数') || a.includes('保存')) return 'neutral';
    return '';
  };
  // 聚水潭同步的 detail："编码 0 项 · 价格 0 项 · 库存 1 项 · 未匹配 17 项" → 徽章
  const detailToHtml = (a, d) => {
    if (!d) return '';
    // 新格式：JSON diff
    try {
      const j = JSON.parse(d);
      if (j.snapshot === 'diff' && Array.isArray(j.changes)) {
        return j.changes.map(c => {
          const oldV = c.old ?? c.oldVal;
          const newV = c.new ?? c.newVal;
          const oldStr = oldV === null || oldV === undefined || oldV === '' ? '—' : String(oldV);
          const newStr = newV === null || newV === undefined || newV === '' ? '—' : String(newV);
          const label = c.label || c.field || '';
          // 新增（old 为空）→ green badge；删除（new 为空）→ red badge；修改 → warn badge
          const tone = (oldV == null || oldV === '' || oldV === '—') ? 'good'
                     : (newV == null || newV === '' || newV === '—') ? 'bad' : 'warn';
          return `<span class="mini-badge ${tone}" title="${esc(oldStr)} → ${esc(newStr)}">${esc(label)}</span>`;
        }).join(' ');
      }
      if (j.snapshot === 'batch') {
        return `<span class="mini-badge info">${esc(j.summary || '')}</span>`;
      }
      if (j.snapshot === 'info') {
        return `<span class="mini-badge soft">${esc(j.note || j.sku || j.summary || '')}</span>`;
      }
      // 普通 JSON 没有 snapshot，原样 prettify
      return `<span class="muted">${esc(d.slice(0, 80))}</span>`;
    } catch { /* 不是 JSON */ }
    // 旧格式兼容：聚水潭同步摘要
    if (a === '聚水潭同步' && d.includes('·')) {
      const parts = d.split('·').map(s => s.trim()).filter(Boolean);
      const toneMap = { '编码': 'bad', '价格': 'warn', '库存': 'good', '未匹配': 'soft' };
      return parts.map(p => {
        const m = p.match(/^([^\s]+)\s+(\S+)/);
        if (m) {
          const t = toneMap[m[1]] || 'neutral';
          return `<span class="mini-badge ${t}">${esc(p)}</span>`;
        }
        return esc(p);
      }).join(' ');
    }
    return esc(d);
  };
  const rows = items.map((r, idx) => `
    <tr data-id="${r.id}" style="cursor:pointer">
      <td class="mono">${esc(r.createdAt)}</td>
      <td>${esc(r.displayName)}${r.username && r.username !== r.displayName ? `<span class="muted"> ${esc(r.username)}</span>` : ''}</td>
      <td>${r.roleLabel ? `<span class="badge">${esc(r.roleLabel)}</span>` : '<span class="muted">—</span>'}</td>
      <td><span class="badge ${tone(r.action)}">${esc(r.action)}</span></td>
      <td>${esc(r.target)}</td>
      <td class="muted">${detailToHtml(r.action, r.detail)}</td>
      <td class="mono muted">${esc(r.ip)}</td>
    </tr>`).join('');
  return `<div class="table-wrap"><table class="data">
      <thead><tr><th>时间</th><th>操作人</th><th>角色</th><th>操作</th><th>对象</th><th>详情</th><th>IP</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

function auditShowDetail(row) {
  const f = (label, value, cls = '') => `<div class="kv-row"><span class="kv-key">${label}</span><span class="kv-val ${cls}">${value ?? '<span class="muted">—</span>'}</span></div>`;

  let detailBlock = '';
  let rawDetail = row.detail || '';
  let parsed = null;
  try { parsed = rawDetail ? JSON.parse(rawDetail) : null; } catch { parsed = null; }

  if (parsed && parsed.snapshot === 'diff' && Array.isArray(parsed.changes)) {
    // 字段级差异对比视图
    const rows = parsed.changes.map(c => {
      const oldV = c.old ?? c.oldVal;
      const newV = c.new ?? c.newVal;
      const oldStr = oldV == null || oldV === '' ? '<em class="muted">空</em>' : esc(String(oldV));
      const newStr = newV == null || newV === '' ? '<em class="muted">空</em>' : esc(String(newV));
      const tone = (oldV == null || oldV === '') ? 'good' : (newV == null || newV === '') ? 'bad' : 'warn';
      const arrow = '<span class="diff-arrow">→</span>';
      return `<tr class="diff-row">
        <td class="diff-label">${esc(c.label || c.field || '')}</td>
        <td class="diff-old">${oldStr}</td>
        <td class="diff-arrow-cell">${arrow}</td>
        <td class="diff-new ${tone === 'bad' ? 'diff-del' : tone === 'good' ? 'diff-add' : 'diff-mod'}">${newStr}</td>
      </tr>`;
    }).join('');
    let summaryHeader = '';
    if (parsed.summary) summaryHeader = `<div class="audit-summary">${esc(parsed.summary)}</div>`;
    if (parsed.code_changes != null) summaryHeader += `<span class="mini-badge bad">编码 ${parsed.code_changes}</span> `;
    if (parsed.price_changes != null) summaryHeader += `<span class="mini-badge warn">价格 ${parsed.price_changes}</span> `;
    if (parsed.stock_changes != null) summaryHeader += `<span class="mini-badge good">库存 ${parsed.stock_changes}</span> `;
    if (parsed.unmatched != null) summaryHeader += `<span class="mini-badge soft">未匹配 ${parsed.unmatched}</span>`;
    detailBlock = `${summaryHeader}<table class="diff-table"><thead><tr><th style="width:120px">字段</th><th style="width:40%">修改前</th><th></th><th style="width:40%">修改后</th></tr></thead><tbody>${rows}</tbody></table>`;
  } else if (parsed && parsed.snapshot === 'batch') {
    detailBlock = `<pre class="json-pre">${esc(JSON.stringify(parsed, null, 2))}</pre>`;
  } else if (parsed && parsed.snapshot === 'info') {
    // 简单信息对象
    const kv = Object.entries(parsed).filter(([k]) => k !== 'snapshot').map(([k, v]) =>
      `<div class="kv-row"><span class="kv-key">${esc(k)}</span><span class="kv-val">${esc(v == null ? '—' : String(v))}</span></div>`).join('');
    detailBlock = `<div class="kv-list">${kv}</div>`;
  } else if (parsed) {
    // 普通 JSON
    detailBlock = `<pre class="json-pre">${esc(JSON.stringify(parsed, null, 2))}</pre>`;
  } else if (rawDetail) {
    detailBlock = `<div>${esc(rawDetail)}</div>`;
  } else {
    detailBlock = '<span class="muted">—</span>';
  }

  const body = `
    <div class="audit-detail">
      <div class="audit-head">
        <span class="badge ${['登录失败','删除','停用'].some(k => row.action?.includes(k)) ? 'bad' : row.action?.includes('同步') || row.action?.includes('聚水') ? 'info' : ''}">${esc(row.action)}</span>
        <span class="audit-ts mono">${esc(row.createdAt)}</span>
        <span class="muted">#${row.id}</span>
      </div>
      <div class="kv-list">
        ${f('操作人', esc(row.displayName || '') + (row.username ? ` <span class="muted">(${esc(row.username)})</span>` : ''))}
        ${f('角色', row.roleLabel ? `<span class="badge">${esc(row.roleLabel)}</span>` : '<span class="muted">—</span>')}
        ${f('对象', esc(row.target || ''))}
        ${f('IP', `<span class="mono">${esc(row.ip || '')}</span>`)}
        ${f('userId', `<span class="mono muted">${row.userId ?? 0}</span>`)}
      </div>
      <div class="audit-detail-body">
        <h4>详情</h4>
        ${detailBlock}
      </div>
    </div>`;
  openModal(`操作记录 #${row.id}`, body, { wide: true, footer: '' });
}

/** 无操作记录权限的账号（游客）：列表照常请求与渲染，但整块盖上马赛克 */
function maskAudit() {
  if (can('audit.read')) return '';
  return `<div class="trend-mask" id="auditMask"><span>****</span><em>操作记录已打码</em></div>`;
}

async function pageAudit(raw) {
  const params = new URLSearchParams((raw.split('?')[1] || ''));
  const q = params.get('q') || '';
  const actionF = params.get('action') || '';
  const userF = params.get('username') || '';
  const df = params.get('date_from') || '';
  const dt = params.get('date_to') || '';

  const url = '/api/audit?limit=300'
    + (q ? '&q=' + encodeURIComponent(q) : '')
    + (actionF ? '&action=' + encodeURIComponent(actionF) : '')
    + (userF ? '&username=' + encodeURIComponent(userF) : '')
    + (df ? '&date_from=' + encodeURIComponent(df) : '')
    + (dt ? '&date_to=' + encodeURIComponent(dt) : '');
  const data = await api('GET', url);
  const items = data.items || [];
  auditSig = auditSigOf(data);
  const filters = data.filters || { actions: [], users: [] };

  const totalText = (d) => {
    const parts = [`共 ${int(d.total)} 条`];
    if (actionF) parts.push(`操作="${actionF}"`);
    if (userF) parts.push(`操作人="${userF}"`);
    if (df) parts.push(`从 ${df}`);
    if (dt) parts.push(`到 ${dt}`);
    if (q) parts.push(`含 "${q}"`);
    return parts.join(' · ') + '（每 5 秒自动刷新，点击行看详情）';
  };

  // 下拉选项
  const actionOpts = filters.actions.map(a =>
    `<option value="${esc(a)}" ${a === actionF ? 'selected' : ''}>${esc(a)}</option>`
  ).join('');
  const userOpts = filters.users.map(u => {
    const sel = u.username === userF;
    const label = (u.displayName && u.displayName !== u.username)
      ? `${u.displayName}（${u.username}）` : u.username;
    return `<option value="${esc(u.username)}" ${sel ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('');
  const anyFilter = q || actionF || userF || df || dt;
  const userChip = userF
    ? `<span class="audit-chip user-chip" title="当前筛选操作人">👤 ${esc(userF)}${(filters.users.find(u => u.username === userF)?.displayName && filters.users.find(u => u.username === userF).displayName !== userF) ? '（' + esc(filters.users.find(u => u.username === userF).displayName) + '）' : ''}<button class="chip-x" data-chip-user="1" title="清除操作人">×</button></span>`
    : '';
  const dateChip = (df || dt)
    ? `<span class="audit-chip date-chip" title="当前日期范围">📅 ${esc(df || '…')} → ${esc(dt || '…')}<button class="chip-x" data-chip-date="1" title="清除日期">×</button></span>`
    : '';
  const actionChip = actionF
    ? `<span class="audit-chip action-chip">🔧 ${esc(actionF)}<button class="chip-x" data-chip-action="1" title="清除操作类型">×</button></span>`
    : '';

  $('#main').innerHTML = `
    <div class="toolbar audit-toolbar">
      <input type="search" id="auditQ" placeholder="搜索操作 / 对象 / IP" value="${esc(q)}" />
      <select id="auditAction">
        <option value="">全部操作</option>${actionOpts}
      </select>
      <select id="auditUser">
        <option value="">全部操作人</option>${userOpts}
      </select>
      <div class="date-range-group">
        <input type="date" id="auditDateFrom" value="${esc(df)}" title="起始日期" />
        <span class="date-sep">→</span>
        <input type="date" id="auditDateTo" value="${esc(dt)}" title="结束日期" />
        <div class="date-shortcuts">
          <button class="date-shortcut" data-range="today" type="button">今天</button>
          <button class="date-shortcut" data-range="7d" type="button">近7天</button>
          <button class="date-shortcut" data-range="30d" type="button">近30天</button>
          <button class="date-shortcut" data-range="month" type="button">本月</button>
        </div>
      </div>
      <button class="btn" id="auditSearch" type="button">筛选</button>
      ${anyFilter ? '<button class="btn" id="auditClear" type="button">清除</button>' : ''}
      <span class="muted" id="auditTotal">${totalText(data)}</span>
      <span class="spacer"></span>
      <button class="btn" id="auditReload" type="button">刷新</button>
    </div>
    ${anyFilter ? `<div class="audit-chips">${actionChip}${userChip}${dateChip}</div>` : ''}
    <div class="trend-mask-wrap${can('audit.read') ? '' : ' is-blurred'}">${maskAudit()}
      <section class="panel" id="auditPanel">${auditRowsHtml(items)}</section>
    </div>`;

  // 日期快捷按钮
  const dateISO = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  $('#main').addEventListener('click', (e) => {
    const btn = e.target.closest('.date-shortcut');
    if (btn) {
      const now = new Date();
      let from, to;
      switch (btn.dataset.range) {
        case 'today':
          from = to = dateISO(now); break;
        case '7d': {
          const d = new Date(now); d.setDate(d.getDate() - 6);
          from = dateISO(d); to = dateISO(now); break;
        }
        case '30d': {
          const d = new Date(now); d.setDate(d.getDate() - 29);
          from = dateISO(d); to = dateISO(now); break;
        }
        case 'month':
          from = dateISO(new Date(now.getFullYear(), now.getMonth(), 1));
          to = dateISO(now); break;
      }
      $('#auditDateFrom').value = from;
      $('#auditDateTo').value = to;
      go();
      return;
    }
    // chip 上的 × 按钮
    const x = e.target.closest('.chip-x');
    if (x) {
      if (x.dataset.chipUser) { $('#auditUser').value = ''; go(); }
      if (x.dataset.chipDate) { $('#auditDateFrom').value = ''; $('#auditDateTo').value = ''; go(); }
      if (x.dataset.chipAction) { $('#auditAction').value = ''; go(); }
    }
  });

  const buildHash = () => {
    const p = new URLSearchParams();
    const qv = $('#auditQ').value.trim();
    if (qv) p.set('q', qv);
    const av = $('#auditAction').value;
    if (av) p.set('action', av);
    const uv = $('#auditUser').value;
    if (uv) p.set('username', uv);
    const dfv = $('#auditDateFrom').value;
    if (dfv) p.set('date_from', dfv);
    const dtv = $('#auditDateTo').value;
    if (dtv) p.set('date_to', dtv);
    const s = p.toString();
    return '#/audit' + (s ? '?' + s : '');
  };
  const go = () => { location.hash = buildHash(); };

  $('#auditSearch').addEventListener('click', go);
  $('#auditQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  $('#auditAction').addEventListener('change', go);
  $('#auditUser').addEventListener('change', go);
  $('#auditDateFrom').addEventListener('change', go);
  $('#auditDateTo').addEventListener('change', go);
  $('#auditReload').addEventListener('click', () => route());
  if ($('#auditClear')) $('#auditClear').addEventListener('click', () => { location.hash = '#/audit'; });

  // 行点击 → 详情
  $('#auditPanel').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-idx]');
    if (!tr) return;
    const idx = parseInt(tr.dataset.idx, 10);
    const row = items[idx];
    if (row) auditShowDetail(row);
  });

  // 局域网内别人刚做的操作，自动同步到当前页面
  stopAuditWatch();
  auditTimer = setInterval(async () => {
    if (!location.hash.startsWith('#/audit')) { stopAuditWatch(); return; }
    try {
      const fresh = await api('GET', url);
      if (auditSigOf(fresh) === auditSig) return;
      auditSig = auditSigOf(fresh);
      const panel = $('#auditPanel');
      if (panel) panel.innerHTML = auditRowsHtml(fresh.items || []);
      const total = $('#auditTotal');
      if (total) total.textContent = totalText(fresh);
    } catch { /* 网络抖动忽略，下一轮再试 */ }
  }, 5000);
}

/* ══════════════════════════════════════════════════════
   聚水潭教程（内容来自 tutorial/index.json，图片放 tutorial/）
   ══════════════════════════════════════════════════════ */
const TUTORIAL_HOT = ['库存调拨', '原订单补发', '采购入库', '驳回'];

let tutorialCache = null;

async function loadTutorial() {
  if (tutorialCache) return tutorialCache;
  try {
    const res = await fetch('tutorial/index.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    tutorialCache = await res.json();
  } catch (err) {
    tutorialCache = { articles: [] };
    toast('教程加载失败：' + err.message, 'err');
  }
  tutorialCache.articles = (tutorialCache.articles || []).map((a) => ({
    ...a,
    tags: a.tags || [],
    steps: a.steps || [],
  }));
  return tutorialCache;
}

function searchTutorial(data, q) {
  const tokens = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return data.articles;
  const scored = [];
  data.articles.forEach((a) => {
    const title = String(a.title || '').toLowerCase();
    const tags = a.tags.join(' ').toLowerCase();
    const steps = a.steps.map((s) => s.text || '').join(' ').toLowerCase();
    const all = `${title} ${tags} ${steps} ${a.id || ''}`;
    if (!tokens.every((t) => all.includes(t))) return;
    let score = 0;
    tokens.forEach((t) => {
      if (title.includes(t)) score += 60;
      if (a.tags.some((x) => String(x).toLowerCase() === t)) score += 50;
      else if (tags.includes(t)) score += 25;
      if (steps.includes(t)) score += 15;
    });
    scored.push({ a, score });
  });
  return scored.sort((x, y) => y.score - x.score).map((x) => x.a);
}

function tutThumb(a, s) {
  // 游客：教程配图整体高斯模糊，点击也不放大
  return `<span class="tut-thumb${isGuestUser() ? ' is-blurred-img' : ''}" data-file="${esc(s.img)}">
      <img src="tutorial/${esc(s.img)}" alt="${esc(s.text || '')}" loading="lazy"
        onerror="this.parentNode.classList.add('missing');this.remove()" />
    </span>`;
}

async function pageTutorial() {
  $('#main').innerHTML = `
    <div class="toolbar tut-bar">
      <input type="search" id="tutSearch" placeholder="输入关键词，例如：驳回 / 补发 / 库存调拨" autocomplete="off" />
      <span class="spacer"></span>
      <span class="muted" id="tutCount"></span>
    </div>
    <div class="tut-hot" id="tutHot"></div>
    <div id="tutResults" class="tut-results"><div class="empty">加载中…</div></div>`;

  $('#tutHot').innerHTML = TUTORIAL_HOT.map((k) =>
    `<button class="chip-btn" type="button" data-kw="${esc(k)}">${esc(k)}</button>`).join('');

  const data = await loadTutorial();

  const render = () => {
    const q = $('#tutSearch').value.trim();
    const list = searchTutorial(data, q);
    $('#tutCount').textContent = q ? `找到 ${list.length} 篇` : `共 ${data.articles.length} 篇`;
    if (!list.length) {
      $('#tutResults').innerHTML = `
        <div class="tut-empty">
          <h3>没有匹配的教程</h3>
          <p class="muted">换个说法试试，比如「驳回」「补发」「库存调拨」</p>
        </div>`;
      return;
    }
    $('#tutResults').innerHTML = list.map((a) => `
      <section class="panel tut-card">
        <div class="tut-head">
          <h3>${esc(a.title)}</h3>
          ${a.summary ? `<p class="muted">${esc(a.summary)}</p>` : ''}
        </div>
        <div class="tut-steps">
          ${a.steps.map((s, i) => `
            <button class="tut-step" type="button" data-id="${esc(a.id)}" data-i="${i}">
              ${tutThumb(a, s)}
              <span class="tut-cap"><b>${i + 1}</b>${esc(s.text || '')}</span>
            </button>`).join('')}
        </div>
      </section>`).join('');

    $$('.tut-step', $('#tutResults')).forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isGuestUser()) {
          toast('游客账号无权查看', 'err');
          return;
        }
        openTutorialViewer(data, btn.dataset.id, Number(btn.dataset.i));
      });
    });
  };
  render();

  let timer = null;
  $('#tutSearch').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(render, 120);
  });
  $('#tutHot').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kw]');
    if (!b) return;
    $('#tutSearch').value = b.dataset.kw;
    render();
  });
}

function openTutorialViewer(data, id, index) {
  // 游客只能看到模糊缩略图，不能打开大图查看
  if (isGuestUser()) {
    toast('游客账号无权查看', 'err');
    return;
  }
  const a = data.articles.find((x) => x.id === id);
  if (!a || !a.steps.length) return;
  let i = Math.max(0, Math.min(index, a.steps.length - 1));
  let zoom = 1;

  const root = openModal(a.title, '<div id="tutView"></div>', { wide: true });
  const modal = $('.modal', root);
  if (modal) modal.classList.add('tut-modal');
  const draw = () => {
    const s = a.steps[i];
    $('#tutView', root).innerHTML = `
      <div class="tut-view">
        <div class="tut-zoom" data-file="${esc(s.img)}">
          <img src="tutorial/${esc(s.img)}" alt="${esc(s.text || '')}"
            draggable="false"
            onerror="this.parentNode.classList.add('missing');this.remove()" />
        </div>
        <div class="tut-view-bar">
          <button class="btn sm" type="button" data-prev ${i === 0 ? 'disabled' : ''}>上一张</button>
          <span class="muted">${i + 1} / ${a.steps.length}</span>
          <button class="btn sm" type="button" data-next ${i === a.steps.length - 1 ? 'disabled' : ''}>下一张</button>
          <span class="muted">← → 翻页</span>
          <span class="spacer"></span>
          <button class="btn sm" type="button" data-zoom>${zoom > 1 ? '适应窗口' : '放大'}</button>
        </div>
        <p class="tut-view-cap">${esc(s.text || '')}</p>
      </div>`;

    // 应用缩放（1× 时按屏幕自适应，>1 时按百分比放大，始终等比例）
    const applyZoom = () => {
      const box = $('.tut-zoom', root);
      const img = $('.tut-zoom img', root);
      if (!box || !img) return;
      const cx = box.scrollWidth ? (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth : 0.5;
      const cy = box.scrollHeight ? (box.scrollTop + box.clientHeight / 2) / box.scrollHeight : 0.5;
      const big = zoom > 1;
      if (big) {
        img.classList.add('zoomed');
        img.style.width = Math.round(zoom * 100) + '%';
      } else {
        zoom = 1;
        img.classList.remove('zoomed');
        img.style.width = '';
      }
      const btn = $('[data-zoom]', root);
      if (btn) btn.textContent = big ? '适应窗口' : '放大';
      if (big) {
        box.scrollLeft = cx * box.scrollWidth - box.clientWidth / 2;
        box.scrollTop = cy * box.scrollHeight - box.clientHeight / 2;
      }
    };

    const toggle = () => {
      zoom = zoom > 1 ? 1 : 2;
      applyZoom();
    };
    const prev = $('[data-prev]', root);
    const next = $('[data-next]', root);
    if (prev) prev.addEventListener('click', () => { i = Math.max(0, i - 1); draw(); });
    if (next) next.addEventListener('click', () => { i = Math.min(a.steps.length - 1, i + 1); draw(); });
    $('[data-zoom]', root).addEventListener('click', toggle);

    const box = $('.tut-zoom', root);
    const img = $('.tut-zoom img', root);
    if (box && img) {
      // Ctrl + 滚轮缩放图片（阻止浏览器整体缩放）
      box.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const nextZoom = Math.min(4, Math.max(1, zoom + (e.deltaY < 0 ? 0.25 : -0.25)));
        zoom = Math.round(nextZoom * 100) / 100;
        applyZoom();
      }, { passive: false });

      // 按住图片拖动查看（放大后左右上下平移）；没拖动则视为点击，切换缩放
      let dragging = false;
      let moved = false;
      let sx = 0;
      let sy = 0;
      let sl = 0;
      let st = 0;
      img.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        dragging = true;
        moved = false;
        sx = e.clientX;
        sy = e.clientY;
        sl = box.scrollLeft;
        st = box.scrollTop;
        img.classList.add('dragging');
        try { img.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
      });
      img.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - sx;
        const dy = e.clientY - sy;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        box.scrollLeft = sl - dx;
        box.scrollTop = st - dy;
      });
      const end = (e) => {
        if (!dragging) return;
        dragging = false;
        img.classList.remove('dragging');
        try { img.releasePointerCapture(e.pointerId); } catch { /* 忽略 */ }
        if (!moved) toggle();
      };
      img.addEventListener('pointerup', end);
      img.addEventListener('pointercancel', () => {
        dragging = false;
        img.classList.remove('dragging');
      });
    }

    applyZoom();
  };

  // 键盘左右方向键翻页（弹窗关闭后自动失效）
  const onKey = (e) => {
    if (!modal || !modal.isConnected) {
      document.removeEventListener('keydown', onKey);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      i = Math.max(0, i - 1);
      draw();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      i = Math.min(a.steps.length - 1, i + 1);
      draw();
    }
  };
  document.addEventListener('keydown', onKey);

  draw();
}

/* ══════════════════════════════════════════════════════
   库存变动曲线
   ══════════════════════════════════════════════════════ */
/* 学术图版式：细线、L 形轴线、末端直标 + Okabe-Ito 系列配色 */
const TREND_COLORS = ['#0072B2', '#D55E00', '#009E73', '#E69F00', '#CC79A7', '#56B4E9', '#8C564B', '#666666', '#B2182B', '#4D4D4D'];
const TREND_MAX = 8;

function trendLoadNorm() {
  try { const v = localStorage.getItem('qs_trend_norm'); return v == null ? true : v === '1'; } catch { return true; }
}
function trendSaveNorm(v) {
  try { localStorage.setItem('qs_trend_norm', v ? '1' : '0'); } catch { /* 隐私模式忽略 */ }
}
function trendLoadDays() {
  try { const v = Number(localStorage.getItem('qs_trend_days')); return [7, 15, 30, 90, 180].includes(v) ? v : 30; } catch { return 30; }
}
function trendSaveDays(v) {
  try { localStorage.setItem('qs_trend_days', String(v)); } catch { /* 隐私模式忽略 */ }
}
function trendLoadMode() {
  try { const v = localStorage.getItem('qs_trend_mode'); return v === 'part' ? 'part' : 'cat'; } catch { return 'cat'; }
}
function trendSaveMode(v) {
  try { localStorage.setItem('qs_trend_mode', v); } catch { /* 隐私模式忽略 */ }
}

const trendState = {
  days: trendLoadDays(),
  mode: trendLoadMode(),
  catSel: [],         // 空 = 全部分类
  partSel: [],
  norm: trendLoadNorm(), // 归一化默认开：分类之间量级差几十倍时，绝对坐标会把小曲线压成一条线
  hidden: new Set(),
  q: '',
  pickerOpen: false,
  scopeOpen: false,
  excluded: [],
  data: null,
};

// 按最新值降序排列后依次取色：库存最大的曲线用最前面的颜色
function trendColorMap(list) {
  const val = (s) => { const v = trendLastVal(s); return v == null ? -Infinity : v; };
  const map = new Map();
  list.slice().sort((a, b) => val(b) - val(a))
    .forEach((s, i) => map.set(s.key, TREND_COLORS[i % TREND_COLORS.length]));
  return map;
}

function trendFirstVal(s) {
  const arr = s.points || [];
  for (let i = 0; i < arr.length; i++) if (arr[i] != null) return arr[i];
  return null;
}
function trendLastVal(s) {
  const arr = s.points || [];
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i];
  return null;
}
function trendHasData(s) { return (s.points || []).some((v) => v != null); }

async function pageStockTrend() {
  await trendLoad();
  $('#main').innerHTML = trendShell();
  trendBindStatic();
  trendSyncSeg(true);
  trendApply(true);
}

async function trendLoad() {
  const t = trendState;
  const qs = new URLSearchParams({ days: String(t.days) });
  if (t.mode === 'cat' && t.catSel.length) qs.set('cats', t.catSel.join(','));
  if (t.mode === 'part' && t.partSel.length) qs.set('parts', t.partSel.join(','));
  try {
    t.data = await api('GET', '/api/stock/trend?' + qs.toString());
  } catch (err) {
    t.data = { dates: [], series: [], parts: [], categories: [] };
    toast(err.message, 'err');
  }
  const keys = new Set((t.data.series || []).map((s) => s.key));
  t.hidden = new Set([...t.hidden].filter((k) => keys.has(k)));
  t.excluded = (t.data.excludedCats || []).map(Number);
  t.colorMap = null;
}

function trendPickerList() {
  const t = trendState;
  const d = t.data || {};
  const cats = d.categories || [];
  if (t.mode === 'cat') {
    const items = cats.map((c) => `<label class="trend-item">
        <input type="checkbox" data-cat="${c.id}" ${t.catSel.includes(c.id) ? 'checked' : ''} />
        <span>${esc(c.name)}</span>
        ${t.excluded.includes(c.id) ? '<i class="trend-off">不参与统计</i>' : ''}
      </label>`).join('');
    return items || '<div class="trend-empty">还没有分类</div>';
  }
  const q = (t.q || '').trim().toLowerCase();
  const parts = (d.parts || []).filter((p) => !q || String(p.name || '').toLowerCase().includes(q));
  const groups = new Map();
  cats.forEach((c) => groups.set(c.id, []));
  parts.forEach((p) => {
    if (!groups.has(p.categoryId)) groups.set(p.categoryId, []);
    groups.get(p.categoryId).push(p);
  });
  let html = '';
  groups.forEach((arr, cid) => {
    if (!arr.length) return;
    const cname = (cats.find((c) => c.id === cid) || {}).name || '未分类';
    html += `<div class="trend-group"><div class="trend-group-t">${esc(cname)}</div>`
      + arr.map((p) => `<label class="trend-item">
          <input type="checkbox" data-part="${p.id}" ${t.partSel.includes(p.id) ? 'checked' : ''} />
          <span>${esc(p.name)}</span>
          <em>${p.unmanaged ? '不管理库存' : '库存 ' + int(p.stock)}</em>
          ${p.active ? '' : '<i class="trend-off">已停用</i>'}
        </label>`).join('')
      + '</div>';
  });
  return html || '<div class="trend-empty">没有匹配的物料</div>';
}

function trendScopeHtml() {
  const t = trendState;
  const cats = (t.data && t.data.categories) || [];
  const items = cats.map((c) => {
    const isEx = t.excluded.includes(c.id);
    return `<label class="trend-item">
      <input type="checkbox" data-exclude="${c.id}" ${isEx ? 'checked' : ''} />
      <span>${esc(c.name)}</span>
      <em>${isEx ? '不参与统计' : '参与统计'}</em>
    </label>`;
  }).join('');
  return `<div class="trend-picker">
    <div class="trend-picker-head">
      <span class="muted">勾选的分类不计入「按分类」曲线与汇总卡片，勾选即自动保存；按物料手动选择时仍可查看</span>
    </div>
    <div class="trend-picker-list">${items || '<div class="trend-empty">还没有分类</div>'}</div>
  </div>`;
}

function trendPickerHtml() {
  const t = trendState;
  if (t.scopeOpen) return trendScopeHtml();
  if (!t.pickerOpen) return '';
  const clear = '<button class="btn small" data-trend-clear="1">清空</button>';
  if (t.mode === 'cat') {
    return `<div class="trend-picker">
      <div class="trend-picker-head"><span class="muted">不勾选 = 显示全部分类（每个分类一条合计曲线）</span>${clear}</div>
      <div class="trend-picker-list">${trendPickerList()}</div>
    </div>`;
  }
  return `<div class="trend-picker">
    <div class="trend-picker-head">
      <input type="search" id="trendQ" placeholder="搜索物料名称" value="${esc(t.q)}" />
      <span class="muted">最多同时对比 ${TREND_MAX} 条</span>${clear}
    </div>
    <div class="trend-picker-list">${trendPickerList()}</div>
  </div>`;
}

function trendCards(series) {
  const rows = series.filter(trendHasData);
  if (!rows.length) return '';
  const lastSum = rows.reduce((a, s) => a + (trendLastVal(s) || 0), 0);
  const deltas = rows.map((s) => ({ name: s.name, d: (trendLastVal(s) || 0) - (trendFirstVal(s) || 0) }));
  const netSum = deltas.reduce((a, x) => a + x.d, 0);
  const up = deltas.slice().sort((a, b) => b.d - a.d)[0];
  const down = deltas.slice().sort((a, b) => a.d - b.d)[0];
  const cls = (v) => (v > 0 ? 'up' : (v < 0 ? 'down' : ''));
  const num = (v, klass) => `<b class="${klass || ''}" data-count="${v}" data-sign="${v > 0 ? '+' : ''}">${int(v)}</b>`;
  const extra = rows.length === 1
    ? `<div class="trend-card"><label>区间最高</label>${num(Math.max(...(rows[0].points || []).filter((v) => v != null)))}</div>`
    : `<div class="trend-card"><label>上升最多</label><b class="up">${esc(up.name)} <span data-count="${up.d}" data-sign="${up.d > 0 ? '+' : ''}">${(up.d > 0 ? '+' : '') + int(up.d)}</span></b></div>
       <div class="trend-card"><label>下降最多</label><b class="down">${esc(down.name)} <span data-count="${down.d}" data-sign="">${int(down.d)}</span></b></div>`;
  return `<div class="trend-card"><label>最新合计库存</label>${num(lastSum)}</div>
    <div class="trend-card"><label>区间净变动</label>${num(netSum, cls(netSum))}</div>
    ${extra}`;
}

// 数字滚动：从 0 缓动到目标值（Apple 式减速曲线）
function trendCountUp(duration) {
  $$('[data-count]').forEach((el) => {
    const target = Number(el.dataset.count);
    if (!isFinite(target)) return;
    const sign = el.dataset.sign || '';
    const dur = duration == null ? 700 : duration;
    if (!dur) { el.textContent = sign + int(target); return; }
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = sign + int(Math.round(target * e));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function trendDrawChart(series, dates, animate) {
  const box = $('#trendChart');
  if (!box) return;
  const t = trendState;
  const rows = series.filter(trendHasData);
  if (!rows.length) {
    const msg = (t.mode === 'part' && !t.partSel.length)
      ? '请先点「选择物料」，最多同时对比 8 条曲线'
      : '所选范围内没有库存变动记录';
    box.innerHTML = `<div class="trend-empty">${msg}</div>`;
    return;
  }

  const W = Math.max(box.clientWidth || 960, 320);
  const H = Math.round(Math.max(340, Math.min(440, W * 0.34)));
  // 学术图风格：曲线 ≤5 条时在右端直接标注系列名，不用来回对图例
  const labelMode = rows.length <= 5;
  const M = { l: 56, r: labelMode ? 148 : 28, t: 26, b: 34 };
  const iw = Math.max(W - M.l - M.r, 60);
  const ih = H - M.t - M.b;
  const n = dates.length;

  // 归一化：起点=100%，解决不同量级曲线挤在一起的问题
  const prepared = rows.map((s) => {
    const pts = s.points || [];
    let base = null;
    if (t.norm) base = trendFirstVal(s);
    const vals = pts.map((v) => {
      if (v == null) return null;
      if (t.norm && base) return Math.round((v / base) * 1000) / 10;
      return v;
    });
    return { s, vals, base };
  });
  // 灰阶按「全部曲线」分配后缓存：隐藏部分曲线时颜色不会跟着变
  const colorOf = (t.colorMap && t.colorMap.size) ? t.colorMap : trendColorMap(prepared.map((p) => p.s));
  // 描边打底色跟随界面主题：浅色用白，深色用面板黑
  const baseStroke = document.documentElement.getAttribute('data-theme') === 'rog' ? '#0b0b0c' : '#fff';

  let min = Infinity;
  let max = -Infinity;
  prepared.forEach((p) => p.vals.forEach((v) => {
    if (v == null) return;
    if (v < min) min = v;
    if (v > max) max = v;
  }));
  if (!isFinite(min)) { min = 0; max = 1; }
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * 0.12;
  min = min - pad;
  max = max + pad;
  // 聚水潭允许负库存（订单占有超出现货），有负数时保留负轴；全为正时从 0 起更直观
  if (!t.norm && min > 0) min = 0;

  const xOf = (i) => (n === 1 ? M.l + iw / 2 : M.l + (i / (n - 1)) * iw);
  const yOf = (v) => M.t + ih - ((v - min) / (max - min)) * ih;

  // 学术图版式：只保留水平网格线，纵向不画网格
  let grid = '';
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const v = min + ((max - min) * i) / ticks;
    const y = yOf(v);
    if (i > 0) grid += `<line class="trend-grid" x1="${M.l}" y1="${y.toFixed(1)}" x2="${(M.l + iw).toFixed(1)}" y2="${y.toFixed(1)}"/>`;
    grid += `<text class="trend-ytick" x="${M.l - 10}" y="${(y + 4).toFixed(1)}">${t.norm ? v.toFixed(0) : int(v)}</text>`;
  }
  // L 形轴线：只画左轴与底轴，刻度朝外
  const axisBase = M.t + ih;
  const axis = `<line class="trend-axis" x1="${M.l}" y1="${M.t}" x2="${M.l}" y2="${axisBase.toFixed(1)}"`
    + `<line class="trend-axis" x1="${M.l}" y1="${axisBase.toFixed(1)}" x2="${(M.l + iw).toFixed(1)}" y2="${axisBase.toFixed(1)}"/>`;
  const axisTitle = `<text class="trend-axis-title" x="${M.l - 10}" y="${M.t - 10}">${t.norm ? '指数（起点=100）' : '库存（件）'}</text>`;
  // x 轴日期 + 底部短刻度
  const step = Math.max(1, Math.ceil(n / 6));
  const xIndexes = [];
  for (let i = 0; i < n; i += step) xIndexes.push(i);
  if ((n - 1) % step !== 0) xIndexes.push(n - 1);
  let xticks = '';
  xIndexes.forEach((i) => {
    const x = xOf(i).toFixed(1);
    xticks += `<line class="trend-axis" x1="${x}" y1="${axisBase.toFixed(1)}" x2="${x}" y2="${(axisBase + 4).toFixed(1)}"/>`;
    xticks += `<text class="trend-xtick" x="${x}" y="${H - 12}">${esc((dates[i] || '').slice(5))}</text>`;
  });

  // 发丝线 + 每日圆点：线条克制，数据点用于看清逐日波动
  const strokeW = 1.8;
  // 圆点密度按可见曲线数自适应：线少时点大且密，线多时只留末端点，避免糊成一片
  const showDayDots = prepared.length <= 3;
  const dotR = prepared.length === 1 ? 5.2 : 4.5;
  const dotStep = prepared.length === 1
    ? Math.max(1, Math.ceil(n / 31))   // 单条线：一个月内每天一个
    : Math.max(1, Math.ceil(n / 12));  // 2～3 条线：每 2～3 天一个

  // 每条曲线（线 + 描边 + 圆点）包成一组，整体从下往上浮起
  let seriesSvg = '';
  const endPoints = [];
  prepared.forEach((p, idx) => {
    const color = colorOf.get(p.s.key) || TREND_COLORS[0];
    let d = '';
    let run = false;
    p.vals.forEach((v, i) => {
      if (v == null) { run = false; return; }
      d += (run ? 'L' : 'M') + xOf(i).toFixed(1) + ' ' + yOf(v).toFixed(1) + ' ';
      run = true;
    });
    if (!d) return;
    let inner = '';
    // 白色描边打底：多条曲线交叉时能看清谁在上面，不会糊成一团
    inner += `<path class="trend-halo" data-key="${esc(p.s.key)}" d="${d.trim()}" fill="none" stroke="${baseStroke}"
      stroke-width="${(strokeW + 2.2).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round" stroke-opacity="0.75"/>`;
    inner += `<path class="trend-line" data-key="${esc(p.s.key)}" d="${d.trim()}" fill="none" stroke="${color}"
      stroke-width="${strokeW}" stroke-linejoin="round" stroke-linecap="round"/>`;

    let lastIdx = -1;
    for (let i = n - 1; i >= 0; i--) if (p.vals[i] != null) { lastIdx = i; break; }
    if (lastIdx < 0) return;
    // 每日圆点：只在曲线较少时画，且按步长抽稀
    if (showDayDots) {
      p.vals.forEach((v, i) => {
        if (v == null) return;
        if (i % dotStep !== 0 && i !== lastIdx) return;
        inner += `<circle class="trend-dot" data-key="${esc(p.s.key)}" cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="${dotR}" fill="${color}" stroke="${baseStroke}" stroke-width="1.4" style="animation-delay:${Math.min(i, 30) * 12}ms"/>`;
      });
    }
    // 末端点：始终保留，标出最新位置
    inner += `<circle class="trend-enddot${animate ? ' in' : ''}" data-key="${esc(p.s.key)}" cx="${xOf(lastIdx).toFixed(1)}" cy="${yOf(p.vals[lastIdx]).toFixed(1)}"
      r="${dotR + 0.4}" fill="${color}" stroke="${baseStroke}" stroke-width="1.6" style="animation-delay:${600 + idx * 90}ms"/>`;
    seriesSvg += `<g class="trend-series${animate ? ' rise' : ''}" style="animation-delay:${idx * 90}ms">${inner}</g>`;
    if (labelMode) {
      const nm = String(p.s.name || '');
      endPoints.push({ key: p.s.key, name: nm.length > 8 ? nm.slice(0, 7) + '…' : nm, color, y: yOf(p.vals[lastIdx]), val: (p.s.points || [])[lastIdx] });
    }
  });

  // 末端直接标注系列名：曲线少时不必在图例和曲线间来回对号
  let labels = '';
  if (labelMode && endPoints.length) {
    endPoints.sort((a, b) => a.y - b.y);
    const GAP = 15;
    for (let i = 1; i < endPoints.length; i++) {
      if (endPoints[i].y - endPoints[i - 1].y < GAP) endPoints[i].y = endPoints[i - 1].y + GAP;
    }
    const overflow = endPoints[endPoints.length - 1].y - (M.t + ih);
    if (overflow > 0) endPoints.forEach((l) => { l.y -= overflow; });
    labels = '<g class="trend-labels">' + endPoints.map((l, i) => `<text class="trend-label${animate ? ' in' : ''}" data-key="${esc(l.key)}"
      x="${(M.l + iw + 12).toFixed(1)}" y="${(l.y + 4).toFixed(1)}" style="animation-delay:${(700 + i * 60)}ms"><tspan fill="${l.color}">${esc(l.name)}</tspan><tspan dx="6" fill="#8e8e93">${int(l.val)}</tspan></text>`).join('') + '</g>';
  }

  box.innerHTML = `<svg id="trendSvg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      ${grid}${axis}${axisTitle}${xticks}
      <line id="trendCross" x1="0" y1="${M.t}" x2="0" y2="${M.t + ih}" stroke="#8e8e93" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>
      ${seriesSvg}
      ${labels}
      <g id="trendHover"></g>
    </svg><div class="trend-tip" id="trendTip"></div>`;

  // 悬浮十字线 + 数值气泡
  const svg = $('#trendSvg');
  const tip = $('#trendTip');
  const cross = $('#trendCross');
  const hoverG = $('#trendHover');
  svg.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let idx = Math.round(((px - M.l) / iw) * (n - 1));
    idx = Math.max(0, Math.min(n - 1, idx));
    cross.setAttribute('x1', xOf(idx).toFixed(1));
    cross.setAttribute('x2', xOf(idx).toFixed(1));
    cross.setAttribute('opacity', '1');
    if (hoverG) {
      hoverG.innerHTML = prepared.map((p) => {
        const v = p.vals[idx];
        if (v == null) return '';
        return `<circle cx="${xOf(idx).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="5.4"
          fill="${colorOf.get(p.s.key) || TREND_COLORS[0]}" stroke="${baseStroke}" stroke-width="2"/>`;
      }).join('');
    }
    const lines = prepared.map((p, i) => {
      const v = p.vals[idx];
      const raw = (p.s.points || [])[idx];
      const shown = v == null ? '—' : (t.norm ? `${v.toFixed(1)}%` : int(v));
      const title = t.norm && raw != null ? `（实际 ${int(raw)}）` : '';
      return `<div class="trend-tip-row"><i style="background:${colorOf.get(p.s.key) || TREND_COLORS[0]}"></i>
        <span>${esc(p.s.name)}</span><b>${shown}</b><em>${title}</em></div>`;
    }).join('');
    tip.innerHTML = `<div class="trend-tip-date">${esc(dates[idx] || '')}</div>${lines}`;
    const left = Math.min(Math.max(xOf(idx) + 12, 8), W - 200);
    tip.style.left = left + 'px';
    tip.style.top = M.t + 'px';
    tip.style.opacity = '1';
  });
  svg.addEventListener('mouseleave', () => {
    cross.setAttribute('opacity', '0');
    if (hoverG) hoverG.innerHTML = '';
    tip.style.opacity = '0';
  });
}

function trendShell() {
  const t = trendState;
  const days = [[7, '7天'], [30, '30天'], [90, '90天'], [180, '半年']]
    .map(([n, label]) => `<button data-trend-days="${n}" class="${t.days === n ? 'on' : ''}">${label}</button>`).join('');
  const modes = [['cat', '按分类'], ['part', '按物料']]
    .map(([m, label]) => `<button data-trend-mode="${m}" class="${t.mode === m ? 'on' : ''}">${label}</button>`).join('');
  return `<div class="trend-anim">
    <div class="toolbar trend-toolbar">
      <div class="trend-seg" id="trendDays"><span class="trend-seg-thumb"></span>${days}</div>
      <div class="trend-seg" id="trendMode"><span class="trend-seg-thumb"></span>${modes}</div>
      <button class="btn" id="trendPick"></button>
      ${can('settings.write') ? '<button class="btn" id="trendScope"></button>' : ''}
      <label class="trend-check"><input type="checkbox" id="trendNorm" ${t.norm ? 'checked' : ''}/> 归一化（起点=100%）</label>
    </div>
    <div id="trendPickerSlot"></div>
    <div id="trendNoteSlot"></div>
    <div class="trend-mask-wrap${stockVisible() ? '' : ' is-blurred'}">${maskTrend()}
      <div class="trend-cards" id="trendCards"></div>
      <div class="trend-chart" id="trendChart"></div>
      <div class="trend-legend" id="trendLegend"></div>
    </div>
  </div>`;
}

/** 库存数值是否可见：与后端 Perm.CanStock 保持一致（销售还要看「销售可见库存」开关） */
function stockVisible() {
  if (!can('stock.read')) return false;
  if (state.me && state.me.role === 'sales') return !!state.settings.salesViewStock;
  return true;
}

/** 无库存权限的账号（游客）：图表照常渲染真实画面，整块高斯模糊，数值不可读 */
function maskTrend() {
  if (stockVisible()) return '';
  return `<div class="trend-mask" id="trendMask"><span>****</span><em>库存数据已打码</em></div>`;
}

// 分段控件的滑块：按当前选中按钮的位置/宽度移动
function trendSyncSeg(instant) {
  ['#trendDays', '#trendMode'].forEach((sel) => {
    const seg = $(sel);
    if (!seg) return;
    const thumb = seg.querySelector('.trend-seg-thumb');
    const btn = seg.querySelector('button.on');
    if (!thumb || !btn) return;
    if (instant) thumb.classList.add('no-anim');
    thumb.style.width = btn.offsetWidth + 'px';
    thumb.style.transform = 'translateX(' + (btn.offsetLeft - 2) + 'px)';
    if (instant) requestAnimationFrame(() => thumb.classList.remove('no-anim'));
  });
}

function trendSegOn() {
  const t = trendState;
  $$('#trendDays button').forEach((b) => b.classList.toggle('on', Number(b.dataset.trendDays) === t.days));
  $$('#trendMode button').forEach((b) => b.classList.toggle('on', b.dataset.trendMode === t.mode));
  trendSyncSeg(false);
}

// 只刷新数据相关区域，不重建整页 → 切换天数不再闪屏
function trendApply(animate) {
  const t = trendState;
  const d = t.data || { dates: [], series: [], parts: [], categories: [] };
  const dates = d.dates || [];
  const all = d.series || [];
  const visible = all.filter((s) => !t.hidden.has(s.key));

  // 记住面板滚动位置，重建后还原
  const oldList = document.querySelector('.trend-picker-list');
  t._pickScroll = oldList ? oldList.scrollTop : 0;

  trendSegOn();

  $('#trendPick').textContent = t.mode === 'cat'
    ? `选择分类${t.catSel.length ? ` (${t.catSel.length})` : '（全部）'}`
    : `选择物料${t.partSel.length ? ` (${t.partSel.length})` : ''}`;
  $('#trendNorm').checked = t.norm;
  const scopeBtn = $('#trendScope');
  if (scopeBtn) scopeBtn.textContent = `统计口径${t.excluded.length ? ` (${t.excluded.length})` : ''}`;

  $('#trendPickerSlot').innerHTML = trendPickerHtml();
  trendBindPicker();
  // 勾选物料后重建面板，保留原来的滚动位置
  const newList = document.querySelector('.trend-picker-list');
  if (newList && trendState._pickScroll) newList.scrollTop = trendState._pickScroll;

  // 量级差异提示：同一张图里既有几百也有几万的曲线时，小的会被压平
  const nums = visible.flatMap((s) => (s.points || []).filter((v) => v != null && v > 0));
  const mx = nums.length ? Math.max(...nums) : 0;
  const mn = nums.length ? Math.min(...nums) : 0;
  const scaleHint = (mx > 0 && mn > 0 && mx / mn >= 40 && !t.norm)
    ? `<div class="trend-hint">曲线量级差异较大（最大 ${int(mx)} / 最小 ${int(mn)}），小的会被压平——可勾选「归一化」对比走势。</div>`
    : '';
  const unmanagedNote = (t.mode === 'cat' && (t.data.unmanagedCount || 0) > 0)
    ? `<div class="trend-note">已排除 ${t.data.unmanagedCount} 个聚水潭标记为「不管理库存」的配件（库存是 999999xx 哨兵值，不代表真实数量）。</div>`
    : '';
  $('#trendNoteSlot').innerHTML = scaleHint + unmanagedNote;

  const cards = $('#trendCards');
  cards.innerHTML = trendCards(visible);

  const chart = $('#trendChart');
  const legendColor = trendColorMap(all);
  t.colorMap = legendColor;
  $('#trendLegend').innerHTML = all.map((s) => {
    const on = !t.hidden.has(s.key);
    const last = trendLastVal(s);
    return `<button class="trend-chip ${on ? '' : 'off'}" data-trend-key="${esc(s.key)}">
      <i style="background:${legendColor.get(s.key) || TREND_COLORS[0]}"></i><span>${esc(s.name)}</span>
      <b>${last == null ? '—' : int(last)}</b></button>`;
  }).join('');

  chart.classList.remove('trend-loading');
  trendDrawChart(visible, dates, animate);
  if (animate) {
    // 只让新内容淡入，不重建外壳
    [cards, chart, $('#trendLegend')].forEach((el) => {
      el.classList.remove('trend-swap');
      void el.offsetWidth;
      el.classList.add('trend-swap');
    });
  }
  trendCountUp(animate ? 700 : 0);
}

function trendDimChart() {
  const c = $('#trendChart');
  if (c) c.classList.add('trend-loading');
}

async function trendReloadThenApply() {
  trendDimChart();
  await trendLoad();
  trendApply(true);
}

// 图例悬停聚焦：其他曲线淡出，只看这一条（Apple 式渐进披露）
function trendFocus(key) {
  const svg = $('#trendSvg');
  if (!svg) return;
  svg.querySelectorAll('[data-key]').forEach((el) => {
    const on = key == null || el.dataset.key === key;
    el.style.opacity = on ? '' : '0.12';
    if (el.classList.contains('trend-line')) el.style.strokeWidth = (key != null && on) ? '2.6px' : '';
  });
}

function trendBindStatic() {
  const t = trendState;

  // 时间范围：先动滑块，再异步换数据（滑块不会被请求卡住）
  $$('#trendDays button').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.trendDays);
    if (t.days === n) return;
    t.days = n;
    trendSaveDays(n);
    trendSegOn();
    trendDimChart();
    trendLoad().then(() => trendApply(true));
  }));
  // 口径切换
  $$('#trendMode button').forEach((b) => b.addEventListener('click', () => {
    if (t.mode === b.dataset.trendMode) return;
    t.mode = b.dataset.trendMode;
    trendSaveMode(t.mode);
    t.hidden = new Set();
    trendSegOn();
    $('#trendPick').textContent = t.mode === 'cat' ? '选择分类（全部）' : '选择物料';
    trendDimChart();
    trendLoad().then(() => trendApply(true));
  }));
  // 归一化
  $('#trendNorm').addEventListener('change', (e) => {
    t.norm = e.target.checked;
    trendSaveNorm(t.norm);
    trendApply(true);
  });
  // 选择面板开关
  $('#trendPick').addEventListener('click', () => {
    t.pickerOpen = !t.pickerOpen;
    if (t.pickerOpen) t.scopeOpen = false;
    $('#trendPickerSlot').innerHTML = trendPickerHtml();
    trendBindPicker();
  });
  // 统计口径（不参与统计的分类）
  const scopeBtn = $('#trendScope');
  if (scopeBtn) scopeBtn.addEventListener('click', () => {
    t.scopeOpen = !t.scopeOpen;
    if (t.scopeOpen) t.pickerOpen = false;
    $('#trendPickerSlot').innerHTML = trendPickerHtml();
    trendBindPicker();
  });
  // 面板内：清空（事件委托，列表重建后依然有效）
  $('#trendPickerSlot').addEventListener('click', (e) => {
    if (!e.target.closest('[data-trend-clear]')) return;
    if (t.mode === 'cat') t.catSel = []; else t.partSel = [];
    trendReloadThenApply();
  });
  // 面板内：搜索只刷新列表，保住输入焦点
  $('#trendPickerSlot').addEventListener('input', (e) => {
    if (e.target.id !== 'trendQ') return;
    t.q = e.target.value;
    const list = document.querySelector('.trend-picker-list');
    if (list) list.innerHTML = trendPickerList();
    trendBindPicker();
  });
  // 图例：显示/隐藏曲线
  $('#trendLegend').addEventListener('click', (e) => {
    const b = e.target.closest('[data-trend-key]');
    if (!b) return;
    const key = b.dataset.trendKey;
    if (t.hidden.has(key)) t.hidden.delete(key); else t.hidden.add(key);
    trendApply(false);
  });
  // 图例悬停：只看这条曲线
  $('#trendLegend').addEventListener('mouseover', (e) => {
    const b = e.target.closest('[data-trend-key]');
    if (!b || b.classList.contains('off')) return;
    trendFocus(b.dataset.trendKey);
  });
  $('#trendLegend').addEventListener('mouseout', (e) => {
    if (!e.target.closest('[data-trend-key]')) return;
    trendFocus(null);
  });

  if (!t.resizeBound) {
    t.resizeBound = true;
    window.addEventListener('resize', () => {
      if (!$('#trendChart')) return;
      clearTimeout(t.resizeTimer);
      t.resizeTimer = setTimeout(() => {
        if (!$('#trendChart')) return;
        trendSyncSeg(true);
        trendApply(false);
      }, 160);
    });
  }
}

function trendBindPicker() {
  const t = trendState;
  $$('.trend-picker-list input[data-part]').forEach((el) => el.addEventListener('change', async () => {
    const id = Number(el.dataset.part);
    if (el.checked) {
      if (t.partSel.length >= TREND_MAX) {
        el.checked = false;
        toast(`最多同时对比 ${TREND_MAX} 条曲线`, 'err');
        return;
      }
      if (!t.partSel.includes(id)) t.partSel.push(id);
    } else {
      t.partSel = t.partSel.filter((x) => x !== id);
    }
    await trendLoad();
    trendApply(true);
  }));
  $$('.trend-picker-list input[data-cat]').forEach((el) => el.addEventListener('change', async () => {
    const id = Number(el.dataset.cat);
    if (el.checked) {
      if (!t.catSel.includes(id)) t.catSel.push(id);
    } else {
      t.catSel = t.catSel.filter((x) => x !== id);
    }
    await trendLoad();
    trendApply(true);
  }));
  // 不参与统计的分类：勾选即保存
  $$('.trend-picker-list input[data-exclude]').forEach((el) => el.addEventListener('change', async () => {
    const ids = $$('.trend-picker-list input[data-exclude]')
      .filter((x) => x.checked)
      .map((x) => Number(x.dataset.exclude));
    el.disabled = true;
    try {
      const res = await api('POST', '/api/stock/trend/excluded', { cats: ids.join(',') });
      t.excluded = (res.excludedCats || []).map(Number);
      await trendLoad();
      trendApply(true);
      toast('统计口径已保存');
    } catch (err) {
      el.checked = !el.checked;
      el.disabled = false;
      toast(err.message, 'err');
    }
  }));
}

/* ══════════════════════════════════════════════════════
   启动
   ══════════════════════════════════════════════════════ */

const PAGES = {
  sheet: pageSheet,
  custom: pageCustom,
  goofish: pageGoofish,
  invoice: pageInvoice,
  aibot: pageAibot,
  parts: pageParts,
  stocktrend: pageStockTrend,
  settings: pageSettings,
  users: pageUsers,
  audit: pageAudit,
  tutorial: pageTutorial,
};

async function boot(isLogin = false) {
  try {
    const me = await api('GET', '/api/me');
    state.me = me.user;
    state.perms = me.permissions;
    state.settings = me.settings;
    showApp();
    buildNav();
    if (!location.hash || isLogin) location.hash = can('configs.write') ? '#/sheet' : (can('parts.read') ? '#/parts' : '#/sheet');
    await route();
  } catch (err) {
    if (err && err.message && err.message.includes('登录已过期')) return;
    showLogin();
  }
}

/* ── 界面风格：经典（浅色）/ ROG（深色电竞） ── */
const THEME_KEY = 'qs_theme';
const THEMES = ['classic', 'rog'];
const THEME_LABELS = {
  classic: '经典风格',
  rog: 'ROG 风格',
};

function currentTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (THEMES.includes(t)) return t;
    if (t) localStorage.removeItem(THEME_KEY); // 清掉已下线的风格残留
    return 'classic';
  } catch { return 'classic'; }
}

function applyTheme(name, redraw = true) {
  const root = document.documentElement;
  if (name === 'classic') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', name);
  const cs = document.querySelector('meta[name="color-scheme"]');
  if (cs) cs.setAttribute('content', name === 'rog' ? 'dark' : 'light');
  const tc = document.querySelector('meta[name="theme-color"]');
  const THEME_BARS = { rog: '#000000' };
  if (tc) tc.setAttribute('content', THEME_BARS[name] || '#f5f5f7');
  // 按钮文案固定「风格切换」，单击直接在两个风格间切换
  const other = name === 'rog' ? 'classic' : 'rog';
  $$('[data-theme-toggle]').forEach((el) => {
    const inner = $('.theme-toggle__inner', el);
    if (inner) inner.textContent = '风格切换';
    el.title = '点击切换到' + THEME_LABELS[other] + '（当前：' + THEME_LABELS[name] + '）';
  });
  // 切换后重绘曲线：描边打底色要跟着换，否则深色底上会留白边
  if (redraw && trendState.data && $('#trendChart')) trendApply(false);
  // 内嵌页（闲鱼监控 / 发票管理 / AI助手）同步深色或恢复原样式
  syncAllFrameThemes();
}

/* ── 风格切换：只有两套风格，单击即换 ───────────────── */
function toggleTheme(origin) {
  switchTheme(currentTheme() === 'rog' ? 'classic' : 'rog', origin);
}

let themeBusy = false;

function switchTheme(name, origin) {
  if (themeBusy) return; // 过渡中不叠加
  if (name === currentTheme()) return; // 选的就是当前风格
  themeBusy = true;
  // 注意：先把"当前主题"读出来，再写 localStorage——否则 currentTheme() 会读到刚写入的新值
  const fromTheme = currentTheme();
  try { localStorage.setItem(THEME_KEY, name); } catch { /* 隐私模式忽略 */ }
  const root = document.documentElement;
  // 过渡期间关掉全站 transition，避免几百个元素同时跑颜色过渡造成掉帧
  root.classList.add('theme-switching');
  const settle = () => {
    root.classList.remove('theme-switching');
    themeBusy = false;
    // 曲线描边色依赖主题，等过渡结束再重绘，避免拖慢第一帧
    if (trendState.data && $('#trendChart')) trendApply(false);
  };
  const run = () => applyTheme(name, false);
  // 以按钮为圆心向外扩散切换（Chromium 的 View Transition）
  if (!origin || typeof document.startViewTransition !== 'function') { run(); settle(); return; }
  const r = origin.getBoundingClientRect();
  const x = Math.round(r.left + r.width / 2);
  const y = Math.round(r.top + r.height / 2);
  const radius = Math.ceil(Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  ));
  let vt;
  try {
    vt = document.startViewTransition(run);
  } catch {
    run();
    settle();
    return;
  }
  vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 460, easing: 'cubic-bezier(.32, .72, 0, 1)', pseudoElement: '::view-transition-new(root)' },
    );
  }).catch(() => { /* 快照失败不影响切换结果 */ });
  vt.finished.then(settle).catch(settle);
}

// 只有两套风格，单击按钮直接切换
document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('[data-theme-toggle]');
  if (btn) toggleTheme(btn);
});
applyTheme(currentTheme());

boot();
