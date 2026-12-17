<template>
  <div v-if="visible" class="game-dialog">
    <div class="dialog-container">
      <!-- NPC 形象 -->
      <div class="npc-avatar">
        <img :src="npcImage" :alt="npcName" class="avatar-image" />
      </div>
      
      <!-- 对话内容 -->
      <div class="dialog-content">
        <div class="dialog-header">
          <h3 class="npc-name">{{ npcName }}</h3>
        </div>
        <div class="dialog-text">{{ currentDialog.text }}</div>
        <div class="dialog-choices" v-if="currentDialog.choices && currentDialog.choices.length > 0">
          <button 
            v-for="(choice, index) in currentDialog.choices" 
            :key="index"
            @click="handleChoice(choice)"
            class="choice-button"
          >
            {{ choice.text }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';

// 组件属性
const props = defineProps({
  // 是否显示对话框
  visible: {
    type: Boolean,
    default: false
  },
  // NPC 名称
  npcName: {
    type: String,
    required: true
  },
  // NPC 图片路径
  npcImage: {
    type: String,
    required: true
  },
  // 对话内容数组
  dialogs: {
    type: Array,
    default: () => []
  }
});

// 组件事件
const emit = defineEmits(['close', 'choice-made']);

// 当前对话索引
const currentIndex = ref(0);

// 当前对话
const currentDialog = computed(() => {
  return props.dialogs[currentIndex.value] || { text: '', choices: [] };
});

// 是否是最后一个对话
const isLastDialog = computed(() => {
  return currentIndex.value >= props.dialogs.length - 1;
});

// 监听 visible 属性变化，重置对话
watch(() => props.visible, (newValue) => {
  if (newValue) {
    currentIndex.value = 0;
  }
});

// 处理选择
const handleChoice = (choice) => {
  emit('choice-made', choice);
  if (choice.nextIndex !== undefined) {
    currentIndex.value = choice.nextIndex;
  } else {
    nextDialog();
  }
};

// 下一个对话
const nextDialog = () => {
  if (isLastDialog.value) {
    emit('close');
  } else {
    currentIndex.value++;
  }
};
</script>

<style scoped>
.game-dialog {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 10000;
  padding: 20px;
  background: transparent;
  pointer-events: auto;
}

.dialog-container {
  display: flex;
  background: rgba(255, 255, 255, 0.3);
  border-radius: 12px;
  box-shadow: 0 -4px 20px rgba(0,0,0,0.3);
  max-width: 1200px;
  margin: 0 auto;
  overflow: hidden;
}

.npc-avatar {
  width: 180px;
  height: 180px;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
}

.avatar-image {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.dialog-content {
  flex: 1;
  padding: 30px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.npc-name {
  font-size: 1.5rem;
  font-weight: bold;
  color: #333;
  margin: 0;
}

.dialog-text {
  font-size: 1.3rem;
  line-height: 1.6;
  color: #555;
  min-height: 80px;
}

.dialog-choices {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 10px;
}

.choice-button {
  padding: 12px 20px;
  background: #f8f9fa;
  border: 1px solid #dee2e6;
  border-radius: 8px;
  font-size: 0.9rem;
  text-align: left;
  cursor: pointer;
  transition: all 0.2s ease;
}

.choice-button:hover {
  background: #e9ecef;
  border-color: #adb5bd;
  transform: translateY(-1px);
}

/* 响应式设计 */
@media (max-width: 768px) {
  .dialog-container {
    flex-direction: column;
    max-width: 100%;
  }
  
  .npc-avatar {
    width: 100%;
    height: 150px;
    border-right: none;
    border-bottom: 2px solid rgba(224, 224, 224, 0.3);
  }
  
  .dialog-content {
    padding: 20px;
  }
}
</style>