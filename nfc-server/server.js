// server.js
const { NFC } = require('nfc-pcsc');
const WebSocket = require('ws');

// 1. 建立 WebSocket 服务器，监听 8080 端口，充当"传话筒"
const wss = new WebSocket.Server({ port: 8080 });
console.log('🚀 [本地服务] WebSocket 服务已启动，端口: 8080');

// 2. 初始化 NFC 硬件监控，充当"保安"
const nfc = new NFC();
console.log('⏳ [本地服务] 正在寻找 USB 读卡器...');

nfc.on('reader', reader => {
    console.log(`✅ [硬件就绪] 成功连接读卡器: ${reader.reader.name}`);

    // 核心：当有卡片放上去时
    reader.on('card', card => {
        if (card && card.uid) {
            // 获取卡片的物理 UID 并转为大写十六进制 (例如: 04FA89B2)
            const uid = card.uid.toString('hex').toUpperCase();
            console.log(`🔔 [刷卡动作] 读取到标签 UID: ${uid}`);

            // 将 UID 广播给所有打开了 Vue 页面的浏览器
            wss.clients.forEach(client => {
                if (client.readyState === WebSocket.OPEN) {
                    // 发送 JSON 格式的数据包
                    client.send(JSON.stringify({ 
                        type: 'NFC_TAG_SCANNED', 
                        uid: uid 
                    }));
                }
            });
        } else {
            console.warn(`⚠️ [刷卡动作] 无法获取卡片 UID`);
        }
    });

    // 当卡片拿走时 (可用于调试)
    reader.on('card.off', card => {
        if (card && card.uid) {
            const uid = card.uid.toString('hex').toUpperCase();
            console.log(`💨 [卡片移开] 标签 UID: ${uid}`);
        } else {
            console.log(`💨 [卡片移开] 无法获取卡片 UID`);
        }
    });

    reader.on('error', err => {
        console.error(`❌[读卡器错误]`, err);
    });

    reader.on('end', () => {
        console.log(`🔌 [硬件断开] 读卡器已被拔出`);
    });
});

nfc.on('error', err => {
    console.log('❌ [NFC 系统底层错误]', err);
});