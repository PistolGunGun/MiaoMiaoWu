'use strict';

/**
 * 聚水潭 → 本系统 采购价/库存 同步（浏览器扩展）
 *
 * 点一下工具栏图标：直接挂在当前已打开的聚水潭商品库存页上取数，
 * 把单件商品交给本机「同步聚水潭.bat」窗口预览与确认。
 * 不打开任何新窗口、新标签页，也不另外启动浏览器。
 */

const BRIDGE = 'http://127.0.0.1:8099';
const MAX_PAGES = 50;

let busy = false;
let attachedTabId = null;
let listWaiter = null;

chrome.action.onClicked.addListener(tab => { runSync(tab); });

// 聚水潭页面里的脚本每 5 秒来问一次：本机同步窗口是否有任务。
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'pickup' || !sender.tab) return;
  if (busy) { sendResponse({ job: false }); return; }
  fetch(BRIDGE + '/pickup', { cache: 'no-store' })
    .then(r => (r.status === 200 ? r.json() : null))
    .then(job => {
      sendResponse({ job: !!job });
      if (job) runSync(sender.tab);
    })
    .catch(() => sendResponse({ job: false }));
  return true;
});

// 扩展安装/更新后，给已经打开的聚水潭页面补上轮询脚本
async function injectIntoExistingTabs() {
  const tabs = await chrome.tabs.query({ url: ['https://*.erp321.com/*', 'http://*.erp321.com/*'] });
  for (const t of tabs) {
    if (t.id == null) continue;
    try {
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] });
    } catch { }
  }
}
chrome.runtime.onInstalled.addListener(() => {
  injectIntoExistingTabs();
  setTimeout(ensureErpPage, 1500);
});
chrome.runtime.onStartup.addListener(() => {
  injectIntoExistingTabs();
  setTimeout(ensureErpPage, 3000);
});

// ── 打开聚水潭时使用完整 ERP 门户，避免深链接丢掉菜单 ──────────
const GOODS_RE = /goodsInventoryManagement/i;
const GOODS_KEY = 'jstGoodsUrl';
const PORTAL_URL = 'https://www.erp321.com/epaas';

async function rememberGoodsUrl(url) {
  if (url && GOODS_RE.test(url)) {
    try { await chrome.storage.local.set({ [GOODS_KEY]: url }); } catch { }
  }
}

async function getSavedGoodsUrl() {
  try { return (await chrome.storage.local.get(GOODS_KEY))[GOODS_KEY] || ''; } catch { return ''; }
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) rememberGoodsUrl(info.url);
  if (info.status === 'complete' && pendingErpClicks.has(tabId)) {
    pendingErpClicks.delete(tabId);
    clickInventoryTab(tabId);
  }
});

const pendingErpClicks = new Set();

// 在 ERP 门户顶部的内页签里点开「商品及库存管理」，保留完整菜单。
// 重试放在页面内执行，避免扩展后台被挂起导致定时器不触发。
function clickInventoryTab(tabId) {
  try {
    chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        if (window.__jstClickTimer) return;
        let n = 0;
        window.__jstClickTimer = setInterval(() => {
          n++;
          const hit = Array.from(document.querySelectorAll('a,button,span,li,div')).find(el => {
            const t = (el.textContent || '').trim();
            return t.includes('商品及库存管理') && t.length < 40 && el.offsetParent !== null;
          });
          if (hit) {
            clearInterval(window.__jstClickTimer);
            window.__jstClickTimer = null;
            (hit.closest('[role="tab"],li,a,button') || hit).click();
          } else if (n >= 20) {
            clearInterval(window.__jstClickTimer);
            window.__jstClickTimer = null;
          }
        }, 1000);
      },
    }).catch(() => { });
  } catch { }
}

async function focusTab(t) {
  if (!t) return;
  try { await chrome.tabs.update(t.id, { active: true }); } catch { }
  if (t.windowId != null) { try { await chrome.windows.update(t.windowId, { focused: true }); } catch { } }
}

async function ensureErpPage() {
  const tabs = await chrome.tabs.query({ url: ['https://*.erp321.com/*', 'http://*.erp321.com/*'] });
  const portal = tabs.find(t => /erp321\.com\/epaas/i.test(t.url || ''));
  if (portal) {
    // 优先用完整 ERP 门户，再在门户内点开商品库存内页签
    await focusTab(portal);
    clickInventoryTab(portal.id);
    return;
  }
  const goods = tabs.find(t => GOODS_RE.test(t.url || ''));
  if (goods) {
    if (goods.url) rememberGoodsUrl(goods.url);
    await focusTab(goods);
    return;
  }
  if (tabs.length) {
    await focusTab(tabs[0]);
    return;
  }
  try {
    const t = await chrome.tabs.create({ url: PORTAL_URL, active: true });
    pendingErpClicks.add(t.id);
  } catch { }
}

function errText(e) { return (e && e.message) ? e.message : String(e); }

function badge(text, color) {
  try {
    chrome.action.setBadgeText({ text: text || '' });
    if (color) chrome.action.setBadgeBackgroundColor({ color });
  } catch { }
}

async function post(path, body) {
  const r = await fetch(BRIDGE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error('没有找到同步窗口，请先双击「同步聚水潭.bat」');
}

async function runSync(tab) {
  if (busy) return;
  busy = true;
  badge('…', '#1f6feb');
  let tempId = null;
  try {
    // 只要浏览器里有完整 ERP 门户，就优先把它留在前台，数据用后台临时页读取
    const erpTabs = await chrome.tabs.query({ url: ['https://*.erp321.com/*', 'http://*.erp321.com/*'] });
    const portal = erpTabs.find(t => /erp321\.com\/epaas/i.test(t.url || ''));
    let target = portal || ((tab && /erp321\.com/.test(tab.url || '')) ? tab : await pickTab(tab));
    if (portal) await focusTab(portal);
    if (!/goodsInventoryManagement/i.test(target.url || '')) {
      // 当前是完整 ERP 门户/工作台：不覆盖它，另开一个后台页取数，取完关闭
      const saved = await getSavedGoodsUrl();
      const created = await chrome.tabs.create({ url: saved || GOODS_URL, active: false });
      tempId = created.id;
      await waitTabComplete(tempId, 30000);
      await new Promise((r) => setTimeout(r, 2500)); // 等 SPA 渲染并发出首次列表请求
      target = await chrome.tabs.get(tempId);
    } else {
      try { await chrome.tabs.update(target.id, { active: true }); } catch { }
      if (target.windowId != null) {
        try { await chrome.windows.update(target.windowId, { focused: true }); } catch { }
      }
    }
    await post('/status', { stage: 'start', version: chrome.runtime.getManifest().version, url: target.url });
    const items = await collect(target);
    await post('/result', { items });
    badge('OK', '#1a7f37');
    setTimeout(() => badge(''), 4000);
  } catch (e) {
    badge('!', '#cf222e');
    try { await post('/result', { error: errText(e) }); } catch { }
    setTimeout(() => badge(''), 8000);
  } finally {
    await detach();
    if (tempId != null) {
      try { await chrome.tabs.remove(tempId); } catch { }
    }
    busy = false;
  }
}

// 聚水潭「商品 → 商品库存」页面地址
const GOODS_URL = 'https://src.erp321.com/erp-web-group/erp-scm-goods/goodsInventoryManagement?tabAllow=camera&_c=jst-epaas&epaas=true';

function waitTabComplete(tabId, timeout = 25000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = async () => {
      try {
        const t = await chrome.tabs.get(tabId);
        if (t && t.status === 'complete') return resolve(t);
      } catch { }
      if (Date.now() - t0 >= timeout) return resolve(null);
      setTimeout(tick, 300);
    };
    tick();
  });
}

async function pickTab(tab) {
  const tabs = await chrome.tabs.query({ url: ['https://*.erp321.com/*', 'http://*.erp321.com/*'] });
  const goods = tabs.find(t => /goodsInventoryManagement/.test(t.url || ''));
  if (goods) return goods;
  if (tabs.length) return tabs[0];
  throw new Error('没有找到已打开的聚水潭页面，请先在浏览器打开 聚水潭 → 商品 → 商品库存');
}

// ── 调试连接 ────────────────────────────────────────────────
async function attach(tabId) {
  if (attachedTabId === tabId) return;
  await detach();
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
  } catch (e) {
    throw new Error('无法连接该页面（' + errText(e) + '）。请先关闭该页的开发者工具再重试。');
  }
  attachedTabId = tabId;
}

async function detach() {
  listWaiter = null;
  if (attachedTabId === null) return;
  const id = attachedTabId;
  attachedTabId = null;
  try { await chrome.debugger.detach({ tabId: id }); } catch { }
}

function send(method, params) {
  return chrome.debugger.sendCommand({ tabId: attachedTabId }, method, params || {});
}

// ── 捕获商品列表请求 ────────────────────────────────────────
chrome.debugger.onEvent.addListener((source, method, params) => {
  if (method !== 'Network.requestWillBeSent') return;
  if (attachedTabId === null || source.tabId !== attachedTabId) return;
  const req = (params && params.request) || {};
  const url = req.url || '';
  if (!/GetPageList/.test(url)) return;

  const deliver = entry => {
    if (!listWaiter) return;
    const w = listWaiter;
    listWaiter = null;
    w(entry);
  };

  if (req.postData) {
    deliver({ url, headers: req.headers || {}, postData: req.postData, method: req.method || 'POST' });
    return;
  }
  if (!req.hasPostData) return;

  chrome.debugger.sendCommand({ tabId: source.tabId }, 'Network.getRequestPostData', { requestId: params.requestId })
    .then(r => {
      if (r && r.postData) deliver({ url, headers: req.headers || {}, postData: r.postData, method: req.method || 'POST' });
    })
    .catch(() => { });
});

function waitListRequest(ms) {
  return new Promise(resolve => {
    const timer = setTimeout(() => { listWaiter = null; resolve(null); }, ms);
    listWaiter = entry => { clearTimeout(timer); resolve(entry); };
  });
}

function buildRequest(req) {
  let url = req.url || '';
  if (url.startsWith('//')) url = 'https:' + url;
  else if (url.startsWith('/')) url = 'https://src.erp321.com' + url;

  const headers = {};
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (typeof v !== 'string') continue;
    const key = k.toLowerCase();
    if (key.startsWith(':')) continue;
    if (/^(host|content-length|connection|accept-encoding|cookie|origin|referer|content-type)$/.test(key)) continue;
    headers[key] = v;
  }
  headers['content-type'] = 'application/json; charset=utf-8';

  if (typeof req.postData !== 'string' || !req.postData.trim()) throw new Error('捕获到的列表请求没有请求体');
  const parsed = JSON.parse(req.postData);
  const pageSize = (parsed.page && parsed.page.pageSize) || 100;
  return { url, headers, body: JSON.stringify(parsed), pageSize };
}

// ── 在页面上下文分页取数 ────────────────────────────────────
async function fetchAllItems(tpl) {
  const source = `(async () => {
    const tpl = ${JSON.stringify({ url: tpl.url, headers: tpl.headers, body: tpl.body, pageSize: tpl.pageSize })};
    const out = { pages: 0, items: [], err: '' };
    const seen = new Set();
    for (let pageNo = 1; pageNo <= ${MAX_PAGES}; pageNo++) {
      const body = JSON.parse(tpl.body);
      body.page = Object.assign({}, body.page, { currentPage: pageNo, pageAction: 1 });
      let json;
      try {
        const resp = await fetch(tpl.url, { method: 'POST', credentials: 'include', headers: tpl.headers, body: JSON.stringify(body) });
        const text = await resp.text();
        if (!resp.ok) { out.err = 'HTTP ' + resp.status + ' ' + text.slice(0, 160); break; }
        json = JSON.parse(text);
      } catch (e) { out.err = String(e); break; }
      if (json.code !== 0) { out.err = '接口返回 code=' + json.code + '：' + (json.msg || '登录可能已过期'); break; }
      const data = json.data || [];
      out.pages = pageNo;
      if (!data.length) break;
      let fresh = 0;
      for (const it of data) {
        const key = String(it.sku_id || '');
        if (seen.has(key)) continue;
        seen.add(key);
        out.items.push(it);
        fresh++;
      }
      if (fresh === 0) break;
      if (data.length < tpl.pageSize) break;
    }
    return out;
  })()`;

  const r = await send('Runtime.evaluate', {
    expression: source, awaitPromise: true, returnByValue: true,
  });
  if (r.exceptionDetails) {
    throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description)
      || r.exceptionDetails.text || '页面内取数失败');
  }
  return r.result.value;
}

function toSyncItems(raw) {
  const items = [];
  for (const it of raw) {
    if ((it.sku_type || 'normal') !== 'normal') continue;
    // 库存只取「实际库存数」（聚水潭商品库存页 code:qty 即“实际库存数”）；
    // 销退仓、次品仓、进货仓、采购在途都不参与计算；订单占有超出现货时允许同步负数。
    const qty = typeof it.qty === 'number' ? Math.round(it.qty) : null;
    items.push({
      skuId: String(it.sku_id ?? ''),
      // 聚水潭「商品编码」：与配件库里的物料编码对应
      productCode: String(it.i_id ?? ''),
      name: String(it.name ?? ''),
      spec: String(it.properties_value || it.short_name || ''),
      category: String(it.category || it.labels || ''),
      purchasePrice: typeof it.purchase_price === 'number' ? it.purchase_price : null,
      qty,
    });
  }
  return items;
}

async function collect(tab) {
  await attach(tab.id);
  await send('Network.enable', { maxPostDataSize: 1 << 20 });
  await send('Page.enable');

  const waiter = waitListRequest(30000);
  await send('Page.reload', { ignoreCache: false });
  const req = await waiter;
  if (!req) throw new Error('没有捕获到商品列表请求，请确认页面已登录后重试');

  const tpl = buildRequest(req);
  const result = await fetchAllItems(tpl);
  if (result.err) throw new Error('聚水潭取数失败：' + result.err);

  const items = toSyncItems(result.items);
  if (!items.length) throw new Error('聚水潭返回 0 条商品，请检查登录状态');
  return items;
}

// ── 手动触发轮询 ─────────────────────────────────────────
// 前端 Ctrl+Shift+R 会 POST /api/sync/trigger 写入时间戳，
// 这里每 15 秒 fetch 一次，发现 triggerAt 更新就立刻跑一次同步
let lastTriggerAt = '';
async function pollManualTrigger() {
  try {
    const r = await fetch('http://127.0.0.1:8080/api/sync/trigger', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    const cur = j && j.triggerAt ? String(j.triggerAt) : '';
    if (cur && cur !== lastTriggerAt && j && j.ok) {
      lastTriggerAt = cur;
      badge('手动…', '#1f6feb');
      try { await ensureErpPage(); } catch { }
      try { await runSync(null); } catch { }
    }
  } catch { /* 报价系统没启动时忽略 */ }
}
setInterval(pollManualTrigger, 15000);
chrome.runtime.onStartup.addListener(pollManualTrigger);
chrome.runtime.onInstalled.addListener(pollManualTrigger);
