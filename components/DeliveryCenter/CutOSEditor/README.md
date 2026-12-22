# 时间线编辑模块

这是 BigBanana 剪辑交付模块中的内置 AI 时间线编辑模块，用于承接镜头片段、配音、字幕和导出前粗剪。

## 架构说明

- 前端工作区运行在 React + Vite 环境中
- 服务端能力通过 `/api/cutos/*` 提供时间线、字幕、配音与导出接口
- 模块能力边界与兼容性说明见 `MIGRATION_ANALYSIS.md`

## 已集成内容

### 1. 依赖（已安装）
- framer-motion, @radix-ui/*, react-resizable-panels, clsx, tailwind-merge, class-variance-authority
- 若安装报 peer 冲突，使用：`npm install --legacy-peer-deps`

### 2. Lib 工具（`lib/cutos/`）
- **chromakey.ts** - WebGL 绿幕抠图处理器
- **frame-extractor.ts** - 视频帧提取

### 3. 数据适配器（`projectAdapter.ts`）
- `projectToCutOSTimeline(project)` - 将 WorkspaceEpisode 的已完成镜头转为编辑器时间轴格式

### 4. 完整编辑器
- **editor-context.tsx** - 本地状态与会话管理
- **editor-shell.tsx** - 编辑器外壳
- **timeline.tsx** - 时间轴（拖拽、裁剪、分割）
- **media-panel.tsx** - 媒体库 + 效果面板
- **video-preview.tsx** - 视频预览（含绿幕）
- **export-modal.tsx** - MP4/WebM 导出
- **ui/** - dialog, button, accordion, select, resizable, color-picker 等

### 5. 已集成能力
- **inspector-panel**（AI Agent、智能增强）- 使用项目已有的 dashscope、豆包等 AI 能力
- Agent API：`POST /api/cutos/agent`，支持 modelConfig（apiBase、apiKey、endpoint、model）

### Morph 转场（已支持）
- 使用万象首尾帧或豆包 Seedance 模型
- 需在模型配置中启用「万象 2.2 首尾帧 Flash」或豆包 Seedance

### 语音转字幕（已支持）
- 使用 qwen3-livetranslate-flash（通义音视频翻译）
- 需配置通义千问 (DashScope) API Key
- 在输入框旁点击麦克风按钮或按 ` 键进行语音输入

### 仍未集成
- TwelveLabs 视频搜索（需 projectId + Supabase 项目，本地模式不可用）

### 已补齐的音频增强
- 配音（dub）- 使用 DashScope 转写/翻译 + 当前启用的音频模型生成目标语言音轨
- 语音分离（isolateVoice）- 使用服务端 FFmpeg 提取并增强人声轨，作为时间线替换音轨写回编辑器
