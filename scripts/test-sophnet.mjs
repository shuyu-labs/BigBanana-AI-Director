import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { fixture } from './director-test-fixture.mjs';

const temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'sophnet-test-'));
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
globalThis.Image = class {
  width = 1;
  height = 1;
  set src(value) {
    this.url = value;
    this.onload();
  }
};
globalThis.document = {
  createElement() {
    let url;
    return {
      getContext: () => ({ fillRect() {}, drawImage(image) { url = image.url; } }),
      toDataURL: () => url,
    };
  },
};
const setTimeout = globalThis.setTimeout;
globalThis.setTimeout = (callback, ms, ...args) => setTimeout(callback, ms === 5000 ? 0 : ms, ...args);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const image = (index) => `data:image/png;base64,${Buffer.concat([png, Buffer.from([index])]).toString('base64')}`;

try {
  const outfile = path.join(temporaryDirectory, 'sophnet.mjs');
  await build({
    stdin: {
      contents: `
        export { generateVideo } from './services/ai/video';
        export { setGlobalApiKey, getSelectableVideoModels } from './services/modelRegistry';
        export { getTasks } from './services/productionTasks';
        export { buildAutoProductionPlan } from './services/autoProductionService';
        export { quoteProduction } from './services/productionBudget';
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    loader: { '.png': 'dataurl' },
    define: { 'import.meta.env': '{}' },
  });
  const api = await import(pathToFileURL(outfile).href);
  api.setGlobalApiKey('offline-test-key');

  const models = [
    { id: 'happywan', apiModel: 'happywan', amount: 2100000 },
    { id: 'kling-v3', apiModel: 'Kling-V3', amount: 8400000 },
  ];
  assert.ok(models.every(({ id }) => api.getSelectableVideoModels().some((model) => model.id === id)));
  const episode = {
    id: 'episode',
    scriptData: fixture,
    shots: models.map(({ id }, index) => ({
      id: String(index), videoModel: id, sceneId: 'scene-1', characters: [],
      interval: { duration: 7 }, keyframes: [{ type: 'start', imageUrl: image(1) }],
    })),
  };
  const quote = api.quoteProduction(api.buildAutoProductionPlan(episode, 'shots'),
    { image: '', video: '', text: '', limit: '11' });
  assert.ok(quote.valid);
  assert.deepEqual(quote.videos.map(({ amount }) => amount), models.map(({ amount }) => amount));

  const contentUrl = 'https://media.example.com/video.mp4';
  for (const [index, model] of models.entries()) {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push(url);
      assert.equal(init.headers.Authorization, 'Bearer offline-test-key');
      if (init.method === 'POST') {
        assert.ok(url.endsWith('/v1/videos'));
        const form = init.body;
        assert.equal(form.get('model'), model.apiModel);
        assert.equal(form.get('seconds'), '7');
        assert.equal(form.get('size'), '720x1280');
        const references = await Promise.all(form.getAll('input_reference[]').map(async (blob) =>
          new Uint8Array(await blob.arrayBuffer()).at(-1)));
        assert.deepEqual(references, [1, 2, 3]);
        assert.match(form.get('prompt'), /^@1：.*\n@2：.*\n@3：Prop/m);
        return Response.json({ id: 'video_offline' });
      }
      assert.ok(url.endsWith('/v1/videos/video_offline'));
      return Response.json({ status: 'completed', id: 'video_offline', video_url: contentUrl });
    };
    const output = await api.generateVideo('A character crosses the room.', image(1), image(4),
      model.apiModel, '9:16', 7, {
        referenceImages: [image(1), image(2), image(3)],
        referenceAnnotations: ['Duplicate start', '', 'Prop'],
      }, { episodeId: episode.id, projectId: 'project', shotId: String(index) });
    assert.equal(output, contentUrl);
    assert.equal(calls.length, 2);
    assert.ok(api.getTasks(episode.id).some((task) =>
      task.shotId === String(index) && task.taskId === 'video_offline' && task.status === 'received'));
  }

  globalThis.fetch = async () => assert.fail('Invalid input must never submit a task');
  await assert.rejects(() => api.generateVideo('Motion', image(1), image(2), 'kling-v3', '16:9', 7, {
    referenceImages: [image(1)],
  }), /Kling-V3/);
  await assert.rejects(() => api.generateVideo('Motion', undefined, undefined, 'happywan', '16:9', 7), /HappyWan/);
  await assert.rejects(() => api.generateVideo('Motion', image(1), undefined, 'happywan', '16:9', 16), /happywan/);
  await assert.rejects(() => api.generateVideo('Motion', image(1), undefined, 'happywan', '16:9', 7, {
    referenceImages: Array.from({ length: 9 }, (_, index) => image(index + 2)),
  }), /happywan/);
  console.log('SophNet model selection, per-second quotes, reference uploads and task tracking passed.');
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
