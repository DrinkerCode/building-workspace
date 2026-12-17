import { createRouter, createWebHistory } from 'vue-router'
import IntroVideo from '../components/IntroVideo.vue'
import OutroVideo from '../components/OutroVideo.vue'
import PjyouxiVideo from '../components/PjyouxiVideo.vue'
import ZhuanChan from '../components/ZhuanChan.vue'
import ZhaoZhouqiao from '../components/ZhaoZhouqiao.vue'
import DaMingGong from '../components/DaMingGong.vue'
import DangDaiMinju from '../components/TangDaiMinju.vue'
import Pjyouxi from '../components/Pjyouxi.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'intro',
      component: IntroVideo
    },
    {
      path: '/outro',
      name: 'outro',
      component: OutroVideo
    },
    {
      path: '/pjyouxi-video',
      name: 'pjyouxi-video',
      component: PjyouxiVideo
    },
    {
      path: '/zhuanchan',
      name: 'zhuanchan',
      component: ZhuanChan
    },
    {
      path: '/zhaozhouqiao',
      name: 'zhaozhouqiao',
      component: ZhaoZhouqiao
    },
    {
      path: '/daminggong',
      name: 'daminggong',
      component: DaMingGong
    },
    {
      path: '/dangdaiminju',
      name: 'dangdaiminju',
      component: DangDaiMinju
    },
    {
      path: '/pjyouxi',
      name: 'pjyouxi',
      component: Pjyouxi
    }
  ],
})

export default router
