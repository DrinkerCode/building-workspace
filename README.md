# building-workspace · Kinect 感知与 NFC 多端协作工作台

> Spring Boot + Vue 3 + Python 推理服务 + Node NFC 服务

## 简介
多端协作工作区：Spring Boot（Kinect 数据接入）后端、Vue 3 前端、独立的 Python 推理服务与 Node.js NFC 服务。

## 功能与内容
- backend-kinect-spring：Kinect 数据接入后端
- frontend：Vue 3 前端界面
- inference-server：Python 推理服务
- nfc-server：Node.js NFC 标签服务

## 技术栈
Spring Boot、Vue 3、TypeScript、Python、Node.js、Kinect、NFC

## 目录结构
```text
building-workspace/
├── backend-kinect-spring/
├── frontend/
├── inference-server/
├── nfc-server/
├── text/
├── tools/
├── .gitignore
├── reasonix.toml
```

## 运行说明
各子目录独立启动，配置见各自的配置文件与 README

## 备注
已剔除大体积 3D/HDR/视频素材（glb/hdr/mp4），仅保留源码与文本资源。
本仓库由本地项目整理后上传：已剔除 node_modules、虚拟环境、构建产物、模型权重、数据库等大文件，敏感配置（.env、API Key、口令）已移除或脱敏。
