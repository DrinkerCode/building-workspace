<template>
  <div class="ai-wenda-container">
    <div class="header">
      <h2>古建知识问答</h2>
    </div>

    <!-- 聊天记录展示区 -->
    <div class="chat-box" ref="chatBox">
      <div
        v-for="(msg, index) in messages"
        :key="index"
        :class="['message-wrapper', msg.role]"
      >
        <img
          :src="msg.role === 'ai' ? '/photo/2-3-0.png' : '/photo/0-0.png'"
          class="avatar"
          :alt="msg.role === 'ai' ? 'AI' : '用户'"
        />
        <div class="bubble">
          <div class="text" v-html="formatText(msg.text)"></div>
        </div>
      </div>
    </div>

    <!-- 底部状态与控制区 -->
    <div class="controls">
      <button v-if="!isStarted" class="start-btn" @click="startGame">
        点击开始语音答题
      </button>

      <div v-else class="status-bar">
        <div v-if="isSpeaking" class="status speaking">
          <span class="wave"></span> 江琢予正在说话...
        </div>
        <div v-else-if="isListening" class="status listening">
          <span class="pulse"></span> 请回答 (正在聆听...)
        </div>
        <div v-else class="status thinking">
          思考...
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, nextTick, onUnmounted } from 'vue';

const emit = defineEmits(['close']);

// --- 数据区 ---
const questions =[
  {
    text: "第一题：按法式规定，梁之广分为三分，厚度取几分？\nA. 一分\nB. 二分\nC. 三分\nD. 不固定",
    voiceText: "第一题。按法式规定，梁之广分为三分，厚度取几分？ A， 一分。 B， 二分。 C， 三分。 D， 不固定。 请回答。",
    answer: "B",
    keywords:["B", "b", "二分", "2分", "第二"]
  },
  {
    text: "第二题：若梁木尺寸偏小，法式要求如何处理？\nA. 裁减改小\nB. 缴贴令大\nC. 替换新材料\nD. 剜刻修改",
    voiceText: "第二题。若梁木尺寸偏小，法式要求如何处理？ A， 裁减改小。 B， 缴贴令大。 C， 替换新材料。 D， 剜刻修改。 请回答。",
    answer: "B",
    keywords:["B", "b", "缴贴令大", "贴", "大"]
  },
  {
    text: "第三题：唐代普通民居的主体结构，主要依靠何种方式承重、榫卯相连？\nA. 砖墙承重\nB. 柱梁抬梁式构架\nC. 全凭铁钉固定\nD. 石料承重",
    voiceText: "第三题。唐代普通民居的主体结构，主要依靠何种方式承重，榫卯相连？ A， 砖墙承重。 B， 柱梁抬梁式构架。 C， 全凭铁钉固定。 D， 石料承重。 请回答。",
    answer: "B",
    keywords:["B", "b", "柱梁", "抬梁式", "抬梁"]
  }
];

// --- 状态区 ---
const isStarted = ref(false);
const isSpeaking = ref(false);
const isListening = ref(false);
const messages = ref([]);
const currentIndex = ref(0);
const attempts = ref(0);
const chatBox = ref(null);

let recognition = null;
let bestVoice = null;

// --- 获取并指定“晓晓”声音 ---
const loadBestVoice = () => {
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return;
  bestVoice = voices.find(v => v.name === 'Microsoft 晓晓 Online (Natural) - Chinese (Mandarin, Simplified)');
  if (!bestVoice) bestVoice = voices.find(v => (v.name.includes('晓晓') || v.name.includes('Xiaoxiao')) && v.name.includes('Natural'));
  if (!bestVoice) bestVoice = voices.find(v => v.lang.includes('zh') && v.name.includes('Natural'));
  if (!bestVoice) bestVoice = voices.find(v => v.lang.includes('zh'));
};

onMounted(() => {
  if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = loadBestVoice;
    loadBestVoice();
  }

  // 延时1秒后自动开始答题
  setTimeout(() => {
    startGame();
  }, 1000);
});

// --- 请求麦克风权限 ---
const requestMicrophonePermission = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // 获取到权限后立刻释放流，这只是为了触发浏览器的授权弹窗
    stream.getTracks().forEach(track => track.stop());
    return true;
  } catch (err) {
    console.error("麦克风权限获取失败:", err);
    return false;
  }
};

// --- 初始化语音识别 (STT) ---
const initSpeechRecognition = () => {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    alert("您的浏览器不支持语音识别功能，请使用 Chrome 或 Edge 浏览器打开。");
    return false;
  }

  recognition = new SpeechRecognition();
  recognition.lang = 'zh-CN';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => { isListening.value = true; };

  recognition.onend = () => {
    isListening.value = false;
    // 修复卡死：如果停止监听了，且 AI 没有在说话，说明识别提前断开了
    // 我们需要在 1 秒后尝试重新拉起监听，或者提示用户
    if (isStarted.value && !isSpeaking.value && !recognition._isHandlingResult) {
       console.log("识别被意外中断，等待重新唤醒...");
       // 视情况可以自动重试，这里简单处理，避免死循环
    }
  };

  recognition.onresult = (event) => {
    recognition._isHandlingResult = true; // 标记正在处理结果
    const transcript = event.results[0][0].transcript;
    addMessage('user', transcript);
    checkAnswer(transcript);
    setTimeout(() => { recognition._isHandlingResult = false; }, 500);
  };

  recognition.onerror = (event) => {
    console.warn("语音识别发生错误:", event.error);
    isListening.value = false;

    if (event.error === 'no-speech') {
      aiSpeak("我没有听清，请再说一遍。", startListening);
    }
    else if (event.error === 'network') {
      alert(" 网络连接失败！\n原因：语音识别服务暂时不可用。\n\n请检查您的网络连接，确保可以访问互联网，然后刷新页面重试。");
      isStarted.value = false; // 退出答题状态
    }
    else if (event.error === 'not-allowed') {
      alert("您拒绝了麦克风权限，无法使用语音答题功能。请点击浏览器地址栏左侧的锁图标，允许麦克风权限后刷新页面。");
      isStarted.value = false;
    }
    else {
      aiSpeak("语音服务出现异常，请刷新页面重试。", () => {
        isStarted.value = false;
      });
    }
  };
  return true;
};

// --- 语音合成 (TTS) ---
const aiSpeak = (text, onEndCallback) => {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  isSpeaking.value = true;

  const utterance = new SpeechSynthesisUtterance(text);
  if (bestVoice) utterance.voice = bestVoice;
  utterance.lang = 'zh-CN';
  utterance.rate = 1.0;
  utterance.pitch = 1.05;
  utterance.volume = 1;

  utterance.onend = () => {
    isSpeaking.value = false;
    if (onEndCallback) onEndCallback();
  };

  window.speechSynthesis.speak(utterance);
};

// --- 流程控制 ---
const addMessage = (role, text) => {
  messages.value.push({ role, text });
  nextTick(() => {
    if (chatBox.value) chatBox.value.scrollTop = chatBox.value.scrollHeight;
  });
};

const startGame = async () => {
  // 1. 先主动请求一次麦克风权限
  const hasMicPermission = await requestMicrophonePermission();
  if (!hasMicPermission) {
    alert("必须要允许麦克风权限才可以进行语音答题哦！请在浏览器弹窗中点击【允许】。");
    return;
  }

  // 2. 初始化识别器
  if (!initSpeechRecognition()) return;

  isStarted.value = true;
  messages.value =[];
  currentIndex.value = 0;
  attempts.value = 0;

  const welcomeText = "欢迎来到古建筑知识问答。全程请用语音回答，准备好了吗？我们开始第一题。";
  addMessage('ai', welcomeText);
  aiSpeak(welcomeText, askCurrentQuestion);
};

const askCurrentQuestion = () => {
  const q = questions[currentIndex.value];
  addMessage('ai', q.text);
  aiSpeak(q.voiceText, startListening);
};

const startListening = () => {
  if (recognition && isStarted.value) {
    try {
      recognition.start();
    } catch (e) {
      console.log("识别正在运行中或启动过快", e);
    }
     setTimeout(() => {
      try {
        recognition.start();
      } catch (e) {
        console.log("识别正在运行中或启动过快", e);
      }
    }, 100); // 给予浏览器100ms的缓冲时间
  }
};

const checkAnswer = (userText) => {
  const q = questions[currentIndex.value];
  const isCorrect = q.keywords.some(keyword => userText.toLowerCase().includes(keyword.toLowerCase()));

  if (isCorrect) {
    attempts.value = 0;
    currentIndex.value++;

    // 检查是否是最后一题
    if (currentIndex.value >= questions.length) {
      // 最后一题回答正确，直接说结束语
      const endText = "恭喜你，成功获取令牌！";
      addMessage('ai', endText);
      aiSpeak(endText, () => {
        isStarted.value = false;
        setTimeout(() => { emit('close'); }, 1500);
      });
    } else {
      // 不是最后一题，继续下一题
      const reply = "回答正确！太棒了，我们进入下一题。";
      addMessage('ai', reply);
      aiSpeak(reply, askCurrentQuestion);
    }
  } else {
    attempts.value++;
    if (attempts.value < 2) {
      const reply = "好像不太对哦，你还有一次机会，请再试一次。";
      addMessage('ai', reply);
      aiSpeak(reply, startListening);
    } else {
      attempts.value = 0;
      currentIndex.value++;

      // 检查是否是最后一题
      if (currentIndex.value >= questions.length) {
        // 最后一题答错了，说结束语
        const endText = "恭喜你，成功获取令牌！";
        addMessage('ai', endText);
        aiSpeak(endText, () => {
          isStarted.value = false;
          setTimeout(() => { emit('close'); }, 1500);
        });
      } else {
        // 不是最后一题，继续下一题
        const reply = `有点遗憾，两次都答错啦。正确答案是 ${q.answer}。没关系，我们继续下一题。`;
        addMessage('ai', reply);
        aiSpeak(reply, askCurrentQuestion);
      }
    }
  }
};

const nextQuestion = () => {
  if (currentIndex.value < questions.length) {
    askCurrentQuestion();
  }
};

const formatText = (text) => text.replace(/\n/g, '<br/>');

onUnmounted(() => {
  isStarted.value = false; // 退出组件时清理状态
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  if (recognition) {
    recognition.onend = null;
    recognition.onerror = null;
    recognition.stop();
  }
});
</script>

<style scoped>
/* 样式保持不变 */
.ai-wenda-container {
  display: flex;
  flex-direction: column;
  width: 90%;
  max-width: 600px;
  height: 80vh;
  margin: 0 auto;
  background: #f7f5f0;
  backdrop-filter: blur(25px);
  -webkit-backdrop-filter: blur(25px);
  border-radius: 16px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2);
  overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  pointer-events: auto;
}

.header {
  background: #ece7dc;
  backdrop-filter: blur(15px);
  -webkit-backdrop-filter: blur(15px);
  padding: 15px 20px;
  text-align: center;
  border-bottom: 1px solid rgba(234, 234, 234, 0.3);
}

.header h2 {
  margin: 0;
  font-size: 1.2rem;
  color: #2e2a24;
}

.chat-box {
  flex: 1;
  padding: 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 15px;
  scroll-behavior: smooth;
}

.message-wrapper {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  max-width: 85%;
}

.message-wrapper.ai { align-self: flex-start; }
.message-wrapper.user {
  align-self: flex-end;
  flex-direction: row-reverse;
}

.avatar {
  width: 45px;
  height: 45px;
  border-radius: 50%;
  object-fit: cover;
  background-color: rgba(255, 255, 255, 0.15);
  box-shadow: 0 2px 8px rgba(0,0,0,0.08);
}

.bubble {
  background: #ffffff;
  backdrop-filter: blur(15px);
  -webkit-backdrop-filter: blur(15px);
  padding: 12px 16px;
  border-radius: 12px;
  font-size: 1rem;
  line-height: 1.6;
  color: #2e2a24;
  box-shadow: 0 2px 8px rgba(0,0,0,0.06);
  border: 1px solid rgba(255, 255, 255, 0.2);
}

.message-wrapper.user .bubble {
  background: #526b5b;
  backdrop-filter: blur(15px);
  -webkit-backdrop-filter: blur(15px);
  color: #fff;
  border-top-right-radius: 2px;
}

.message-wrapper.ai .bubble { border-top-left-radius: 2px; }

.controls {
  padding: 20px;
  background: #ece7dc;
  backdrop-filter: blur(15px);
  -webkit-backdrop-filter: blur(15px);
  border-top: 1px solid rgba(234, 234, 234, 0.3);
  display: flex;
  justify-content: center;
  align-items: center;
  height: 80px;
}

.start-btn {
  background-color: #526b5b;
  color: white;
  border: none;
  padding: 12px 24px;
  font-size: 1rem;
  border-radius: 30px;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(16, 163, 127, 0.3);
  transition: transform 0.2s;
}

.start-btn:hover { transform: scale(1.05); }

.status-bar { font-size: 1rem; font-weight: 500; }
.status.listening { color: #ff3b30; }
.status.speaking { color: #526b5b; }
.status.thinking { color: #8e8e93; }

.pulse {
  display: inline-block;
  width: 10px;
  height: 10px;
  background-color: #ff3b30;
  border-radius: 50%;
  margin-right: 8px;
  animation: pulse-anim 1s infinite;
}

@keyframes pulse-anim {
  0% { transform: scale(0.8); opacity: 0.5; }
  50% { transform: scale(1.2); opacity: 1; }
  100% { transform: scale(0.8); opacity: 0.5; }
}

.wave {
  display: inline-block;
  width: 10px;
  height: 10px;
  background-color: #526b5b;
  border-radius: 50%;
  margin-right: 8px;
  animation: wave-anim 1s infinite;
}

@keyframes wave-anim {
  0% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
  100% { transform: translateY(0); }
}
</style>
