import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'

// 构建产物由后端 FastAPI 以静态目录形式托管（挂在 /invoice/ 反代路径下），
// 因此 base 必须用相对路径，index.html 里引用成了 ./assets/xxx.js，
// 浏览器会按 /invoice/assets/xxx.js 去请求，反代剥掉 /invoice 后正好命中后端 /assets。
export default defineConfig({
  base: './',
  plugins: [
    vue(),
    // Element Plus 按需引入：只打包实际用到的组件与样式，
    // 主包从 ~1.1MB 降到几百 KB，第一次打开不再长时间白屏解析
    AutoImport({ resolvers: [ElementPlusResolver()] }),
    Components({ resolvers: [ElementPlusResolver()] }),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 5490,
    proxy: {
      // 本地 npm run dev 时直接连后端，省去主站反代；
      // 身份头手工补一个管理员，仅本机调试用。
      '/api': {
        target: 'http://127.0.0.1:3490',
        changeOrigin: true,
        headers: { 'X-QS-User-Id': '1', 'X-QS-User-Name': 'dev', 'X-QS-User-Role': 'admin' },
      },
    },
  },
})
