<script setup>
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { API_BASE } from '../api'
import { fmtSize, isGuest } from '../store'

defineOptions({ name: 'InvoiceUpload' })

const router = useRouter()

const folderInput = ref(null)
const fileInput = ref(null)
const dragging = ref(false)
const running = ref(false)

// 手机端隐藏「相对路径」「大小」两列，文件名/进度/状态/失败原因仍然可见
const isMobile = ref(window.innerWidth <= 760)
const syncViewport = () => {
  isMobile.value = window.innerWidth <= 760
}
onMounted(() => window.addEventListener('resize', syncViewport))
onUnmounted(() => window.removeEventListener('resize', syncViewport))
const items = ref([])
const maxMb = 50 // 后端默认上限，实际以服务端配置为准（超限会被逐个拦下并给出原因）

let seq = 0
const counters = computed(() => {
  const c = { waiting: 0, uploading: 0, done: 0, failed: 0, duplicated: 0 }
  for (const it of items.value) {
    if (it.status === 'waiting') c.waiting++
    else if (it.status === 'uploading') c.uploading++
    else if (it.status === 'failed') c.failed++
    else if (it.status === 'duplicated') c.duplicated++
    else c.done++
  }
  return c
})

function addFiles(list) {
  let skipped = 0
  for (const { file, relPath } of list) {
    const isPdf = /\.pdf$/i.test(file.name)
    const isZip = /\.zip$/i.test(file.name)
    if (!isPdf && !isZip) {
      skipped++
      continue
    }
    items.value.push({
      id: ++seq,
      file,
      kind: isZip ? 'archive' : 'pdf',
      name: file.name,
      relPath: relPath || file.name,
      size: file.size,
      percent: 0,
      status: 'waiting',
      message: '',
    })
  }
  if (skipped) ElMessage.warning(`已忽略 ${skipped} 个不支持的文件（仅支持 PDF / ZIP）`)
}

/** 拖拽文件夹：递归读取目录条目，保留相对路径用于分类辅助。 */
function walkEntry(entry, prefix, out) {
  return new Promise((resolve) => {
    if (!entry) return resolve()
    if (entry.isFile) {
      entry.file(
        (file) => {
          out.push({ file, relPath: prefix + entry.name })
          resolve()
        },
        () => resolve(),
      )
      return
    }
    if (!entry.isDirectory) return resolve()
    const reader = entry.createReader()
    const readBatch = () =>
      reader.readEntries(async (batch) => {
        if (!batch.length) return resolve()
        for (const e of batch) await walkEntry(e, `${prefix}${entry.name}/`, out)
        readBatch()
      }, resolve)
    readBatch()
  })
}

async function onDrop(e) {
  dragging.value = false
  const dt = e.dataTransfer
  if (!dt) return
  const out = []
  // webkitGetAsEntry 才能拿到目录结构；拿不到时退回普通文件列表
  const entries = Array.from(dt.items || [])
    .map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null))
    .filter(Boolean)
  if (entries.length) {
    for (const entry of entries) await walkEntry(entry, '', out)
  } else {
    for (const f of Array.from(dt.files || [])) out.push({ file: f, relPath: f.webkitRelativePath || f.name })
  }
  addFiles(out)
}

function onPickFolder(e) {
  const files = Array.from(e.target.files || [])
  addFiles(files.map((f) => ({ file: f, relPath: f.webkitRelativePath || f.name })))
  e.target.value = ''
}

function onPickFiles(e) {
  const files = Array.from(e.target.files || [])
  addFiles(files.map((f) => ({ file: f, relPath: f.name })))
  e.target.value = ''
}

/** 把压缩包内的每个文件展开成独立一行，状态与说明跟单文件上传保持一致。 */
function pushArchiveChildren(parent, results) {
  for (const r of results) {
    items.value.push({
      id: ++seq,
      file: null,
      kind: 'inside',
      name: r.original_name,
      relPath: `${parent.name} / ${r.original_name}`,
      size: r.size || 0,
      percent: 100,
      status: r.ok ? 'done' : r.status === 'duplicated' ? 'duplicated' : 'failed',
      message: r.message || '',
    })
  }
}

/** 单文件上传（用 XHR 才拿得到上传进度；身份头由主站反代注入）。 */
function uploadOne(item) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}/upload`)
    xhr.timeout = 5 * 60 * 1000

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) item.percent = Math.min(99, Math.round((ev.loaded / ev.total) * 100))
    }
    xhr.upload.onload = () => {
      item.percent = 100
      item.status = 'uploading'
      item.message = '上传完成，等待识别…'
    }
    xhr.onload = () => {
      let data = null
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        /* 下面统一按失败处理 */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.items?.length) {
        const results = data.items
        if (item.kind === 'archive') {
          // 包里没有 PDF、压缩包损坏等「整包级」错误只会返回一条，且名字就是压缩包本身
          const zipError = results.length === 1 && !results[0].ok && results[0].original_name === item.name
          if (zipError) {
            item.status = 'failed'
            item.message = results[0].message || '压缩包处理失败'
          } else {
            // 压缩包本身不是发票：解压完成后把它从列表里去掉，
            // 只留下包内识别到的发票，避免看起来像「把 zip 上传进了系统」。
            const ok = results.filter((r) => r.ok).length
            const duplicated = results.filter((r) => r.status === 'duplicated').length
            const failed = results.length - ok - duplicated
            items.value = items.value.filter((i) => i.id !== item.id)
            pushArchiveChildren(item, results)
            ElMessage.success(
              `已从「${item.name}」识别 ${results.length} 个文件：成功 ${ok} · 重复 ${duplicated} · 失败 ${failed}`,
            )
          }
        } else {
          const r = results[0]
          if (r.ok) {
            item.status = 'done'
            item.message = '已入库，后台识别中'
          } else if (r.status === 'duplicated') {
            item.status = 'duplicated'
            item.message = r.message || '重复文件'
          } else {
            item.status = 'failed'
            item.message = r.message || '服务端拒绝'
          }
        }
      } else {
        item.status = 'failed'
        item.message = data?.detail || `上传失败（HTTP ${xhr.status}）`
      }
      resolve()
    }
    xhr.onerror = () => {
      item.status = 'failed'
      item.message = '网络错误或服务未启动'
      resolve()
    }
    xhr.ontimeout = () => {
      item.status = 'failed'
      item.message = '上传超时'
      resolve()
    }

    const fd = new FormData()
    fd.append('files', item.file, item.name)
    fd.append('rel_paths', item.relPath)
    xhr.send(fd)
    item.status = 'uploading'
    item.message = ''
  })
}

/** 顺序上传，单文件失败不影响后续；并发 2 兼顾速度与进度可读性。 */
async function start() {
  // 压缩包展开出来的子行只用于展示，本身没有文件对象，不能再次上传
  const queue = items.value.filter((i) => i.file && (i.status === 'waiting' || i.status === 'failed'))
  if (!queue.length) return ElMessage.warning('没有待上传的文件')
  running.value = true
  try {
    const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
      while (queue.length) {
        const item = queue.shift()
        item.percent = 0
        await uploadOne(item)
      }
    })
    await Promise.all(workers)
    const { done, failed, duplicated } = counters.value
    ElMessage.success(`上传结束：成功 ${done}，重复 ${duplicated}，失败 ${failed}`)
  } finally {
    running.value = false
  }
}

async function retryFailed() {
  const failed = items.value.filter((i) => i.file && i.status === 'failed')
  if (!failed.length) return ElMessage.info('没有失败的文件')
  failed.forEach((i) => {
    i.status = 'waiting'
    i.percent = 0
    i.message = ''
  })
  await start()
}

function clearFinished() {
  items.value = items.value.filter((i) => i.status === 'waiting' || i.status === 'uploading')
}

function removeItem(item) {
  items.value = items.value.filter((i) => i.id !== item.id)
}

const statusText = {
  waiting: '等待上传',
  uploading: '上传中',
  done: '已入库',
  duplicated: '重复',
  failed: '失败',
}
const statusType = { waiting: 'info', uploading: 'warning', done: 'success', duplicated: 'info', failed: 'danger' }
</script>

<template>
  <div>
    <div class="panel">
      <div class="panel__head">
        <span>批量上传</span>
        <span class="spacer" />
        <span class="muted" style="font-weight: 400">
          单文件不超过 {{ maxMb }} MB（以服务端配置为准）· 支持 PDF / ZIP 压缩包
        </span>
      </div>

      <div class="panel__body">
        <el-alert
          v-if="isGuest()"
          title="游客为只读账号：可以查看，不能上传发票"
          type="info"
          :closable="false"
          show-icon
          style="margin-bottom: 12px"
        />
        <div
          class="dropzone"
          :class="{ 'is-over': dragging }"
          @dragenter.prevent="dragging = true"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          <p class="dropzone__title">把发票文件夹、PDF 或 ZIP 压缩包拖到这里</p>
          <p class="dropzone__hint">
            支持整目录上传，会保留文件夹内的相对路径（用于辅助分类）<br />
            ZIP 会自动解包、逐张识别，压缩包本身不入库（包内再套的压缩包不处理）<br />
            原文件按 UUID 存档、不做任何修改；相同内容的文件会自动识别为重复
          </p>
          <div class="dropzone__actions">
            <el-button type="primary" :disabled="isGuest()" @click="folderInput.click()">选择文件夹</el-button>
            <el-button :disabled="isGuest()" @click="fileInput.click()">选择 PDF / ZIP 文件</el-button>
          </div>
          <input
            ref="folderInput"
            class="hidden-input"
            type="file"
            webkitdirectory
            directory
            multiple
            accept="application/pdf,.pdf,.zip,application/zip"
            @change="onPickFolder"
          />
          <input
            ref="fileInput"
            class="hidden-input"
            type="file"
            multiple
            accept="application/pdf,.pdf,.zip,application/zip"
            @change="onPickFiles"
          />
        </div>

        <div class="toolbar" style="border: none; padding: 0 0 12px">
          <el-button type="primary" :loading="running" :disabled="isGuest() || (!counters.waiting && !counters.failed)" @click="start">
            开始上传（{{ counters.waiting + counters.failed }}）
          </el-button>
          <el-button :disabled="running || !counters.failed" @click="retryFailed">重试失败</el-button>
          <el-button :disabled="running" @click="clearFinished">清空已完成</el-button>
          <span class="spacer" />
          <span class="muted" style="font-size: 12.5px">
            等待 {{ counters.waiting }} · 成功 {{ counters.done }} · 重复 {{ counters.duplicated }} · 失败
            {{ counters.failed }}
          </span>
          <el-button :disabled="!counters.done" text type="primary" @click="router.push('/list')">去列表查看</el-button>
        </div>

        <el-table
          v-if="items.length"
          :data="items"
          :size="isMobile ? 'small' : 'default'"
          style="width: 100%"
          max-height="54vh"
        >
          <el-table-column prop="name" label="文件名" :min-width="isMobile ? 150 : 200" show-overflow-tooltip />
          <el-table-column v-if="!isMobile" prop="relPath" label="相对路径" min-width="220" show-overflow-tooltip />
          <el-table-column v-if="!isMobile" label="大小" width="96">
            <template #default="{ row }">{{ fmtSize(row.size) }}</template>
          </el-table-column>
          <el-table-column label="进度" :width="isMobile ? 110 : 150">
            <template #default="{ row }">
              <el-progress
                :percentage="row.percent"
                :status="row.status === 'failed' ? 'exception' : row.status === 'done' ? 'success' : undefined"
                :stroke-width="8"
              />
            </template>
          </el-table-column>
          <el-table-column label="状态" :width="isMobile ? 92 : 110">
            <template #default="{ row }">
              <el-tag :type="statusType[row.status]" size="small" effect="light">{{ statusText[row.status] }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="说明" :min-width="isMobile ? 120 : 200" show-overflow-tooltip>
            <template #default="{ row }">
              <span :style="{ color: row.status === 'failed' ? 'var(--bad)' : 'var(--muted)' }">
                {{ row.message || '-' }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="" width="70" fixed="right">
            <template #default="{ row }">
              <el-button v-if="row.status !== 'uploading'" link size="small" @click="removeItem(row)">移除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-empty v-else description="还没有选择文件" :image-size="80" />
      </div>
    </div>
  </div>
</template>
