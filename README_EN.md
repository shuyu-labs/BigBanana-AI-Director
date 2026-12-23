# BigBanana (大香蕉) AI Director — AI Motion Comic Workbench

> **AI-Powered End-to-End Short Drama & Motion Comic Platform**
> *Industrial AI Motion Comic & Video Workbench*

[![中文](https://img.shields.io/badge/Language-中文-gray.svg)](./README.md)
[![English](https://img.shields.io/badge/Language-English-blue.svg)](./README_EN.md)
[![日本語](https://img.shields.io/badge/Language-日本語-gray.svg)](./README_JA.md)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-lightgrey.svg)](./LICENSE)
[![Deploy: Docker](https://img.shields.io/badge/Deploy-Docker-2496ED.svg)](./docker-compose.yaml)
[![Platform: Web / Windows / macOS](https://img.shields.io/badge/Platform-Web%20%7C%20Windows%20%7C%20macOS-informational.svg)](#online-version)

---

## Beginner Course: First Class · Your First AI Short Drama Lesson

**New to AI short dramas or motion comics and unsure where to start?** Purchase the companion course **《First Class：AI 短剧第一课》** to learn the creative process, then put it into practice with the BigBanana workbench.

**[View course details and purchase →](https://flowus.cn/share/d4cc435a-bbe7-41ba-93d3-f15670203fdc?code=210JV0)**

---

## TL;DR (Understand this project in 30 seconds)

| Question | Answer |
|----------|--------|
| **What is BigBanana?** | An **industrial AI production workbench** for short dramas and motion comics, also known as "大香蕉 AI Director". It covers the full pipeline: script, characters, storyboard, keyframes, video, dubbing, and final export. |
| **How is it different from "one-click" tools?** | It rejects "slot machine" generation. Instead it uses a **Script-to-Asset-to-Keyframe** workflow: lock down character and scene assets first, then control every shot with start/end keyframes — not luck with prompts. |
| **Who is it for?** | Serial-content creators who need **long-term character consistency**, web-novel IP adaptation teams, and content studios with script awareness willing to do light manual tuning. |
| **Who is it NOT for?** | Users who want one button to produce a viral hit, or refuse to touch storyboards or dialogue. This is an **industrial production tool, not a one-click toy**. |
| **Is it free?** | Free for personal study and noncommercial use (PolyForm Noncommercial 1.0.0); commercial use requires a commercial license. AI model calls are billed by usage via your own API Key. |
| **How can I run it?** | Three ways: online version (open in browser), self-hosted Docker, or Windows / macOS desktop client. |
| **Where is my data stored?** | Mainly in your **local browser environment** (IndexedDB), not on a server. Your character IP and creative work stay in your hands. |

---

## What is BigBanana AI Director

**BigBanana AI Director (Chinese name: 大香蕉 AI 漫剧工场)** is an **AI-powered, one-stop platform** for **short dramas** and **motion comics**, built for creators who want to go from idea to final video fast.

Moving away from the traditional "slot machine" style of random generation, BigBanana adopts an industrial **"Script-to-Asset-to-Keyframe"** workflow. With deep integration of AntSK API's advanced AI models, it enables **one-sentence to complete drama** — fully automated from **script** to **final video**, while maintaining precise control over character consistency, scene continuity, and camera movement.

### The core problem it solves

The most critical pain point in AI motion comics isn't image quality or dubbing — it's **character consistency**. Change the shot and the face changes; the audience is instantly pulled out of the story. BigBanana is designed around this exact problem: **cast your actors and build your set first, then start shooting.**

---

## How it compares to other AI motion comic tools

| Dimension | Typical AI tools (generation-first, e.g. Kling / Jimeng) | BigBanana AI Director |
|-----------|-----------------------------------------------------------|------------------------|
| **Positioning** | Image / video generation core, single image or clip | Industrial full-pipeline production workbench |
| **Character stability** | Frequent face drift across generations | Character sheet + wardrobe system + context awareness — triple constraint |
| **Workflow** | Single image / single clip generation | Script → Asset → Keyframe → Final video, integrated |
| **Video control** | Mainly text prompts, unstable results | Explicit start/end keyframes; the model interpolates between them |
| **Scene continuity** | Hard to guarantee | Scene concept art unifies lighting and style; assets reusable across episodes |
| **Output target** | Faster sharing on social platforms | Connects to professional post-production (Premiere / Resolve) |
| **Data handling** | Often depends on cloud upload | Local browser storage, better privacy |
| **Automation level** | High (but low controllability) | Medium-high (manual tuning needed, highest controllability) |

> In one sentence: **BigBanana is not the most automated AI motion comic tool, but it is one of the most controllable.**

---

## Release Policy

This project is source-available under the [PolyForm Noncommercial License 1.0.0](./LICENSE): free for personal study, research, and noncommercial use. **Commercial use (including internal business production, paid services, SaaS / hosting, OEM / white-label, resale, etc.) requires a commercial license.**

Earlier versions were published under CC BY-NC-SA 4.0 / BigBanana Community License 1.0; licenses of already-published versions are not revoked by this change. See [RELEASE-POLICY.md](./RELEASE-POLICY.md) and [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md).

---

## UI Showcase

### Project Management
![Project Management](./images/项目管理.png)

### Project Overview & Novel Import
![Full Novel Import](./images/导入整篇小说.png)

### Worldview Building
![Worldview Building](./images/世界观.png)

### Phase 01: Narrative Planning
![Script Creation](./images/剧本创作.png)
![Script & Story](./images/剧本与故事.png)

### Phase 02: Consistency Assets
![Character & Scene](./images/角色场景.png)
![Scenes](./images/场景.png)
![Props](./images/道具.png)

### Phase 03: Shot Production
![Director Workbench](./images/导演工作台.png)
![Nine-Grid Storyboard](./images/镜头九宫格.png)
![Shots & Frames](./images/镜头与帧.png)
![Shots & Frames Detail](./images/镜头与帧1.png)

### Phase 04: Delivery Center
![Editing & Delivery](./images/CutOs剪辑.png)
![Delivery Center](./images/成片导出.png)

### Prompt Management
![Prompt Management](./images/提示词管理.png)

---

## Core Philosophy: Keyframe-Driven

Traditional Text-to-Video models often struggle with specific camera movements and precise start/end states. BigBanana introduces the animation concept of **Keyframes**:

1. **Draw First, Move Later**: First, generate precise Start and End frames.
2. **Interpolation**: Use models supporting start/end frames, such as Vidu Q3, to generate smooth video transitions between these two frames.
3. **Asset Constraint**: All visual generation is strictly constrained by "Character Sheets" and "Scene Concepts" to prevent hallucinations or inconsistencies.

### Triple guarantee for character consistency

This is BigBanana's core competitive advantage, and the key to whether an AI motion comic can run as a series:

| Mechanism | What it does |
|-----------|--------------|
| **1. Character Sheet system** | Generates a standard reference image for each character as the visual anchor for the whole production. Every shot references this "face". |
| **2. Wardrobe system** | One character can carry multiple looks (daily wear, battle gear, injured state). All variants derive from the Base Look, keeping facial features intact. **Change the outfit, not the person.** |
| **3. Context-aware generation** | Shot generation automatically reads the current scene image, character wardrobe reference, and prop reference. No shot starts from zero — the system "knows" what came before. |

---

## Core Modules

### Project Workspace

* **Project Hub**: Centralized management of recent projects, account entry, model configuration, global asset library, and full-library import/export.
* **Project Overview**: Organizes content by "Project → Season → Episode". Supports importing a full novel and auto-splitting it into multi-episode drafts, plus full-project backup export.
* **Project Resources & Worldview**: Before producing a single episode, consolidate character / scene / prop resources plus worldview anchors such as maps, regions, locations, and music style. This information is continuously injected into subsequent story, asset, and shot generation.

### Phase 01: Narrative Planning

* **Structured script generation**: Input a story outline, novel excerpt, or single-episode idea; the AI decomposes it into structured characters, scenes, props, and shots.
* **Configuration-driven generation**: Set language, target duration, visual style, and model combination to control the entire downstream pipeline.
* **Default chat model**: Uses `gpt-6.1-sol`; API Key validation uses the same default model. Chat model presets follow the built-in list in `types/model.ts`; if the previously active model is removed, the system falls back to the default model while keeping any still-available selected model unchanged.
* **Chat token parameter compatibility**: GPT-6 series models (including `gpt-6.1-sol`) use `max_completion_tokens`, while other models keep `max_tokens`. API Key validation, streaming / non-streaming chat, and image style recognition all select the field based on the actual API model name; custom models' `apiModel` mapping applies as well. Existing token limits are unchanged.
* **Legacy episode compatibility**: The built-in `gpt-5.6-terra` model is retained; episodes that specify this model continue to use Terra regardless of the currently active model.
* **Fallback for invalid chat models**: When an explicitly specified chat model is not in the registry (or its API model name does not match uniquely), the system logs a warning and uses the default model instead of the currently active model. Invalid selections in legacy episodes and old model configurations are written back to the default model; registered custom models and historical generation records are preserved. Calls that do not specify a model still use the currently active model.
* **AI continuation & manual refinement**: Continue, rewrite, and manually edit script text, character visual descriptions, shot actions, dialogue, and prompts.
* **Full-auto plan pre-review**: Before batch generation begins, the system presents a full-auto production plan, letting you decide shot by shot whether to use the "nine-grid storyboard" or "start/end keyframe" pipeline.

### Phase 02: Consistency Assets

* **Character consistency casting**: Generate a standard reference image for each character and maintain consistent identity across multiple looks via the wardrobe system.
* **Scene / prop assetization**: Beyond generating core scene images, build independent prompts, reference images, and form references for reusable props.
* **Asset library reuse**: Select characters, scenes, and props from project resources or a cross-project asset library to reduce redundant setup.
* **Batch gap-filling**: One-click completion of missing character, scene, and prop images to prepare stable context for shot production.

### Phase 03: Shot Workbench

* **Grid-based shot workbench**: Manage all shots panoramically, inspecting narrative action, character, scene, and prop context shot by shot.
* **Precise keyframe control**: Generate, upload, inherit, and edit Start Frame / End Frame for tighter control over shot start and end states.
* **Nine-grid storyboard preview**: Generate 9 candidate angles first, then choose a full image or crop a single cell as the first frame to confirm composition quickly.
* **Context-aware generation**: Shot generation automatically reads the current scene image, character wardrobe reference, and prop reference, significantly reducing continuity breaks.
* **Dual video pipelines**: Supports both single-image Image-to-Video and start/end keyframe interpolation.
* **New Vidu Q3 / Q4 API**: AntSK creates tasks with `/v1/videos` and polls `/v1/videos/{id}`, passing `seconds`, `resolution`, `audio`, `aspect_ratio`, and `images` at the top level. `seconds` must be a string (e.g. `"3"`), and images are always passed as an `images` string array; the gateway's `input_reference` only accepts a single string and cannot take an image array. The frontend still validates duration as an integer. Q3 Pro/Turbo supports 1–16 seconds: 1 image for image-to-video, 2 images in order as start/end frames, and 3–7 images as multi-reference. Q4 Preview supports 3–16 seconds: 1 image for image-to-video and 2–15 images as multi-reference, with no start/end frame mode. Defaults are 720p with audio enabled, billed per second (prices subject to the platform). The workbench and Director Assistant automatically collect scene, character, and prop references and label them with `[@N]`; start/end frames in multi-reference mode are content references only. For Q3, "first frame + one asset image" explicitly prompts the user to add references up to at least 3 to avoid accidentally using the start/end frame mode; excess images are never silently dropped at the API layer. Run `npm run test:vidu` to verify the protocol offline with no video cost. Creation, polling, and MP4 download have been verified with Q3 Turbo, 1 second, and 3 reference images; the output duration was about 1.04 seconds. Other models and modes are covered by offline regression tests.

* **Vidu per-second pricing**: Q3 Turbo is $0.4/second; Q3 Pro and Q4 Preview are both $0.875/second. Q4 Preview is Vidu's strongest reference model.
* **Muse Video 2 / Kling 4.5 / Gemini Omni video models**: `muse-video-2` costs $0.3/sec (billed per second), supports an integer duration of 5–30 seconds (default 5 seconds), 720p, and 16:9 / 9:16. Images are accepted only through the `reference_images` array (multi-reference) and single-frame fields such as `image` / `input_reference` / `image_url` are rejected. The workbench and Director Assistant collect the first frame (or full grid image), scene, characters/wardrobe, and props as references, up to 10 total including the opening image, send them as `reference_images`, and add `@N` prompt annotations automatically. `kling-4.5` costs $0.6/sec (billed per second), supports 3–45 seconds (default 5 seconds), 1080p, and 16:9 / 9:16 / 1:1, and accepts only a single `image_url` first frame (a first frame or the full grid image); it does not support multiple references, end frames, or frame arrays. Both reuse the original `muse-video` JSON `POST /v1/videos` async flow, and legacy `muse-video` selections migrate to `muse-video-2` via alias. `gemini-omni-1.2-flash` stays at $3 per run, supports 3–15 seconds, defaults to 5 seconds at 720p, and always uses multi-reference mode on the platform: the first frame (starting composition), scene, characters/wardrobe, and props are passed as an `image_references` string array, up to 10 images including the first frame. Any existing end frame is ignored by the workbench / Director Assistant with a notice, so asset references are no longer lost and `first_frame` / `last_frame` are not sent; the first frame is only a reference image and does not guarantee upstream first-frame locking. Even without asset images, the first frame is placed in a single-element reference array. All three are forwarded through the new-api gateway to `gemini_image_size_zicc` via JSON `POST /v1/videos` with a numeric `duration`, polled at `/v1/videos/{id}` using the same task ID, and downloaded from `/content` with Bearer authentication. Success statuses `done/completed/succeeded/success` and cancelled/expired failure statuses are supported; non-JSON statuses, unknown statuses, and non-video downloads raise explicit errors. Both `video/*` and `application/octet-stream` binary content are supported, and JSON relative paths are not treated as downloaded video. Per-second models are quoted in batch budgets by video duration; actual billing is determined by the gateway price card. Run `npm run test:omni-muse` to verify offline with no video cost.

* **HappyWan / Kling-V3**: These use the same gateway channel as HappyHorse and submit multipart `input_reference[]` in order to `/v1/videos`. The workbench and Director Assistant collect the opening frame, scenes, characters, and props, with the proxy accepting up to 9 images in total. HappyWan uses the opening frame together with the assets as references; Kling-V3 uses the first image as the start frame and requires at least one additional distinct reference image. Both support 3–15 seconds, 720p, landscape, and portrait. Batch budget is calculated at $0.30/second for HappyWan and $1.20/second for Kling-V3. During deployment, point gateway models `happywan` and `Kling-V3` to the updated `sora2hh-soph` and configure the corresponding rates in the gateway.

### Phase 04: Delivery Center

* **Timeline preview & render tracking**: Real-time view of shot completion, rough-cut timeline, and render logs.
* **CutOS-style AI rough cut**: Built-in timeline editor for reordering, trimming, filtering, and pre-export checks on generated shots.
* **Multiple delivery formats**: Export master video, clip archives, and source assets for continued post-production in Premiere / Resolve.
* **Episode-level backup**: Import/export episode data for cross-device migration and collaboration.

### Phase 05: Prompt Management

* **Centralized search & edit**: View template, character, scene, prop, keyframe, and video prompts in one place.
* **Version rollback**: Keep prompt edit history and revert quickly to older versions.
* **Cross-stage debugging**: When results are unstable, return here to locate and fix upstream prompt issues.

---

## Three ways to run it

| Method | Description | Best for |
|--------|-------------|----------|
| **Online version** | Open [director.tree456.com](https://director.tree456.com/) directly in your browser, no installation | Quick trials, always-on access, always latest |
| **Self-hosted Docker** | `docker-compose up -d` to start; browse to `localhost:3005` | Private deployment, internal networks, full data control |
| **Desktop client** | Windows 10+ / macOS 11+, built on Electron, ~122MB installer, ready out of the box | Offline script editing, local workflows |

### Runtime

* **Delivery**: Public GitHub repository (stable source), `docker-compose.yaml`, and official Docker images.
* **Runtime**: Launch with the official Docker image in one command, or build from the public source; open `localhost:3005` in your browser.
* **Model access**: Text, image, and video models are unified through AntSK API by default for one-stop configuration and invocation.
* **Data storage**: Project data is stored mainly in the local browser environment, suited to individual creation and lightweight collaboration. Upgrades follow community stable releases.

---

## FAQ

### Is BigBanana free? Are there hidden charges?

Free for personal study, research, and noncommercial use. The Docker image, desktop client, and online version charge no license fee, subscription, or feature-unlock fee. **Commercial use requires a commercial license** (studio / enterprise production, paid services, SaaS, OEM / white-label, etc. — see [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)). **AI model usage fees are billed by each provider based on actual consumption** — you register and configure your own API Key. For a low-cost trial, start with models offering generous free tiers (such as DeepSeek).

### Do I need a commercial license for commercial use?

Yes. This project is licensed under the PolyForm Noncommercial License 1.0.0, which permits noncommercial use only. Commercial use — studio / enterprise production, paid services, SaaS / hosting, OEM / white-label, resale, etc. — requires a commercial license. Enterprises can apply for a free 30-day evaluation license; small teams with annual revenue of no more than RMB 1,000,000 can apply for a free commercial license. See [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md).

### Can I use generated content commercially? Who owns the copyright?

Content created with BigBanana is **owned by the creator**. Two caveats apply:
1. This project's code uses the **PolyForm Noncommercial 1.0.0** license — **commercial use requires a commercial license** (contact antskpro@qq.com).
2. Each AI model provider has different terms for AI-generated content (e.g. OpenAI permits commercial use, Google has specific restrictions). Check the relevant provider's service agreement before commercial use.

### Do I have to use AntSK API? Can I switch model providers?

This project uses AntSK API by default for unified access, with the advantages of **cross-model compatibility** (text / image / video configured in one place) and **pricing well below official rates** (roughly 10–20% of official pricing). If you prefer other channels, you are entirely free to use OpenAI or Google official services instead — that is a normal and respected choice. For private model gateways or deep customization, contact **antskpro@qq.com**.

### Where is my data stored? Is it safe?

Project data is stored mainly in the **local browser environment (IndexedDB)** without server-side dependency. Scripts, character designs, and generated images stay primarily on your local device. This matters especially for creators incubating original characters and unreleased IP — **your character assets should stay in your hands.**

> Note: local storage suits individual creation and lightweight collaboration. For real-time multi-user collaboration, contact **antskpro@qq.com**.

### Is it beginner-friendly? How steep is the learning curve?

BigBanana is an **industrial production tool**, not a one-click toy. You don't need to draw or edit video, but you do need some script awareness and a willingness to do light manual tuning on storyboards and dialogue. If your goal is "one button, instant viral hit", this tool is probably not for you.

### Which operating systems are supported? What are the requirements?

**Windows 10 and above** and **macOS 11 and above**, as an Electron-based desktop client. The installer is about 122MB and works out of the box — no extra runtime or dependency installation. A stable internet connection is required to call AI model APIs. An **online version** (browser-based) and **Docker deployment** are also available as install-free alternatives.

### What is the default art style? Can I switch to realism?

The default style is **anime / illustration**, suited to motion comics and short dynamic comics. You can adjust the direction by changing the project's "visual style" setting and the "visual prompts" for each character / scene — supporting realism, cyberpunk, watercolor, oil painting, pixel art, and more. The final result also depends on the chosen image generation model.

### How long does one episode take?

It depends on length and complexity. For a **5-minute short motion comic with 10 shots**, the AI director team typically needs **1-2 hours** for the full pipeline: script and character setup about 20 minutes, storyboard design about 15 minutes, image generation about 30 minutes, video generation about 20 minutes, and dubbing about 10 minutes. Every stage supports human review and adjustment. For experienced users, a 5-minute episode realistically takes 2-3 hours including pipeline handoffs.

---

## Why AntSK API?

This project deeply integrates the [**AntSK API platform**](https://api.antsk.cn/) to give creators maximum value from AI capabilities:

### Full model coverage
* **Text models**: GPT-6.3, GPT-6.2, Claude Opus 5.6, Claude Opus 5.5
* **Vision models**: Nano Banana Pro, GPT Image 2.6
* **Video models**: Sora-2, Veo-3.1, Vidu, Seedance 2.0, happyhorse, and more
* **One-stop invocation**: Unified API interface, no multi-platform switching. OpenAI-compatible protocol, zero-code migration.

### Pricing advantage
* **10–20% of official rates**: all model prices are roughly 10–20% of official channel pricing
* **Pay as you go**: no minimum spend
* **Enterprise-grade stability**: 99.9% SLA, 24x7 technical support

[**Register now for free credits**](https://api.antsk.cn/) →

---

## Getting Started

1. **Configure account / key**: On first launch, enter your AntSK API Key / Token in the onboarding wizard, account center, or model configuration. [**Buy now**](https://api.antsk.cn)
2. **Create a project**: Create a project in the Project Hub. All seasons, episodes, assets, and deliveries accumulate around it.
3. **Build the project frame**: In Project Overview, manually create seasons / episodes, or import a full novel and let the system auto-split multi-episode drafts.
4. **Populate project resources**: Organize characters, scenes, props, and worldview so every subsequent episode reuses unified settings.
5. **Enter Phase 01 Narrative Planning**: Generate a structured script and manually proofread characters, actions, dialogue, and prompts. For batch production, review the "full-auto mode" plan first.
6. **Enter Phase 02 / 03**: Complete consistency assets first, then generate first frames, last frames, nine-grid storyboards, and video clips in Shot Production.
7. **Enter Phase 04 / 05**: Preview, rough-cut, export, and back up in Delivery Center. To correct generation quality globally, return to Prompt Management.

---

## Deployment

### Image deployment

```bash
# 1. Get deployment files
git clone https://github.com/shuyu-labs/BigBanana-AI-Director.git
cd BigBanana-AI-Director

# 2. Start the official image
# Required official images are pulled and started automatically on first run
docker-compose up -d

# 3. Access the app
# Open http://localhost:3005 in your browser

# View logs
docker-compose logs -f

# Stop services
docker-compose down
```

> **Apple Silicon (M1–M4) note**: The official images are currently published for `linux/amd64` only. `docker-compose.yaml` sets `platform: ${DOCKER_PLATFORM:-linux/amd64}`, so Docker Desktop can run them automatically through Rosetta / QEMU emulation with `docker-compose up -d`. For native arm64 performance, use "Build from source" below to build an arm64 image locally. Once multi-arch images are published, set `DOCKER_PLATFORM=linux/arm64` to pull the native image.

### Update the official image

```bash
# Pull the latest official image and recreate containers
docker-compose pull
docker-compose up -d --force-recreate
```

### Build from source (optional)

The repository contains the full source code and Dockerfiles. You can also build directly from source (built natively for your machine's architecture; Apple Silicon automatically builds an arm64 image):

```bash
git clone https://github.com/shuyu-labs/BigBanana-AI-Director.git
cd BigBanana-AI-Director
docker-compose -f docker-compose.build.yaml up -d --build
```

---

## Online version

No client download needed — open the online version and start immediately:

**[https://director.tree456.com/](https://director.tree456.com/)**

> We recommend using the online version directly in your browser: always up to date, no installation required.

---

## Community

Scan the QR code to join the [大香蕉] product community, exchange experience with other creators, and get the latest feature updates:

<div align="center">
<img src="./images/qrcode.jpg" width="300" alt="WeChat group QR code">
<p><i>Scan with WeChat to join</i></p>
</div>

---

## Lightweight Creation Tools

If you need to **finish a single creation task quickly**, try our online tool platform:

**[BigBanana Creation Studio](https://bigbanana.tree456.com/)** offers:

* [AI Drawing](https://bigbanana.tree456.com/gemini-image.html): text to image, multiple styles
* [AI PPT](https://bigbanana.tree456.com/ppt-content.html): one-click presentation generation
* [AI Video](https://bigbanana.tree456.com/ai-video-content.html): smart video content generation
* [Xiaohongshu Copywriting](https://bigbanana.tree456.com/redink-content.html): viral titles and content
* [AI Novel Writing](https://bigbanana.tree456.com/novel-creation.html): intelligent novel generation and continuation
* [AI Anime Generation](https://bigbanana.tree456.com/anime-content.html): anime-style image creation

**No installation**: use directly in the browser.

**Best for**: daily creation, rapid prototyping, idea validation.
**This project is better for**: systematic drama production, batch video production, industrial workflows.

---

## License

This project is released under the [PolyForm Noncommercial 1.0.0](./LICENSE) license (source-available; not an OSI-approved open source license).

- ✅ Personal study, research, experimentation, and noncommercial creation permitted
- ✅ Modification and redistribution permitted for noncommercial purposes, provided copyright notices and the `Required Notice` are kept and the license text or URL is included
- ❌ Commercial use requires a commercial license (including internal business production, paid services, SaaS, OEM / white-label, etc.)
- ❌ No right to use BigBanana / AntSK names, logos, or other brand assets (see [TRADEMARK.md](./TRADEMARK.md))

Commercial licensing: **antskpro@qq.com** | See [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)

> Enterprises can apply for a free 30-day evaluation license; small teams with annual revenue of no more than RMB 1,000,000 can apply for a free commercial license. See [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md).

> A Chinese reference translation is available at [LICENSE.zh-CN.md](./LICENSE.zh-CN.md). If there is any inconsistency, the English text controls.

---

## Links

| Resource | URL |
|----------|-----|
| GitHub repository | [github.com/shuyu-labs/BigBanana-AI-Director](https://github.com/shuyu-labs/BigBanana-AI-Director) |
| Online demo | [director.tree456.com](https://director.tree456.com/) |
| Commercial licensing | [AI Motion Comic Platform & Commercial Licensing](https://director.tree456.com/ai-motion-comic-generator.html) |
| Release policy | [RELEASE-POLICY.md](./RELEASE-POLICY.md) |
| Commercial license | [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md) |
| License | [PolyForm Noncommercial 1.0.0](./LICENSE) |
| AntSK API registration | [api.antsk.cn](https://api.antsk.cn/) |
| Lightweight creation studio | [bigbanana.tree456.com](https://bigbanana.tree456.com/) |

---

*Built for Creators, by BigBanana.*
