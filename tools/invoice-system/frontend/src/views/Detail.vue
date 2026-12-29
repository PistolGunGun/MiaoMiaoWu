<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { API_BASE, downloadOne, http } from '../api'
import { MANUAL_STATUS_OPTIONS, STATUS_MAP, fmtMoney, fmtSize, isGuest, statusLabel } from '../store'

defineOptions({ name: 'InvoiceDetail' })

const route = useRoute()
const router = useRouter()

const detail = ref(null)
const loading = ref(false)
const saving = ref(false)
const tab = ref('fields')
const categories = ref([])
const audits = ref([])
const kw = computed(() => String(route.query.kw || '').trim())

const editable = [
  ['invoice_type', '发票类型'],
  ['invoice_code', '发票代码'],
  ['invoice_no', '发票号码'],
  ['order_no', '天猫订单号'],
  ['issue_date', '开票日期'],
  ['check_code', '校验码'],
  ['buyer_name', '购买方（客户）'],
  ['buyer_tax_id', '客户税号'],
  ['seller_name', '销售方（我方）'],
  ['seller_tax_id', '我方税号'],
  ['goods', '货物/服务名称'],
  ['amount', '金额'],
  ['tax_amount', '税额'],
  ['total_amount', '价税合计'],
  ['tax_rate', '税率'],
  ['remark', '备注'],
]

const pending = computed(() => new Set(String(detail.value?.pending_fields || '').split(',').filter(Boolean)))

// 游客（只读账号）看详情：字段位置保留，值统一打码，不能编辑
const MASK_KEYS = new Set([
  'invoice_code', 'invoice_no', 'order_no', 'check_code', 'buyer_name', 'buyer_tax_id',
  'seller_name', 'seller_tax_id', 'goods', 'amount', 'tax_amount', 'total_amount',
  'tax_rate', 'remark',
])

function cellText(key) {
  if (!detail.value) return ''
  if (isGuest() && MASK_KEYS.has(key)) return '****'
  if (key === 'buyer_tax_id') return detail.value.buyer_is_person ? detail.value.buyer_tax_display : (detail.value.buyer_tax_id ?? '')
  return detail.value[key] ?? ''
}

function onCellInput(key, value) {
  if (!detail.value || isGuest()) return
  detail.value[key] = value
}

const pdfUrl = computed(() => (detail.value ? `${API_BASE}/invoices/${detail.value.id}/file` : ''))

// 用按钮 + window.open 代替 <a href>：悬停时不会在状态栏露出文件地址
function openPdf() {
  if (pdfUrl.value) window.open(pdfUrl.value, '_blank', 'noopener')
}

async function load() {
  loading.value = true
  try {
    const { data } = await http.get(`/invoices/${route.params.id}`, { params: kw.value ? { kw: kw.value } : {} })
    detail.value = data
    const [opts, log] = await Promise.all([
      http.get('/invoices/options'),
      http.get(`/invoices/${data.id}/audit`),
    ])
    categories.value = opts.data.categories
    audits.value = log.data
  } catch {
    detail.value = null
  } finally {
    loading.value = false
  }
}

function moneyText(value) {
  if (value === null || value === undefined || value === '') return ''
  const text = fmtMoney(value)
  return text === '-' ? '' : text
}

/** 识别文字上方的关键参数速览：字段 → 值，逐项可复制。 */
const ocrParams = computed(() => {
  const d = detail.value
  if (!d) return []
  const items = [
    { label: '发票号码', value: d.invoice_no || '', mono: true },
    { label: '发票代码', value: d.invoice_code || '', mono: true },
    { label: '开票日期', value: d.issue_date || '' },
    { label: '发票类型', value: d.invoice_type || '' },
    { label: '天猫订单号', value: d.order_no || '', mono: true },
    { label: '购买方', value: d.buyer_name || '' },
    {
      label: '购买方税号',
      value: d.buyer_is_person ? d.buyer_tax_display || '' : d.buyer_tax_id || '',
      mono: true,
    },
    { label: '销售方', value: d.seller_name || '' },
    { label: '销售方税号', value: d.seller_tax_id || '', mono: true },
    { label: '项目名称', value: d.goods || '' },
    { label: '价税合计', value: moneyText(d.total_amount), mono: true },
    { label: '金额', value: moneyText(d.amount), mono: true },
    { label: '税额', value: moneyText(d.tax_amount), mono: true },
    { label: '税率', value: d.tax_rate || '', mono: true },
    { label: '校验码', value: d.check_code || '', mono: true },
    { label: '备注', value: d.remark || '' },
  ]
  return items.filter((item) => String(item.value ?? '').trim() !== '')
})

async function copyToClipboard(text, label = '') {
  const value = String(text ?? '')
  if (!value.trim()) return ElMessage.warning('没有可复制的内容')
  let ok = false
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) {
    try {
      const area = document.createElement('textarea')
      area.value = value
      area.setAttribute('readonly', '')
      area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.appendChild(area)
      area.select()
      ok = document.execCommand('copy')
      area.remove()
    } catch {
      ok = false
    }
  }
  if (ok) ElMessage.success(label ? `已复制${label}` : '已复制')
  else ElMessage.warning('复制失败，请手动选中文字复制')
}

async function save() {
  const payload = {}
  for (const [key] of editable) {
    const value = detail.value[key]
    if (key === 'issue_date') payload[key] = value || null
    else if (key === 'amount' || key === 'tax_amount' || key === 'total_amount') {
      payload[key] = value === '' || value === null || value === undefined ? null : Number(value)
    } else payload[key] = value ?? ''
  }
  saving.value = true
  try {
    const { data } = await http.patch(`/invoices/${detail.value.id}`, payload)
    detail.value = { ...detail.value, ...data }
    ElMessage.success('已保存')
    await load()
  } finally {
    saving.value = false
  }
}

async function changeCategory(value) {
  const { data } = await http.patch(`/invoices/${detail.value.id}`, { category: value })
  detail.value.category = data.category
  detail.value.category_manual = true
  ElMessage.success(`分类已改为「${value}」`)
}

async function toggleReviewed(value) {
  const { data } = await http.patch(`/invoices/${detail.value.id}`, { reviewed: value })
  detail.value.reviewed = data.reviewed
  ElMessage.success(data.reviewed ? '已标记为已核对' : '已取消核对标记')
}

async function changeStatus(value) {
  if (value === detail.value.status) return
  if (value === 'red_flush') {
    try {
      await ElMessageBox.confirm(
        '「已冲红」是终态，标记后这张票在本系统里不再参与后续统计。确认？',
        '标记已冲红',
        { type: 'warning', confirmButtonText: '确认标记', cancelButtonText: '取消', lockScroll: false },
      )
    } catch {
      return
    }
  }
  const { data } = await http.patch(`/invoices/${detail.value.id}`, { status: value })
  detail.value.status = data.status
  detail.value.pending_fields = data.pending_fields
  detail.value.error = data.error
  ElMessage.success(`状态已改为「${statusLabel(data.status)}」`)
}

async function remove() {
  await ElMessageBox.confirm('删除后原始 PDF 也会一并移除，确认删除？', '删除发票', {
    type: 'warning',
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    // 与列表一致：不锁滚动，避免 body 宽度被改写导致页面抽动
    lockScroll: false,
  })
  await http.delete(`/invoices/${detail.value.id}`)
  ElMessage.success('已删除')
  router.push('/list')
}

watch(() => route.params.id, load)
onMounted(load)
</script>

<template>
  <div v-loading="loading">
    <div class="toolbar" style="padding: 0 0 12px">
      <el-button text @click="router.push('/list')">← 返回列表</el-button>
      <template v-if="detail">
        <el-tag :type="STATUS_MAP[detail.status]?.type || 'info'" effect="light">
          {{ statusLabel(detail.status) }}
        </el-tag>
        <el-select
          v-if="!isGuest()"
          :model-value="detail.status"
          size="small"
          style="width: 120px"
          @change="changeStatus"
        >
          <el-option
            v-for="opt in MANUAL_STATUS_OPTIONS"
            :key="opt.value"
            :value="opt.value"
            :label="opt.label"
          />
        </el-select>
        <el-tag v-if="detail.reviewed" type="success" effect="plain">已核对</el-tag>
        <span class="mono muted ellipsis" style="max-width: 42vw">{{ detail.original_name }}</span>
      </template>
      <span class="spacer" />
      <template v-if="detail">
        <el-button :disabled="isGuest()" @click="downloadOne(detail.id, detail.original_name)">下载原始 PDF</el-button>
        <el-button :disabled="isGuest()" @click="router.push('/upload')">继续上传</el-button>
        <el-button type="danger" plain :disabled="isGuest()" @click="remove">删除</el-button>
      </template>
    </div>

    <el-empty v-if="!loading && !detail" description="发票不存在或无权查看" />

    <div v-if="detail" class="detail-grid">
      <!-- 左：原始 PDF 预览 -->
      <div class="panel">
        <div class="panel__head">
          <span>原始文件</span>
          <span class="spacer" />
          <button v-if="!isGuest()" type="button" class="pdf-open" @click="openPdf">新窗口打开</button>
        </div>
        <iframe v-if="!isGuest()" :src="pdfUrl" class="pdf-frame" title="发票预览" />
        <div v-else class="pdf-locked">游客不可查看发票原件</div>
        <div class="pdf-hint muted">
          预览区空白？部分浏览器或内嵌环境（如某些 WebView）不加载内置 PDF 阅读器，
          请用右上角「新窗口打开」或「下载原始 PDF」查看。
        </div>
      </div>

      <!-- 右：结构化字段 / 识别文字 / 文件信息 -->
      <div class="panel">
        <div class="panel__head">
          <span>识别结果</span>
          <span class="spacer" />
          <el-select
            :model-value="detail.category"
            size="small"
            style="width: 130px"
            :disabled="isGuest()"
            @change="changeCategory"
          >
            <el-option v-for="c in categories" :key="c" :label="c" :value="c" />
          </el-select>
          <el-switch
            :model-value="detail.reviewed"
            size="small"
            inline-prompt
            active-text="已核对"
            inactive-text="待核对"
            :disabled="isGuest()"
            @change="toggleReviewed"
          />
        </div>

        <div class="panel__body">
          <el-alert
            v-if="detail.status === 'failed' && detail.error"
            :title="`处理失败：${detail.error}`"
            type="error"
            :closable="false"
            show-icon
            style="margin-bottom: 12px"
          />
          <el-alert
            v-else-if="detail.status === 'duplicated' && detail.error"
            :title="detail.error"
            type="info"
            :closable="false"
            show-icon
            style="margin-bottom: 12px"
          />
          <el-alert
            v-else-if="detail.error"
            :title="detail.error"
            type="warning"
            :closable="false"
            show-icon
            style="margin-bottom: 12px"
          />
          <el-alert
            v-else-if="detail.pending_fields"
            :title="`以下字段未识别到或前后不一致，请人工确认：${detail.pending_fields}`"
            type="warning"
            :closable="false"
            show-icon
            style="margin-bottom: 12px"
          />

          <el-tabs v-model="tab">
            <el-tab-pane label="结构化字段" name="fields">
              <div class="field-grid">
                <div
                  v-for="[key, label] in editable"
                  :key="key"
                  class="field"
                  :class="{ 'is-pending': pending.has(label) }"
                >
                  <label>{{ label }}</label>
                  <el-date-picker
                    v-if="key === 'issue_date'"
                    :model-value="detail[key]"
                    type="date"
                    value-format="YYYY-MM-DD"
                    placeholder="未识别"
                    :disabled="isGuest()"
                    style="width: 100%"
                    @update:model-value="(v) => onCellInput(key, v)"
                  />
                  <el-input
                    v-else-if="key !== 'buyer_tax_id' || !detail.buyer_is_person"
                    :model-value="cellText(key)"
                    placeholder="未识别"
                    :disabled="isGuest()"
                    @update:model-value="(v) => onCellInput(key, v)"
                  />
                  <div v-else class="field-static" title="个人抬头无需税号">{{ cellText(key) }}</div>
                </div>
              </div>
              <div style="margin-top: 14px; display: flex; gap: 8px">
                <el-button type="primary" :loading="saving" :disabled="isGuest()" @click="save">保存修改</el-button>
                <el-button @click="load">放弃修改</el-button>
              </div>
            </el-tab-pane>

            <el-tab-pane :label="`识别文字（${detail.page_count || detail.pages.length} 页）`" name="text">
              <div v-if="isGuest()" class="muted" style="font-size: 12.5px; padding: 8px 0">
                游客不可查看识别文字（含客户名称、税号、金额等信息）
              </div>
              <template v-else>
                <div v-if="ocrParams.length" class="ocr-params">
                  <div class="ocr-section-head">
                    <span class="ocr-section-title">关键参数</span>
                    <span class="ocr-section-tip">按字段定位，点右侧「复制」直接取用</span>
                  </div>
                  <div class="ocr-param-grid">
                    <div v-for="item in ocrParams" :key="item.label" class="ocr-param">
                      <span class="ocr-param__label">{{ item.label }}</span>
                      <span class="ocr-param__value" :class="{ mono: item.mono }">{{ item.value }}</span>
                      <button
                        type="button"
                        class="ocr-param__copy"
                        :title="`复制${item.label}`"
                        @click="copyToClipboard(item.value, item.label)"
                      >
                        复制
                      </button>
                    </div>
                  </div>
                </div>
                <el-empty v-else description="没有识别到可用的关键参数" :image-size="70" />
              </template>
            </el-tab-pane>

            <el-tab-pane label="文件与记录" name="info">
              <dl class="kv">
                <dt>识别状态</dt>
                <dd>{{ statusLabel(detail.status) }}</dd>
                <dt>文字来源</dt>
                <dd>
                  {{
                    { text: 'PDF 文本层', ocr: 'OCR 识别', mix: '文本层 + OCR 补充', none: '无文本' }[
                      detail.text_source
                    ] || '-'
                  }}
                </dd>
                <dt>OCR 置信度</dt>
                <dd>{{ detail.ocr_confidence != null ? `${(detail.ocr_confidence * 100).toFixed(1)}%` : '-' }}</dd>
                <dt>页数</dt>
                <dd>{{ detail.page_count || '-' }}</dd>
                <dt>文件大小</dt>
                <dd>{{ fmtSize(detail.size) }}</dd>
                <dt>原始文件名</dt>
                <dd>{{ detail.original_name }}</dd>
                <dt>来源文件夹</dt>
                <dd>{{ detail.rel_path || '-' }}</dd>
                <dt>存储路径</dt>
                <dd class="mono">{{ detail.storage_path || '-' }}</dd>
                <dt>SHA-256</dt>
                <dd class="mono">{{ detail.sha256 }}</dd>
                <dt>业务类型</dt>
                <dd>{{ detail.category }}（{{ detail.category_manual ? '人工指定' : '自动判定' }}）</dd>
                <dt>上传人</dt>
                <dd>{{ detail.owner_name || '-' }}（ID {{ detail.owner_id }}）</dd>
                <dt>上传时间</dt>
                <dd>{{ String(detail.uploaded_at).replace('T', ' ').slice(0, 19) }}</dd>
                <dt>处理完成</dt>
                <dd>{{ detail.processed_at ? String(detail.processed_at).replace('T', ' ').slice(0, 19) : '-' }}</dd>
                <dt>价税合计</dt>
                <dd>{{ isGuest() ? '****' : fmtMoney(detail.total_amount) }}</dd>
              </dl>

              <div class="muted" style="font-size: 12px; margin: 16px 0 6px">操作记录</div>
              <el-timeline v-if="audits.length">
                <el-timeline-item
                  v-for="(a, i) in audits"
                  :key="i"
                  :timestamp="a.created_at"
                  placement="top"
                >
                  <span style="font-size: 13px">{{ a.detail || a.action }}</span>
                  <span class="muted" style="font-size: 12px"> · {{ a.user_name || '系统' }}</span>
                </el-timeline-item>
              </el-timeline>
              <div v-else class="muted" style="font-size: 12.5px">暂无记录</div>
            </el-tab-pane>
          </el-tabs>
        </div>
      </div>
    </div>
  </div>
</template>
