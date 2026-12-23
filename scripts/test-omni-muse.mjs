import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture } from './director-test-fixture.mjs';

const temp = await mkdtemp(path.join(tmpdir(), 'omni-muse-test-'));
const originalFetch = globalThis.fetch;
const originalStorage = globalThis.localStorage;
const originalSetTimeout = globalThis.setTimeout;
const originalFileReader = globalThis.FileReader;
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
globalThis.setTimeout = (callback, ms, ...args) => [5000, 10000].includes(ms)
  ? originalSetTimeout(callback, 0, ...args)
  : originalSetTimeout(callback, ms, ...args);
globalThis.FileReader = class {
  readAsDataURL(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
      this.onloadend?.();
    }, () => this.onerror?.());
  }
};

const response = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const image = (index) => `https://example.com/reference-${index}.png`;
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const pngImage = (index) => `data:image/png;base64,${Buffer.concat([
  Buffer.from(png.split(',')[1], 'base64'), Buffer.from([index]),
]).toString('base64')}`;
const videoBytes = 'offline-video-bytes';
const videoDataUrl = `data:video/mp4;base64,${Buffer.from(videoBytes).toString('base64')}`;
const request = (model = 'muse-video-2', overrides = {}) => ({
  prompt: 'A kite rises over a quiet field.',
  aspectRatio: '16:9',
  duration: 5,
  model,
  requestModel: model,
  normalizedRequestModel: model,
  resolvedVideoModelId: model,
  resolvedEndpoint: '/v1/videos',
  resolvedProviderId: 'antsk',
  apiBase: 'https://api.example.com',
  apiKey: 'offline-test-credential',
  preparedReferenceImages: [],
  ...overrides,
});
const configureRegistry = (api) => {
  const state = api.loadRegistry();
  storage.set('bigbanana_model_registry', JSON.stringify({
    ...state,
    globalApiKey: 'offline-test-credential',
  }));
};

try {
  const outfile = path.join(temp, 'omni-muse.mjs');
  await build({
    stdin: {
      contents: `
        export * from "./types/model";
        export * from "./services/videoModelCapabilities";
        export { loadRegistry, getSelectableVideoModels } from "./services/modelRegistry";
        export { AVAILABLE_VIDEO_MODELS } from "./services/modelConfigService";
        export { generateVideo, reconcileVideo } from "./services/ai/video";
        export { chatCompletion } from "./services/ai/apiCore";
        export * from "./services/productionTasks";
        export * from "./services/productionBudget";
        export { buildAutoProductionPlan, applyManualAutoProductionShotOverride, recommendAutoProductionPlanWithAI } from "./services/autoProductionService";
        export { resolveVideoHandlerId } from "./services/ai/video/router";
        export { buildOmniMuseVideoPayload, generateOmniMuseVideo } from "./services/ai/video/providers/omniMuseAsync";
        export { routeVideoFrameInputs, prepareViduVideoReferenceBundle, buildVideoPrompt, resolveShotVideoInputMode } from "./components/ShotExecution/utils";
        export { DEFAULT_PROMPT_TEMPLATE_CONFIG } from "./services/promptTemplateService";
        export { isVideoDataUrl, dataUrlToBlob, VideoDownloadError } from "./services/videoStorageService";
        export { isContinuousVideoDurationRange } from "./lib/videoDurationUtils";
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    loader: { '.png': 'dataurl' },
    logLevel: 'error',
    define: { 'import.meta.env': '{}' },
  });
  const api = await import(pathToFileURL(outfile).href);
  let passed = 0;
  const test = async (name, fn) => {
    storage.clear();
    globalThis.fetch = async (url) => {
      throw new Error(`Unexpected network request: ${url}`);
    };
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  };

  await test('catalogs, pricing, default durations and continuous sliders match the contract', async () => {
    const english = JSON.parse(await readFile(path.join(process.cwd(), 'locales', 'en', 'common.json'), 'utf8'));
    for (const [id, price, min, max, ratios, perSecond] of [
      ['muse-video-2', '0.3', 5, 30, ['16:9', '9:16'], true],
      ['kling-4.5', '0.6', 3, 45, ['16:9', '9:16', '1:1'], true],
      ['gemini-omni-1.2-flash', '3', 3, 15, ['16:9', '9:16'], false],
    ]) {
      const model = api.BUILTIN_VIDEO_MODELS.find((item) => item.id === id);
      const legacy = api.AVAILABLE_VIDEO_MODELS.find((item) => item.value === id);
      const durations = Array.from({ length: max - min + 1 }, (_, index) => index + min);
      assert.ok(model?.isEnabled && model.isBuiltIn);
      assert.equal(model.apiModel, id);
      assert.equal(model.providerId, 'antsk');
      assert.equal(model.endpoint, '/v1/videos');
      assert.equal(model.params.mode, 'async');
      assert.equal(model.params.defaultDuration, 5);
      assert.deepEqual(model.params.supportedDurations, durations);
      assert.deepEqual(legacy.supportedDurations, durations);
      assert.deepEqual(model.params.supportedAspectRatios, ratios);
      assert.equal(model.priceHint, perSecond
        ? `${price}$/秒，按秒计费`
        : `${price}$/次，按次计费，不乘视频秒数`);
      assert.equal(legacy.priceHint, model.priceHint);
      assert.equal(english.models.priceHints[id], perSecond
        ? `$${price}/sec, billed per second.`
        : `$${price}/generation, billed per request, not per second.`);
      assert.equal(api.isContinuousVideoDurationRange(durations), true);
      assert.ok(api.getSelectableVideoModels().some((item) => item.id === id));
    }
    assert.ok(!api.BUILTIN_VIDEO_MODELS.some((item) => item.id === 'muse-video'));
    assert.ok(!api.AVAILABLE_VIDEO_MODELS.some((item) => item.value === 'muse-video'));
  });

  await test('existing registries acquire the new models and migrate legacy muse-video selections', () => {
    const state = api.loadRegistry();
    storage.set('bigbanana_model_registry', JSON.stringify({
      ...state,
      models: state.models.filter((model) => !['muse-video-2', 'kling-4.5', 'gemini-omni-1.2-flash'].includes(model.id)),
    }));
    const loaded = api.loadRegistry();
    assert.deepEqual(loaded.activeModels, state.activeModels);
    for (const id of ['muse-video-2', 'kling-4.5', 'gemini-omni-1.2-flash']) {
      assert.ok(loaded.models.some((model) => model.id === id));
    }
    const legacyModel = { ...api.BUILTIN_VIDEO_MODELS.find((model) => model.id === 'muse-video-2'), id: 'muse-video', apiModel: 'muse-video' };
    storage.set('bigbanana_model_registry', JSON.stringify({
      ...state,
      models: [...state.models, legacyModel],
      activeModels: { ...state.activeModels, video: 'muse-video' },
    }));
    const migrated = api.loadRegistry();
    assert.ok(!migrated.models.some((model) => model.id === 'muse-video'));
    assert.equal(migrated.activeModels.video, 'muse-video-2');
  });

  await test('new models use JSON routing and correct frame/reference capabilities', () => {
    for (const id of ['muse-video-2', 'kling-4.5', 'gemini-omni-1.2-flash']) {
      assert.equal(api.resolveVideoHandlerId(request(id)), 'omni-muse-async');
      assert.equal(api.resolveVideoHandlerId(request(id, { resolvedProviderId: 'custom-gateway' })), 'omni-muse-async');
    }
    assert.equal(api.resolveVideoModelRouting('muse-video-2').family, 'muse');
    assert.equal(api.resolveVideoModelRouting('muse-video-2').supportsEndFrame, false);
    assert.equal(api.prefersStoryboardGridForVideoModel('muse-video-2'), false);
    assert.equal(api.supportsReferenceImageVideoInputs('muse-video-2'), true);
    assert.equal(api.resolveMaxVideoInputImagesForModel('muse-video-2'), 10);
    assert.equal(api.resolveVideoModelRouting('kling-4.5').family, 'kling');
    assert.equal(api.resolveVideoModelRouting('kling-4.5').supportsEndFrame, false);
    assert.equal(api.prefersStoryboardGridForVideoModel('kling-4.5'), true);
    assert.equal(api.supportsReferenceImageVideoInputs('kling-4.5'), false);
    assert.equal(api.resolveMaxVideoInputImagesForModel('kling-4.5'), 1);
    assert.equal(api.resolveVideoModelRouting('gemini-omni-1.2-flash').family, 'gemini-omni');
    assert.equal(api.resolveVideoModelRouting('gemini-omni-1.2-flash').supportsEndFrame, false);
    assert.equal(api.supportsReferenceImageVideoInputs('gemini-omni-1.2-flash'), true);
    assert.equal(api.resolveMaxVideoInputImagesForModel('gemini-omni-1.2-flash'), 10);
    assert.equal(api.resolveVideoHandlerId(request('sora-2')), 'sora-async');
    assert.equal(api.resolveVideoHandlerId(request('viduq3-turbo')), 'vidu-antsk-async');
    assert.equal(api.routeVideoFrameInputs('muse-video-2', image(1), image(2)).ignoredEndFrame, true);
    assert.equal(api.routeVideoFrameInputs('kling-4.5', image(1), image(2)).ignoredEndFrame, true);
    assert.equal(api.routeVideoFrameInputs('gemini-omni-1.2-flash', image(1), image(2)).ignoredEndFrame, true);
  });

  await test('Muse Video 2 JSON uses reference_images multi-reference with 720p and 5-30 seconds', () => {
    for (let duration = 5; duration <= 30; duration++) {
      assert.deepEqual(api.buildOmniMuseVideoPayload(request('muse-video-2', { duration, aspectRatio: '9:16' })), {
        model: 'muse-video-2',
        prompt: 'A kite rises over a quiet field.',
        duration,
        aspect_ratio: '9:16',
        resolution: '720p',
      });
    }
    const withStartImage = api.buildOmniMuseVideoPayload(request('muse-video-2', { preparedStartImage: image(1) }));
    assert.deepEqual(withStartImage.reference_images, [image(1)]);
    assert.match(withStartImage.prompt, /@1/);
    assert.ok(!Object.hasOwn(withStartImage, 'image'));
    assert.ok(!Object.hasOwn(withStartImage, 'image_url'));
    const withReferences = api.buildOmniMuseVideoPayload(request('muse-video-2', {
      preparedStartImage: image(1),
      preparedReferenceImages: [image(2), image(3)],
      referenceAnnotations: ['Scene', 'Character'],
    }));
    assert.deepEqual(withReferences.reference_images, [image(1), image(2), image(3)]);
    assert.match(withReferences.prompt, /@1/);
    assert.match(withReferences.prompt, /@3/);
    const subjects = api.buildOmniMuseVideoPayload(request('muse-video-2', {
      preparedReferenceSubjects: [{ name: 'Character', images: [image(1), image(2)] }],
    }));
    assert.deepEqual(subjects.reference_images, [image(1), image(2)]);
    assert.throws(() => api.buildOmniMuseVideoPayload(request('muse-video-2', {
      preparedStartImage: image(0),
      preparedReferenceImages: Array.from({ length: 10 }, (_, index) => image(index + 1)),
    })), /10/);
    assert.equal(api.buildOmniMuseVideoPayload(request('muse-video')).model, 'muse-video-2');
    for (const overrides of [
      { preparedEndImage: image(2) },
    ]) {
      assert.throws(() => api.buildOmniMuseVideoPayload(request('muse-video-2', overrides)), /Muse/);
    }
  });

  await test('Kling 4.5 JSON sends 1080p, 3-45 seconds and an optional single image_url frame', () => {
    for (const [duration, aspectRatio] of [[3, '16:9'], [5, '9:16'], [45, '1:1']]) {
      assert.deepEqual(api.buildOmniMuseVideoPayload(request('kling-4.5', { duration, aspectRatio })), {
        model: 'kling-4.5',
        prompt: 'A kite rises over a quiet field.',
        duration,
        aspect_ratio: aspectRatio,
        resolution: '1080p',
      });
    }
    const withStartImage = api.buildOmniMuseVideoPayload(request('kling-4.5', { preparedStartImage: image(1) }));
    assert.equal(withStartImage.image_url, image(1));
    assert.ok(!Object.hasOwn(withStartImage, 'image'));
    assert.ok(!Object.hasOwn(withStartImage, 'input_reference'));
    for (const overrides of [
      { preparedEndImage: image(2) },
      { preparedReferenceImages: [image(2)] },
      { preparedReferenceSubjects: [{ name: 'Character', images: [image(2)] }] },
    ]) {
      assert.throws(() => api.buildOmniMuseVideoPayload(request('kling-4.5', overrides)), /Kling/);
    }
  });

  await test('Kling 4.5 shares Sora grid prompts while Muse Video 2 uses reference prompts without exceeding short duration budgets', () => {
    const grid = {
      layout: { cols: 3, rows: 3, panelCount: 9 },
      panels: Array.from({ length: 9 }, (_, index) => ({
        index, shotSize: 'medium', cameraAngle: 'eye-level', description: `Kite movement ${index + 1}.`,
      })),
    };
    for (const language of ['English', '中文']) {
      const args = ['A kite rises.', 'Dolly forward', language, '3d-animation', grid, 5];
      const sora = api.buildVideoPrompt(args[0], args[1], 'sora-2', ...args.slice(2));
      const routed = api.buildVideoPrompt(args[0], args[1], 'kling-4.5', ...args.slice(2));
      assert.equal(routed, sora);
      assert.match(routed, /\[FULLSCREEN\]/);
      assert.match(routed, /Kite movement 9/);
      for (const model of ['muse-video-2', 'kling-4.5']) {
        assert.equal(
          api.buildVideoPrompt(args[0], args[1], model, language, '3d-animation'),
          api.buildVideoPrompt(args[0], args[1], 'sora-2', language, '3d-animation')
        );
      }
    }
    const templates = {
      ...api.DEFAULT_PROMPT_TEMPLATE_CONFIG,
      video: {
        ...api.DEFAULT_PROMPT_TEMPLATE_CONFIG.video,
        sora2NineGridEnglish: 'Each panel: {secondsPerPanel} seconds.\n{panelDescriptions}',
      },
    };
    const shortPrompt = api.buildVideoPrompt('A kite rises.', '', 'kling-4.5', 'English', '3d-animation', grid, 1, undefined, templates);
    const secondsPerPanel = Number(shortPrompt.match(/Each panel: ([\d.]+)/)[1]);
    assert.ok(secondsPerPanel > 0 && secondsPerPanel * 9 <= 1);
    assert.equal(api.resolveShotVideoInputMode({ videoModel: 'muse-video-2' }), 'keyframes');
    assert.equal(api.resolveShotVideoInputMode({ videoModel: 'muse-video-2', videoInputMode: 'storyboard-grid' }), 'storyboard-grid');
    assert.equal(api.resolveShotVideoInputMode({ videoModel: 'kling-4.5' }), 'storyboard-grid');
    assert.equal(api.resolveShotVideoInputMode({ videoModel: 'gemini-omni-1.2-flash' }), 'keyframes');
  });

  await test('Omni always sends reference mode with numeric 3-15 second durations', () => {
    for (let duration = 3; duration <= 15; duration++) {
      const payload = api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', {
        duration, aspectRatio: '9:16', preparedStartImage: image(1),
      }));
      assert.equal(payload.model, 'gemini-omni-1.2-flash');
      assert.equal(payload.duration, duration);
      assert.equal(payload.aspect_ratio, '9:16');
      assert.equal(payload.resolution, '720p');
      assert.deepEqual(payload.image_references, [image(1)]);
      assert.ok(!Object.hasOwn(payload, 'first_frame'));
      assert.ok(!Object.hasOwn(payload, 'last_frame'));
    }
    const textOnly = api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash'));
    assert.ok(!Object.hasOwn(textOnly, 'first_frame'));
    assert.ok(!Object.hasOwn(textOnly, 'image_references'));
  });

  await test('Omni reference mode deduplicates images, reserves the opening image and enforces 10 total', () => {
    const payload = api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', {
      preparedStartImage: image(1),
      preparedReferenceImages: [...Array.from({ length: 10 }, (_, index) => image(index + 1)), image(2)],
    }));
    assert.deepEqual(payload.image_references, Array.from({ length: 10 }, (_, index) => image(index + 1)));
    assert.ok(!Object.hasOwn(payload, 'first_frame'));
    assert.ok(!Object.hasOwn(payload, 'last_frame'));
    assert.match(payload.prompt, /@10/);
    const subjects = api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', {
      preparedReferenceSubjects: [{ name: 'Character', images: [image(1), image(2)] }],
    }));
    assert.deepEqual(subjects.image_references, [image(1), image(2)]);
    assert.throws(() => api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', {
      preparedStartImage: image(0),
      preparedReferenceImages: Array.from({ length: 10 }, (_, index) => image(index + 1)),
    })), /10/);
  });

  await test('invalid durations, prompts, ratios and mixed Omni inputs are explicitly rejected', () => {
    for (const [model, durations] of [
      ['muse-video-2', [0, 4, 31, 2.5, '10', NaN]],
      ['kling-4.5', [0, 2, 46, 2.5, '10', NaN]],
      ['gemini-omni-1.2-flash', [2, 16, 2.5, '10', NaN]],
    ]) {
      for (const duration of durations) {
        assert.throws(() => api.buildOmniMuseVideoPayload(request(model, { duration })), /整数|integer/);
      }
      assert.throws(() => api.buildOmniMuseVideoPayload(request(model, { prompt: ' ' })), /不能为空|empty/);
      assert.throws(() => api.buildOmniMuseVideoPayload(request(model, { aspectRatio: '4:3' })), /画幅|aspect ratio/);
    }
    assert.throws(() => api.buildOmniMuseVideoPayload(request('muse-video-2', { aspectRatio: '1:1' })), /画幅|aspect ratio/);
    assert.throws(() => api.buildOmniMuseVideoPayload(request('kling-4.5', { aspectRatio: '21:9' })), /画幅|aspect ratio/);
    assert.throws(() => api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', { aspectRatio: '1:1' })), /画幅|aspect ratio/);
    assert.throws(() => api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', { preparedEndImage: image(2) })), /尾帧|end frame/);
    assert.throws(() => api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', {
      preparedStartImage: image(1), preparedEndImage: image(2), preparedReferenceImages: [image(3)],
    })), /尾帧|end frame/);
    assert.throws(() => api.buildOmniMuseVideoPayload(request('unknown-model')), /不支持|Unsupported/);
  });

  await test('the shared workbench/director collector keeps all Omni assets even with a historical end frame', async () => {
    const script = structuredClone(fixture);
    script.scenes[0].referenceImage = image(1);
    script.characters[0].referenceImage = image(2);
    script.characters[1].referenceImage = image(3);
    script.props[0].referenceImage = image(4);
    const shot = { sceneId: 'scene-1', characters: ['char-1', 'char-2'], props: ['prop-1'] };
    const references = await api.prepareViduVideoReferenceBundle(shot, script, {
      videoModel: 'gemini-omni-1.2-flash', hasStartFrame: true,
    });
    assert.deepEqual(references.referenceImages, [image(1), image(2), image(3), image(4)]);
    assert.deepEqual(references.referencePack.compositeGroups, []);
    const frames = await api.prepareViduVideoReferenceBundle(shot, script, {
      videoModel: 'gemini-omni-1.2-flash', hasStartFrame: true, hasEndFrame: true,
    });
    assert.deepEqual(frames.referenceImages, references.referenceImages);
    assert.equal(frames.referencePack.effectiveReferenceCount, references.referencePack.effectiveReferenceCount);
    assert.equal(frames.endImageAnnotation, undefined);
    const payload = api.buildOmniMuseVideoPayload(request('gemini-omni-1.2-flash', {
      preparedStartImage: image(5),
      preparedReferenceImages: frames.referenceImages, preparedReferenceSubjects: frames.referenceSubjects,
    }));
    assert.deepEqual(payload.image_references, [image(5), image(1), image(2), image(3), image(4)]);
    assert.ok(!Object.hasOwn(payload, 'first_frame'));
    assert.ok(!Object.hasOwn(payload, 'last_frame'));
  });

  await test('Omni asset packing limits references to nine when an opening image is reserved', async () => {
    const script = {
      ...structuredClone(fixture),
      characters: Array.from({ length: 12 }, (_, index) => ({
        id: `char-${index}`, name: `Character ${index}`, referenceImage: image(index),
      })),
    };
    const bundle = await api.prepareViduVideoReferenceBundle({
      sceneId: 'scene-1', characters: script.characters.map((character) => character.id),
    }, script, { videoModel: 'gemini-omni-1.2-flash', hasStartFrame: true, hasEndFrame: true });
    assert.equal(bundle.referenceImages.length, 9);
    assert.equal(bundle.referencePack.maxReferenceImages, 10);
    assert.deepEqual(bundle.referencePack.compositeGroups, []);
  });

  await test('Omni scene, character variation, character, prop and opening image reach the actual JSON request', async () => {
    configureRegistry(api);
    const script = structuredClone(fixture);
    script.scenes[0].referenceImage = pngImage(1);
    script.characters[0].referenceImage = pngImage(2);
    script.characters[0].variations = [{ id: 'coat', name: 'Coat', referenceImage: pngImage(3) }];
    script.characters[1].referenceImage = pngImage(4);
    script.props[0].referenceImage = pngImage(5);
    const shot = {
      sceneId: 'scene-1', characters: ['char-1', 'char-2'], props: ['prop-1'],
      characterVariations: { 'char-1': 'coat' },
    };
    const routed = api.routeVideoFrameInputs('gemini-omni-1.2-flash', pngImage(6), pngImage(7));
    assert.equal(routed.endImage, undefined);
    const bundle = await api.prepareViduVideoReferenceBundle(shot, script, {
      videoModel: 'gemini-omni-1.2-flash', hasStartFrame: true, hasEndFrame: !!routed.endImage,
    });
    let body;
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') {
        body = JSON.parse(init.body);
        return response({ id: 'task_assets', status: 'pending' });
      }
      return url.endsWith('/content')
        ? new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } })
        : response({ id: 'task_assets', status: 'done' });
    };
    assert.equal(await api.generateVideo('A character carries the prop.', routed.startImage, routed.endImage,
      'gemini-omni-1.2-flash', '16:9', 5, bundle), videoDataUrl);
    assert.deepEqual(body.image_references, [pngImage(6), pngImage(1), pngImage(3), pngImage(4), pngImage(5)]);
    assert.match(body.prompt, /@1/);
    assert.match(body.prompt, /@5/);
    assert.ok(!Object.hasOwn(body, 'image'));
    assert.ok(!Object.hasOwn(body, 'first_frame'));
    assert.ok(!Object.hasOwn(body, 'last_frame'));
  });

  await test('Muse Video 2 sends reference_images multi-reference while Kling 4.5 sends a single image_url frame', async () => {
    configureRegistry(api);
    const grid = {
      layout: { cols: 3, rows: 3, panelCount: 9 },
      panels: Array.from({ length: 9 }, (_, index) => ({
        index, shotSize: 'medium', cameraAngle: 'eye-level', description: `Kite movement ${index + 1}.`,
      })),
    };
    const createMock = (onBody) => {
      globalThis.fetch = async (url, init) => {
        if (init.method === 'POST') {
          onBody(JSON.parse(init.body));
          return response({ id: 'task_grid', status: 'pending' });
        }
        return url.endsWith('/content')
          ? new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } })
          : response({ id: 'task_grid', status: 'completed' });
      };
    };
    let museBody;
    createMock((body) => { museBody = body; });
    const museFrames = api.routeVideoFrameInputs('muse-video-2', png, pngImage(9), 'keyframes');
    assert.equal(museFrames.endImage, undefined);
    assert.equal(await api.generateVideo(
      'A kite rises.', museFrames.startImage, museFrames.endImage, 'muse-video-2', '16:9', 5,
      { referenceImages: [pngImage(1), pngImage(2)], referenceAnnotations: ['Scene', 'Character'] }
    ), videoDataUrl);
    assert.equal(museBody.model, 'muse-video-2');
    assert.equal(museBody.resolution, '720p');
    assert.deepEqual(museBody.reference_images, [png, pngImage(1), pngImage(2)]);
    assert.match(museBody.prompt, /@1/);
    assert.match(museBody.prompt, /@3/);
    for (const field of ['image', 'image_url', 'image_references', 'images', 'first_frame', 'last_frame', 'input_reference']) {
      assert.ok(!Object.hasOwn(museBody, field));
    }

    let klingBody;
    createMock((body) => { klingBody = body; });
    const prompt = api.buildVideoPrompt('A kite rises.', 'Dolly forward', 'kling-4.5', 'English', '3d-animation', grid, 5);
    const frames = api.routeVideoFrameInputs('kling-4.5', png, pngImage(1), 'storyboard-grid');
    assert.equal(await api.generateVideo(prompt, frames.startImage, frames.endImage, 'kling-4.5', '16:9', 5), videoDataUrl);
    assert.equal(klingBody.model, 'kling-4.5');
    assert.equal(klingBody.resolution, '1080p');
    assert.equal(klingBody.image_url, png);
    assert.match(klingBody.prompt, /\[FULLSCREEN\]/);
    assert.match(klingBody.prompt, /Kite movement 9/);
    for (const field of ['image', 'reference_images', 'image_references', 'images', 'first_frame', 'last_frame', 'input_reference']) {
      assert.ok(!Object.hasOwn(klingBody, field));
    }
  });

  await test('public generation entrypoint creates JSON, polls and downloads authenticated content', async () => {
    configureRegistry(api);
    for (const [model, duration, resolution, imageField] of [
      ['muse-video-2', 30, '720p', 'reference_images'],
      ['kling-4.5', 45, '1080p', 'image_url'],
      ['gemini-omni-1.2-flash', 15, '720p', 'image_references'],
    ]) {
      const calls = [];
      globalThis.fetch = async (url, init) => {
        calls.push([url, init]);
        assert.equal(init.headers.Authorization, 'Bearer offline-test-credential');
        if (init.method === 'POST') {
          assert.equal(init.headers['Content-Type'], 'application/json');
          const payload = JSON.parse(init.body);
          assert.equal(payload.model, model);
          assert.equal(payload.duration, duration);
          assert.equal(typeof payload.duration, 'number');
          assert.equal(payload.aspect_ratio, '9:16');
          assert.equal(payload.resolution, resolution);
          assert.ok(!Object.hasOwn(payload, 'seconds'));
          assert.ok(!Object.hasOwn(payload, 'input_reference'));
          if (imageField === 'image_url') {
            assert.equal(payload.image_url, png);
          } else if (imageField === 'reference_images') {
            assert.deepEqual(payload.reference_images, [png]);
            for (const field of ['image', 'image_url', 'image_references', 'first_frame', 'last_frame', 'input_reference']) {
              assert.ok(!Object.hasOwn(payload, field));
            }
          } else if (imageField === 'image_references') {
            assert.deepEqual(payload.image_references, [png]);
            assert.ok(!Object.hasOwn(payload, 'first_frame'));
            assert.ok(!Object.hasOwn(payload, 'last_frame'));
          }
          return response({ id: 'task_local', status: 'pending' });
        }
        if (url.endsWith('/content')) {
          assert.equal(init.headers.Accept, '*/*');
          return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
        }
        assert.equal(init.headers.Accept, 'application/json');
        return response({
          id: 'task_local', status: 'completed', video_id: 'task_local',
          video_url: '/v1/videos/task_local/content',
          output: { url: '/v1/videos/task_local/content' },
        });
      };
      assert.equal(await api.generateVideo('A kite rises.', png, undefined, model, '9:16', duration), videoDataUrl);
      assert.deepEqual(calls.map(([url, init]) => [url, init.method]), [
        ['/api/antsk-proxy/v1/videos', 'POST'],
        ['/api/antsk-proxy/v1/videos/task_local', 'GET'],
        ['/api/antsk-proxy/v1/videos/task_local/content', 'GET'],
      ]);
    }
  });

  const context = { projectId: 'test', episodeId: 'episode', shotId: '003' };
  await test('an interrupted regeneration cannot claim old assets, audio or shots, even after a later successful run', () => {
    const episode = (status, value) => ({
      id: context.episodeId, projectId: context.projectId, isParsingScript: status === 'generating',
      scriptData: {
        characters: [{ id: 'a', status, referenceImage: value }],
        scenes: [{ id: 'a', status: 'completed', referenceImage: 'scene' }], props: [],
      },
      shots: [{ id: context.shotId, actionSummary: value, dubbing: { status, audioUrl: value } }],
    });
    const first = api.trackLocalJobs(episode('generating', 'old'), []);
    assert.equal(first.length, 3);
    const old = episode('completed', 'old');
    api.trackLocalJobs(old, first);
    api.acknowledgeTasks(old);
    const statuses = () => api.getTasks(context.episodeId).map(task => task.status);
    assert.deepEqual(statuses(), ['unknown', 'unknown', 'unknown']);
    const second = api.trackLocalJobs(episode('generating', 'old'), []);
    const result = episode('completed', 'new');
    api.trackLocalJobs(result, second);
    api.acknowledgeTasks(old);
    assert.deepEqual(statuses(), ['received', 'received', 'received', 'unknown', 'unknown', 'unknown']);
    api.acknowledgeTasks(result);
    assert.deepEqual(statuses(), ['saved', 'saved', 'saved', 'unknown', 'unknown', 'unknown']);
  });
  await test('panel text is not an image and different assets and sheets do not share task identities', () => {
    const ep = {
      id: context.episodeId, projectId: context.projectId,
      scriptData: {
        characters: [{ id: 'a', status: 'generating', threeView: { status: 'generating' },
          turnaround: { status: 'generating_image' } }],
        scenes: [{ id: 'a', status: 'generating' }], props: [],
      },
      shots: [{ id: context.shotId, nineGrid: { status: 'generating_panels', panels: [] } }],
    };
    const running = api.trackLocalJobs(ep, []);
    assert.equal(running.length, 5);
    assert.equal(new Set(running.map(task => task.target)).size, 5);
    ep.shots[0].nineGrid = { status: 'panels_ready', panels: [{ description: 'panel' }] };
    ep.scriptData.characters[0].threeView = { status: 'completed', imageUrl: png };
    ep.scriptData.characters[0].turnaround = { status: 'failed' };
    ep.scriptData.characters[0].status = 'failed';
    ep.scriptData.scenes[0] = { id: 'a', status: 'completed', referenceImage: png };
    api.trackLocalJobs(ep, running);
    api.acknowledgeTasks(ep);
    const tasks = api.getTasks(ep.id);
    assert.equal(tasks.find(task => task.shotId)?.kind, 'panels');
    assert.equal(tasks.filter(task => task.kind === 'image' && task.status === 'saved').length, 2);
    assert.equal(tasks.filter(task => task.status === 'unknown').length, 2);
    assert.doesNotMatch(JSON.stringify(tasks), /data:|description/);
  });
  await test('a local payload validation failure creates no pending provider task or request', async () => {
    configureRegistry(api);
    let calls = 0;
    globalThis.fetch = async () => { calls++; throw new Error('unexpected submit'); };
    await assert.rejects(api.generateVideo('Test', png, png, 'muse-video-2', '16:9', 5, undefined, context));
    assert.equal(calls, 0);
    assert.deepEqual(api.getTasks(context.episodeId), []);
  });
  await test('leaving while preparing video inputs cancels before POST and before creating a local task', async () => {
    configureRegistry(api);
    let cancelled = false, calls = 0;
    globalThis.fetch = async () => { calls++; throw new Error('unexpected submit'); };
    const pending = api.generateVideo('Pending input', png, undefined, 'muse-video-2', '16:9', 5, undefined,
      { ...context, shouldCancel: () => cancelled });
    cancelled = true;
    await assert.rejects(pending, /AUTO_PRODUCTION_CANCELLED/);
    assert.equal(calls, 0);
    assert.deepEqual(api.getTasks(context.episodeId), []);
  });
  await test('an unrecognized creation status retains the accepted ID for a GET-only recovery', async () => {
    configureRegistry(api);
    const methods = [];
    globalThis.fetch = async (url, init) => {
      methods.push(init.method);
      if (init.method === 'POST') return response({ task_id: 'retained', status: 'unrecognized' });
      assert.ok(url.includes('/videos/retained'));
      return url.endsWith('/content') ? new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } })
        : response({ status: 'completed' });
    };
    await assert.rejects(api.generateVideo('Request', png, undefined, 'muse-video-2', '16:9', 5, undefined, context));
    const [job] = api.getTasks(context.episodeId);
    assert.equal(job.status, 'unknown');
    assert.equal(job.taskId, 'retained');
    assert.equal(api.hasUnresolvedVideo(context.episodeId, '003'), true);
    assert.equal(await api.reconcileVideo(job), videoDataUrl);
    assert.deepEqual(methods, ['POST', 'GET', 'GET']);
  });
  await test('an interrupted video is reconciled by the original ID, never created twice or applied to changed media', async () => {
    configureRegistry(api);
    let creates = 0;
    let online = false;
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') {
        creates++;
        return response({ id: 'remote-003', status: 'pending' });
      }
      assert.equal(init.method, 'GET');
      assert.ok(url.includes('/videos/remote-003'));
      assert.equal(api.getTasks('episode')[0].taskId, 'remote-003', 'save ID before polling');
      if (!online) return response({ message: 'poll interrupted' }, 403);
      if (url.endsWith('/content')) return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
      return response({ id: 'remote-003', status: 'completed', video_id: 'remote-003' });
    };
    const send = () => api.generateVideo('Local test content.', png, undefined, 'muse-video-2', '16:9', 5, undefined, context);
    await assert.rejects(send());
    const [job] = api.getTasks('episode');
    assert.equal(job.status, 'unknown');
    assert.doesNotMatch(JSON.stringify(job), /Local test content|offline-test-credential|data:|Bearer/);
    assert.deepEqual(api.getTasks('different'), []);
    assert.equal(api.canRestoreVideo({ id: '003', interval: { videoUrl: 'newer.mp4' } }, job), false);
    assert.equal(api.canRestoreVideo({ id: '003', interval: { videoPrompt: 'changed' } }, job), false);
    assert.equal(api.canRestoreVideo({ id: '003', interval: { videoPrompt: '' } }, job), false);
    assert.equal(api.canRestoreVideo({ id: '003', interval: { videoPrompt: 'Local test content.' } }, job), true);
    assert.equal(api.canRestoreVideo({ id: '003', reviewStatus: 'locked', interval: { videoPrompt: 'Local test content.' } }, job), false);
    await assert.rejects(send());
    online = true;
    const results = await Promise.allSettled([api.reconcileVideo(job), api.reconcileVideo(job)]);
    assert.deepEqual(results.filter(result => result.status === 'fulfilled').map(result => result.value), [videoDataUrl]);
    api.acknowledgeTasks({ id: 'episode', projectId: context.projectId, shots: [{ id: '003', interval: { status: 'completed', videoUrl: 'replacement.mp4' } }] });
    assert.equal(api.getTasks('episode')[0].status, 'received');
    const committed = { id: 'episode', projectId: context.projectId, shots: [{ id: '003', interval: { status: 'completed', videoUrl: videoDataUrl } }] };
    api.acknowledgeTasks({ ...committed, projectId: 'other' });
    assert.equal(api.getTasks('episode')[0].status, 'received');
    api.acknowledgeTasks(committed);
    assert.equal(api.getTasks('episode')[0].status, 'saved');
    await assert.rejects(api.reconcileVideo(job));
    assert.equal(creates, 1);
  });
  await test('a lost create response stays unknown and cannot be silently resubmitted or polled', async () => {
    configureRegistry(api);
    let attempts = 0;
    globalThis.fetch = async () => { attempts++; throw new Error('connection lost'); };
    const run = () => api.generateVideo('Pending request', png, undefined, 'muse-video-2', '16:9', 5, undefined, context);
    await assert.rejects(run());
    const [job] = api.getTasks('episode');
    assert.equal(job.status, 'unknown');
    assert.equal(job.taskId, undefined);
    await assert.rejects(api.reconcileVideo(job));
    await assert.rejects(run());
    assert.equal(attempts, 1);
  });
  await test('a failed download can be reconciled only against the original failed media', async () => {
    configureRegistry(api);
    const req = request();
    const remote = 'https://example.com/video/original/content';
    const result = await api.persistTaskVideo(() => api.trackVideoTask(
      api.beginVideoTask(context, req), req, async () => {
        req.onTaskCreated('original');
        throw new api.VideoDownloadError(remote, 3, new Error('offline'));
      }
    ), context);
    const shot = { id: '003', interval: { ...result, videoPrompt: req.prompt, status: 'completed' } };
    const original = { id: 'episode', projectId: context.projectId, shots: [shot] };
    api.acknowledgeTasks(original);
    const [job] = api.getTasks('episode');
    assert.equal(job.taskId, 'original');
    assert.equal(job.status, 'unknown');
    assert.equal(api.canRestoreVideo(shot, job), true);
    assert.doesNotMatch(JSON.stringify(job), /https:/);
    const migrated = { ...original, shots: [{ ...shot, interval: { videoUrl: 'opfs://video/recovered', status: 'completed' } }] };
    api.acknowledgeTasks(migrated);
    assert.equal(api.getTasks('episode')[0].status, 'unknown');
    shot.interval.videoUrl = 'replacement.mp4';
    assert.equal(api.canRestoreVideo(shot, job), false);
    api.acknowledgeTasks(migrated, original);
    assert.equal(api.getTasks('episode')[0].status, 'unknown');
    shot.interval.videoUrl = remote;
    api.acknowledgeTasks(migrated, original);
    assert.equal(api.getTasks('episode')[0].status, 'saved');
    assert.equal(api.hasUnresolvedVideo('episode', shot.id), false);
  });

  await test('scoped approvals retain the episode numbering of noncanonical shot IDs', () => {
    configureRegistry(api);
    const project = { id: 'episode', scriptData: fixture, shots: ['left', 'right'].map(id => ({
      id, characters: [], keyframes: [], actionSummary: 'Still', sceneId: 'one', videoModel: 'muse-video-2',
    })) };
    const scoped = api.buildAutoProductionPlan(project, 'shots', new Set(['right']));
    assert.deepEqual(scoped.shots.map(shot => [shot.shotId, shot.shotLabel]), [['right', 'SHOT 002']]);
    assert.equal(scoped.summary.remainingVideoCount, 1);
    assert.equal(scoped.summary.remainingCharacterImageCount, 0);
  });
  await test('model, exact seconds, shot scope and missing panel text are part of the reviewed price', () => {
    configureRegistry(api);
    const shot = { id: '003', videoModel: 'muse-video-2', interval: { duration: 7 }, videoInputMode: 'keyframes',
      keyframes: [{ type: 'start', imageUrl: png }], characters: [], sceneId: 'one' };
    const project = { id: 'episode', scriptData: fixture, shots: [shot] };
    const change = (plan, update) => api.applyManualAutoProductionShotOverride(project, plan, '003', update);
    const scoped = api.buildAutoProductionPlan(project, 'shots');
    assert.equal(scoped.shots[0].duration, 7);
    assert.equal(scoped.summary.remainingImageCount, 0, 'do not bill unrelated episode assets');
    const input = { limit: '3', video: '', text: '', image: '0.20' };
    assert.equal(api.quoteProduction(scoped, input).known, 2100000);
    const seconds = change(scoped, { modelId: 'sora-2', duration: 9 });
    assert.equal(api.quoteProduction(seconds, input).videos[0].amount, 900000);
    const grid = change(scoped, { mode: 'storyboard-grid', panelCount: 4 });
    const unpriced = api.quoteProduction(grid, { ...input, limit: '2' });
    assert.equal(unpriced.complete, false);
    const rates = { ...input, limit: '2.300001', text: '0.000001' };
    const quote = api.quoteProduction(grid, rates);
    assert.equal(quote.known, 2300001);
    assert.equal(quote.valid, true);
    const approval = { input: rates, trial: false, quoteId: quote.quoteId };
    assert.throws(() => api.authorizeProduction(change(grid, { panelCount: 6 }), approval));
    assert.throws(() => api.authorizeProduction(grid, { ...approval, trial: true }));
    for (const limit of ['0', '-1', '2.3', '2.3000001']) {
      assert.equal(api.quoteProduction(grid, { ...rates, limit }).valid, false);
    }
  });
  await test('stopping a batch blocks dispatch and the next authorization is isolated; rejected advice is not retried', async () => {
    configureRegistry(api);
    const project = { id: 'episode', scriptData: fixture, shots: [
      { id: '003', videoModel: 'muse-video-2', actionSummary: 'Look up.', keyframes: [], characters: [], sceneId: 'one' },
    ] };
    const plan = api.buildAutoProductionPlan(project, 'shots');
    const input = { limit: '3', image: '0.1', text: '0.1', video: '' };
    const approval = { input, trial: false, quoteId: api.quoteProduction(plan, input).quoteId };
    let posts = 0;
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') posts++;
      throw new Error('Network error');
    };
    const batch = api.authorizeProduction(plan, approval);
    try {
      const pending = api.generateVideo('A kite rises.', png, undefined, 'muse-video-2', '16:9',
        plan.shots[0].duration, undefined, context);
      batch.stop();
      await assert.rejects(pending);
      assert.throws(() => api.authorizeProduction(plan, approval));
      assert.equal(posts, 0);
      assert.deepEqual(api.getTasks('episode'), []);
    } finally { batch.close(); }
    const next = api.authorizeProduction(plan, approval);
    batch.close();
    assert.equal(api.inProductionBatch(), true);
    next.close();
    await assert.rejects(api.recommendAutoProductionPlanWithAI(project, plan));
    assert.equal(posts, 1);
    globalThis.fetch = async () => {
      posts++;
      return response({ error: { message: 'Stream not supported' } }, 400);
    };
    const active = api.authorizeProduction(plan, approval);
    try {
      await assert.rejects(api.chatCompletion('Missing description'), /Stream not supported/);
      assert.equal(posts, 2);
    } finally { active.close(); }
    await assert.rejects(api.recommendAutoProductionPlanWithAI(project, plan), /Stream not supported/);
    assert.equal(posts, 3, 'one explicit request for AI advice cannot submit twice');
  });
  await test('only unmade media is quoted; trial omits the asset batch, unknown rates and excess spend block submission', async () => {
    configureRegistry(api);
    const shot = { id: '003', actionSummary: 'Look up.', videoModel: 'muse-video-2', cameraMovement: 'static',
      keyframes: [{ type: 'start', imageUrl: png }], characters: [], sceneId: 'one' };
    const project = { id: 'episode', scriptData: fixture, shots: [
      { ...shot, id: '001', interval: { videoUrl: 'done.mp4' } }, shot,
    ] };
    const plan = api.applyManualAutoProductionShotOverride(project, api.buildAutoProductionPlan(project), '003', { mode: 'keyframes' });
    const input = { limit: '2.4', video: '', text: '', image: '' };
    const full = api.quoteProduction(plan, input);
    assert.equal(full.valid, false);
    assert.equal(full.unknownImages, true);
    assert.equal(full.videos.length, 1);
    const grid = api.applyManualAutoProductionShotOverride(project, plan, '003', { mode: 'storyboard-grid', panelCount: 4 });
    assert.equal(api.quoteProduction(grid, input).imageCount, full.imageCount + 1);
    const trial = api.trialPlan(plan, plan.shots[1]);
    assert.equal(trial.summary.remainingImageCount, 0);
    const quote = api.quoteProduction(trial, input);
    assert.equal(quote.valid, true);
    assert.equal(quote.known, quote.limit);
    const high = { ...trial, shots: [{ ...trial.shots[0], modelId: 'gemini-omni-1.2-flash' }] };
    assert.equal(api.quoteProduction(high, input).valid, false);
    const approval = { quoteId: quote.quoteId, input, trial: true };
    assert.throws(() => api.authorizeProduction(high, approval));
    const batch = api.authorizeProduction(trial, approval);
    let calls = 0;
    globalThis.fetch = async (url, init) => {
      calls++;
      if (init.method === 'POST') return response({ status: 'completed', id: 'one' });
      return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
    };
    try {
      const run = () => api.generateVideo('A kite rises.', png, undefined, 'muse-video-2', '16:9',
        trial.shots[0].duration, undefined, context);
      assert.equal(await run(), videoDataUrl);
      await assert.rejects(run());
      assert.equal(calls, 2);
    } finally { batch.close(); }
  });
  await test('new model calls without an explicit duration use the five-second default', async () => {
    configureRegistry(api);
    for (const model of ['muse-video-2', 'kling-4.5', 'gemini-omni-1.2-flash']) {
      let body;
      globalThis.fetch = async (url, init) => {
        if (init.method === 'POST') {
          body = JSON.parse(init.body);
          return response({ id: 'task_default', status: 'pending' });
        }
        if (url.endsWith('/content')) {
          return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
        }
        return response({ id: 'task_default', status: 'completed' });
      };
      assert.equal(await api.generateVideo('A kite rises.', undefined, undefined, model), videoDataUrl);
      assert.equal(body.duration, 5);
    }
  });

  await test('custom model IDs route by apiModel rather than falling back to Sora', async () => {
    configureRegistry(api);
    const state = api.loadRegistry();
    const omni = state.models.find((model) => model.id === 'gemini-omni-1.2-flash');
    storage.set('bigbanana_model_registry', JSON.stringify({
      ...state, models: [...state.models, { ...omni, id: 'custom-omni', isBuiltIn: false }],
    }));
    let body;
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') {
        body = JSON.parse(init.body);
        return response({ id: 'task_custom', status: 'pending' });
      }
      if (url.endsWith('/content')) {
        return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
      }
      return response({ id: 'task_custom', status: 'completed' });
    };
    assert.equal(await api.generateVideo('A kite rises.', undefined, undefined, 'custom-omni', '16:9', 3), videoDataUrl);
    assert.equal(body.model, 'gemini-omni-1.2-flash');
    assert.equal(body.duration, 3);
    assert.ok(!Object.hasOwn(body, 'seconds'));
  });

  await test('pending and processing states are polled until authenticated content is ready', async () => {
    let polls = 0;
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') return response({ request_id: 'task/status', status: 'pending' });
      assert.ok(url.includes('/task%2Fstatus'));
      if (url.endsWith('/content')) {
        return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
      }
      polls++;
      return response({
        id: 'task/status', status: ['pending', 'processing', 'succeeded'][polls - 1],
        video_url: polls === 3 ? '/v1/videos/task%2Fstatus/content' : undefined,
      });
    };
    assert.equal(await api.generateOmniMuseVideo(request()), videoDataUrl);
    assert.equal(polls, 3);
  });

  await test('all documented success states download using the original task ID without extra creation', async () => {
    for (const status of ['done', 'completed', 'succeeded', 'success', ' DONE ']) {
      const calls = [];
      globalThis.fetch = async (url, init) => {
        calls.push([url, init.method]);
        assert.equal(init.headers.Authorization, 'Bearer offline-test-credential');
        if (init.method === 'POST') return response({ id: 'task_original' });
        if (url.endsWith('/content')) {
          return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
        }
        return response({
          id: 'unrelated_id', video_id: 'unrelated_video', status,
          video: { url: 'https://outside.example.com/video.mp4' },
        });
      };
      assert.equal(await api.generateOmniMuseVideo(request()), videoDataUrl);
      assert.deepEqual(calls, [
        ['https://api.example.com/v1/videos', 'POST'],
        ['https://api.example.com/v1/videos/task_original', 'GET'],
        ['https://api.example.com/v1/videos/task_original/content', 'GET'],
      ]);
    }
  });

  await test('immediately completed creation responses download content without redundant polling', async () => {
    for (const status of ['completed', 'done', 'success']) {
      let calls = 0;
      globalThis.fetch = async (url, init) => {
        calls++;
        if (init.method === 'POST') return response({ id: 'task_ready', status });
        assert.ok(url.endsWith('/task_ready/content'));
        return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
      };
      assert.equal(await api.generateOmniMuseVideo(request()), videoDataUrl);
      assert.equal(calls, 2);
    }
  });

  await test('cancelled, expired and failed states stop immediately with string or object error details', async () => {
    for (const status of ['failed', 'failure', 'error', 'cancelled', 'canceled', 'expired']) {
      for (const failOnCreate of [true, false]) {
        let calls = 0;
        globalThis.fetch = async (_url, init) => {
          calls++;
          return init.method === 'POST' && !failOnCreate
            ? response({ id: 'task_local', status: 'pending' })
            : response({
              id: 'task_local', status,
              error: failOnCreate ? `upstream-${status}` : { message: `upstream-${status}` },
            });
        };
        await assert.rejects(() => api.generateOmniMuseVideo(request()), new RegExp(`upstream-${status}`));
        assert.equal(calls, failOnCreate ? 1 : 2);
      }
    }
  });

  await test('missing or unknown polling states and non-JSON responses fail without a thirty-minute wait', async () => {
    for (const data of [null, [], 'invalid', {}, { status: null }, { status: 1 }, { status: 'unrecognized' }]) {
      let calls = 0;
      globalThis.fetch = async (_url, init) => {
        calls++;
        return init.method === 'POST' ? response({ id: 'task_local' }) : response(data);
      };
      await assert.rejects(() => api.generateOmniMuseVideo(request()), /状态|status|JSON/);
      assert.equal(calls, 2);
    }
    globalThis.fetch = async (_url, init) => init.method === 'POST'
      ? response({ id: 'task_local' })
      : new Response('<html>Error</html>', { headers: { 'Content-Type': 'text/html' } });
    await assert.rejects(() => api.generateOmniMuseVideo(request()), /JSON/);
  });

  await test('transient polling errors retry the same task rather than creating a second paid task', async () => {
    let creates = 0;
    let polls = 0;
    const statuses = [408, 409, 425, 429, 500];
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') {
        creates++;
        return response({ id: 'task_local', status: 'pending' });
      }
      if (url.endsWith('/content')) {
        return new Response(videoBytes, { headers: { 'Content-Type': 'video/mp4' } });
      }
      polls++;
      if (polls <= statuses.length) return response({ error: { message: 'retryable' } }, statuses[polls - 1]);
      return response({ status: 'done' });
    };
    assert.equal(await api.generateOmniMuseVideo(request()), videoDataUrl);
    assert.equal(creates, 1);
    assert.equal(polls, statuses.length + 1);
  });

  await test('binary content types are downloaded while JSON URLs and HTML errors never count as video', async () => {
    const mp4Bytes = Buffer.from([0, 0, 0, 20, ...Buffer.from('ftypisom'), 0, 0, 0, 0, ...Buffer.from('isom')]);
    for (const contentType of ['video/mp4', 'VIDEO/MP4; charset=binary', 'application/octet-stream']) {
      globalThis.fetch = async (url, init) => init.method === 'POST'
        ? response({ id: 'task_binary', status: 'completed' })
        : new Response(mp4Bytes, { headers: { 'Content-Type': contentType } });
      const value = await api.generateOmniMuseVideo(request());
      assert.ok(value.startsWith(`data:${contentType.split(';')[0].toLowerCase()}`));
      assert.ok(value.endsWith(`;base64,${mp4Bytes.toString('base64')}`));
      assert.equal(api.isVideoDataUrl(value), true);
      assert.equal(api.dataUrlToBlob(value).type.split(';')[0], 'video/mp4');
    }
    for (const contentResponse of [
      () => response({ url: '/v1/videos/task_local/content' }),
      () => response({ url: 'https://outside.example.com/video.mp4' }),
      () => new Response('<html>Error</html>', { headers: { 'Content-Type': 'text/html' } }),
      () => response({ error: 'upstream-download-failed' }, 502),
    ]) {
      let downloads = 0;
      globalThis.fetch = async (url, init) => {
        if (init.method === 'POST') return response({ id: 'task_local', status: 'completed' });
        assert.ok(url.endsWith('/content'));
        downloads++;
        return contentResponse();
      };
      await assert.rejects(() => api.generateOmniMuseVideo(request()), (error) => {
        assert.equal(error.name, 'VideoDownloadError');
        assert.equal(error.attempts, 3);
        assert.match(error.cause.message, /未返回视频|video file|upstream-download-failed/);
        return true;
      });
      assert.equal(downloads, 3);
    }
  });

  await test('creation errors and malformed success responses surface meaningful failures', async () => {
    for (const status of [400, 401, 403, 429, 500]) {
      globalThis.fetch = async () => response({ error: { message: `bridge-error-${status}` } }, status);
      await assert.rejects(() => api.generateOmniMuseVideo(request()), new RegExp(`bridge-error-${status}`));
    }
    globalThis.fetch = async () => response({ id: 'failed', status: 'failed', error: { message: 'upstream-failed' } });
    await assert.rejects(() => api.generateOmniMuseVideo(request()), /upstream-failed/);
    for (const data of [{ status: 'pending' }, { id: 123, status: 'pending' }, { id: ' ', status: 'pending' }]) {
      globalThis.fetch = async () => response(data);
      await assert.rejects(() => api.generateOmniMuseVideo(request()), /任务 ID|task ID/);
    }
    for (const data of [null, [], 'invalid']) {
      globalThis.fetch = async () => response(data);
      await assert.rejects(() => api.generateOmniMuseVideo(request()), /JSON/);
    }
    globalThis.fetch = async () => new Response('not-json');
    await assert.rejects(() => api.generateOmniMuseVideo(request()), /JSON/);
  });

  await test('terminal polling errors do not retry or masquerade as video success', async () => {
    for (const status of [401, 403, 404]) {
      let polls = 0;
      globalThis.fetch = async (_url, init) => {
        if (init.method === 'POST') return response({ id: 'task_local', status: 'pending' });
        polls++;
        return response({ error: { message: `task-error-${status}` } }, status);
      };
      await assert.rejects(() => api.generateOmniMuseVideo(request()), new RegExp(`task-error-${status}`));
      assert.equal(polls, 1);
    }
    globalThis.fetch = async (_url, init) => init.method === 'POST'
      ? response({ id: 'task_local', status: 'pending' })
      : response({ status: 'failed', error: { message: 'generation-failed' } });
    await assert.rejects(() => api.generateOmniMuseVideo(request()), /generation-failed/);
  });

  await test('empty authenticated downloads fail after bounded retries', async () => {
    let downloads = 0;
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') return response({ id: 'task_local', status: 'pending' });
      if (url.endsWith('/content')) {
        downloads++;
        return new Response('', { headers: { 'Content-Type': 'video/mp4' } });
      }
      return response({ id: 'task_local', status: 'completed', video_url: '/v1/videos/task_local/content' });
    };
    await assert.rejects(() => api.generateOmniMuseVideo(request()), (error) => {
      assert.equal(error.name, 'VideoDownloadError');
      assert.equal(error.attempts, 3);
      assert.equal(error.sourceUrl, 'https://api.example.com/v1/videos/task_local/content');
      assert.match(error.cause.message, /为空|empty/);
      return true;
    });
    assert.equal(downloads, 3);
  });

  console.log(`\n${passed} Omni/Muse regression tests passed (offline, no generation fees).`);
} finally {
  globalThis.fetch = originalFetch;
  globalThis.localStorage = originalStorage;
  globalThis.setTimeout = originalSetTimeout;
  globalThis.FileReader = originalFileReader;
  await rm(temp, { recursive: true, force: true });
}
