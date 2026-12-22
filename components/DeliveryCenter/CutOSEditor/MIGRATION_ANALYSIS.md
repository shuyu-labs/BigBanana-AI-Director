# 时间线编辑模块架构笔记

## 一、模块定位

该目录承载 BigBanana 剪辑交付模块中的时间线编辑能力，负责把镜头片段、音频资产、字幕、转场和导出流程收拢到同一套编辑工作区内。

## 二、当前架构

### 1. 前端
- React + Vite
- `editor-shell.tsx` 负责整体布局
- `timeline.tsx` 负责时间线拖拽、裁剪、分割与顺序管理
- `media-panel.tsx` 负责媒体库、效果与搜索入口
- `video-preview.tsx` 负责画面预览
- `inspector-panel.tsx` 负责 AI 助手、字幕、配音与增强操作
- `export-modal.tsx` 负责导出

### 2. 服务接口
- `POST /api/cutos/agent`：时间线 AI 助手
- `POST /api/cutos/captions`：字幕生成
- `POST /api/cutos/transcribe`：语音输入转文本
- `POST /api/cutos/dub`：配音
- `POST /api/cutos/isolate-voice`：语音分离
- `POST /api/cutos/export/mp4`：服务端 MP4 导出

### 3. 数据接入
- `projectAdapter.ts` 负责把 `WorkspaceEpisode` 转换为时间线初始数据
- `cutosTimeline` 用于保存当前时间线编辑结果
- `aiEditTimeline` 用于保存较轻量的 AI 粗剪结果

## 三、已知边界

1. 某些依赖外部项目标识的视频检索能力仍未接入当前本地工作区
2. 当前时间线能力以本地项目数据为主，不依赖外部认证系统
3. `/api/cutos/*` 仍是既有接口前缀，属于兼容层的一部分，不影响当前业务逻辑

## 四、维护注意事项

1. `react-resizable-panels` 当前按 v4 适配，百分比尺寸需传字符串
2. 面板容器需要保留 `min-w-0`，否则左右栏会被压缩
3. 主题样式应继续使用项目内 CSS 变量，而不是额外引入新的语义 token
4. 如果后续要更换接口前缀或存储字段，应单独评估迁移成本，避免影响历史项目数据
