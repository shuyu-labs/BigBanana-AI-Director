import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture } from './director-test-fixture.mjs';

const temp = await mkdtemp(path.join(tmpdir(), 'bach-video-test-'));

try {
  const outfile = path.join(temp, 'bach.mjs');
  await build({
    stdin: {
      contents: `
        export * from "./services/videoModelCapabilities";
        export * from "./types/model";
        export { AVAILABLE_VIDEO_MODELS } from "./services/modelConfigService";
        export { resolveVideoHandlerId } from "./services/ai/video/router";
        export { bachOpenAiAsyncVideoHandler } from "./services/ai/video/providers/bachOpenAiAsync";
        export { prepareViduVideoReferenceBundle } from "./components/ShotExecution/utils";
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
  const request = (model) => ({
    normalizedRequestModel: model,
    apiBase: 'https://bach-proxy.example.com',
    resolvedEndpoint: '/v1/videos',
    resolvedProviderId: 'bach-proxy',
    preparedReferenceImages: [],
  });

  for (const model of ['Bach-1.0-Pro', 'Bach-1.0-Pro-Ads']) {
    assert.equal(api.isBachReferenceVideoModelId(model), true);
    assert.equal(api.resolveVideoModelRouting(model).family, 'bach-openai');
    assert.equal(api.supportsReferenceImageVideoInputs(model), true);
    assert.equal(api.resolveMaxVideoInputImagesForModel(model), 12);
    assert.equal(api.prefersStoryboardGridForVideoModel(model), false);
    assert.equal(api.resolveVideoHandlerId(request(model)), 'bach-openai-async');
  }

  assert.equal(api.DEFAULT_VIDEO_PARAMS_BACH.defaultDuration, 5);
  assert.deepEqual(api.DEFAULT_VIDEO_PARAMS_BACH.supportedDurations,
    [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);

  const builtInBachModels = api.BUILTIN_VIDEO_MODELS.filter((model) => model.id.startsWith('antsk-bach-'));
  assert.deepEqual(builtInBachModels.map((model) => model.id), [
    'antsk-bach-1.0-pro',
    'antsk-bach-1.0-pro-ads',
  ]);
  assert.ok(builtInBachModels.every((model) => !model.priceHint && model.apiModel));
  assert.deepEqual(api.AVAILABLE_VIDEO_MODELS
    .filter((model) => model.value.startsWith('Bach-1.0-Pro'))
    .map((model) => ({ value: model.value, priceHint: model.priceHint })), [
    { value: 'Bach-1.0-Pro', priceHint: undefined },
    { value: 'Bach-1.0-Pro-Ads', priceHint: undefined },
  ]);

  for (const modelId of ['antsk-bach-1.0-pro', 'antsk-bach-1.0-pro-ads']) {
    assert.equal(api.isBachReferenceVideoModelId(modelId), true);
    assert.equal(api.resolveVideoModelRouting(modelId).family, 'bach-openai');
    assert.equal(api.supportsReferenceImageVideoInputs(modelId), true);
    assert.equal(api.resolveMaxVideoInputImagesForModel(modelId), 12);
  }

  class TestImage {
    width = 1;
    height = 1;

    set src(value) {
      queueMicrotask(() => this.onload?.());
    }
  }
  globalThis.Image = TestImage;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        fillRect() {},
        drawImage() {},
        createLinearGradient: () => ({ addColorStop() {} }),
        beginPath() {},
        ellipse() {},
        fill() {},
        set imageSmoothingEnabled(value) {},
        set imageSmoothingQuality(value) {},
        set fillStyle(value) {},
      }),
      toDataURL: () => 'data:image/png;base64,aW1hZ2U=',
    }),
  };

  const script = structuredClone(fixture);
  script.scenes[0].referenceImage = 'data:image/png;base64,c2NlbmU=';
  script.characters[0].referenceImage = 'data:image/png;base64,Y2hhcmFjdGVyMQ==';
  script.characters[1].referenceImage = 'data:image/png;base64,Y2hhcmFjdGVyMg==';
  script.props[0].referenceImage = 'data:image/png;base64,cHJvcA==';
  const referenceBundle = await api.prepareViduVideoReferenceBundle({
    sceneId: 'scene-1',
    characters: ['char-1', 'char-2'],
    props: ['prop-1'],
  }, script, { videoModel: 'antsk-bach-1.0-pro', hasStartFrame: true });
  assert.deepEqual(referenceBundle.referenceImages, [
    script.scenes[0].referenceImage,
    script.characters[0].referenceImage,
    script.characters[1].referenceImage,
    script.props[0].referenceImage,
  ]);
  assert.deepEqual(referenceBundle.referencePack.compositeGroups, []);

  let submittedRequest;
  globalThis.fetch = async (url, init) => {
    submittedRequest = { url, init };
    return {
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ error: { message: 'offline-test' } }),
    };
  };
  await assert.rejects(() => api.bachOpenAiAsyncVideoHandler.generate({
    prompt: 'Use the references.',
    model: 'Bach-1.0-Pro',
    aspectRatio: '16:9',
    duration: 5,
    preparedStartImage: 'data:image/png;base64,c3RhcnQ=',
    preparedReferenceImages: [
      'data:image/png;base64,c2NlbmU=',
      'data:image/png;base64,Y2hhcmFjdGVy',
    ],
    requestModel: 'Bach-1.0-Pro',
    resolvedVideoModelId: 'Bach-1.0-Pro',
    apiKey: 'offline-test-key',
    apiBase: 'https://bach-proxy.example.com',
    resolvedEndpoint: '/v1/videos',
    resolvedProviderId: 'bach-proxy',
    normalizedRequestModel: 'bach-1.0-pro',
  }), /offline-test/);

  assert.equal(submittedRequest.url, 'https://bach-proxy.example.com/v1/videos');
  assert.ok(submittedRequest.init.body instanceof FormData);
  assert.equal(submittedRequest.init.headers['Content-Type'], undefined);
  const formEntries = Array.from(submittedRequest.init.body.entries());
  const scalarFields = formEntries.filter(([key]) => key !== 'input_reference[]');
  assert.deepEqual(scalarFields.map(([key]) => key), ['model', 'prompt', 'seconds', 'size']);
  assert.equal(scalarFields[0][1], 'Bach-1.0-Pro');
  assert.match(scalarFields[1][1], /@Image1：首帧参考图/);
  assert.equal(scalarFields[2][1], '5');
  assert.equal(scalarFields[3][1], '1280x720');
  assert.equal(formEntries.filter(([key]) => key === 'input_reference[]').length, 3);
  assert.ok(formEntries.filter(([key]) => key === 'input_reference[]')
    .every(([, file]) => file instanceof Blob && file.type === 'image/png'));
  console.log('PASS Bach Pro and Pro Ads route as 12-image reference models');
  console.log('PASS Bach references are sent as multipart input_reference[] files');
} finally {
  await rm(temp, { recursive: true, force: true });
}
