import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import { initTheme } from './theme'
// Element Plus 组件与样式走按需引入（vite.config.js 的 resolvers），
// 这里只额外补上显式调用的两个反馈组件样式。
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import './styles.css'

// 主题（经典 / ROG）来自主站，进入应用第一件事就是同步一次
initTheme()

const app = createApp(App)
app.use(router)
app.mount('#app')
