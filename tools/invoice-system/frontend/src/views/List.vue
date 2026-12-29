<script setup>
import { computed, onActivated, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { downloadOne, downloadZip, exportExcel, http } from '../api'
import { STATUS_MAP, fmtMoney, isGuest, isPending, statusLabel, store } from '../store'
import QsCheckbox from '../components/QsCheckbox.vue'

defineOptions({ name: 'InvoiceList' })

const router = useRouter()
const route = useRoute()

const rows = ref([])
const total = ref(0)
const loading = ref(false)
const options = ref({ types: [], biz_types: [], customers: [], sellers: [] })
// 勾选状态只记 id：重新查询/翻页后当前页勾选会清空，与原表格 selection 列的行为一致
const checkedIds = ref([])
const selected = computed(() => rows.value.filter((row) => checkedIds.value.includes(row.id)))
const allChecked = computed(() => rows.value.length > 0 && selected.value.length === rows.value.length)

function toggleRow(row, value) {
  if (value) {
    if (!checkedIds.value.includes(row.id)) checkedIds.value = [...checkedIds.value, row.id]
  } else {
    checkedIds.value = checkedIds.value.filter((id) => id !== row.id)
  }
}

function toggleAll(value) {
  checkedIds.value = value ? rows.value.map((row) => row.id) : []
}
const moving = ref('')
const movingBusy = ref(false)

// 默认最近上传优先；筛选条件留在这里，配合 keep-alive 返回列表时还原。
// buyer 支持从「客户统计」页带参数跳进来，直接看这个客户的全部发票。
const filters = reactive({
  kw: '',
  invoice_type: '',
  status: '',
  category: '',
  seller: '',
  buyer: String(route.query.buyer || ''),
  dateRange: null,
  amountMin: null,
  amountMax: null,
  uploadRange: null,
  sort: 'uploaded_at',
  order: 'desc',
  page: 1,
  pageSize: 20,
})

const statusOptions = Object.entries(STATUS_MAP)
  .filter(([, meta]) => !meta.hidden)
  .map(([value, meta]) => ({ value, label: meta.label }))

const anyFilter = computed(
  () =>
    !!(filters.kw || filters.invoice_type || filters.status || filters.category || filters.seller ||
      filters.buyer || filters.dateRange || filters.amountMin != null || filters.amountMax != null ||
      filters.uploadRange),
)

// 手机端：隐藏次要列、精简分页，避免要横向滑半屏才能点到操作按钮
const isMobile = ref(window.innerWidth <= 760)
const syncViewport = () => {
  isMobile.value = window.innerWidth <= 760
}
onMounted(() => window.addEventListener('resize', syncViewport))
onUnmounted(() => window.removeEventListener('resize', syncViewport))

/** 组装查询参数：空值一律不发，避免后端把空串当成筛选条件。 */function buildParams(withPaging = true) {
  const p = {}
  if (filters.kw.trim()) p.kw = filters.kw.trim()
  if (filters.invoice_type) p.invoice_type = filters.invoice_type
  if (filters.status) p.status_filter = filters.status
  if (filters.category) p.category = filters.category
  if (filters.seller.trim()) p.seller = filters.seller.trim()
  if (filters.buyer.trim()) p.buyer = filters.buyer.trim()
  if (filters.dateRange?.length === 2) {
    p.date_from = filters.dateRange[0]
    p.date_to = filters.dateRange[1]
  }
  if (filters.amountMin !== null && filters.amountMin !== '') p.amount_min = filters.amountMin
  if (filters.amountMax !== null && filters.amountMax !== '') p.amount_max = filters.amountMax
  if (filters.uploadRange?.length === 2) {
    p.upload_from = `${filters.uploadRange[0]} 00:00:00`
    p.upload_to = `${filters.uploadRange[1]} 23:59:59`
  }
  p.sort = filters.sort
  p.order = filters.order
  if (withPaging) {
    p.page = filters.page
    p.page_size = filters.pageSize
  }
  return p
}

async function load() {
  loading.value = true
  try {
    const { data } = await http.get('/invoices', { params: buildParams() })
    rows.value = data.items
    total.value = data.total
    checkedIds.value = []
  } finally {
    loading.value = false
  }
}

async function loadOptions() {
  try {
    const { data } = await http.get('/invoices/options')
    options.value = data
  } catch {
    /* 下拉候选失败不影响列表 */
  }
}

function search() {
  filters.page = 1
  load()
}

function reset() {
  Object.assign(filters, {
    kw: '',
    invoice_type: '',
    status: '',
    category: '',
    seller: '',
    buyer: '',
    dateRange: null,
    amountMin: null,
    amountMax: null,
    uploadRange: null,
    page: 1,
  })
  load()
}

function onSort({ prop, order }) {
  if (!prop || !order) {
    filters.sort = 'uploaded_at'
    filters.order = 'desc'
  } else {
    filters.sort = prop
    filters.order = order === 'ascending' ? 'asc' : 'desc'
  }
  load()
}

function openDetail(row) {
  router.push({ name: 'detail', params: { id: row.id }, query: filters.kw.trim() ? { kw: filters.kw.trim() } : {} })
}

async function changeCategory(row, value) {
  await http.patch(`/invoices/${row.id}`, { category: value })
  row.category = value
  row.category_manual = true
  ElMessage.success(`已改为「${value}」`)
}

async function removeOne(row) {
  await ElMessageBox.confirm(`删除后原始 PDF 也会一并移除，确认删除「${row.original_name}」？`, '删除发票', {
    type: 'warning',
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    // lockScroll 会改写 body 宽度并隐藏滚动条，表格的 ResizeObserver 随之重排，页面会抖一下
    lockScroll: false,
  })
  await http.delete(`/invoices/${row.id}`)
  ElMessage.success('已删除')
  load()
}

async function retry(row) {
  const { data } = await http.post(`/upload/${row.id}/retry`)
  if (data.ok) {
    ElMessage.success('已重新排队')
    load()
  } else {
    ElMessage.warning(data.message || '重试失败')
  }
}

async function batchDownload() {
  if (!selected.value.length) return ElMessage.warning('请先勾选发票')
  await downloadZip(selected.value.map((r) => r.id))
}

async function batchDelete() {
  if (!selected.value.length) return ElMessage.warning('请先勾选发票')
  await ElMessageBox.confirm(`确认删除选中的 ${selected.value.length} 张发票？`, '批量删除', {
    type: 'warning',
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    // 同上：不锁滚动，避免 body 宽度变化引起整页抽动
    lockScroll: false,
  })
  const { data } = await http.post('/invoices/batch-delete', selected.value.map((r) => r.id))
  ElMessage.success(`已删除 ${data.deleted} 张`)
  load()
}

async function batchMove() {
  if (!selected.value.length) return ElMessage.warning('请先勾选发票')
  if (!moving.value) return ElMessage.warning('请选择目标分类')
  movingBusy.value = true
  try {
    const { data } = await http.post('/categories/move', {
      ids: selected.value.map((r) => r.id),
      category: moving.value,
    })
    ElMessage.success(`已移动 ${data.moved} 张到「${moving.value}」`)
    load()
  } finally {
    movingBusy.value = false
  }
}

async function doExport() {
  await exportExcel(buildParams(false))
}

onActivated(() => {
  loadOptions()
  load()
})

// 从「客户统计」页点进来时带的 buyer 参数，同步到筛选并重新查询
watch(
  () => route.query.buyer,
  (value) => {
    const next = String(value || '')
    if (next === filters.buyer) return
    filters.buyer = next
    search()
  },
)

// 首次进入（keep-alive 首次激活也会触发 onActivated，这里只需兜底一次）
loadOptions()
load()
</script>

<template>
  <div>
    <div class="panel">
      <div class="panel__head">
        <span>筛选</span>
        <span class="spacer" />
        <el-button text size="small" @click="reset">重置</el-button>
      </div>

      <div class="filters">
        <div class="filter-item" style="grid-column: span 2">
          <label>关键词（文件名 / 发票号码 / 公司 / 备注 / 识别文字）</label>
          <el-input
            v-model="filters.kw"
            placeholder="输入关键词后回车搜索"
            clearable
            @keyup.enter="search"
            @clear="search"
          />
        </div>

        <div class="filter-item" style="grid-column: span 2">
          <label>客户（购买方）</label>
          <el-input v-model="filters.buyer" placeholder="客户名称关键词，回车搜索" clearable @keyup.enter="search" />
        </div>

        <div class="filter-item">
          <label>发票类型</label>
          <el-select v-model="filters.invoice_type" placeholder="全部" clearable @change="search">
            <el-option v-for="t in options.types" :key="t" :label="t" :value="t" />
          </el-select>
        </div>

        <div class="filter-item">
          <label>业务类型</label>
          <el-select v-model="filters.category" placeholder="全部" clearable @change="search">
            <el-option v-for="c in options.biz_types" :key="c" :label="c" :value="c" />
          </el-select>
        </div>

        <div class="filter-item">
          <label>识别状态</label>
          <el-select v-model="filters.status" placeholder="全部" clearable @change="search">
            <el-option v-for="opt in statusOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </div>

        <div class="filter-item">
          <label>我方主体（销售方）</label>
          <el-input v-model="filters.seller" placeholder="我方公司名称" clearable @keyup.enter="search" />
        </div>

        <!-- 日期范围选择器默认宽 350px，占一列会被挤变形，这里统一占两列 -->
        <div class="filter-item" style="grid-column: span 2">
          <label>开票日期</label>
          <el-date-picker
            v-model="filters.dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            start-placeholder="起"
            end-placeholder="止"
            @change="search"
          />
        </div>

        <div class="filter-item" style="grid-column: span 2">
          <label>上传时间</label>
          <el-date-picker
            v-model="filters.uploadRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            start-placeholder="起"
            end-placeholder="止"
            @change="search"
          />
        </div>

        <div class="filter-item" style="grid-column: span 2">
          <label>价税合计（元）</label>
          <div style="display: flex; gap: 6px">
            <el-input v-model="filters.amountMin" placeholder="最低" @keyup.enter="search" />
            <el-input v-model="filters.amountMax" placeholder="最高" @keyup.enter="search" />
          </div>
        </div>

        <!-- 主操作放最右：清空（次要）在左、搜索（主要）在右；
             清空按钮常显但无筛选条件时禁用，避免出现/消失导致布局跳动 -->
        <div class="filter-item filter-actions">
          <el-button :disabled="!anyFilter" @click="reset">清空条件</el-button>
          <el-button type="primary" @click="search">搜索</el-button>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="toolbar">
        <el-button type="primary" :disabled="isGuest()" @click="router.push('/upload')">上传发票</el-button>
        <el-button :disabled="isGuest() || !selected.length" @click="batchDownload">
          批量下载{{ selected.length ? `(${selected.length})` : '' }}
        </el-button>
        <el-button :disabled="isGuest()" @click="doExport">导出 Excel</el-button>

        <span class="spacer" />

        <el-select v-model="moving" placeholder="选择目标业务类型" style="width: 160px">
          <el-option v-for="c in options.biz_types" :key="c" :label="c" :value="c" />
        </el-select>
        <el-button :disabled="!selected.length || !moving" :loading="movingBusy" @click="batchMove">
          批量改类型
        </el-button>
        <el-button v-if="store.me.is_admin" type="danger" plain :disabled="!selected.length" @click="batchDelete">
          批量删除
        </el-button>
      </div>

      <el-table
        v-loading="loading"
        :data="rows"
        row-key="id"
        class="invoice-list"
        :size="isMobile ? 'small' : 'default'"
        style="width: 100%"
        @sort-change="onSort"
      >
        <el-table-column width="44" :resizable="false">
          <template #header>
            <QsCheckbox :model-value="allChecked" @update:model-value="toggleAll" />
          </template>
          <template #default="{ row }">
            <QsCheckbox
              :model-value="checkedIds.includes(row.id)"
              @update:model-value="(value) => toggleRow(row, value)"
            />
          </template>
        </el-table-column>
        <el-table-column prop="issue_date" label="开票日期" :min-width="isMobile ? 96 : 120" sortable="custom">
          <template #default="{ row }">{{ row.issue_date || (isPending(row.status) ? '识别中' : '-') }}</template>
        </el-table-column>
        <el-table-column
          prop="invoice_type"
          label="发票类型"
          :min-width="isMobile ? 118 : 132"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.invoice_type || (isPending(row.status) ? '识别中' : '-') }}</template>
        </el-table-column>
        <el-table-column
          prop="invoice_no"
          label="发票号码"
          :min-width="isMobile ? 128 : 178"
          sortable="custom"
          show-overflow-tooltip
        >
          <template #default="{ row }"><span class="mono">{{ isGuest() ? '****' : (row.invoice_no || (isPending(row.status) ? '识别中' : '-')) }}</span></template>
        </el-table-column>
        <!-- 天猫订单号来自文件名前缀（订单号_dzfp_…），上传时即写入，不依赖识别结果 -->
        <el-table-column
          v-if="!isMobile"
          prop="order_no"
          label="天猫订单号"
          min-width="164"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="{ row }"><span class="mono">{{ isGuest() ? '****' : (row.order_no || '-') }}</span></template>
        </el-table-column>
        <el-table-column
          prop="buyer_name"
          label="客户（购买方）"
          :min-width="isMobile ? 160 : 220"
          class-name="col-buyer"
        >
          <template #default="{ row }">{{ isGuest() ? '****' : (row.buyer_name || (isPending(row.status) ? '识别中' : '-')) }}</template>
        </el-table-column>
        <el-table-column
          v-if="!isMobile"
          prop="seller_name"
          label="我方主体"
          min-width="150"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ isGuest() ? '****' : (row.seller_name || (isPending(row.status) ? '识别中' : '-')) }}</template>
        </el-table-column>
        <el-table-column prop="total_amount" label="价税合计" width="112" align="right" sortable="custom">
          <template #default="{ row }">{{ isGuest() ? '****' : fmtMoney(row.total_amount) }}</template>
        </el-table-column>
        <el-table-column label="业务类型" :width="isMobile ? 104 : 120">
          <template #default="{ row }">
            <el-select
              :model-value="row.category"
              size="small"
              style="width: 100%"
              @change="(v) => changeCategory(row, v)"
            >
              <el-option v-for="c in options.biz_types" :key="c" :label="c" :value="c" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column prop="status" label="状态" width="88" sortable="custom">
          <template #default="{ row }">
            <el-tooltip :content="row.error || row.pending_fields || ''" :disabled="!row.error && !row.pending_fields">
              <el-tag :type="STATUS_MAP[row.status]?.type || 'info'" size="small" effect="light">
                {{ statusLabel(row.status) }}
              </el-tag>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column v-if="!isMobile" prop="uploaded_at" label="上传时间" width="144" sortable="custom">
          <template #default="{ row }">
            <span class="mono">{{ String(row.uploaded_at).replace('T', ' ').slice(0, 16) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="isMobile ? 136 : 180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openDetail(row)">查看</el-button>
            <el-button v-if="!isGuest()" link type="primary" size="small" @click="downloadOne(row.id, row.original_name)">下载</el-button>
            <el-button v-if="row.status === 'failed'" link type="warning" size="small" @click="retry(row)">重试</el-button>
            <!-- 删除会连原始 PDF 一起删，只给管理员 -->
            <el-button v-if="store.me.is_admin" link type="danger" size="small" @click="removeOne(row)">删除</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div style="padding: 34px 0; color: var(--muted)">
            {{ anyFilter ? '没有符合条件的发票' : '还没有发票，先去「上传发票」导入 PDF 吧' }}
          </div>
        </template>
      </el-table>

      <el-pagination
        v-model:current-page="filters.page"
        v-model:page-size="filters.pageSize"
        :total="total"
        :page-sizes="[20, 50, 100, 200]"
        :small="isMobile"
        :layout="isMobile ? 'prev, pager, next' : 'total, sizes, prev, pager, next, jumper'"
        background
        @current-change="load"
        @size-change="search"
      />
    </div>
  </div>
</template>
