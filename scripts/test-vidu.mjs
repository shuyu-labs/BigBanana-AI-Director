import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { fixture } from './director-test-fixture.mjs';

const temp = await mkdtemp(path.join(tmpdir(), 'vidu-test-'));
const originalFetch = globalThis.fetch;
const originalSetTimeout = globalThis.setTimeout;
const originalStorage = globalThis.localStorage;
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
globalThis.setTimeout = (callback, ms, ...args) => ms === 5000
  ? originalSetTimeout(callback, 0, ...args)
  : originalSetTimeout(callback, ms, ...args);

const response = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const imageUrl = (index) => `https://example.com/reference-${index}.png`;
const videoUrl = 'https://example.com/generated.mp4';
const request = (model = 'viduq3-pro', overrides = {}) => ({
  prompt: 'A kite rises over a quiet field.',
  aspectRatio: '16:9',
  duration: model === 'viduq4-preview' ? 3 : 1,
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

const png = (color) => {
  const chunk = (type, data) => {
    const name = Buffer.from(type);
    let crc = 0xffffffff;
    for (const byte of Buffer.concat([name, data])) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, name, data, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  return `data:image/png;base64,${Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, color, 0, 0, 255]))),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')}`;
};

try {
  const outfile = path.join(temp, 'vidu.mjs');
  await build({
    stdin: {
      contents: `
        export * from "./services/videoModelCapabilities";
        export * from "./types/model";
        export { loadRegistry } from "./services/modelRegistry";
        export { AVAILABLE_VIDEO_MODELS } from "./services/modelConfigService";
        export { generateVideo } from "./services/ai/video";
        export { resolveVideoHandlerId } from "./services/ai/video/router";
        export { buildViduVideoPayload, generateViduOpenAiBridgeVideo } from "./services/ai/video/providers/viduOpenAiBridge";
        export { pollAndDownloadOpenAiAsyncVideo, buildPromptWithCompactImageAnnotations } from "./services/ai/video/providers/openaiAsyncBase";
        export { viduTaskVideoHandler } from "./services/ai/video/providers/viduTask";
        export { prepareViduVideoReferenceBundle, routeVideoFrameInputs } from "./components/ShotExecution/utils";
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

  await test('all three AntSK models expose correct durations and reference capabilities', () => {
    for (const model of ['viduq3-pro', 'viduq3-turbo', 'viduq4-preview']) {
      const id = `antsk-${model}`;
      const definition = api.BUILTIN_VIDEO_MODELS.find((item) => item.id === id);
      const min = model === 'viduq4-preview' ? 3 : 1;
      assert.ok(definition?.isEnabled);
      assert.equal(definition.apiModel, model);
      assert.equal(definition.endpoint, '/v1/videos');
      assert.deepEqual(definition.params.supportedDurations,
        Array.from({ length: 17 - min }, (_, index) => index + min));
      assert.ok(api.AVAILABLE_VIDEO_MODELS.some((item) => item.value === id));
      for (const alias of [model, id]) {
        assert.equal(api.resolveVideoModelRouting(alias).family, 'vidu');
        assert.equal(api.supportsReferenceImageVideoInputs(alias), true);
        assert.equal(api.resolveMaxVideoInputImagesForModel(alias), model === 'viduq4-preview' ? 15 : 7);
        assert.equal(api.prefersStoryboardGridForVideoModel(alias), false);
      }
    }
    assert.equal(api.resolveMaxVideoInputImagesForModel('doubao-seedance-2-0-fast'), 4);
    assert.equal(api.resolveMaxVideoInputImagesForModel('viduq2-pro'), 7);
  });

  await test('AntSK pricing and Q4 positioning match across model lists and English translations', async () => {
    const english = JSON.parse(await readFile(path.join(process.cwd(), 'locales', 'en', 'common.json'), 'utf8'));
    for (const [model, price] of [
      ['viduq3-turbo', '0.4'],
      ['viduq3-pro', '0.875'],
      ['viduq4-preview', '0.875'],
    ]) {
      const id = `antsk-${model}`;
      const definition = api.BUILTIN_VIDEO_MODELS.find((item) => item.id === id);
      const legacy = api.AVAILABLE_VIDEO_MODELS.find((item) => item.value === id);
      assert.ok(definition.priceHint.startsWith(`${price}$/秒`));
      assert.ok(legacy.priceHint.startsWith(`${price}$/秒`));
      assert.ok(english.models.priceHints[id].startsWith(`$${price}/sec`));
      if (model === 'viduq4-preview') {
        assert.ok(definition.description.startsWith('Vidu 最强参考模型'));
        assert.ok(legacy.description.startsWith('Vidu 最强参考模型'));
        assert.ok(english.models.descriptions[id].startsWith("Vidu's strongest reference model."));
      }
    }
  });

  await test('saved built-ins and custom Q3/Q4 models migrate durations without losing valid defaults', () => {
    const state = api.loadRegistry();
    const base = state.models.find((model) => model.id === 'antsk-viduq3-pro');
    storage.set('bigbanana_model_registry', JSON.stringify({
      ...state,
      models: [
        ...state.models.map((model) => model.id === base.id
          ? { ...model, params: { ...model.params, supportedDurations: [5, 8, 16], defaultDuration: 5 } }
          : model),
        { ...base, id: 'custom-q3', isBuiltIn: false, params: { ...base.params, supportedDurations: [8], defaultDuration: 2 } },
        { ...base, id: 'custom-q4', apiModel: 'viduq4-preview', isBuiltIn: false, params: { ...base.params, supportedDurations: [1, 8], defaultDuration: 1 } },
      ],
    }));
    const migrated = api.loadRegistry();
    assert.equal(migrated.models.find((model) => model.id === base.id).params.defaultDuration, 5);
    assert.equal(migrated.models.find((model) => model.id === 'custom-q3').params.defaultDuration, 2);
    assert.equal(migrated.models.find((model) => model.id === 'custom-q3').params.supportedDurations[0], 1);
    assert.equal(migrated.models.find((model) => model.id === 'custom-q4').params.defaultDuration, 8);
    assert.equal(migrated.models.find((model) => model.id === 'custom-q4').params.supportedDurations[0], 3);
  });

  await test('Q3/Q4 gateway routing preserves official Vidu and unrelated providers', () => {
    for (const model of ['viduq3-pro', 'viduq3-turbo', 'viduq4-preview']) {
      assert.equal(api.resolveVideoHandlerId(request(model)), 'vidu-antsk-async');
      assert.equal(api.resolveVideoHandlerId(request(model, {
        resolvedProviderId: 'custom', resolvedEndpoint: '',
      })), 'vidu-antsk-async');
      assert.equal(api.resolveVideoHandlerId(request(model, {
        apiBase: 'https://api.vidu.cn', resolvedProviderId: 'vidu', resolvedEndpoint: '/ent/v2/img2video',
      })), 'vidu-task');
    }
    assert.equal(api.resolveVideoHandlerId(request('viduq2-pro', {
      resolvedProviderId: 'vidu', resolvedEndpoint: '/ent/v2/reference2video',
    })), 'vidu-task');
    assert.equal(api.resolveVideoHandlerId(request('doubao-seedance-2-0-fast')), 'doubao-openai-async');
    assert.equal(api.resolveVideoHandlerId(request('sora-2')), 'sora-async');
  });

  await test('all Q3/Q4 durations and image modes match the gateway wire types', async () => {
    for (const model of ['viduq3-pro', 'viduq3-turbo', 'viduq4-preview']) {
      const minDuration = model === 'viduq4-preview' ? 3 : 1;
      const imageCounts = model === 'viduq4-preview' ? [1, 2, 15] : [0, 1, 2, 3, 7];
      for (let duration = minDuration; duration <= 16; duration++) {
        const count = imageCounts[(duration - minDuration) % imageCounts.length];
        const images = Array.from({ length: count }, (_, index) => imageUrl(index));
        const inputs = count === 2 && model !== 'viduq4-preview'
          ? { preparedStartImage: images[0], preparedEndImage: images[1] }
          : { preparedReferenceImages: images };
        globalThis.fetch = async (url, init) => {
          assert.equal(url, 'https://api.example.com/v1/videos');
          assert.equal(init.method, 'POST');
          const body = JSON.parse(init.body);
          if (typeof body.seconds !== 'string') {
            return response({
              error: { message: 'json: cannot unmarshal number into Go struct field .Alias.seconds of type string' },
            }, 400);
          }
          if (Object.hasOwn(body, 'input_reference') && typeof body.input_reference !== 'string') {
            return response({
              error: { message: 'json: cannot unmarshal array into Go struct field .Alias.input_reference of type string' },
            }, 400);
          }
          assert.ok(!Object.hasOwn(body, 'input_reference'));
          assert.deepEqual(body.images, images);
          assert.equal(body.seconds, String(duration));
          assert.equal(body.model, model);
          return response({ id: 'task_done', status: 'completed', video_url: videoUrl });
        };
        assert.equal(await api.generateViduOpenAiBridgeVideo(request(model, {
          duration, ...inputs,
        })), videoUrl);
      }
    }
  });

  await test('Q3 keeps exactly two ordered frames, even when both frames are identical', () => {
    for (const model of ['viduq3-pro', 'viduq3-turbo']) {
      for (const end of [imageUrl('end'), imageUrl('start')]) {
        const payload = api.buildViduVideoPayload(request(model, {
          preparedStartImage: imageUrl('start'), preparedEndImage: end,
        }));
        assert.deepEqual(payload.images, [imageUrl('start'), end]);
        assert.equal(payload.seconds, '1');
        assert.equal(payload.resolution, '720p');
        assert.equal(payload.audio, true);
        assert.ok(!Object.hasOwn(payload, 'metadata'));
        assert.ok(!Object.hasOwn(payload, 'duration'));
      }
    }
  });

  await test('Q3 multi-reference preserves scene/character/prop indices and fills missing annotations', () => {
    const payload = api.buildViduVideoPayload(request('viduq3-pro', {
      preparedStartImage: imageUrl('start'),
      preparedReferenceImages: [imageUrl('scene'), imageUrl('character'), imageUrl('prop')],
      referenceAnnotations: ['scene', '', 'prop'],
      aspectRatio: '9:16',
    }));
    assert.deepEqual(payload.images, ['start', 'scene', 'character', 'prop'].map(imageUrl));
    assert.match(payload.prompt, /\[@2\].*scene/);
    assert.match(payload.prompt, /\[@3\].*参考图 2/);
    assert.match(payload.prompt, /\[@4\].*prop/);
    assert.equal(payload.aspect_ratio, '9:16');
    const annotated = api.buildViduVideoPayload(request('viduq3-turbo', {
      prompt: '[@2] moves.',
      preparedReferenceImages: [imageUrl(1), imageUrl(2), imageUrl(3)],
      referenceAnnotations: ['scene', 'character', 'prop'],
    }));
    assert.match(annotated.prompt, /\[@1\].*scene/);
    assert.match(annotated.prompt, /\[@2\].*character/);
    assert.equal(api.buildPromptWithCompactImageAnnotations('@2 moves', ['scene']), '@2 moves');
  });

  await test('Q3 supports 0/1/3-7 images but rejects ambiguous two-reference inputs', () => {
    assert.equal(api.buildViduVideoPayload(request()).images.length, 0);
    assert.equal(api.buildViduVideoPayload(request('viduq3-turbo', {
      preparedStartImage: imageUrl(1),
    })).images.length, 1);
    for (const count of [3, 7]) {
      assert.equal(api.buildViduVideoPayload(request('viduq3-pro', {
        preparedReferenceImages: Array.from({ length: count }, (_, i) => imageUrl(i)),
      })).images.length, count);
    }
    for (const input of [
      { preparedStartImage: imageUrl(1), preparedReferenceImages: [imageUrl(2)] },
      { preparedReferenceImages: [imageUrl(1), imageUrl(2)] },
    ]) {
      assert.throws(() => api.buildViduVideoPayload(request('viduq3-pro', input)), /至少三张|at least three/);
    }
  });

  await test('Q4 accepts one image and 2-15 references, and never applies an end frame', () => {
    for (const count of [1, 2, 15]) {
      const payload = api.buildViduVideoPayload(request('viduq4-preview', {
        preparedReferenceImages: Array.from({ length: count }, (_, i) => imageUrl(i)),
      }));
      assert.equal(payload.images.length, count);
      assert.equal(payload.seconds, '3');
      assert.equal(payload.audio, true);
      if (count >= 2) assert.match(payload.prompt, /\[@2\]/);
    }
    assert.throws(() => api.buildViduVideoPayload(request('viduq4-preview')), /至少需要|at least one/);
    assert.throws(() => api.buildViduVideoPayload(request('viduq4-preview', {
      preparedStartImage: imageUrl(1), preparedEndImage: imageUrl(2),
    })), /不支持尾帧|does not support end/);
    const routed = api.routeVideoFrameInputs('antsk-viduq4-preview', imageUrl(1), imageUrl(2));
    assert.equal(routed.startImage, imageUrl(1));
    assert.equal(routed.endImage, undefined);
    assert.equal(routed.ignoredEndFrame, true);
  });

  await test('duration, image count, prompt and request byte limits fail before network calls', async () => {
    for (const [model, durations] of [
      ['viduq3-pro', [0, 1.5, 17]],
      ['viduq4-preview', [1, 2, 3.5, 17]],
    ]) {
      for (const duration of durations) {
        assert.throws(() => api.buildViduVideoPayload(request(model, {
          duration, preparedStartImage: imageUrl(1),
        })), /整数|integer/);
      }
      const max = model === 'viduq4-preview' ? 15 : 7;
      assert.throws(() => api.buildViduVideoPayload(request(model, {
        preparedReferenceImages: Array.from({ length: max + 1 }, (_, i) => imageUrl(i)),
      })), /不能超过|at most/);
      assert.equal(api.buildViduVideoPayload(request(model, {
        duration: 16, preparedStartImage: imageUrl(1),
      })).seconds, '16');
    }
    assert.throws(() => api.buildViduVideoPayload(request('viduq3-pro', { prompt: ' ' })), /不能为空|non-empty/);
    assert.throws(() => api.buildViduVideoPayload(request('viduq3-pro', { prompt: 'x'.repeat(20001) })), /20000|20,000/);
    await assert.rejects(() => api.generateViduOpenAiBridgeVideo(request('viduq3-pro', {
      preparedStartImage: `data:image/png;base64,${'A'.repeat(20 * 1024 * 1024)}`,
    })), /20 MB/);
  });

  await test('subject-only reference input is flattened without losing labels', () => {
    const payload = api.buildViduVideoPayload(request('viduq4-preview', {
      preparedReferenceSubjects: [
        { name: 'scene', images: [imageUrl(1)], annotation: 'night scene' },
        { name: 'character', images: [imageUrl(2)] },
      ],
    }));
    assert.deepEqual(payload.images, [imageUrl(1), imageUrl(2)]);
    assert.match(payload.prompt, /\[@1\].*night scene/);
    assert.match(payload.prompt, /\[@2\].*character/);
  });

  await test('workbench asset bundle reaches the real generator with scene/variation/character/prop', async () => {
    const script = structuredClone(fixture);
    script.scenes[0].referenceImage = png(10);
    script.characters[0].referenceImage = png(20);
    script.characters[0].variations = [{ id: 'coat', name: 'coat', referenceImage: png(30) }];
    script.characters[1].referenceImage = png(40);
    script.props[0].referenceImage = png(50);
    const shot = {
      id: 'shot-1', sceneId: 'scene-1', characters: ['char-1', 'char-2'], props: ['prop-1'],
      characterVariations: { 'char-1': 'coat' },
    };
    for (const model of ['viduq3-pro', 'viduq3-turbo', 'viduq4-preview']) {
      const id = `antsk-${model}`;
      const bundle = await api.prepareViduVideoReferenceBundle(shot, script, {
        videoModel: id, hasStartFrame: true,
      });
      assert.deepEqual(bundle.referenceImages, [png(10), png(30), png(40), png(50)]);
      assert.deepEqual(bundle.referencePack.compositeGroups, []);
      storage.set('bigbanana_model_registry', JSON.stringify({
        ...api.loadRegistry(), globalApiKey: 'offline-test-credential',
      }));
      let body;
      const calls = [];
      globalThis.fetch = async (url, init) => {
        calls.push([url, init.method]);
        assert.equal(init.headers.Authorization, 'Bearer offline-test-credential');
        if (init.method === 'POST') {
          body = JSON.parse(init.body);
          return response({ id: 'task_local', status: 'queued' });
        }
        return response({
          id: 'task_local', status: 'completed', video_url: videoUrl, output_video: 'video_task_local',
        });
      };
      assert.equal(await api.generateVideo(
        'A character carries the prop.', png(60), undefined, id, '9:16',
        model === 'viduq4-preview' ? 3 : 1, bundle,
      ), videoUrl);
      assert.equal(body.model, model);
      assert.equal(body.seconds, model === 'viduq4-preview' ? '3' : '1');
      assert.deepEqual(body.images, [png(60), ...bundle.referenceImages]);
      assert.equal(body.resolution, '720p');
      assert.equal(body.audio, true);
      assert.equal(body.aspect_ratio, '9:16');
      assert.match(body.prompt, /\[@2\]/);
      assert.match(body.prompt, /\[@5\]/);
      assert.equal(calls.length, 2);
      assert.ok(calls[0][0].endsWith('/v1/videos'));
      assert.ok(calls[1][0].endsWith('/v1/videos/task_local'));
    }
  });

  await test('asset packing reserves frame slots for Q3 and Q4', async () => {
    const script = {
      ...structuredClone(fixture),
      characters: Array.from({ length: 15 }, (_, i) => ({
        id: `char-${i}`, name: `Character ${i}`, referenceImage: png(i + 1),
      })),
    };
    const shot = { sceneId: 'scene-1', characters: script.characters.map((item) => item.id) };
    for (const [model, expected] of [['viduq3-pro', 5], ['viduq4-preview', 14]]) {
      const bundle = await api.prepareViduVideoReferenceBundle(shot, script, {
        videoModel: model, hasStartFrame: true, hasEndFrame: model !== 'viduq4-preview',
      });
      assert.equal(bundle.referenceImages.length, expected);
      assert.equal(bundle.referencePack.maxReferenceImages, model === 'viduq4-preview' ? 15 : 7);
      assert.ok(bundle.referencePack.requestedReferenceCount > bundle.referencePack.maxReferenceImages);
    }
  });

  await test('creation and polling failures expose errors without retrying terminal HTTP errors', async () => {
    for (const status of [400, 401, 403, 429, 500]) {
      globalThis.fetch = async () => response({ error: { message: `bridge-error-${status}` } }, status);
      await assert.rejects(() => api.generateViduOpenAiBridgeVideo(request()), new RegExp(`bridge-error-${status}`));
    }
    globalThis.fetch = async () => response({ id: 'task_failed', status: 'failed', error: { message: 'upstream-state-error' } });
    await assert.rejects(() => api.generateViduOpenAiBridgeVideo(request()), /upstream-state-error/);
    globalThis.fetch = async () => response({ status: 'queued' });
    await assert.rejects(() => api.generateViduOpenAiBridgeVideo(request()), /missing task ID/);
    for (const status of [401, 403, 404]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return response({ error: { message: 'task-access-error' } }, status);
      };
      await assert.rejects(() => api.pollAndDownloadOpenAiAsyncVideo(request(), 'viduq3-pro', 'task_local'), /task-access-error/);
      assert.equal(calls, 1);
    }
    globalThis.fetch = async () => response({ status: 'failed', error: { message: 'generation-failed' } });
    await assert.rejects(() => api.pollAndDownloadOpenAiAsyncVideo(request(), 'viduq4-preview', 'task_local'), /generation-failed/);
  });

  await test('immediate completion returns the bridge URL without downloading or creating again', async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return response({ id: 'task_done', status: 'completed', video_url: videoUrl });
    };
    assert.equal(await api.generateViduOpenAiBridgeVideo(request()), videoUrl);
    assert.equal(calls, 1);
  });

  await test('content download uses the bridge output_video ID when status has no URL', async () => {
    const originalReader = globalThis.FileReader;
    globalThis.FileReader = class {
      readAsDataURL(blob) {
        blob.arrayBuffer().then((buffer) => {
          this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
          this.onloadend?.();
        }, () => this.onerror?.());
      }
    };
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      return url.endsWith('/content')
        ? new Response('offline-video-bytes', { headers: { 'Content-Type': 'video/mp4' } })
        : response({ id: 'task_local', status: 'completed', output_video: 'video_task_local' });
    };
    try {
      assert.match(await api.pollAndDownloadOpenAiAsyncVideo(request(), 'viduq3-pro', 'task_local'),
        /^data:video\/mp4;base64,/);
      assert.deepEqual(calls, [
        'https://api.example.com/v1/videos/task_local',
        'https://api.example.com/v1/videos/video_task_local/content',
      ]);
    } finally {
      globalThis.FileReader = originalReader;
    }
  });

  await test('direct Q3 uses start/end or references and maps Pro only in reference mode', async () => {
    for (const [model, references, endpoint, upstream] of [
      ['viduq3-pro', [], '/ent/v2/start-end2video', 'viduq3-pro'],
      ['viduq3-pro', [imageUrl(3)], '/ent/v2/reference2video', 'viduq3'],
      ['viduq3-turbo', [imageUrl(3)], '/ent/v2/reference2video', 'viduq3-turbo'],
    ]) {
      let body;
      globalThis.fetch = async (url, init) => {
        assert.equal(url, '/api/cutos/vidu');
        const proxy = JSON.parse(init.body);
        if (proxy.method === 'POST') {
          body = proxy.body;
          assert.equal(proxy.path, endpoint);
          return response({ task_id: 'direct_task' });
        }
        return response({ state: 'success', creations: [{ url: videoUrl }] });
      };
      assert.equal(await api.viduTaskVideoHandler.generate(request(model, {
        preparedStartImage: imageUrl(1), preparedEndImage: imageUrl(2),
        preparedReferenceImages: references,
      })), videoUrl);
      assert.equal(body.model, upstream);
      assert.equal(body.images.length, references.length + 2);
      assert.equal(body.resolution, '1080p');
      if (references.length) {
        assert.equal(body.aspect_ratio, '16:9');
        assert.match(body.prompt, /\[@3\]/);
      }
    }
  });

  console.log(`\n${passed} Vidu regression groups passed (offline, no billable API calls).`);
} finally {
  globalThis.fetch = originalFetch;
  globalThis.setTimeout = originalSetTimeout;
  globalThis.localStorage = originalStorage;
  await rm(temp, { recursive: true, force: true });
}
