import { defineStore } from 'pinia';

export const useTokenStore = defineStore('token', {
  state: () => ({
    tokenCount: 0,
  }),
  
  getters: {
    getTokenCount: (state) => state.tokenCount,
  },
  
  actions: {
    incrementToken() {
      this.tokenCount++;
      console.log(` 获得令牌！当前令牌数: ${this.tokenCount}`);
    },
    
    resetToken() {
      this.tokenCount = 0;
      console.log(' 令牌数已重置');
    },
  },
});
