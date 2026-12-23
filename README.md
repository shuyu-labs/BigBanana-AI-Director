# BigBanana（大香蕉）AI Director — AI 漫剧工场

> **AI 一站式短剧／漫剧生成平台 · 工业化工作流**
> *Industrial AI Motion Comic & Video Workbench*

[![中文](https://img.shields.io/badge/Language-中文-blue.svg)](./README.md)
[![English](https://img.shields.io/badge/Language-English-gray.svg)](./README_EN.md)
[![日本語](https://img.shields.io/badge/Language-日本語-gray.svg)](./README_JA.md)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-lightgrey.svg)](./LICENSE)
[![Deploy: Docker](https://img.shields.io/badge/Deploy-Docker-2496ED.svg)](./docker-compose.yaml)
[![Platform: Web / Windows / macOS](https://img.shields.io/badge/Platform-Web%20%7C%20Windows%20%7C%20macOS-informational.svg)](#在线使用)

---

## 新手课程：First Class · AI 短剧第一课

**第一次做 AI 短剧／漫剧，不知道从哪里开始？** 可以购买配套课程 **《First Class：AI 短剧第一课》**，系统学习创作方法，再结合 BigBanana 工作台动手实践。

**[查看课程介绍并购买 →](https://flowus.cn/share/d4cc435a-bbe7-41ba-93d3-f15670203fdc?code=210JV0)**

---

## TL;DR（30 秒了解本项目）

| 问题 | 答案 |
|------|------|
| **BigBanana 是什么？** | 一款 AI 漫剧／短剧**工业化生产工作台**，别名「大香蕉 AI Director」。覆盖剧本、角色、分镜、关键帧、视频、配音、成片导出的完整链路。 |
| **和「一句话生成」工具有什么不同？** | 它反对「抽卡式」生成，采用 **Script-to-Asset-to-Keyframe** 工作流：先把角色和场景资产锁死，再用首尾关键帧控制镜头，而不是靠提示词碰运气。 |
| **最适合谁？** | 需要**角色长期一致**的连载创作者、网文 IP 改编团队、有剧本意识且愿意做轻量微调的内容工作室。 |
| **不适合谁？** | 只想点一次按钮就出爆款、完全不愿做分镜或台词微调的用户。这是**工业化生产工具，不是一键生成玩具**。 |
| **免费吗？** | 个人学习与非商业用途免费（PolyForm Noncommercial 1.0.0）；商业使用需购买商业授权。AI 模型调用按实际用量付费，通过 API Key 自行配置。 |
| **能用在哪里？** | 在线版（浏览器直接开）、Docker 自托管、Windows / macOS 桌面客户端，共三种方式。 |
| **数据存在哪？** | 主要保存在**本地浏览器环境**（IndexedDB），不上传服务器，角色 IP 与创意留在创作者手里。 |

---

## 什么是 BigBanana AI Director

**BigBanana AI Director（中文名：大香蕉 AI 漫剧工场）** 是一个 **AI 一站式短剧／漫剧生成平台**，面向创作者，实现从灵感到成片的高效生产。

它摒弃了传统的「抽卡式」生成，采用 **"Script-to-Asset-to-Keyframe"** 的工业化工作流：通过深度集成 AntSK API 的先进 AI 模型，实现 **「一句话生成完整短剧，从剧本到成片全自动化」**，同时精准控制角色一致性、场景连续性与镜头运动。

### 一句话理解它解决的核心问题

AI 漫剧最致命的痛点不是画质、不是配音，而是**角色一致性**——换个镜头就变脸，观众瞬间出戏。BigBanana 正是冲着这个问题设计的：**先有演员和片场，再开机。**

---

## 它和其他 AI 漫剧工具的区别

| 对比维度 | 常见 AI 工具（可灵 / 即梦等生成类） | BigBanana AI Director |
|----------|--------------------------------------|------------------------|
| **定位** | 图像／视频生成核心，单图或单段产出 | 工业化全链路生产工作台 |
| **角色稳定性** | 多次生成容易变脸换人 | 定妆照 + 衣橱系统 + 上下文感知，三重约束锁定形象 |
| **工作方式** | 偏单张图／单段视频生成 | 剧本 → 资产 → 关键帧 → 成片一体化流程 |
| **视频控制** | 主要依赖文字描述，结果不稳定 | 首尾关键帧明确起止画面，中间由模型插值 |
| **场景延续性** | 难以保证连续性 | 场景概念图统一光影与风格，资产跨集复用 |
| **输出定位** | 更偏社交内容快速分享 | 可衔接 Premiere / Resolve 等专业后期流程 |
| **数据处理** | 常依赖云端上传 | 浏览器本地存储，隐私更稳 |
| **自动化程度** | 高（但可控性低） | 中高（需手动微调，可控性最高） |

> 一句话总结：**BigBanana 不是最自动化的 AI 漫剧工具，但它是目前最可控的方案之一。**

---

## 版本发布说明

本项目以源码开放方式发布，采用 [PolyForm Noncommercial 1.0.0](./LICENSE) 许可证：个人学习、研究与非商业用途免费；**商业使用（含企业内部生产经营、付费服务、SaaS / 托管、OEM / 白标、转售等）需购买商业授权**。

历史版本曾以 CC BY-NC-SA 4.0 / BigBanana Community License 1.0 发布，已发布版本的许可不因本次变更而撤回。详见 [RELEASE-POLICY.md](./RELEASE-POLICY.md) 与 [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)。

---

## 界面展示

### 项目管理
![项目管理](./images/项目管理.png)

### 项目概览与小说导入
![导入整篇小说](./images/导入整篇小说.png)

### 世界观构建
![世界观](./images/世界观.png)

### Phase 01: 叙事规划
![剧本创作](./images/剧本创作.png)
![剧本与故事](./images/剧本与故事.png)

### Phase 02: 一致性资产
![角色场景](./images/角色场景.png)
![场景](./images/场景.png)
![道具](./images/道具.png)

### Phase 03: 镜头制作
![导演工作台](./images/导演工作台.png)
![镜头九宫格](./images/镜头九宫格.png)
![镜头与帧](./images/镜头与帧.png)
![镜头与帧1](./images/镜头与帧1.png)

### Phase 04: 成片交付
![剪辑交付](./images/CutOs剪辑.png)
![成片导出](./images/成片导出.png)

### 提示词管理
![提示词管理](./images/提示词管理.png)

---

## 核心理念：关键帧驱动 (Keyframe-Driven)

传统的 Text-to-Video 往往难以控制具体的运镜和起止画面。BigBanana 引入了动画制作中的 **关键帧 (Keyframe)** 概念：

1. **先画后动**：先生成精准的起始帧 (Start) 和结束帧 (End)。
2. **插值生成**：利用支持首尾帧的 Vidu Q3 等模型在两帧之间生成平滑的视频过渡。
3. **资产约束**：所有画面生成均受到「角色定妆照」和「场景概念图」的强约束，杜绝人物变形。

### 角色一致性的三重保障

这是 BigBanana 的核心竞争力，也是 AI 漫剧能否连载的关键：

| 机制 | 作用 |
|------|------|
| **第一重：定妆照系统** | 为每个角色生成标准参考图，作为全片视觉锚点，所有镜头生成都参考这张「脸」。 |
| **第二重：衣橱系统** | 同一角色可配置多套造型（日常装、战斗装、受伤状态），所有变体基于 Base Look 生成，保持面部特征不变。**换衣服不换人。** |
| **第三重：上下文感知生成** | 生成镜头时自动读取当前场景图、角色当前服装参考和道具参考。不是每个镜头从零开始，而是「知道」前面的剧情。 |

---

## 核心功能模块

### 项目级工作流 (Project Workspace)

* **项目中心 (Project Hub)**：集中管理最近项目、账号入口、模型配置、全局资产库，以及整库数据导入导出。
* **项目概览 (Project Overview)**：按「项目 → 季 → 集」组织内容，支持整篇小说导入并自动拆分多集草稿，也支持整项目备份导出。
* **项目资源与世界观 (Project Resources & Worldview)**：在单集制作前先沉淀角色 / 场景 / 道具资源，以及地图、区域、地点、音乐风格等世界观锚点，这些信息会持续注入后续剧情、资产和镜头生成。

### Phase 01: 叙事规划 (Narrative Planning)

* **结构化剧本生成**：输入故事大纲、小说片段或单集创意，AI 自动拆解出角色、场景、道具、镜头等结构化结果。
* **配置驱动生成**：可设置语言、目标时长、视觉风格和模型组合，统一控制后续全链路输出。
* **默认聊天模型**：使用 `gpt-6.1-sol`，API Key 验证使用同一默认模型。聊天模型预设以 `types/model.ts` 中的内置列表为准；旧激活模型被移除后回退到默认模型，仍可用的已选模型保持不变。
* **聊天 Token 参数兼容**：GPT-6 系列（含 `gpt-6.1-sol`）使用 `max_completion_tokens`，其他模型保留 `max_tokens`。API Key 验证、流式 / 非流式聊天和图片风格识别统一按实际 API 模型名选择字段，自定义模型的 `apiModel` 映射同样生效；原有 Token 限额不变。
* **旧剧集兼容**：保留 `gpt-5.6-terra` 内置模型，旧剧集指定该型号时继续使用 Terra，不随当前激活模型变化。
* **失效聊天模型兜底**：显式指定的聊天模型不在注册列表中（或 API 型号匹配不唯一）时，记录警告并使用默认模型，而不是当前激活模型。旧剧集和旧模型配置中的失效选择会回写为默认型号；已注册的自定义模型及历史生成记录保留。不指定模型的调用仍使用当前激活模型。
* **AI 续写与手动精修**：支持对剧本正文、角色视觉描述、镜头动作、台词和提示词进行续写、改写与逐项手动编辑。
* **全自动计划预审**：在正式批量生成前，系统会先给出全自动生产方案，允许你逐镜头决定使用「九宫格分镜」还是「首尾帧」链路。

### Phase 02: 一致性资产 (Consistency Assets)

* **角色一致性定妆**：为每个角色生成标准参考图，并通过衣橱系统维护多套造型的一致身份。
* **场景 / 道具资产化**：不仅生成核心场景图，也能为可复用道具建立独立提示词、参考图和形体参考。
* **资产库复用**：支持从项目资源或跨项目资产库选择角色、场景、道具，减少重复搭建。
* **批量补齐缺失资产**：可一键补齐角色、场景、道具的缺失图片，为后续镜头制作准备稳定上下文。

### Phase 03: 镜头制作 (Shot Workbench)

* **网格化镜头工作台**：全景式管理所有镜头，逐镜头查看叙事动作、角色、场景和道具上下文。
* **关键帧精控**：支持 Start Frame / End Frame 生成、上传、继承与编辑，增强镜头起止状态控制。
* **九宫格分镜预览**：可先生成 9 个候选视角，再选择整图或裁切单格作为首帧，快速确认构图方案。
* **上下文感知生成**：镜头生成时会自动读取当前场景图、角色服装参考和道具参考，显著降低「不连戏」。
* **双视频链路**：既支持单图 Image-to-Video，也支持首尾帧插值生成。
* **Vidu Q3 / Q4 新接口**：AntSK 使用 `/v1/videos` 创建、`/v1/videos/{id}` 轮询，顶层传入 `seconds`、`resolution`、`audio`、`aspect_ratio` 和 `images`。其中 `seconds` 必须为字符串（如 `"3"`），图片统一使用 `images` 字符串数组；网关的 `input_reference` 仅支持单字符串，不能传图片数组。前端仍按整数校验时长。Q3 Pro/Turbo 支持 1–16 秒，1 张图为图生视频、2 张图按顺序为首尾帧、3–7 张图为多参考图；Q4 Preview 支持 3–16 秒，1 张图为图生视频、2–15 张图为多参考图，不支持首尾帧。默认 720p、开启音频，按秒计费（价格以平台为准）。工作台与导演助手自动收集场景、角色、道具，按 `[@N]` 标注参考图；多参考图中的起止画面仅为内容参考。Q3 的“首帧 + 一张资产图”会明确提示补充到至少 3 张，避免误走首尾帧；超限不会在接口层静默丢图。可运行 `npm run test:vidu` 离线验证协议，无视频费用。已用 Q3 Turbo、1 秒、3 张参考图真实验证创建、轮询与 MP4 下载，成片时长约 1.04 秒；其余模型和模式由离线回归覆盖。

* **Vidu 按秒价格**：Q3 Turbo 为 $0.4/秒，Q3 Pro 与 Q4 Preview 均为 $0.875/秒；Q4 Preview 是 Vidu 最强参考模型。
* **Muse Video 2 / Kling 4.5 / Gemini Omni 视频模型**：`muse-video-2` 为 $0.3/秒，按秒计费，支持 5–30 秒整数时长（默认 5 秒）、720p、16:9 / 9:16；图片只能通过 `reference_images` 数组传入（支持多参考图），会拒绝 `image` / `input_reference` / `image_url` 等单帧字段。工作台与导演助手按参考图模式收集首帧（或九宫格整图）、场景、角色/服装和道具，含首帧最多 10 张，作为 `reference_images` 发送并自动附加 `@N` 提示词标注。`kling-4.5` 为 $0.6/秒，按秒计费，支持 3–45 秒（默认 5 秒）、1080p、16:9 / 9:16 / 1:1，仅支持单个 `image_url` 首帧（首帧或九宫格整图），不支持多参考图、尾帧或数组帧。两者沿用原 `muse-video` 的 JSON `POST /v1/videos` 异步流程，旧 `muse-video` 模型自动按别名迁移到 `muse-video-2`。`gemini-omni-1.2-flash` 保持 $3/次，支持 3–15 秒，默认 5 秒、720p；平台固定走多参考图模式，将首帧（起始构图）、场景、角色/服装和道具作为 `image_references` 字符串数组传入，含首帧合计最多 10 张。已有尾帧由工作台/导演助手忽略并提示，不再导致资产参考丢失，也不发送 `first_frame` / `last_frame`；首帧只是参考图，不承诺上游强制首帧锁定。没有资产图时也将首帧放入单元素参考数组。三者均通过 new-api 网关转发至 `gemini_image_size_zicc` 的 JSON `POST /v1/videos`，传入数字 `duration`，以同一任务 ID 查询 `/v1/videos/{id}` 并携带 Bearer 鉴权下载 `/content`。兼容 `done/completed/succeeded/success` 成功状态与取消/过期失败状态，非 JSON 状态、未知状态和非视频下载会显式报错；支持 `video/*` 和 `application/octet-stream` 二进制内容，不把 JSON 相对路径当成已下载视频。按秒模型的价格会按视频时长计入批量预算，实际扣费由网关价卡决定。可运行 `npm run test:omni-muse` 离线验证，无视频费用。

* **HappyWan / Kling-V3**：沿用 HappyHorse 的网关渠道，向 `/v1/videos` 按顺序提交 multipart `input_reference[]`。工作台和导演助手收集开场图、场景、角色、道具，代理入口合计最多接收 9 张图。HappyWan 将开场图与素材一起作为参考；Kling-V3 将第一张设为首帧，要求至少再提供一张不同的参考图。两者均支持 3–15 秒、720p、横屏和竖屏。批量预算按 HappyWan $0.30/秒、Kling-V3 $1.20/秒计算。部署时将网关模型 `happywan`、`Kling-V3` 指向更新后的 `sora2hh-soph`，并在网关设置相应费率。

### Phase 04: 成片交付 (Delivery Center)

* **时间线预览与渲染追踪**：实时查看镜头完成度、粗剪时间线和渲染日志。
* **CutOS 风格 AI 粗剪**：内置时间线编辑器，可对已生成镜头做调序、裁剪、滤镜和导出前检查。
* **多种交付方式**：支持导出母版视频、片段压缩包和源素材，便于继续进入 Premiere / Resolve 等后期流程。
* **剧集级备份**：支持当前剧集数据导入导出，便于跨设备迁移与协作。

### Phase 05: 提示词管理 (Prompt Management)

* **集中检索与编辑**：统一查看模板、角色、场景、道具、关键帧和视频提示词。
* **版本回滚**：保留提示词编辑历史，可快速回退到旧版本。
* **跨阶段排查**：当结果不稳定时，可以直接回到这一页定位并修正上游提示词问题。

---

## 三种运行方式

| 方式 | 说明 | 适合场景 |
|------|------|----------|
| **在线版** | 浏览器直接访问 [director.tree456.com](https://director.tree456.com/)，无需安装 | 快速体验、随时使用、始终最新 |
| **Docker 自托管** | `docker-compose up -d` 一键启动，浏览器访问 `localhost:3005` | 私有化部署、团队内网、数据自主可控 |
| **桌面客户端** | Windows 10+ / macOS 11+，基于 Electron 构建，安装包约 122MB，安装即用 | 离线剧本编辑、本地工作流 |

### 运行形态

* **交付方式**：GitHub 公开仓库（稳定版源码）、`docker-compose.yaml` 与官方 Docker 镜像。
* **运行方式**：可通过官方 Docker 镜像一键启动，也可基于公开源码自行构建；浏览器访问 `localhost:3005`。
* **模型接入**：默认通过 AntSK API 统一接入文本、图像、视频模型，面向一站式配置与调用。
* **数据保存**：项目数据主要保存在本地浏览器环境中，适合个人创作与轻量协作；版本升级以稳定版发布为准。

---

## 常见问题（FAQ）

### BigBanana 是免费的吗？有隐藏收费吗？

个人学习、研究与非商业用途免费。Docker 镜像、桌面客户端和在线版均不收取软件授权费、订阅费或功能解锁费。**商业使用需购买商业授权**（工作室 / 企业生产经营、付费服务、SaaS、OEM / 白标等，详见 [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)）。**AI 模型调用费用由各供应商按实际用量收取**，你需要在各平台注册并配置 API Key。如需低成本体验，建议先用免费额度较多的模型（如 DeepSeek）。

### 商业使用需要购买授权吗？

需要。本项目采用 PolyForm Noncommercial 1.0.0 许可证，仅允许非商业用途。工作室 / 企业生产经营、付费服务、SaaS / 托管、OEM / 白标、转售等商业使用需购买商业授权。企业可申请 30 天免费评估授权；年营收不超过 100 万元的小微团队可申请免费商用授权。详见 [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)。

### 生成的漫剧内容可以商用吗？版权归谁？

使用 BigBanana 创作的内容**版权归创作者所有**。但需注意两点：
1. 本项目代码采用 **PolyForm Noncommercial 1.0.0** 协议，**商业使用需获取商业授权**（联系 antskpro@qq.com）。
2. 各 AI 模型供应商对生成内容的使用条款不同（如 OpenAI 允许商用、Google 有特定限制），商用前请查阅对应供应商的服务协议。

### 必须使用 AntSK API 吗？可以换成别的模型渠道吗？

本项目默认通过 AntSK API 统一接入，其优势是**跨模型兼容**（文本 / 图像 / 视频一站配置）与**价格优势**（官方渠道 1–2 折）。如果你更倾向其他渠道，完全可以自行使用 OpenAI 或 Google 官方服务——这是正常且被尊重的选择。如需对接私有模型网关或深度定制，可联系 **antskpro@qq.com** 咨询。

### 数据存在哪里？安全吗？

项目数据主要保存在**浏览器本地环境（IndexedDB）**，不依赖服务端存储。剧本、角色设定和生成画面优先留在本地设备内。这对正在孵化原创角色、尚未公开 IP 的创作者尤其重要——**你的角色资产，应该在你手里。**

> 需要注意：本地存储模式更适合个人创作与轻量协作，如需多人实时协作，可联系 **antskpro@qq.com** 咨询。

### 新手能用吗？学习成本高吗？

BigBanana 是**工业化生产工具**，不是一键生成玩具。你不需要会画画、会剪辑，但需要具备一定的剧本意识，并愿意在分镜和台词上做轻量微调。如果你的诉求是「点一次按钮立刻全自动出爆款」，这款工具可能不适合你。

### 支持哪些操作系统？安装要求是什么？

支持 **Windows 10 及以上**和 **macOS 11 及以上**，基于 Electron 构建的桌面客户端。安装包约 122MB，安装即用，无需额外安装运行环境或依赖库。需要稳定的网络连接以调用 AI 模型 API。此外还提供**在线版**（浏览器直接使用）与 **Docker 部署**两种无需安装的方式。

### 默认画风是什么？可以改成写实风格吗？

默认画风为**动漫 / 插画风格**，适合漫剧和短篇动态漫画。你可以通过修改项目的「视觉风格」设置和各角色 / 场景的「视觉提示词」来调整画风方向，支持写实、赛博朋克、水彩、油画、像素风等多种风格。画风的最终呈现还与所选图像生成模型有关。

### 制作一集漫剧大概需要多长时间？

取决于篇幅和复杂度。以一个 **5 分钟、10 个镜头**的短篇漫剧为例，AI 导演团队通常需要 **1-2 小时**完成全部流程：剧本和角色设定约 20 分钟，分镜设计约 15 分钟，图像生成约 30 分钟，视频生成约 20 分钟，配音约 10 分钟。每个环节都支持人工审核和调整，熟练用户完成一集 5 分钟漫剧的实际耗时通常在 2-3 小时（含流程串联）。

---

## 为什么选择 AntSK API？

本项目深度集成 [**AntSK API 平台**](https://api.antsk.cn/)，为创作者提供极致性价比的 AI 能力：

### 全模型覆盖
* **文本模型**: GPT-6.3、GPT-6.2、Claude Opus 5.6、Claude Opus 5.5
* **视觉模型**: Nano Banana Pro、GPT Image 2.6
* **视频模型**: Sora-2、Veo-3.1、Vidu、Seedance 2.0、happyhorse 等
* **一站式调用**：统一 API 接口，无需多平台切换。OpenAI 兼容协议，零代码迁移成本。

### 超值定价
* **官方 1–2 折**：所有模型价格约为官方渠道的 10%–20%
* **按需计费**：无最低消费，用多少付多少
* **企业级稳定性**：99.9% SLA 保障，7x24 技术支持

[**立即注册领取免费额度**](https://api.antsk.cn/) →

---

## 快速开始

1. **完成账号 / 密钥配置**：首次进入时在新手引导、账号中心或模型配置中填入 AntSK API Key / Token。[**立即购买**](https://api.antsk.cn)
2. **创建项目**：在项目中心新建项目，后续所有季、集、资源和交付结果都会围绕该项目沉淀。
3. **搭建项目框架**：进入项目概览后，选择手动新建季 / 集，或直接导入整篇小说，让系统自动拆分多集草稿。
4. **补充项目资源**：按需先整理项目角色、场景、道具和世界观，让后续每一集都能复用统一设定。
5. **进入 Phase 01 叙事规划**：生成结构化剧本，并手动校对角色、动作、台词、提示词；如需批量生产，可先审阅「全自动模式」方案。
6. **进入 Phase 02 / 03**：先补齐一致性资产，再在镜头制作里生成首帧、尾帧、九宫格分镜和视频片段。
7. **进入 Phase 04 / 05**：在成片交付中预览、粗剪、导出与备份；若需要统一修正生成质量，再回到提示词管理集中调整。

---

## 项目部署

### 镜像部署

```bash
# 1. 获取部署文件
git clone https://github.com/shuyu-labs/BigBanana-AI-Director.git
cd BigBanana-AI-Director

# 2. 启动官方镜像
# 首次启动时会自动拉取并启动所需官方镜像
docker-compose up -d

# 3. 访问应用
# 浏览器打开 http://localhost:3005

# 查看日志
docker-compose logs -f

# 停止服务
docker-compose down
```

> **Apple Silicon（M1–M4）说明**：官方镜像目前仅提供 `linux/amd64` 架构，`docker-compose.yaml` 已默认指定 `platform: ${DOCKER_PLATFORM:-linux/amd64}`，Docker Desktop 会自动通过 Rosetta / QEMU 转译运行，可直接使用 `docker-compose up -d`。如需原生 arm64 性能，推荐使用下方「从源码构建」在本机构建 arm64 镜像。后续发布多架构镜像后，可设置 `DOCKER_PLATFORM=linux/arm64` 拉取原生镜像。

### 更新官方镜像

```bash
# 拉取最新版官方镜像并重建容器
docker-compose pull
docker-compose up -d --force-recreate
```

### 从源码构建（可选）

仓库包含完整源码与 Dockerfile，也可以直接从源码构建（按当前机器架构原生构建，Apple Silicon 会自动构建 arm64 镜像）：

```bash
git clone https://github.com/shuyu-labs/BigBanana-AI-Director.git
cd BigBanana-AI-Director
docker-compose -f docker-compose.build.yaml up -d --build
```

---

## 在线使用

无需下载客户端，直接访问在线版即可开始使用：

**[https://director.tree456.com/](https://director.tree456.com/)**

> 推荐直接在浏览器中打开在线版，随时开始使用，无需安装，始终保持最新版本。

---

## 加入交流群

扫码加入【大香蕉】产品体验群，与其他创作者交流经验、获取最新功能更新：

<div align="center">
<img src="./images/qrcode.jpg" width="300" alt="微信群二维码">
<p><i>微信扫码加入交流群</i></p>
</div>

---

## 轻量级创作工具推荐

如果你需要**快速完成单次创作任务**，可以试试我们的在线工具平台：

**[BigBanana 创作工坊](https://bigbanana.tree456.com/)** 提供：

* [AI 绘图](https://bigbanana.tree456.com/gemini-image.html)：文字转图片，支持多种风格
* [AI PPT](https://bigbanana.tree456.com/ppt-content.html)：一键生成演示文稿
* [AI 视频](https://bigbanana.tree456.com/ai-video-content.html)：智能视频内容生成
* [小红书文案](https://bigbanana.tree456.com/redink-content.html)：爆款标题和内容生成
* [AI 小说创作](https://bigbanana.tree456.com/novel-creation.html)：智能小说生成与续写
* [AI 动漫生成](https://bigbanana.tree456.com/anime-content.html)：动漫风格图片创作

**无需安装**：浏览器直接使用，即开即用。

**适合场景**：日常创作、快速原型、灵感验证。
**本项目更适合**：系统化短剧制作、批量视频生产、工业化工作流。

---

## 许可证

本项目采用 [PolyForm Noncommercial 1.0.0](./LICENSE)（源码开放，非 OSI 批准的开源许可证）。

- ✅ 允许个人学习、研究、实验、非商业创作
- ✅ 允许修改和再分发（限非商业目的，需保留版权声明与 `Required Notice`，并附带许可证文本或链接）
- ❌ 商业使用需获得商业授权（含企业内部生产经营、付费服务、SaaS、OEM / 白标等）
- ❌ 不得使用 BigBanana / AntSK 的名称、Logo 等品牌资产（详见 [TRADEMARK.md](./TRADEMARK.md)）

商业授权咨询：**antskpro@qq.com** ｜ 详见 [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)

> 企业可申请 30 天免费评估授权；年营收不超过 100 万元的小微团队可申请免费商用授权，详见 [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)。

> 中文参考译本见 [LICENSE.zh-CN.md](./LICENSE.zh-CN.md)；如与英文原文不一致，以英文原文为准。

---

## 相关链接

| 资源 | 地址 |
|------|------|
| GitHub 仓库 | [github.com/shuyu-labs/BigBanana-AI-Director](https://github.com/shuyu-labs/BigBanana-AI-Director) |
| 在线体验 | [director.tree456.com](https://director.tree456.com/) |
| 商业授权咨询 | [AI 漫剧制作平台与商业授权](https://director.tree456.com/ai-motion-comic-generator.html) |
| 发布策略 | [RELEASE-POLICY.md](./RELEASE-POLICY.md) |
| 商业授权说明 | [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md) |
| 许可证 | [PolyForm Noncommercial 1.0.0](./LICENSE) |
| AntSK API 注册 | [api.antsk.cn](https://api.antsk.cn/) |
| 轻量创作工坊 | [bigbanana.tree456.com](https://bigbanana.tree456.com/) |

---

*Built for Creators, by BigBanana.*
