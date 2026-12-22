# ShotExecution 组件重构说明

## 当前镜头工作台

- `ShotToolbar` 依据容器宽度收纳工具，网格可筛选失败、缺首帧和待审镜头。按 Enter 或空格打开卡片，方向键切换任务页，Escape 从检查器返回并聚焦当前卡片。删除在卡片的“更多”内，停留在当前页面时可撤销最近一次删除。
- `useShotNavigation` 通过 `workspacePosition` 按剧集保存镜头 ID、索引、任务页和列表滚动位置。重排后按 ID 找回，删除后定位到相邻镜头。`onOpenScript` 和 `onOpenPrompts(shotId)` 分别用于空项目与当前镜头的跳转。
- `shotState.ts` 分别判断任务结果和可用素材。缺失首帧批次不会重跑失败任务或已有视频；“仅失败”下可单独重试失败首帧。其余任务逐镜检查后重试。重试可能重新计费。锁定只限制镜头制作里的修改，不代表技术评分通过。
- `voicePreflight.ts` 按说话人及音色分组。优先试听相同音色的本地成品，否则可用设备离线语音试读台词（非模型音色）。超时提示注明实际音频时长或估读值，与镜头计划比较。
- `runAutoShotPlan` 发现已有视频即返回，复用合适的首尾帧或网格版本。同镜头互斥提交，未核对的视频任务不会自动重发。停止只阻止后续步骤，不撤销已提交的请求。

## 任务中断与配音

- 在「任务」中点击镜号可直接进入对应的画面、动作或声音页。视频结果未知时，先用原任务 ID 查询；无 ID 时需在服务商处核实，移除记录并不会取消远端任务。
- 进度先显示「已返回 · 待写入」，只有剧集写入成功且结果匹配才显示「已写入」。刷新后会核对之前未确认的写入，不会自动重新提交生成请求。
- 「更多 → 批量配音」中可设置角色音色、查看文本来源。单镜、批量与助手共用音色解析，已手动覆盖的音色优先。全部重新生成前会列出镜号和要替换的音频数量。

在仓库根目录使用 `npm run typecheck`、`npm test`、`npm run build`。`npm test` 只执行离线回归，不包含会访问外部模型的 `test-director-live.mjs`。单独复测：`npm run test:shot-execution`、`npm run test:voice-layer`、`npm run test:stage-navigation`、`npm run test:omni-muse`。

## 📋 重构概述

将原本 **1418 行**的单体组件 ShotExecution 重构为模块化架构，拆分为 **11 个独立模块**，主组件精简至约 **450 行**（减少 68%）。

## 🎯 重构目标

- ✅ **提高可维护性**：将超大组件拆分为职责清晰的小模块
- ✅ **消除代码重复**：统一三个重复的编辑弹窗（ModalOverlay）
- ✅ **提升可复用性**：创建通用组件如 EditModal、ShotCard
- ✅ **优化代码组织**：分离配置、工具函数与 UI 组件
- ✅ **保持向后兼容**：不改变任何现有功能和对外接口

## 📁 新目录结构

```
components/
└── ShotExecution/
    ├── index.tsx                    # 主组件 (~450行)
    ├── cameraMovementGuides.ts      # 镜头运动配置 (157行)
    ├── constants.ts                 # 常量和样式配置 (95行)
    ├── utils.ts                     # 工具函数集 (130行)
    ├── EditModal.tsx                # 通用编辑弹窗 (70行)
    ├── ShotCard.tsx                 # 镜头缩略卡片 (68行)
    ├── SceneContext.tsx             # 场景上下文信息 (133行)
    ├── KeyframeEditor.tsx           # 关键帧编辑器 (142行)
    ├── VideoGenerator.tsx           # 视频生成器 (99行)
    ├── ImagePreviewModal.tsx        # 图片预览弹窗 (44行)
    ├── ShotWorkbench.tsx            # 集成工作台面板 (165行)
    └── README.md                    # 文档说明
```

## 🔄 模块详解

### 1. **cameraMovementGuides.ts** - 镜头运动配置

**功能**：27种电影镜头运动类型及其构图指南

**提取原因**：
- 原本 150 行的配置对象嵌入在组件中
- 配置数据与业务逻辑混合

**优势**：
- 独立维护镜头运动库
- 支持 TypeScript 类型提示
- 便于扩展新的运动类型

**使用示例**：
```typescript
import { cameraMovementGuides } from './cameraMovementGuides';

const guide = cameraMovementGuides.find(g => g.value === 'tracking-shot');
console.log(guide?.compositionGuide); // 输出构图指南
```

---

### 2. **constants.ts** - 常量和样式配置

**包含内容**：
- 样式常量（STYLES）- 卡片、按钮、徽章样式
- 视觉风格提示词（VISUAL_STYLE_PROMPTS）
- 视频模型默认值（VIDEO_TEMPLATES）
- 默认配置（DEFAULTS）

**提取原因**：
- 样式字符串散布在组件各处
- 配置值硬编码在逻辑中

**优势**：
- 集中管理样式和配置
- 便于主题定制
- 减少魔法数字

---

### 3. **utils.ts** - 工具函数集

**包含函数**：
- `getRefImagesForShot()` - 收集参考图片
- `buildKeyframePrompt()` - 构建关键帧提示词
- `buildVideoPrompt()` - 构建视频提示词
- `extractBasePrompt()` - 提取基础提示词
- `generateId()` - 生成唯一 ID
- `delay()` - 延迟函数
- `convertImageToBase64()` - 图片转 base64
- `createKeyframe()` - 创建关键帧对象
- `updateKeyframeInShot()` - 更新镜头中的关键帧

**提取原因**：
- 复杂的字符串拼接逻辑分散在组件中
- 重复的数据转换代码

**优势**：
- 纯函数易于测试
- 提高代码复用性
- 降低主组件复杂度

---

### 4. **EditModal.tsx** - 通用编辑弹窗

**功能**：统一的编辑弹窗组件

**替代内容**：原组件中三个重复的 `ModalOverlay` 实现（~300行）

**Props**：
```typescript
interface EditModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => void;
  title: string;
  icon: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  textareaClassName?: string;
}
```

**使用示例**：
```typescript
<EditModal
  isOpen={isEditing}
  onClose={() => setIsEditing(false)}
  onSave={handleSave}
  title="编辑叙事动作"
  icon={<Film />}
  value={currentValue}
  onChange={setValue}
/>
```

**优势**：
- 消除 83% 的重复代码
- 统一编辑体验
- 易于扩展新的编辑类型

---

### 5. **ShotCard.tsx** - 镜头缩略卡片

**功能**：网格视图中的镜头卡片

**显示内容**：
- 镜头序号
- 起始帧缩略图
- 镜头描述
- 任务状态、失败环节及上一版素材是否保留

**Props**：
```typescript
interface ShotCardProps {
  shot: Shot;
  index: number;
  isActive: boolean;
  state?: ShotState;
  onClick: () => void;
  onDelete?: (shotId: string) => void;
  cardRef?: (node: HTMLButtonElement | null) => void;
}
```

**优势**：
- 独立的展示逻辑
- 支持不同布局模式
- 易于添加交互功能

---

### 6. **SceneContext.tsx** - 场景上下文信息

**功能**：显示并管理当前镜头的场景信息

**包含内容**：
- 镜头导航（上一个/下一个）
- 叙事动作编辑
- 角色管理（添加/移除）
- 角色变体选择

**Props**：
```typescript
interface SceneContextProps {
  shot: Shot;
  shotIndex: number;
  totalShots: number;
  scriptData?: ScriptData;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onEditActionSummary: () => void;
  onAddCharacter: (charId: string) => void;
  onRemoveCharacter: (charId: string) => void;
  onVariationChange: (charId: string, varId: string) => void;
}
```

**优势**：
- 场景信息集中管理
- 清晰的角色关系展示
- 独立的交互逻辑

---

### 7. **KeyframeEditor.tsx** - 关键帧编辑器

**功能**：管理起始帧和结束帧

**包含操作**：
- 生成关键帧（AI）
- 上传自定义图片
- 编辑提示词
- 复制上一镜头结束帧

**Props**：
```typescript
interface KeyframeEditorProps {
  shot: Shot;
  showCopyPrevious: boolean;
  onGenerate: (type: 'start' | 'end') => void;
  onUpload: (type: 'start' | 'end') => void;
  onEditPrompt: (type: 'start' | 'end', prompt: string) => void;
  onCopyPrevious: () => void;
  onImageClick: (url: string, title: string) => void;
}
```

**优势**：
- 起始帧和结束帧逻辑统一
- 状态展示清晰（生成中/失败/完成）
- 支持多种输入方式

---

### 8. **VideoGenerator.tsx** - 视频生成器

**功能**：确认视频输入、生成和切换历史版本；播放器由 `ShotStage` 提供。

**包含内容**：
- 视频模型选择
- 视频提示词编辑
- 生成按钮
- `videoInputPlan.ts` 统一解析模型能力、帧和参考图。按钮上方列出本次发送及忽略的内容，手动提交复用同一份输入计划，不在切换模型或从账户返回时自动生成。

**Props**：
```typescript
interface VideoGeneratorProps {
  shot: Shot;
  scriptData: WorkspaceEpisode['scriptData'];
  active: boolean;
  hasBrokenVideoReference: boolean;
  generateBlockReason?: string;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  onGenerate: (ratio: AspectRatio, duration: VideoDuration, model: string, plan: VideoInputPlan) => void;
  onUseHistory: (url: string) => void;
  onModelChange?: (model: string) => void;
  onEditPrompt: () => void;
}
```

**优势**：
- 视频生成流程独立
- 支持不同模型切换
- 状态反馈直观

---

### 9. **ImagePreviewModal.tsx** - 图片预览弹窗

**功能**：全屏图片预览

**Props**：
```typescript
interface ImagePreviewModalProps {
  imageUrl: string | null;
  title?: string;
  onClose: () => void;
}
```

**优势**：
- 轻量级独立组件
- 支持点击关闭
- 带标题显示

---

### 10. **ShotWorkbench.tsx** - 集成工作台面板

**功能**：以大画面为中心，检查器按画面、动作、声音、检查切换，人工审片与可展开的技术评分分开。

**集成组件**：
- SceneContext - 场景信息
- KeyframeEditor - 关键帧编辑
- VideoGenerator - 视频生成
- DubbingPanel - 当前镜头配音
- ShotStage - 预览、失败原因和下一步

**Props**：整合所有子组件的 Props

**优势**：
- 统一的工作流界面
- 模块化的布局结构
- 便于整体调整样式

---

### 11. **index.tsx** - 主组件

**职责**：
- 状态管理（镜头选择、批量进度、编辑状态）
- 业务逻辑协调（生成、上传、保存）
- 子组件编排

**精简内容**：
- 移除了 300 行重复的弹窗代码
- 提取了 150 行的配置数据
- 抽离了 200 行的工具函数
- 分离了 500+ 行的 UI 组件

**保留功能**：
- 批量生成首帧
- 镜头切换
- 编辑保存逻辑
- 错误处理

---

## 🎨 重构前后对比

| 指标 | 重构前 | 重构后 | 改进 |
|------|--------|--------|------|
| **主组件行数** | 1418 行 | ~450 行 | 减少 68% |
| **最大函数复杂度** | 80+ 行 | 30 行 | 降低 62% |
| **重复代码** | 3 个重复弹窗（300 行） | 1 个通用组件（70 行） | 减少 83% |
| **配置维护** | 混在组件中 | 独立文件 | 集中管理 |
| **模块数量** | 1 个文件 | 11 个模块 | 职责分离 |
| **可测试性** | 困难 | 简单 | 函数可独立测试 |

## 🔧 向后兼容性

重构保持 100% 向后兼容：

```typescript
// 原有导入方式仍然有效
import ShotExecution from './components/ShotExecution';

// 内部实现完全重构，但对外接口不变
<ShotExecution 
  project={project} 
  updateProject={updateProject}
  onApiKeyError={handleApiKeyError}
/>
```

## 📦 使用建议

### 1. **添加新的镜头运动类型**
编辑 `cameraMovementGuides.ts`：
```typescript
export const cameraMovementGuides: CameraMovementGuide[] = [
  // ...现有类型
  {
    value: 'new-movement',
    label: '新镜头运动',
    description: '描述...',
    compositionGuide: '构图提示...'
  }
];
```

### 2. **修改样式主题**
编辑 `constants.ts` 中的 `STYLES` 对象：
```typescript
export const STYLES = {
  card: {
    base: 'bg-zinc-900 border-zinc-700', // 修改基础样式
    // ...
  }
};
```

### 3. **扩展工具函数**
在 `utils.ts` 中添加新函数：
```typescript
export const myCustomFunction = (param: string): string => {
  // 自定义逻辑
  return result;
};
```

### 4. **创建新的编辑类型**
复用 `EditModal` 组件：
```typescript
<EditModal
  isOpen={isOpen}
  onClose={handleClose}
  onSave={handleSave}
  title="新编辑类型"
  icon={<MyIcon />}
  value={value}
  onChange={setValue}
  placeholder="输入内容..."
/>
```

## 🚀 未来优化方向

- [ ] 添加单元测试（utils.ts 中的纯函数）
- [ ] 使用 Context API 减少 prop drilling
- [ ] 考虑引入状态管理库（Zustand/Jotai）
- [ ] 实现镜头拖拽排序功能
- [ ] 优化大量镜头的渲染性能（虚拟滚动）

## 📝 总结

通过模块化重构，ShotExecution 组件从单体架构转变为清晰的模块化架构：

✅ **可维护性**：每个模块职责单一，便于理解和修改  
✅ **可复用性**：通用组件可在其他地方使用  
✅ **可扩展性**：新功能可以独立添加而不影响现有代码  
✅ **可测试性**：工具函数和组件可以独立测试  
✅ **可读性**：主组件逻辑清晰，代码量减少 68%  

重构遵循单一职责原则、开闭原则，显著提升了代码质量和开发体验。
