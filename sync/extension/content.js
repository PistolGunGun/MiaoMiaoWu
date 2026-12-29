'use strict';

// 聚水潭页面里：每 5 秒问一次本机同步窗口有没有任务。
// 双击「同步聚水潭.bat」后，脚本会自动切换到本页并读取，无需再点扩展图标。

const INTERVAL = 5000;
let inFlight = false;

async function poll() {
  if (inFlight) return;
  inFlight = true;
  try {
    await chrome.runtime.sendMessage({ type: 'pickup' });
  } catch { }
  inFlight = false;
}

if (window.__jstSyncTimer) clearInterval(window.__jstSyncTimer);
window.__jstSyncTimer = setInterval(poll, INTERVAL);
poll();
