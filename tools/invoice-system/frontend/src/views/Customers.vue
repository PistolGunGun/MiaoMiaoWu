<script setup>
import { computed, nextTick, onActivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { http } from '../api'
import { fmtMoney, isGuest } from '../store'

defineOptions({ name: 'InvoiceCustomers' })

const router = useRouter()

const stats = ref([])
const bizStats = ref([])
const keyword = ref('')
const sortBy = ref('count')
const loading = ref(false)

// 分段控件滑块（与主 App.vue 的页签滑块动效一致：Web Animations API 驱动 transform，260ms，cubic-bezier(0.22,0.61,0.36,1)）
const sortSegEl = ref(null)
const sortThumbEl = ref(null)
const sortThumb = ref({ left: 0, width: 0 })
const sortThumbStyle = computed(() => ({
  width: sortThumb.value.width + 'px',
  transform: `translateX(${sortThumb.value.left}px)`,
}))

function moveSortThumb(left, width, animate) {
  const from = sortThumb.value.left
  sortThumb.value = { left, width }
  if (!animate || from === left || !sortThumbEl.value) return
  sortThumbEl.value.animate(
    [{ transform: `translateX(${from}px)` }, { transform: `translateX(${left}px)` }],
    { duration: 260, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
  )
}

function syncSortThumb(animate) {
  if (!sortSegEl.value) return
  const idx = sortOptions.findIndex((o) => o.value === sortBy.value)
  if (idx < 0) return
  const btns = sortSegEl.value.querySelectorAll('.sort-btn')
  const btn = btns[idx]
  if (!btn) return
  moveSortThumb(btn.offsetLeft, btn.offsetWidth, animate)
}

const sortOptions = [
  { value: 'count', label: '按张数' },
  { value: 'amount', label: '按金额' },
  { value: 'recent', label: '按最近开票' },
]

watch(sortBy, () => { syncSortThumb(true) })

// 手机端隐藏税号列，避免横向滚动半屏才能看到金额和「查看发票」
const isMobile = ref(window.innerWidth <= 760)
const syncViewport = () => {
  isMobile.value = window.innerWidth <= 760
  syncSortThumb(false)
}
onMounted(() => {
  window.addEventListener('resize', syncViewport)
  nextTick(() => syncSortThumb(false))
})
onUnmounted(() => window.removeEventListener('resize', syncViewport))

// 客户名/税号模糊过滤（数据量在几百个客户内，前端过滤即可，点一次就响应）
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  let list = stats.value
  if (kw) list = list.filter((s) => s.name.toLowerCase().includes(kw) || (s.tax_display || s.tax_id).toLowerCase().includes(kw))
  const sorted = [...list]
  if (sortBy.value === 'amount') sorted.sort((a, b) => b.total_amount - a.total_amount)
  else if (sortBy.value === 'recent') sorted.sort((a, b) => String(b.last_issue_date || '').localeCompare(String(a.last_issue_date || '')))
  else sorted.sort((a, b) => b.count - a.count)
  return sorted
})

const totals = computed(() => ({
  customers: stats.value.filter((s) => s.name !== '未识别客户').length,
  invoices: stats.value.reduce((sum, s) => sum + s.count, 0),
  amount: stats.value.reduce((sum, s) => sum + s.total_amount, 0),
}))

async function load() {
  loading.value = true
  try {
    const [customers, biz] = await Promise.all([http.get('/customers/stats'), http.get('/categories/stats')])
    stats.value = customers.data
    bizStats.value = biz.data
  } finally {
    loading.value = false
  }
}

function openCustomer(row) {
  if (row.name === '未识别客户') {
    router.push({ name: 'list' })
    return
  }
  // 回列表页并按客户过滤，列表页会监听 query.buyer 自动查询
  router.push({ name: 'list', query: { buyer: row.name } })
}

onActivated(load)
load()
</script>

<style scoped>
/* 分段控件：与主 App.vue 的页签分段控件动效一致（Web Animations API 驱动滑块 transform，260ms cubic-bezier(0.22,0.61,0.36,1)）
   UI 外观保持原 Uiverse.io slimy-warthog-37 风格（灰边框 + 品牌色选中态），仅切换动效改为滑块整体滑动 */
.sort-seg {
  position: relative;
  display: inline-flex;
  align-items: center;
  margin-top: 2px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background-color: var(--panel);
  padding: 1px;
  gap: 0;
}

/* 滑块：外观与原选中态 span 一致（品牌色背景+边框+圆角），动画由 Web Animations API 驱动 */
.sort-seg-thumb {
  position: absolute;
  top: 1px;
  left: 0;
  height: calc(100% - 2px);
  background-color: var(--brand-soft);
  border: 1px solid var(--brand);
  border-radius: 4px;
  pointer-events: none;
  will-change: transform;
  box-sizing: border-box;
}

.sort-btn {
  position: relative;
  z-index: 1;
  display: block;
  cursor: pointer;
  background: transparent;
  border: none;
  padding: 5px 14px; /* 比原 span 多 1px 抵消滑块边框占的 1px 视觉差 */
  margin: 0 1px;
  letter-spacing: 0.02em;
  color: var(--ink-2);
  text-align: center;
  font-size: 12.5px;
  font-weight: 500;
  transition: color 0.22s ease;
  white-space: nowrap;
  font-family: inherit;
}

.sort-btn:first-child {
  margin-left: 0;
}

.sort-btn:last-child {
  margin-right: 0;
}

.sort-btn:hover {
  color: var(--brand);
}

.sort-btn.is-active {
  color: var(--brand);
}

.sort-btn:focus-visible {
  outline: 2px solid var(--brand-soft);
  outline-offset: 1px;
  border-radius: 4px;
}
</style>

<template>
  <div>
    <div class="panel">
      <div class="panel__head">
        <span>客户概览</span>
        <span class="spacer" />
        <span class="muted" style="font-weight: 400">
          {{ totals.customers }} 个客户 · 共 {{ totals.invoices }} 张 · 累计 ¥{{ fmtMoney(totals.amount) }}
        </span>
      </div>
      <div class="panel__body">
        <div class="stat-grid">
          <div v-for="b in bizStats" :key="b.category" class="stat-card" style="cursor: default">
            <div class="stat-card__name">
              <span>业务类型 · {{ b.category }}</span>
            </div>
            <div class="stat-card__count">{{ b.count }}</div>
            <div class="stat-card__amount">¥{{ fmtMoney(b.total_amount) }}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel__head">
        <span>按客户统计（点击查看该客户的全部发票）</span>
        <span class="spacer" />
        <el-input
          v-model="keyword"
          placeholder="搜索客户名称 / 税号"
          clearable
          size="small"
          style="width: 220px"
        />
        <div class="sort-seg" role="radiogroup" aria-label="客户排序方式" ref="sortSegEl">
          <span class="sort-seg-thumb" ref="sortThumbEl" :style="sortThumbStyle" aria-hidden="true"></span>
          <button
            v-for="opt in sortOptions"
            :key="opt.value"
            type="button"
            class="sort-btn"
            :class="{ 'is-active': sortBy === opt.value }"
            :aria-pressed="sortBy === opt.value"
            @click="sortBy = opt.value"
          >{{ opt.label }}</button>
        </div>
      </div>

      <el-table v-loading="loading" :data="filtered" :size="isMobile ? 'small' : 'default'" style="width: 100%">
        <el-table-column prop="name" label="客户名称" :min-width="isMobile ? 150 : 240" show-overflow-tooltip>
          <template #default="{ row }">
            <span :class="{ muted: row.name === '未识别客户' }">{{ isGuest() ? '****' : row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!isMobile" prop="tax_display" label="客户税号" min-width="200">
          <template #default="{ row }">
            <span :class="{ mono: row.tax_display !== '个人发票' }">{{ isGuest() ? '****' : (row.tax_display || '-') }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="count" label="发票张数" :width="isMobile ? 84 : 110" align="right" />
        <el-table-column label="累计金额" :width="isMobile ? 112 : 140" align="right">
          <template #default="{ row }">{{ isGuest() ? '****' : `¥${fmtMoney(row.total_amount)}` }}</template>
        </el-table-column>
        <el-table-column v-if="!isMobile" label="最近开票" width="130">
          <template #default="{ row }">{{ row.last_issue_date || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" :width="isMobile ? 96 : 110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openCustomer(row)">查看发票</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div style="padding: 34px 0; color: var(--muted)">
            {{ keyword ? '没有匹配的客户' : '还没有识别出客户的发票，先去上传吧' }}
          </div>
        </template>
      </el-table>
    </div>
  </div>
</template>
