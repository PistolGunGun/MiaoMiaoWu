<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { loadMe, store } from './store'

const route = useRoute()
const showHelp = ref(false)

// 分段控件（与主站「库存曲线」的按分类/按物料一致）：用一个滑动滑块跟随当前页签。
// 动画用 Web Animations API 显式驱动：不依赖 CSS transition 的启停时机，
// 切换页签时列表渲染占住主线程也不会把滑动吃掉。
const tabsEl = ref(null)
const thumbEl = ref(null)
const thumb = ref({ left: 0, width: 0 })
const thumbStyle = computed(() => ({
  width: thumb.value.width + 'px',
  transform: `translateX(${thumb.value.left}px)`,
}))

function moveThumb(left, width, animate) {
  const from = thumb.value.left
  thumb.value = { left, width }
  if (!animate || from === left || !thumbEl.value) return
  thumbEl.value.animate(
    [{ transform: `translateX(${from}px)` }, { transform: `translateX(${left}px)` }],
    { duration: 260, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
  )
}

function syncThumb(animate) {
  const active = tabsEl.value && tabsEl.value.querySelector('.app-tab.is-active')
  if (!active) return
  moveThumb(active.offsetLeft, active.offsetWidth, animate)
}

// 缓存每个按钮的位置：切页签时先启动滑块动画，再渲染列表，
// 动画在合成层跑，不会被表格渲染拖住
const tabRects = ref([])
function measureTabs() {
  if (!tabsEl.value) return
  tabRects.value = Array.from(tabsEl.value.querySelectorAll('.app-tab')).map((el) => ({
    left: el.offsetLeft,
    width: el.offsetWidth,
  }))
}

onMounted(() => {
  loadMe()
  nextTick(() => {
    measureTabs()
    syncThumb(false)
  })
  // 中文字体加载完成后按钮宽度会变，静默对齐一次（不动画）
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { measureTabs(); syncThumb(false) })
  }
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => window.removeEventListener('resize', onResize))
function onResize() {
  measureTabs()
  syncThumb(false)
}

watch(() => route.path, (path) => {
  // 同步定位（不等 DOM 更新）：滑块动画先跑，列表渲染在动画期间进行
  const idx = tabs.findIndex((t) => t.to === path)
  const rect = tabRects.value[idx]
  if (rect) moveThumb(rect.left, rect.width, true)
  else nextTick(() => { measureTabs(); syncThumb(false) })
})

const tabs = [
  { to: '/list', label: '发票列表' },
  { to: '/upload', label: '上传发票' },
  { to: '/customers', label: '客户统计' },
]
</script>

<template>
  <el-config-provider :locale="zhCn">
    <div class="app">
      <header class="app-head">
        <nav class="app-tabs" ref="tabsEl">
          <span class="app-seg-thumb" ref="thumbEl" :style="thumbStyle" aria-hidden="true"></span>
          <!-- 不用 RouterLink 的 <a href>：避免悬停时状态栏露出入口地址；点击仍走 vue-router -->
          <RouterLink v-for="t in tabs" :key="t.to" :to="t.to" custom v-slot="{ navigate, isActive }">
            <span class="app-tab" :class="{ 'is-active': isActive }" @click="navigate">{{ t.label }}</span>
          </RouterLink>
        </nav>

        <button class="app-help" type="button" title="使用说明" @click="showHelp = true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"></circle>
            <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5"></path>
            <line x1="12" y1="18" x2="12.01" y2="18"></line>
          </svg>
          使用说明
        </button>
      </header>

      <main class="app-main">
        <RouterView v-slot="{ Component }">
          <KeepAlive :include="['InvoiceList', 'InvoiceCustomers', 'InvoiceUpload']">
            <component :is="Component" :key="route.name === 'detail' ? route.fullPath : undefined" />
          </KeepAlive>
        </RouterView>
      </main>

      <el-dialog v-model="showHelp" title="发票管理 使用说明" width="560px" top="6vh" class="help-dialog" :close-on-click-modal="true">
        <div class="help-body">
          <section>
            <h3>基本流程</h3>
            <ol>
              <li>在「上传发票」中选择 PDF 文件、文件夹或 zip 压缩包</li>
              <li>系统自动 OCR 识别（约 2–15 秒/张），完成后加入列表</li>
              <li>在「发票列表」按开票日期、客户、发票类型、状态筛选查看</li>
              <li>进入详情页补全或修正识别字段，支持手工修改</li>
              <li>可批量标记已完成、已冲红，或导出 Excel</li>
            </ol>
          </section>

          <section>
            <h3>天猫订单号</h3>
            <p>从 PDF <b>文件名</b> 自动提取（不读文件内容）：</p>
            <ul>
              <li>文件名第一段是 16–19 位纯数字 → 作为天猫订单号</li>
              <li>文件名第一段是 11 位 <code>1XXXXXXXXX</code> 手机号 → 也录入</li>
              <li>旧格式（<code>dzfp_…</code>）第一段不是数字，留空</li>
            </ul>
            <p>识别失败时可在详情页手工补录；重复上传同一 PDF 时会自动补到原票。</p>
          </section>

          <section>
            <h3>状态说明</h3>
            <ul>
              <li><span class="tag tag-warn">待核对</span>：OCR 漏识别部分字段，建议检查后手动补全</li>
              <li><span class="tag tag-info">重复</span>：库内已有相同发票，可任选一份保留</li>
              <li><span class="tag tag-ok">已完成</span>：识别正常</li>
              <li><span class="tag tag-danger">已冲红</span> / <span class="tag tag-danger">失败</span>：可在详情页工具栏切换</li>
            </ul>
          </section>

          <section>
            <h3>快捷小技巧</h3>
            <ul>
              <li>搜索框支持模糊匹配：关键词会同时命中客户名、发票号码、天猫订单号、我方主体</li>
              <li>按住 <kbd>Alt</kbd> + 滚轮可横向滚动列表列</li>
              <li>详情页右侧「字段状态」列出全部为空的字段，逐个补完即可</li>
              <li>批量模式可一次勾选多张票，批量改状态或导出</li>
            </ul>
          </section>
        </div>
      </el-dialog>
    </div>
  </el-config-provider>
</template>
