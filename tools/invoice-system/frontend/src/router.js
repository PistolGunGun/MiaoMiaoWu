import { createRouter, createWebHashHistory } from 'vue-router'

// hash 路由：反代只转发 /invoice/ 一个入口，用 hash 可以避免刷新 404
const routes = [
  { path: '/', redirect: '/list' },
  { path: '/list', name: 'list', component: () => import('./views/List.vue') },
  { path: '/upload', name: 'upload', component: () => import('./views/Upload.vue') },
  { path: '/detail/:id', name: 'detail', component: () => import('./views/Detail.vue') },
  { path: '/customers', name: 'customers', component: () => import('./views/Customers.vue') },
]

export default createRouter({
  history: createWebHashHistory(),
  routes,
})
