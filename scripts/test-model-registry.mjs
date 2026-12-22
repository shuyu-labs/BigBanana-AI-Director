import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import 'fake-indexeddb/auto';
import { fixture } from './director-test-fixture.mjs';

const temp = await mkdtemp(path.join(tmpdir(), 'model-registry-test-'));
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
let api;
const originalFetch = globalThis.fetch;

try {
  const outfile = path.join(temp, 'models.mjs');
  await build({
    stdin: {
      contents: `
        export * from "./types/model";
        export * from "./services/modelRegistry";
        export { AVAILABLE_CHAT_MODELS, AVAILABLE_VIDEO_MODELS, loadModelConfig, saveModelConfig } from "./services/modelConfigService";
        export { DEFAULT_VIDEO_MODEL_ID } from "./services/videoModelCapabilities";
        export { buildAutoProductionPlan } from "./services/autoProductionService";
        export { DEFAULT_CHAT_VERIFY_MODEL, getChatMaxTokensParam, normalizeChatModelId, shouldOmitChatTemperature } from "./services/modelIdUtils";
        export { resolveRequestModel, getApiBase, chatCompletion, chatCompletionStream, verifyApiKey as verifyCoreApiKey } from "./services/ai/apiCore";
        export { callChatApi, verifyApiKey as verifyAdapterApiKey } from "./services/adapters/chatAdapter";
        export { inferVisualStyleFromImage } from "./services/ai/scriptService";
        export { createNewEpisode, loadEpisode, saveEpisode, getEpisodesByProject, getEpisodesBySeries, importIndexedDBData } from "./services/workspaceRepository";
        export { repositoryDb } from "./services/workspaceDatabase";
        export { runV2ToV3Migration } from "./services/migrationService";
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    outfile,
    loader: { '.png': 'dataurl' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'error',
    define: { 'import.meta.env': '{}' },
  });
  const moduleUrl = pathToFileURL(outfile).href;
  api = await import(moduleUrl);
  let passed = 0;
  const test = async (name, fn) => {
    storage.clear();
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  };
  const storeRegistry = (state) => {
    storage.set('bigbanana_model_registry', JSON.stringify(state));
  };
  const defaultChat = api.BUILTIN_CHAT_MODELS.find((model) => model.id === api.DEFAULT_CHAT_MODEL_ID);
  const defaultVideo = api.BUILTIN_VIDEO_MODELS.find((model) => model.id === api.DEFAULT_VIDEO_MODEL_ID);
  const retiredVideoIds = [
    'veo_3_1-fast',
    'veo_3_1-fast-4K',
    'bigbanana-2.5',
    'veo',
    'veo-3.1',
    'veo_3_1',
    'veo-r2v',
    'veo_3_1_t2v_fast_landscape',
    'veo_3_1_i2v_s_fast_fl_portrait',
  ];
  const assertTokenLimit = (body, parameter, limit) => {
    assert.equal(body[parameter], limit);
    const otherParameter = parameter === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens';
    assert.ok(!Object.hasOwn(body, otherParameter));
  };
  const chatResponse = (body, content = 'ok') => body.stream
    ? new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`, {
      headers: { 'Content-Type': 'text/event-stream' },
    })
    : new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      headers: { 'Content-Type': 'application/json' },
    });
  const configureChatModels = () => {
    const state = api.loadRegistry();
    const customModels = [
      { ...defaultChat, id: 'custom-sol', apiModel: 'gpt-6.1-sol', isBuiltIn: false },
      { ...defaultChat, id: 'gpt-6-custom-legacy', apiModel: 'legacy-chat', isBuiltIn: false },
    ];
    storeRegistry({
      ...state,
      globalApiKey: 'offline-test-credential',
      models: [...state.models, ...customModels],
    });
    return [
      ...api.BUILTIN_CHAT_MODELS.map((model) => [
        model.id,
        model.id,
        model.id.startsWith('gpt-6') ? 'max_completion_tokens' : 'max_tokens',
      ]),
      ['custom-sol', 'gpt-6.1-sol', 'max_completion_tokens'],
      ['gpt-6-custom-legacy', 'legacy-chat', 'max_tokens'],
    ];
  };
  const episodeWithModel = (id, model, scriptModel = model) => ({
    ...api.createNewEpisode('model-test-project', 'model-test-series', 1),
    id,
    shotGenerationModel: model,
    scriptData: { ...structuredClone(fixture), shotGenerationModel: scriptModel },
    renderLogs: [{ id: 'historical-log', model, prompt: 'historical prompt', status: 'success', timestamp: 1 }],
  });

  await test('default chat model exists, is enabled and is selected on first use', () => {
    assert.equal(api.DEFAULT_CHAT_MODEL_ID, 'gpt-6.1-sol');
    assert.ok(defaultChat?.isEnabled);
    assert.equal(api.DEFAULT_ACTIVE_MODELS.chat, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(api.loadRegistry().activeModels.chat, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(api.getActiveChatModel()?.id, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(api.loadModelConfig().currentConfig.chatModel.modelName, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(api.resolveRequestModel('chat'), api.DEFAULT_CHAT_MODEL_ID);
  });

  await test('legacy chat presets match enabled built-in definitions and their order', () => {
    assert.deepEqual(api.AVAILABLE_CHAT_MODELS, api.BUILTIN_CHAT_MODELS
      .filter((model) => model.isEnabled)
      .map((model) => ({ name: model.name, value: model.id, description: model.description })));
    assert.equal(new Set(api.BUILTIN_CHAT_MODELS.map((model) => model.id)).size, api.BUILTIN_CHAT_MODELS.length);
  });

  await test('removed built-in selections migrate to the default and persist', () => {
    for (const retiredId of ['gpt-5.6-sol', 'gpt-5.5', 'gpt-5.4', 'claude-sonnet-5', 'claude-opus-4-8']) {
      storage.clear();
      const state = api.loadRegistry();
      storeRegistry({
        ...state,
        models: [...state.models, { ...defaultChat, id: retiredId, apiModel: retiredId }],
        activeModels: { ...state.activeModels, chat: retiredId },
      });
      const migrated = api.loadRegistry();
      assert.equal(migrated.activeModels.chat, api.DEFAULT_CHAT_MODEL_ID);
      assert.ok(!migrated.models.some((model) => model.id === retiredId));
      assert.equal(api.getActiveChatModel()?.id, api.DEFAULT_CHAT_MODEL_ID);
      assert.equal(JSON.parse(storage.get('bigbanana_model_registry')).activeModels.chat, api.DEFAULT_CHAT_MODEL_ID);
    }
  });

  await test('retired video models are absent from both catalogs and selectable models', () => {
    assert.ok(defaultVideo?.isEnabled);
    assert.equal(api.DEFAULT_ACTIVE_MODELS.video, api.DEFAULT_VIDEO_MODEL_ID);
    for (const models of [api.BUILTIN_VIDEO_MODELS, api.getVideoModels(), api.getSelectableVideoModels()]) {
      assert.ok(models.every((model) => !retiredVideoIds.includes(model.id)));
    }
    assert.ok(api.AVAILABLE_VIDEO_MODELS.every((model) => !retiredVideoIds.includes(model.value)));
    for (const modelId of [
      'sora-2',
      'doubao-seedance-2-0-fast',
      'happyhorse-1.1',
      'antsk-bach-1.0-pro',
      'antsk-bach-1.0-pro-ads',
      'antsk-viduq4-preview',
    ]) {
      assert.ok(api.getSelectableVideoModels().some((model) => model.id === modelId));
    }
    for (const [modelId, apiModel] of [
      ['antsk-bach-1.0-pro', 'Bach-1.0-Pro'],
      ['antsk-bach-1.0-pro-ads', 'Bach-1.0-Pro-Ads'],
    ]) {
      const selectableModel = api.getSelectableVideoModels().find((model) => model.id === modelId);
      const configuredModel = api.AVAILABLE_VIDEO_MODELS.find((model) => model.value === apiModel);
      assert.ok(configuredModel, `${apiModel} should appear in the video model catalog`);
      assert.equal(selectableModel?.priceHint, undefined);
      assert.equal(configuredModel.priceHint, undefined);
    }
    for (const modelId of ['sora-2', 'doubao-seedance-2-0-fast', 'happyhorse-1.1', 'antsk-viduq4-preview']) {
      assert.ok(api.AVAILABLE_VIDEO_MODELS.some((model) => model.value === modelId));
    }
  });

  await test('retired video selections and persisted built-in entries migrate to the default', () => {
    for (const retiredId of retiredVideoIds) {
      storage.clear();
      const state = api.loadRegistry();
      storeRegistry({
        ...state,
        models: [...state.models, { ...defaultVideo, id: retiredId, apiModel: retiredId }],
        activeModels: { ...state.activeModels, video: retiredId },
      });
      const migrated = api.loadRegistry();
      assert.equal(migrated.activeModels.video, api.DEFAULT_VIDEO_MODEL_ID);
      assert.ok(!migrated.models.some((model) => model.id === retiredId));
      assert.equal(api.getActiveVideoModel()?.id, api.DEFAULT_VIDEO_MODEL_ID);
      assert.equal(api.setActiveModel('video', retiredId), false);
      const persisted = JSON.parse(storage.get('bigbanana_model_registry'));
      assert.equal(persisted.activeModels.video, api.DEFAULT_VIDEO_MODEL_ID);
      assert.ok(!persisted.models.some((model) => model.id === retiredId));
    }
  });

  await test('supported video selections and parameters remain unchanged', () => {
    const state = api.loadRegistry();
    const selectedId = 'happyhorse-1.1';
    storeRegistry({
      ...state,
      models: state.models.map((model) => model.id === selectedId
        ? { ...model, params: { ...model.params, defaultDuration: 10 } }
        : model),
      activeModels: { ...state.activeModels, video: selectedId },
    });
    assert.equal(api.getActiveVideoModel()?.id, selectedId);
    assert.equal(api.getActiveVideoModel()?.params.defaultDuration, 10);
    for (const modelId of [selectedId, ...retiredVideoIds]) {
      assert.equal(api.resolveRequestModel('video', modelId), selectedId);
      assert.equal(api.getApiBase('video', modelId), api.getApiBaseUrlForModel(selectedId));
    }
  });

  await test('explicit 4K requests retain compatibility for registered custom Veo models', () => {
    const state = api.loadRegistry();
    storeRegistry({
      ...state,
      models: [...state.models, {
        ...defaultVideo,
        id: 'veo_3_1-fast',
        apiModel: 'veo_3_1-fast',
        isBuiltIn: false,
      }],
    });
    assert.equal(api.resolveRequestModel('video', 'veo_3_1-fast-4K'), 'veo_3_1-fast-4K');
  });

  await test('automatic production replaces retired shot selections without modifying media history', () => {
    const episode = episodeWithModel('retired-video-plan', api.DEFAULT_CHAT_MODEL_ID);
    episode.scriptData.planningShotDuration = 8;
    episode.shots = [...retiredVideoIds, 'happyhorse-1.1'].map((modelId, index) => ({
      id: `shot-${index}`,
      sceneId: 'scene-1',
      actionSummary: 'Saved action',
      characters: [],
      keyframes: [],
      videoModel: modelId,
      interval: { duration: modelId === 'happyhorse-1.1' ? 10 : 30, videoUrl: 'https://media.example/history.mp4' },
    }));
    const originalShots = structuredClone(episode.shots);
    const plan = api.buildAutoProductionPlan(episode);
    assert.equal(plan.defaultVideoModelId, api.DEFAULT_VIDEO_MODEL_ID);
    assert.ok(plan.shots.slice(0, -1).every((shot) =>
      shot.modelId === api.DEFAULT_VIDEO_MODEL_ID && shot.duration === 8
    ));
    assert.equal(plan.shots.at(-1).modelId, 'happyhorse-1.1');
    assert.equal(plan.shots.at(-1).duration, 10);
    assert.deepEqual(episode.shots, originalShots);
  });

  await test('automatic production has no retired hard-coded fallback when no model is selectable', () => {
    const state = api.loadRegistry();
    storeRegistry({
      ...state,
      models: state.models.map((model) => model.type === 'video' ? { ...model, isEnabled: false } : model),
    });
    assert.equal(api.getPreferredVideoModel(), undefined);
    const episode = episodeWithModel('no-selectable-video-plan', api.DEFAULT_CHAT_MODEL_ID);
    episode.shots = [];
    assert.equal(api.buildAutoProductionPlan(episode).defaultVideoModelId, api.DEFAULT_VIDEO_MODEL_ID);
  });

  await test('GPT-5.6 Terra remains available for old selections and explicit episode requests', () => {
    const legacyId = 'gpt-5.6-terra';
    const legacyModel = api.BUILTIN_CHAT_MODELS.find((model) => model.id === legacyId);
    assert.ok(legacyModel?.isEnabled);
    assert.ok(api.AVAILABLE_CHAT_MODELS.some((model) => model.value === legacyId));
    for (const includeExisting of [false, true]) {
      storage.clear();
      const state = api.loadRegistry();
      storeRegistry({
        ...state,
        models: [
          ...state.models.filter((model) => model.id !== legacyId),
          ...(includeExisting
            ? [{ ...legacyModel, params: { ...legacyModel.params, temperature: 0.3, maxTokens: 4096 } }]
            : []),
        ],
        activeModels: { ...state.activeModels, chat: legacyId },
      });
      assert.equal(api.getActiveChatModel()?.id, legacyId);
      if (includeExisting) {
        assert.equal(api.getActiveChatModel()?.params.temperature, 0.3);
        assert.equal(api.getActiveChatModel()?.params.maxTokens, 4096);
      }
      storeRegistry({
        ...api.loadRegistry(),
        activeModels: { ...state.activeModels, chat: 'claude-opus-5-5' },
      });
      assert.equal(api.getActiveChatModel()?.id, 'claude-opus-5-5');
      assert.equal(api.resolveRequestModel('chat', legacyId), legacyId);
    }
  });

  await test('existing supported selection and user parameters are preserved', () => {
    const state = api.loadRegistry();
    const selectedId = 'gpt-6-sol';
    storeRegistry({
      ...state,
      models: state.models.map((model) => model.id === selectedId
        ? { ...model, params: { ...model.params, temperature: 0.3, maxTokens: 4096 } }
        : model),
      activeModels: { ...state.activeModels, chat: selectedId },
    });
    assert.equal(api.getActiveChatModel()?.id, selectedId);
    assert.equal(api.getActiveChatModel()?.params.temperature, 0.3);
    assert.equal(api.getActiveChatModel()?.params.maxTokens, 4096);
    assert.equal(api.resolveRequestModel('chat', selectedId), selectedId);
  });

  await test('custom models keep their selection and explicit API model name', () => {
    const state = api.loadRegistry();
    const custom = { ...defaultChat, id: 'custom-chat', apiModel: 'custom-api-chat', isBuiltIn: false };
    storeRegistry({
      ...state,
      models: [...state.models, custom],
      activeModels: { ...state.activeModels, chat: custom.id },
    });
    assert.equal(api.getActiveChatModel()?.id, custom.id);
    assert.equal(api.resolveRequestModel('chat', custom.id), custom.apiModel);
    assert.equal(api.resolveRequestModel('chat', custom.apiModel), custom.apiModel);
  });

  await test('missing, blank, wrong-type and ambiguous explicit IDs use the default, not the active model', () => {
    const state = api.loadRegistry();
    storeRegistry({
      ...state,
      activeModels: { ...state.activeModels, chat: 'claude-opus-5-5' },
      models: [
        ...state.models,
        { ...defaultChat, id: 'custom-1', apiModel: 'shared-api-name', isBuiltIn: false },
        { ...defaultChat, id: 'custom-2', apiModel: 'shared-api-name', isBuiltIn: false },
      ],
    });
    assert.equal(api.resolveRequestModel('chat'), 'claude-opus-5-5');
    for (const missingId of ['gpt-5.4', 'claude-sonnet-5', 'deleted-custom-model', 'gpt-image-2', '', '   ', 'shared-api-name']) {
      assert.equal(api.resolveChatModel(missingId).id, api.DEFAULT_CHAT_MODEL_ID);
      assert.equal(api.resolveRequestModel('chat', missingId), api.DEFAULT_CHAT_MODEL_ID);
    }
    assert.equal(api.resolveRequestModel('chat', ' gpt-5.6-terra '), 'gpt-5.6-terra');
    assert.equal(api.getActiveChatModel()?.id, 'claude-opus-5-5');
  });

  await test('invalid episode models are normalized and persisted without changing history', async () => {
    api.setActiveModel('chat', 'claude-opus-5-5');
    const legacy = episodeWithModel('invalid-episode', 'gpt-5.4');
    await api.repositoryDb.episodes.put(legacy);
    const loaded = await api.loadEpisode(legacy.id);
    assert.equal(loaded.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(loaded.scriptData.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    assert.deepEqual(loaded.renderLogs, legacy.renderLogs);
    const persisted = await api.repositoryDb.episodes.get(legacy.id);
    assert.equal(persisted.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(persisted.scriptData.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(persisted.lastModified, legacy.lastModified);

    for (const list of [api.getEpisodesByProject, api.getEpisodesBySeries]) {
      const id = list === api.getEpisodesByProject ? 'invalid-project-list' : 'invalid-series-list';
      const item = episodeWithModel(id, 'claude-sonnet-5', 'gpt-5.5');
      await api.repositoryDb.episodes.put(item);
      const items = await list(list === api.getEpisodesByProject ? item.projectId : item.seriesId);
      assert.equal(items.find((episode) => episode.id === id).shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
      assert.equal((await api.repositoryDb.episodes.get(id)).scriptData.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    }
  });

  await test('saving and importing invalid model choices uses the default and preserves media history', async () => {
    const saved = episodeWithModel('invalid-save', 'unknown-model');
    saved.shots = [{ id: 'historical-shot', sceneId: 'scene-1', actionSummary: 'Saved action', characters: [], keyframes: [] }];
    await api.saveEpisode(saved);
    const persisted = await api.repositoryDb.episodes.get(saved.id);
    assert.equal(persisted.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    assert.deepEqual(persisted.shots, saved.shots);
    assert.deepEqual(persisted.renderLogs, saved.renderLogs);

    const imported = episodeWithModel('invalid-import', 'gpt-5.5');
    await api.importIndexedDBData({ stores: { projects: [], assetLibrary: [], episodes: [imported] } });
    assert.equal((await api.repositoryDb.episodes.get(imported.id)).shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
  });

  await test('valid Terra and registered custom episode choices remain unchanged', async () => {
    const state = api.loadRegistry();
    storeRegistry({
      ...state,
      models: [...state.models, { ...defaultChat, id: 'episode-custom', apiModel: 'episode-api-name', isBuiltIn: false }],
    });
    for (const modelId of ['gpt-5.6-terra', 'episode-custom']) {
      const episode = episodeWithModel(`valid-${modelId}`, modelId);
      await api.repositoryDb.episodes.put(episode);
      const loaded = await api.loadEpisode(episode.id);
      assert.equal(loaded.shotGenerationModel, modelId);
      assert.equal(loaded.scriptData.shotGenerationModel, modelId);
    }
    const inherited = episodeWithModel('script-only-selection', undefined, 'gpt-5.6-terra');
    await api.repositoryDb.episodes.put(inherited);
    assert.equal((await api.loadEpisode(inherited.id)).shotGenerationModel, 'gpt-5.6-terra');
  });

  await test('legacy database migration normalizes both episode and script model fields', async () => {
    const legacy = {
      ...episodeWithModel('v2-model-project', 'gpt-5.4'),
      title: 'Legacy model project',
    };
    await api.repositoryDb.projects.put(legacy);
    await api.runV2ToV3Migration(api.repositoryDb.backendDB());
    const migrated = (await api.repositoryDb.episodes.toArray()).find((episode) => episode.rawScript === legacy.rawScript && episode.id.startsWith('ep_'));
    assert.ok(migrated);
    assert.equal(migrated.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    assert.equal(migrated.scriptData.shotGenerationModel, api.DEFAULT_CHAT_MODEL_ID);
    assert.deepEqual(migrated.renderLogs, legacy.renderLogs);
  });

  await test('legacy model config repairs invalid choices and persists matching default routing', async () => {
    const state = api.loadModelConfig();
    for (const modelName of ['gpt-5.4', '', 'gpt-5.6-terra']) {
      storage.set('bigbanana_model_config', JSON.stringify({
        ...state,
        currentConfig: {
          ...state.currentConfig,
          chatModel: { providerId: 'antsk', modelName, endpoint: '/v1/chat/completions' },
        },
      }));
      const freshModule = await import(`${moduleUrl}?legacy=${encodeURIComponent(modelName)}`);
      const migrated = freshModule.loadModelConfig().currentConfig.chatModel;
      const expected = modelName === 'gpt-5.6-terra' ? modelName : api.DEFAULT_CHAT_MODEL_ID;
      assert.equal(migrated.modelName, expected);
      assert.equal(migrated.providerId, defaultChat.providerId);
      assert.equal(JSON.parse(storage.get('bigbanana_model_config')).currentConfig.chatModel.modelName, expected);
      freshModule.repositoryDb.close();
    }
  });

  await test('legacy video config migrates retired models and unsupported durations and persists', async () => {
    const state = api.loadModelConfig();
    for (const modelName of [...retiredVideoIds, ' VEO_3_1-FAST-4k ']) {
      storage.set('bigbanana_model_config', JSON.stringify({
        ...state,
        defaultVideoDuration: modelName === 'bigbanana-2.5' ? 30 : 6,
        currentConfig: {
          ...state.currentConfig,
          videoModel: { providerId: 'antsk', modelName, type: 'veo', endpoint: '/v1/chat/completions' },
        },
      }));
      const freshModule = await import(`${moduleUrl}?video=${encodeURIComponent(modelName)}`);
      try {
        const migrated = freshModule.loadModelConfig();
        assert.deepEqual(migrated.currentConfig.videoModel, {
          providerId: 'antsk',
          modelName: api.DEFAULT_VIDEO_MODEL_ID,
          type: 'sora',
          endpoint: '/v1/videos',
        });
        assert.equal(migrated.defaultVideoDuration, modelName === 'bigbanana-2.5' ? 8 : 6);
        const persisted = JSON.parse(storage.get('bigbanana_model_config'));
        assert.deepEqual(persisted.currentConfig.videoModel, migrated.currentConfig.videoModel);
        assert.equal(persisted.defaultVideoDuration, migrated.defaultVideoDuration);
      } finally {
        freshModule.repositoryDb.close();
      }
    }
  });

  await test('legacy video config preserves supported models and durations', async () => {
    const state = api.loadModelConfig();
    const videoModel = { providerId: 'antsk', modelName: 'happyhorse-1.1', type: 'sora', endpoint: '/v1/videos' };
    storage.set('bigbanana_model_config', JSON.stringify({
      ...state,
      defaultVideoDuration: 10,
      currentConfig: { ...state.currentConfig, videoModel },
    }));
    const freshModule = await import(`${moduleUrl}?video=supported`);
    try {
      assert.deepEqual(freshModule.loadModelConfig().currentConfig.videoModel, videoModel);
      assert.equal(freshModule.loadModelConfig().defaultVideoDuration, 10);
    } finally {
      freshModule.repositoryDb.close();
    }
  });

  await test('missing model requests use default model, credentials and endpoint for stream and non-stream', async () => {
    const state = api.loadRegistry();
    storeRegistry({
      ...state,
      globalApiKey: 'offline-default-key',
      providers: [...state.providers, { id: 'custom-provider', name: 'Custom', baseUrl: 'https://custom.example', apiKey: 'offline-custom-key', isBuiltIn: false, isDefault: false }],
      models: [...state.models, { ...defaultChat, id: 'active-custom', providerId: 'custom-provider', isBuiltIn: false }],
      activeModels: { ...state.activeModels, chat: 'active-custom' },
    });
    const defaultBase = api.getApiBaseUrlForModel(api.DEFAULT_CHAT_MODEL_ID);
    for (const nonStream of [false, true]) {
      const requests = [];
      globalThis.fetch = async (url, options) => {
        const body = JSON.parse(options.body);
        requests.push(body);
        assert.equal(url, `${defaultBase}/v1/chat/completions`);
        assert.equal(body.model, api.DEFAULT_CHAT_MODEL_ID);
        assertTokenLimit(body, 'max_completion_tokens', 8192);
        assert.ok(!Object.hasOwn(body, 'temperature'));
        assert.equal(options.headers.Authorization, 'Bearer offline-default-key');
        if (nonStream && body.stream) {
          return new Response(JSON.stringify({ error: { message: 'stream unsupported' } }), { status: 400 });
        }
        if (body.stream) {
          return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`, {
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          headers: { 'Content-Type': 'application/json' },
        });
      };
      assert.equal(await api.chatCompletion('offline request', 'gpt-5.4'), 'ok');
      assert.equal(requests.length, nonStream ? 2 : 1);
    }
  });

  await test('legacy gpt-41 alias migrates to the current default without duplicates', () => {
    assert.equal(api.normalizeChatModelId(' GPT-41 '), api.DEFAULT_CHAT_MODEL_ID);
    for (const includeDefault of [false, true]) {
      storage.clear();
      const state = api.loadRegistry();
      storeRegistry({
        ...state,
        models: [
          ...state.models.filter((model) => includeDefault || model.id !== api.DEFAULT_CHAT_MODEL_ID),
          { ...defaultChat, id: 'gpt-41', apiModel: 'gpt-41' },
        ],
        activeModels: { ...state.activeModels, chat: 'gpt-41' },
      });
      const migrated = api.loadRegistry();
      assert.equal(migrated.activeModels.chat, api.DEFAULT_CHAT_MODEL_ID);
      assert.ok(!migrated.models.some((model) => model.id === 'gpt-41'));
      assert.equal(migrated.models.filter((model) => model.id === api.DEFAULT_CHAT_MODEL_ID).length, 1);
      assert.equal(api.getActiveChatModel()?.name, defaultChat.name);
    }
  });

  await test('token parameter selection recognizes GPT-6 versions without changing legacy model fields', () => {
    for (const model of ['gpt-6', 'gpt-6-sol', 'gpt-6-luna', 'gpt-6.1-sol', ' GPT-6.1-SOL ']) {
      assert.equal(api.getChatMaxTokensParam(model), 'max_completion_tokens');
    }
    for (const model of ['gpt-5.6-terra', 'gpt-4.1', 'gpt-60', 'claude-opus-5-5', 'gemini-3.8-flash', 'deepseek-flash', 'custom-chat']) {
      assert.equal(api.getChatMaxTokensParam(model), 'max_tokens');
    }
    for (const model of ['gpt-6', 'gpt-6-sol', 'gpt-6.1-sol', ' GPT-6.1-SOL ']) {
      assert.equal(api.shouldOmitChatTemperature(model), true);
    }
    for (const model of ['gpt-5.6-terra', 'gpt-60', 'custom-chat']) {
      assert.equal(api.shouldOmitChatTemperature(model), false);
    }
  });

  await test('core stream and non-stream requests preserve token limits and use the actual API model', async () => {
    for (const [id, apiModel, parameter] of configureChatModels()) {
      for (const nonStream of [false, true]) {
        const requests = [];
        globalThis.fetch = async (_url, options) => {
          const body = JSON.parse(options.body);
          requests.push(body);
          assert.equal(body.model, apiModel);
          assertTokenLimit(body, parameter, 1024);
          if (api.shouldOmitChatTemperature(apiModel)) {
            assert.ok(!Object.hasOwn(body, 'temperature'));
          } else {
            assert.equal(body.temperature, 0.3);
          }
          if (nonStream && body.stream) {
            return new Response(JSON.stringify({ error: { message: 'stream unsupported' } }), { status: 400 });
          }
          return chatResponse(body);
        };
        assert.equal(await api.chatCompletion('offline request', id, 0.3, 1024), 'ok');
        assert.equal(requests.length, nonStream ? 2 : 1);
        assert.equal(requests.at(-1).stream, nonStream ? undefined : true);
      }
    }
  });

  await test('core streaming omits unset or invalid limits and preserves delta callbacks', async () => {
    configureChatModels();
    for (const limit of [undefined, 0, -1, NaN, Infinity, 512]) {
      globalThis.fetch = async (_url, options) => {
        const body = JSON.parse(options.body);
        if (limit === 512) {
          assertTokenLimit(body, 'max_completion_tokens', 512);
        } else {
          assert.ok(!Object.hasOwn(body, 'max_tokens'));
          assert.ok(!Object.hasOwn(body, 'max_completion_tokens'));
          assert.ok(!Object.hasOwn(body, 'temperature'));
        }
        return chatResponse(body);
      };
      const deltas = [];
      assert.equal(await api.chatCompletionStream(
        'offline request', api.DEFAULT_CHAT_MODEL_ID, 0.7, undefined, 1000,
        (delta) => deltas.push(delta), undefined, limit
      ), 'ok');
      assert.deepEqual(deltas, ['ok']);
    }
  });

  await test('JSON format and stream fallbacks keep the GPT-6 token field and budget', async () => {
    configureChatModels();
    const requests = [];
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      requests.push(body);
      assertTokenLimit(body, 'max_completion_tokens', 2048);
      if (body.response_format) {
        return new Response(JSON.stringify({ error: { message: 'response_format unsupported' } }), { status: 400 });
      }
      assert.ok(body.messages[0].content.includes('STRICT JSON OUTPUT RULES'));
      if (body.stream) {
        return new Response(JSON.stringify({ error: { message: 'stream unsupported' } }), { status: 400 });
      }
      return chatResponse(body, '{"ok":true}');
    };
    assert.equal(await api.chatCompletion(
      'Return JSON', api.DEFAULT_CHAT_MODEL_ID, 0.7, 2048, 'json_object'
    ), '{"ok":true}');
    assert.equal(requests.length, 4);
  });

  await test('chat adapter preserves configured and overridden limits across both transports', async () => {
    for (const [id, apiModel, parameter] of configureChatModels()) {
      const model = api.getModelById(id);
      for (const nonStream of [false, true]) {
        for (const limit of [undefined, 1024, 2048]) {
          const requests = [];
          globalThis.fetch = async (_url, options) => {
            const body = JSON.parse(options.body);
            requests.push(body);
            assert.equal(body.model, apiModel);
            if (api.shouldOmitChatTemperature(apiModel)) {
              assert.ok(!Object.hasOwn(body, 'temperature'));
            } else {
              assert.equal(body.temperature, 0.3);
            }
            assert.equal(body.top_p, 0.9);
            assert.equal(body.response_format.type, 'json_object');
            if (limit === undefined) {
              assert.ok(!Object.hasOwn(body, 'max_tokens'));
              assert.ok(!Object.hasOwn(body, 'max_completion_tokens'));
            } else {
              assertTokenLimit(body, parameter, limit);
            }
            if (nonStream && body.stream) {
              return new Response(JSON.stringify({ error: { message: 'HTTP 400: stream unsupported' } }), { status: 400 });
            }
            return chatResponse(body, '{"ok":true}');
          };
          assert.equal(await api.callChatApi({
            prompt: 'offline request',
            systemPrompt: 'Return JSON',
            responseFormat: 'json',
            overrideParams: limit === 2048 ? { maxTokens: limit } : undefined,
          }, {
            ...model,
            params: { ...model.params, temperature: 0.3, topP: 0.9, maxTokens: limit === 2048 ? 1024 : limit },
          }), '{"ok":true}');
          assert.equal(requests.length, nonStream ? 2 : 1);
          assert.equal(requests.at(-1).stream, nonStream ? undefined : true);
        }
      }
    }
  });

  await test('image style inference uses model-specific token fields without changing image input', async () => {
    for (const [id, apiModel, parameter] of configureChatModels()) {
      let request;
      globalThis.fetch = async (_url, options) => {
        request = JSON.parse(options.body);
        assert.equal(request.model, apiModel);
        assertTokenLimit(request, parameter, 300);
        if (api.shouldOmitChatTemperature(apiModel)) {
          assert.ok(!Object.hasOwn(request, 'temperature'));
        } else {
          assert.equal(request.temperature, 0.1);
        }
        assert.equal(request.messages[1].content[1].image_url.url, 'https://example.com/style.png');
        return chatResponse(request, '{"stylePrompt":"Anime","styleLabel":"Anime","styleKeySuggestion":"anime","confidence":0.9}');
      };
      const result = await api.inferVisualStyleFromImage('https://example.com/style.png', id);
      assert.ok(request);
      assert.equal(result.stylePrompt, 'Anime');
      assert.equal(result.confidence, 0.9);
    }
  });

  await test('both API key verification paths request the current default model', async () => {
    assert.equal(api.DEFAULT_CHAT_VERIFY_MODEL, api.DEFAULT_CHAT_MODEL_ID);
    const requests = [];
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      requests.push(body);
      if (Object.hasOwn(body, 'max_tokens')) {
        return new Response(JSON.stringify({ error: {
          message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
        } }), { status: 400 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: '1' } }] }), {
        headers: { 'Content-Type': 'application/json' },
      });
    };
    assert.equal((await api.verifyAdapterApiKey('offline-test-credential')).success, true);
    assert.equal((await api.verifyCoreApiKey('offline-test-credential')).success, true);
    assert.equal(requests.length, 2);
    assert.ok(requests.every((request) => request.model === api.DEFAULT_CHAT_MODEL_ID));
    for (const request of requests) {
      assertTokenLimit(request, 'max_completion_tokens', 5);
      assert.ok(!Object.hasOwn(request, 'temperature'));
    }
  });

  await test('API key verification still surfaces upstream errors', async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({
      error: { message: 'Invalid API key' },
    }), { status: 401 });
    for (const verify of [api.verifyAdapterApiKey, api.verifyCoreApiKey]) {
      assert.deepEqual(await verify('offline-invalid-credential'), {
        success: false,
        message: 'Invalid API key',
      });
    }
  });

  console.log(`Model registry tests passed: ${passed}`);
} finally {
  globalThis.fetch = originalFetch;
  api?.repositoryDb.close();
  await rm(temp, { recursive: true, force: true });
}
