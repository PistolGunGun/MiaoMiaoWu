#!/usr/bin/env node
'use strict';

/**
 * 聚水潭 → 本系统 采购价/库存 同步（终端侧）
 *
 * 数据由浏览器扩展从「你已经打开的聚水潭页面」里读取，通过本机 8099 端口送过来。
 * 本脚本只负责：等待、预览、确认、写入。不启动浏览器，也不打开网页。
 *
 * 用法：双击「同步聚水潭.bat」，浏览器里的聚水潭页面会自动切换并读取，读完窗口自动回到前台。
 * 参数：--dry-run 只看预览不写入；--yes 跳过确认；--wait 秒数；--api 服务地址；--bridge 端口
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execFile, spawn } = require('child_process');

// 聚水潭入口：打开完整 ERP 门户（带顶部内页签和左侧菜单），
// 再由扩展在门户里点开「商品及库存管理」；直接开库存页深链接会丢掉菜单。
const OPEN_URL = 'https://www.erp321.com/epaas';

const argv = process.argv.slice(2);
const PORT = numArg('--bridge', 8099);
const API = strArg('--api', process.env.QS_API || 'http://127.0.0.1:8080');
const AUTO_YES = argv.includes('--yes') || argv.includes('-y');
const AUTO = argv.includes('--auto'); // 定时任务：不抢焦点、不弹确认
const DRY_ONLY = argv.includes('--dry-run');
const WAIT_SECONDS = numArg('--wait', 90);

// 每次运行的完整输出同时写入 logs\sync-run.log，便于事后排查
try {
  const fsm = require('fs');
  const pth = require('path');
  const runLog = pth.join(__dirname, '..', 'logs', 'sync-run.log');
  fsm.mkdirSync(pth.dirname(runLog), { recursive: true });
  fsm.writeFileSync(runLog, '');
  const out = console.log.bind(console);
  const err = console.error.bind(console);
  console.log = (...a) => { out(...a); try { fsm.appendFileSync(runLog, a.map(String).join(' ') + '\n'); } catch { } };
  console.error = (...a) => { err(...a); try { fsm.appendFileSync(runLog, a.map(String).join(' ') + '\n'); } catch { } };
} catch { }

function strArg(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
function numArg(name, def) {
  const v = Number(strArg(name, ''));
  return Number.isFinite(v) && v > 0 ? v : def;
}

// 从浏览器切回来时，把 bat 窗口自动前置，方便直接确认
function focusConsole() {
  if (process.platform !== 'win32' || AUTO) return;

  // 延迟 1200ms：等 Edge 完全稳定后再抢
  setTimeout(() => {
    const myPid = process.pid;
    const myPpid = process.ppid;

    const script =
`$ErrorActionPreference = 'SilentlyContinue'
$myPid = ${myPid}
$myPpid = ${myPpid}
Write-Host "[焦点] 启动 pid=$myPid ppid=$myPpid"

Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(int idAttach, int idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("kernel32.dll")] public static extern int GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  public static string GetTitle(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return "";
    int len = GetWindowTextLength(hWnd);
    if (len <= 0) return "";
    var sb = new System.Text.StringBuilder(len + 1);
    GetWindowText(hWnd, sb, sb.Capacity);
    return sb.ToString();
  }
}
"@

function DoFocus($hWnd) {
  if ($hWnd -eq [IntPtr]::Zero) { return $false }
  $curThread = [Win32]::GetCurrentThreadId()
  $dummy = 0
  $ownerThread = [Win32]::GetWindowThreadProcessId($hWnd, [ref]$dummy)
  $attached = $false
  if ($ownerThread -ne 0 -and $ownerThread -ne $curThread) {
    [void][Win32]::AttachThreadInput($curThread, $ownerThread, $true)
    $attached = $true
  }
  try {
    if ([Win32]::IsIconic($hWnd)) { [void][Win32]::ShowWindow($hWnd, 9) }
    [void][Win32]::BringWindowToTop($hWnd)
    Start-Sleep -Milliseconds 80
    $ok = [Win32]::SetForegroundWindow($hWnd)
    Start-Sleep -Milliseconds 80
    [void][Win32]::ShowWindow($hWnd, 1)
    return $ok
  } finally {
    if ($attached) { [void][Win32]::AttachThreadInput($curThread, $ownerThread, $false) }
  }
}

# ════════════════════════════════════════════════
# 方法 0：按窗口标题找 bat 控制台（最稳，且不会误抓编辑器）
# ════════════════════════════════════════════════
$target = Get-Process -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 } |
  Where-Object { ([Win32]::GetTitle($_.MainWindowHandle)) -like '*同步聚水潭*' } |
  Select-Object -First 1
if ($target) {
  $t = [Win32]::GetTitle($target.MainWindowHandle)
  Write-Host "[焦点] 标题命中 pid=$($target.Id) hWnd=$($target.MainWindowHandle.ToInt64()) title='$t'"
}

# ════════════════════════════════════════════════
# 方法 1：从 Node 的 ppid 往上追进程树，只认控制台窗口
# ════════════════════════════════════════════════
if (-not $target) {
$cur = $myPpid
for ($i = 0; $i -lt 6 -and $cur -ne 0; $i++) {
  $wmi = Get-CimInstance Win32_Process -Filter "ProcessId = $cur"
  if (-not $wmi) { Write-Host "[焦点] 层 $i pid=$cur 找不到 WMI"; break }
  Write-Host "[焦点] 层 $i pid=$($wmi.ProcessId) name=$($wmi.Name) ppid=$($wmi.ParentProcessId)"
  $ps = Get-Process -Id $wmi.ProcessId -ErrorAction SilentlyContinue
  # 只认控制台类进程，避免把 Trae / 编辑器当成目标
  if ($ps -and $ps.MainWindowHandle -ne 0 -and $ps.Name -match '^(cmd|powershell|pwsh|WindowsTerminal|conhost)$') {
    $t = [Win32]::GetTitle($ps.MainWindowHandle)
    Write-Host "[焦点] 命中！pid=$($ps.Id) hWnd=$($ps.MainWindowHandle.ToInt64()) title='$t'"
    $target = $ps
    break
  }
  $cur = $wmi.ParentProcessId
}
}

# ════════════════════════════════════════════════
# 方法 2：兜底 — 列出所有 cmd 进程，找带窗口的那个
# ════════════════════════════════════════════════
if (-not $target) {
  Write-Host '[焦点] 进程树没命中，扫描所有 cmd.exe'
  $target = Get-Process cmd -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 } |
    Sort-Object StartTime |
    Select-Object -First 1
  if ($target) {
    $t = [Win32]::GetTitle($target.MainWindowHandle)
    Write-Host "[焦点] 兜底命中 cmd pid=$($target.Id) hWnd=$($target.MainWindowHandle.ToInt64()) title='$t'"
  }
}

# ════════════════════════════════════════════════
# 方法 3：如果还是没找到，扫所有带窗口的进程，挑最新的那个
# ════════════════════════════════════════════════
if (-not $target) {
  Write-Host '[焦点] 仍没找到控制台窗口，扫所有控制台进程'
  $target = Get-Process -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 -and $_.Name -match '^(cmd|powershell|pwsh|WindowsTerminal|conhost)$' } |
    Sort-Object StartTime -Descending |
    Select-Object -First 1
  if ($target) {
    $t = [Win32]::GetTitle($target.MainWindowHandle)
    Write-Host "[焦点] 兜底 2 命中 pid=$($target.Id) name=$($target.Name) hWnd=$($target.MainWindowHandle.ToInt64()) title='$t'"
  }
}

# ════════════════════════════════════════════════
# 执行抢焦点
# ════════════════════════════════════════════════
$ws = New-Object -ComObject WScript.Shell
[void]$ws.SendKeys('%')      # 解锁前台锁
Start-Sleep -Milliseconds 400

if ($target -and $target.MainWindowHandle -ne 0) {
  $hw = $target.MainWindowHandle
  $ok = DoFocus $hw
  Start-Sleep -Milliseconds 150
  [void]$ws.AppActivate($target.Id)
  Start-Sleep -Milliseconds 50
  [void]$ws.AppActivate($target.Id)
  Write-Host "[焦点] SetForeground=$ok 完成"
} else {
  Write-Host '[焦点] 彻底没找到可激活的窗口'
}`;

    const b64 = Buffer.from(script, 'utf16le').toString('base64');
    try {
      execFile('powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64],
        { windowsHide: false, timeout: 8000 }, (code, stdout, stderr) => {
          const out = (stdout || '').toString().trim();
          const err = (stderr || '').toString().trim();
          if (out) console.log(out);
          // PowerShell 的 stderr 被重定向时，Write-Host / 错误会以 CLIXML 序列化输出，
          // 形如「#< CLIXML <Objs ...>」，直接打印就是一大段乱码，这里过滤掉。
          const cleanErr = err.replace(/#< CLIXML[\s\S]*$/m, '').trim();
          if (cleanErr) console.error('[焦点-err] ' + cleanErr);
        });
    } catch (e) {
      console.error('[焦点] exec 异常：' + (e.message || e));
    }
  }, 1200);
}

// ── 小工具：中文按 2 列排版 ──────────────────────────────────
function width(str) {
  let w = 0;
  for (const ch of String(str)) w += /[\u1100-\u115f\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(ch) ? 2 : 1;
  return w;
}
function pad(str, len) {
  str = String(str ?? '');
  return str + ' '.repeat(Math.max(0, len - width(str)));
}
function yuan(v) { return Number(v).toFixed(2).replace(/\.00$/, ''); }
function line(char = '─') { console.log(char.repeat(64)); }

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, ans => { rl.close(); resolve(ans.trim()); }));
}

// 控制台可能被浏览器挡住，确认写入时额外弹一个置顶对话框。
// 返回 true=写入，false=取消，null=弹窗不可用（调用方退回控制台 y/N）。
function confirmDialog(text) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve(null);
    const safe = String(text).replace(/'/g, "''");
    const script =
`Add-Type -AssemblyName System.Windows.Forms
$r = [System.Windows.Forms.MessageBox]::Show('${safe}', '同步聚水潭 - 需要人工确认', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question, [System.Windows.Forms.MessageBoxDefaultButton]::Button2)
if ($r -eq [System.Windows.Forms.DialogResult]::Yes) { exit 0 } else { exit 1 }`;
    const b64 = Buffer.from(script, 'utf16le').toString('base64');
    execFile('powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', b64],
      { windowsHide: true },
      (err) => {
        if (!err) return resolve(true);
        if (typeof err.code === 'number') return resolve(false); // 用户点了「否」
        resolve(null); // PowerShell 或 WinForms 不可用
      });
  });
}

let finished = false;
let timer = null;

function finish(code) {
  if (finished) return;
  finished = true;
  if (timer) { clearTimeout(timer); timer = null; }
  try { server.close(); } catch { }
  setTimeout(() => process.exit(code), 100);
}

function fail(message) {
  focusConsole();
  console.error('');
  console.error('同步失败：' + message);
  finish(1);
}

async function callSync(dryRun, items) {
  let resp;
  try {
    resp = await fetch(`${API}/api/sync/jst`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun, items }),
    });
  } catch (e) {
    throw new Error(`无法连接报价服务 ${API}（服务可能未启动，托盘里的「报价系统」应为运行中）`);
  }
  const text = await resp.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`服务返回异常（${resp.status}）：${text.slice(0, 200)}`); }
  if (!resp.ok || json.error) throw new Error(json.error || `服务返回 ${resp.status}`);
  return json;
}

function printPreview(r) {
  line('═');
  console.log(` 共 ${r.total} 条商品 · 匹配 ${r.matched} · 未变化 ${r.unchanged}`);
  console.log(` 分类变动 ${r.categoryChangedCount || 0} 项 · 采购价变动 ${r.priceChangedCount} 项 · 库存变动 ${r.stockChangedCount} 项 · 规格补全 ${r.specFilledCount || 0} 项 · 非单件 ${r.nonSingle.length} · 未匹配 ${r.unmatched.length} · 需人工确认 ${r.ambiguous.length}`);
  line();

  if (r.categoryChanges && r.categoryChanges.length) {
    console.log('【分类（以聚水潭为准）】');
    for (const c of r.categoryChanges.slice(0, 80)) {
      console.log(`  ${pad(c.partName, 22)}${pad(c.oldCategory + ' → ' + c.newCategory, 20)}   (聚水潭 ${c.skuId})`);
    }
    if (r.categoryChanges.length > 80) console.log(`  …另有 ${r.categoryChanges.length - 80} 项`);
    line();
  }

  if (r.priceChanges.length) {
    console.log('【采购价】');
    for (const c of r.priceChanges.slice(0, 80)) {
      console.log(`  ${pad(c.partCode, 10)}${pad(c.partName, 22)}${yuan(c.oldPrice)} → ${yuan(c.newPrice)}   (聚水潭 ${c.skuId})`);
    }
    if (r.priceChanges.length > 80) console.log(`  …另有 ${r.priceChanges.length - 80} 项`);
    line();
  }

  if (r.stockChanges.length) {
    console.log('【库存】');
    for (const c of r.stockChanges.slice(0, 80)) {
      console.log(`  ${pad(c.partCode, 10)}${pad(c.partName, 22)}${c.oldStock} → ${c.newStock}   (聚水潭 ${c.skuId})`);
    }
    if (r.stockChanges.length > 80) console.log(`  …另有 ${r.stockChanges.length - 80} 项`);
    line();
  }

  if (r.noPrice.length) {
    console.log('【无采购价，只同步库存】');
    console.log('  ' + r.noPrice.slice(0, 40).map(x => `${x.partCode} ${x.partName}`).join('、'));
    console.log('  ⇒ 聚水潭里这些商品没填采购价，本次只更新库存；要同步采购价请先在聚水潭补上采购价。');
    line();
  }

  if (r.nonSingle.length) {
    console.log(`【非单件（整机/测试机），已跳过 ${r.nonSingle.length} 条】`);
    console.log('  ' + r.nonSingle.map(x => x.skuId).join('、'));
    line();
  }

  if (r.ambiguous.length) {
    console.log('【需人工确认（编码冲突，已跳过未写入）】');
    for (const x of r.ambiguous.slice(0, 40)) {
      console.log(`  ${pad(x.skuId, 24)}${pad(x.name, 24)}候选：${x.candidates.join(' / ')}`);
    }
    console.log('  ⇒ 需要人工确认，本次已跳过。常见原因：');
    console.log('     · 聚水潭「款式编码」与配件编码不一致（系统不再按名称猜测，避免有品牌/无品牌混淆）');
    console.log('     · 同一个配件已被另一个聚水潭编码绑定');
    console.log('     处理：到「配件库」新建配件、编码填成聚水潭的款式编码；或在待匹配里绑定到已有配件。');
    line();
  }

  if (r.unmatched.length) {
    console.log('【未匹配（已跳过，不影响写入）】');
    for (const x of r.unmatched.slice(0, 60)) {
      console.log(`  ${pad(x.skuId, 24)}${pad(x.name, 30)}${x.category || ''}`);
    }
    if (r.unmatched.length > 60) console.log(`  …另有 ${r.unmatched.length - 60} 条`);
    console.log('  ⇒ 这些商品的款式编码与配件库里的编码都不一致，本次跳过（不会按名称强行匹配）。');
    console.log('     需要同步的话，先在「配件库」新增配件并填写相同的款式编码，或用待匹配工作台绑定。');
    line('═');
  }
}

async function handleResult(payload) {
  focusConsole();
  if (payload.error) return fail(payload.error);

  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) return fail('聚水潭返回 0 条商品，请检查登录状态或页面是否正常。');
  console.log(`已读取单件商品 ${items.length} 条`);

  const preview = await callSync(true, items);
  printPreview(preview);

  if (DRY_ONLY) {
    console.log('已按 --dry-run 退出，未写入。');
    return finish(0);
  }
  if (!preview.priceChangedCount && !preview.stockChangedCount && !preview.categoryChangedCount) {
    console.log('没有需要写入的变更。');
    return finish(0);
  }
  if (!AUTO_YES && !AUTO) {
    process.title = '同步聚水潭 - 等待确认';
    try { process.stdout.write('\u0007'); } catch { }
    console.log('');
    line('★');
    console.log('  需要人工确认');
    console.log(`  待写入：分类 ${preview.categoryChangedCount || 0} 项 · 采购价 ${preview.priceChangedCount} 项 · 库存 ${preview.stockChangedCount} 项`);
    console.log('  会弹出确认框，点「是」执行写入，点「否」取消；');
    console.log('  如果没看到弹窗，也可以在本窗口输入 y 回车写入，直接回车取消。');
    line('★');

    const box = await confirmDialog(
      `分类变动：${preview.categoryChangedCount || 0} 项\n采购价变动：${preview.priceChangedCount} 项\n库存变动：${preview.stockChangedCount} 项\n\n点「是」立即写入，点「否」取消（不写入）。`);
    let ok;
    if (box === null) {
      const ans = await ask('请输入 y 确认写入：');
      ok = /^y(es)?$/i.test(ans);
    } else {
      ok = box;
    }
    process.title = '同步聚水潭';
    if (!ok) {
      console.log('已取消，未写入。');
      return finish(0);
    }
  } else {
    console.log(AUTO ? '定时自动同步：直接写入数据…' : '已按 --yes 参数自动确认，开始写入…');
  }

  const applied = await callSync(false, items);
  console.log(`写入完成：采购价 ${applied.priceChangedCount} 项，库存 ${applied.stockChangedCount} 项。`);
  console.log('库存变动已写入库存流水（原因：聚水潭同步），操作记录留痕一条汇总。');
  finish(0);
}

let jobTaken = false;

// 聚水潭页面被关掉时，扩展没有页面可以轮询；这里主动用 Edge 打开库存页。
function openGoodsPage() {
  const candidates = [
    path.join(process.env['ProgramFiles'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env['LOCALAPPDATA'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  const exe = candidates.find(p => p && fs.existsSync(p));
  if (!exe) {
    console.log('【自动打开失败】没有找到 Edge，请手动打开聚水潭商品库存页后重试。');
    return;
  }
  try {
    spawn(exe, ['--profile-directory=Default', OPEN_URL], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) {
    console.log('【自动打开失败】' + (e.message || e));
  }
}

const server = http.createServer((req, res) => {
  // 聚水潭页面里的脚本轮询这个接口；有任务就交给它，由扩展自动切换页面并取数
  if (req.method === 'GET' && req.url === '/pickup') {
    if (!finished && !jobTaken) {
      jobTaken = true;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"job":1}');
    } else {
      res.writeHead(204);
      res.end();
    }
    return;
  }

  if (req.method !== 'POST') { res.writeHead(404); res.end(); return; }

  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');

    if (finished) return;
    if (req.url === '/status') {
      if (timer) { clearTimeout(timer); timer = null; }
      const ver = body.version || '?';
      console.log(`已连上扩展 v${ver}，正在读取聚水潭商品数据…`);
      if (ver !== '1.4.0') {
        console.log(`[提示] 扩展版本是 v${ver}，不是 1.4.0：请到 edge://extensions 点「重新加载」，`);
        console.log('      否则仍可能把完整 ERP 页面替换成缺少菜单的模块页。');
      }
    } else if (req.url === '/result') {
      handleResult(body).catch(e => fail(e && e.message ? e.message : String(e)));
    }
  });
});

async function main() {
  console.log('聚水潭价格/库存同步（采购价 + 库存，仅单件）');
  console.log('');

  try {
    const r = await fetch(`${API}/api/health`, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
  } catch {
    return fail(`本系统服务未启动（${API}），请先双击「启动系统.bat」。`);
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', resolve);
  }).catch(e => {
    fail(`本地端口 ${PORT} 被占用，请关闭其它同步窗口后重试（${e.message || e}）`);
    return null;
  });
  if (finished) return;

  console.log('浏览器里打开 聚水潭 ERP（www.erp321.com/epaas）即可，不需要手动切页面。');
  console.log('脚本会在后台临时读取商品数据，不会替换你当前的聚水潭页面。');
  console.log('如果聚水潭页面已经关掉，10 秒后会自动用 Edge 打开完整的聚水潭 ERP 页面。');
  console.log('读取完成后，如果需要写入数据，会弹窗提示「需要人工确认」，确认后才会写入。');
  console.log(`正在连接浏览器扩展，最多 ${WAIT_SECONDS} 秒…`);

  // 10 秒内没有页面来领取任务，说明聚水潭页面/浏览器没开，主动打开完整 ERP 门户
  setTimeout(() => {
    if (finished || jobTaken) return;
    console.log('【自动打开】没有检测到聚水潭页面，正在用 Edge 打开聚水潭首页…');
    openGoodsPage();
  }, 10 * 1000);

  timer = setTimeout(() => {
    console.log('');
    console.log('【需要你操作】没有连上浏览器扩展，请检查：');
    console.log('  1) 聚水潭页面已打开（商品 → 商品库存）');
    console.log('  2) edge://extensions 里「聚水潭采购价库存同步」已启用且版本为 1.4.0，');
    console.log('     若是旧版请点「重新加载」');
    finish(1);
  }, WAIT_SECONDS * 1000);
}

main();
