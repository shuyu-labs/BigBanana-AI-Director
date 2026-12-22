import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React from 'react';
import { act, create } from 'react-test-renderer';

// Real shot components and local state, with a hard network boundary and no generated files.
const storage = new Map();
const local = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
const events = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
let requests = 0;
globalThis.fetch = async () => { requests++; throw new Error('Network is disabled'); };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.localStorage = globalThis.sessionStorage = local;
globalThis.window = {
  ...events, localStorage: local, setTimeout, clearTimeout,
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  matchMedia: () => ({ ...events, matches: false }),
};
globalThis.document = {
  ...events, createElement: () => ({ style: {}, setAttribute() {} }),
  body: { appendChild() {}, removeChild() {} },
};
const alerts = [];
const submissions = [];
const prompts = [];
const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
let deliverImage = () => 'frame:new';
let deliverVideo = () => 'video:new';
globalThis.shotFixture = {
  showAlert: (message, options) => alerts.push({ message, ...options }),
  generateImage: async (...args) => { submissions.push(['image', ...args]); return deliverImage(); },
  generateVideo: async (...args) => { submissions.push(['video', ...args]); return deliverVideo(); },
  unexpected: () => { throw new Error('Unexpected AI call'); },
};

const output = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export { default as Shots } from './components/ShotExecution';
      export { default as Dubbing } from './components/ShotExecution/DubbingBatchModal';
      export * from './components/ShotExecution/shotState';
      export * from './components/ShotExecution/videoInputPlan';
      export * from './components/ShotExecution/voicePreflight';
      export { buildDubbingBatchItems } from './services/dubbingBatchService';
      export { readShotPosition, saveShotPosition } from './services/workspacePosition';
      export { beginVideoTask } from './services/productionTasks';
      export { AUTO_PRODUCTION_CANCELLED } from './core/types';
      export { default as i18n } from './locales';
    `,
  },
  write: false, bundle: true, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'error',
  loader: { '.png': 'dataurl', '.css': 'empty' }, define: { 'import.meta.env': '{}' },
  plugins: [{
    name: 'offline-shot-provider',
    setup(builder) {
      const stubs = {
        GlobalAlert: 'export const useAlert = () => ({ showAlert: globalThis.shotFixture.showAlert })',
        'react-router-dom': 'export const useNavigate = () => () => {}',
        videoBackupReminderService: 'export const showVideoBackupReminder = () => {}',
        aiService: `
          const { unexpected } = globalThis.shotFixture;
          export const { generateImage, generateVideo } = globalThis.shotFixture;
          export const getNegativePrompt = () => '';
          export const generateNineGridImage = unexpected, generateNineGridPanels = unexpected,
            chatCompletion = unexpected, parseJsonWithRecovery = unexpected, retryOperation = unexpected, getActiveChatModel = unexpected,
            enhanceKeyframePrompt = unexpected, optimizeKeyframePrompt = unexpected,
            optimizeBothKeyframes = unexpected, splitShotIntoSubShots = unexpected,
            translateNineGridPanels = unexpected, reviseNineGridPanelsByInstruction = unexpected,
            generateActionSuggestion = unexpected, compressPromptWithLLM = unexpected, generateDubbingAudio = unexpected;
        `,
      };
      builder.onResolve({ filter: /(?:GlobalAlert|react-router-dom|videoBackupReminderService|\/aiService)$/ }, ({ path }) =>
        ({ path: path.split('/').at(-1), namespace: 'shot-stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'shot-stub' }, ({ path }) => ({ contents: stubs[path] }));
    },
  }],
});
const bundle = { exports: {} };
new Function('module', 'require', output.outputFiles[0].text)(bundle, createRequire(import.meta.url));
const api = bundle.exports;
await api.i18n.changeLanguage('zh');

const shot = (id, overrides = {}) => ({
  id, characters: [], sceneId: 'scene', actionSummary: '白色小猫趴在窗台上打了个哈欠，慢慢抬起头。', cameraMovement: '固定镜头',
  videoModel: 'sora-2', videoInputMode: 'keyframes',
  keyframes: [{ id: `start-${id}`, type: 'start', imageUrl: `start:${id}`, status: 'completed' }],
  interval: { duration: 8, status: 'pending' }, ...overrides,
});
const episode = (shots, id = 'ep') => ({
  id, projectId: 'project', title: id, shots, aspectRatio: '16:9', language: '中文', renderLogs: [],
  scriptData: { characters: [], props: [], scenes: [{ id: 'scene', location: '窗台', referenceImage: 'scene:1' }] },
});
const text = (node) => typeof node === 'string' ? node : node?.children?.map(text).join('') || '';
const button = (root, caption) => {
  const result = root.findAllByType('button').find((item) => text(item).includes(caption));
  assert.ok(result, `Missing button: ${caption}`);
  return result;
};
const click = async (item) => {
  assert.notEqual(item.props.disabled, true);
  await act(async () => { item.props.onClick(); });
  await act(() => wait());
};
const openButton = (root, id) => root.findByProps({ 'data-shot-open': id });
const mount = async (initial) => {
  let current, controller, renderer, replace, list, focused;
  const createNodeMock = ({ props }) => {
    const node = {
      focus() { focused = props; }, scrollIntoView() {},
      querySelector: () => null, querySelectorAll: () => [],
      scrollTop: 0, clientHeight: 600, scrollHeight: 9000,
    };
    if (props['data-shot-list-scroller']) list = node;
    return node;
  };
  const Host = () => {
    const [project, update] = React.useState(initial);
    current = project;
    replace = update;
    return React.createElement(api.Shots, {
      project, updateProject: (patch) => update((prev) => typeof patch === 'function' ? patch(prev) : { ...prev, ...patch }),
      onOpenPrompts: (id) => prompts.push(id), onRegisterController: (value) => { controller = value; },
    });
  };
  await act(async () => { renderer = create(React.createElement(Host), { createNodeMock }); });
  await act(() => wait());
  return {
    root: renderer.root, get list() { return list; }, get focused() { return focused; },
    get project() { return current; }, get controller() { return controller; },
    replace: (project) => act(async () => replace(project)),
    close: () => act(async () => renderer.unmount()),
  };
};

const items = [
  shot('001', { interval: { status: 'completed', videoUrl: 'video:available' } }),
  shot('002'),
  shot('003', { interval: { status: 'failed', videoUrl: 'video:old', duration: 8, error: '超时' } }),
  api.withShotLock(shot('004', { interval: { status: 'completed', videoUrl: 'video:locked' } }), true),
  shot('005', { keyframes: [{ type: 'start', status: 'failed' }] }),
  shot('006', { interval: { status: 'generating' } }),
  shot('007', { interval: { status: 'queued' } }),
];
const states = items.map((item) => api.getShotState(item));
assert.deepEqual(items.filter((_, i) => api.matchesShotFilter(states[i], 'failed')).map((s) => s.id), ['003', '005']);
assert.deepEqual(items.filter((_, i) => api.matchesShotFilter(states[i], 'missing')).map((s) => s.id), ['005']);
assert.deepEqual(items.filter((_, i) => api.acceptsStartBatch(states[i], 'failed')).map((s) => s.id), ['005']);
assert.equal(states[1].needsVideo, true);
assert.equal(states[2].failures[0].asset, 'video:old');
assert.ok(states[3].locked && states[5].busy && states[6].waiting);
assert.equal(api.acceptsStartBatch(api.getShotState(shot('done', { keyframes: [], interval: { videoUrl: 'old' } })), 'missing'), false);

const dual = shot('dual');
dual.keyframes.push({ type: 'end', imageUrl: 'end' });
dual.nineGrid = { status: 'completed', panels: [], imageUrl: 'grid' };
const plan = (model, mode = 'keyframes', item = dual, script = episode([]).scriptData) =>
  api.prepareVideoInputPlan(item, script, api.resolveVideoInputs(item, model, mode));
const sora = await plan('sora-2');
assert.equal(sora.inputs.frames.endImage, undefined);
assert.ok(sora.inputs.frames.ignoredEndFrame && sora.ignoredReferences === 1 && !sora.bundle);
assert.equal((await plan('veo_3_1-fast')).inputs.frames.endImage, 'end');
assert.equal((await plan('veo_3_1-fast-4K')).inputs.model, 'veo_3_1-fast-4K');
const grid = await plan('veo_3_1-fast', 'storyboard-grid');
assert.equal(grid.inputs.frames.startImage, 'grid');
assert.ok(grid.inputs.frames.ignoredEndFrame && grid.inputs.ignoresAlternative);
const q3 = await plan('antsk-viduq3-pro');
assert.ok(q3.endAsReference && !q3.invalidQ3Pair);
assert.equal((await plan('antsk-viduq3-pro', 'keyframes', shot('pair'))).invalidQ3Pair, true);
const duplicated = await plan('antsk-viduq3-pro', 'keyframes', shot('pair'), {
  scenes: [{ id: 'scene', referenceImage: 'start:pair' }], characters: [],
});
assert.ok(!duplicated.invalidQ3Pair && duplicated.referenceCount === 0 && duplicated.duplicateReferences === 1);
const characters = Array.from({ length: 12 }, (_, index) => ({ id: `${index}`, name: `${index}`, referenceImage: `ref:${index}` }));
const bounded = await plan('gemini-omni-1.2-flash', 'keyframes', { ...dual, characters: characters.map((c) => c.id) }, { characters, scenes: [] });
assert.equal(bounded.bundle.referenceImages.length, 9);
assert.equal(bounded.trimmedReferences, 3);
for (const model of ['happywan', 'Kling-V3']) {
  const refs = await plan(model, 'keyframes', { ...dual, characters: characters.map((c) => c.id) }, { characters, scenes: [] });
  assert.ok(refs.inputs.frames.ignoredEndFrame);
  assert.deepEqual(refs.bundle.referenceImages, characters.slice(0, 8).map((character) => character.referenceImage));
  assert.equal(refs.trimmedReferences, 4);
  assert.equal(refs.missingKlingReference, false);
}
const klNoSubject = await plan('kling-v3', 'keyframes', shot('pair'), {
  scenes: [{ id: 'scene', referenceImage: 'start:pair' }], characters: [],
});
assert.ok(klNoSubject.missingKlingReference);
console.log('PASS task states, failed-only selection, routed frames, Q3 pairing and reference limits');

const voices = episode([
  shot('a', { dialogue: '小周：' + '今天见面的时候。'.repeat(7) }),
  shot('b', { dialogue: '小王：你好' }),
  shot('c', { dialogue: '小周：你好' }),
]);
const groups = api.groupSpeakers(voices, api.buildDubbingBatchItems(voices));
assert.deepEqual(groups.map((g) => [g.name, g.items.length, g.sharedDefault]), [['小周', 2, true], ['小王', 1, true]]);
assert.equal(api.getVoiceTiming(voices.shots[0].dialogue, '中文', 8).exceeds, true);
assert.deepEqual(api.getVoiceTiming('你好', '中文', 8, 9100), { measured: true, seconds: 9.1, exceeds: true });
assert.equal(api.availableForDubbing(items[3]), false);
assert.equal(api.availableForDubbing(items[5]), false);
let modal;
await act(async () => { modal = create(React.createElement(api.Dubbing, { project: voices, language: '中文', open: true })); });
assert.match(text(modal.root), /共用默认音色/);
assert.match(text(modal.root), /超时/);
await click(button(modal.root, '本机试听小王'));
assert.match(text(modal.root), /无匹配的离线/);
await act(async () => modal.unmount());
console.log('PASS grouped voice preflight, shared defaults, local audition and overrun warnings');

const many = episode(Array.from({ length: 17 }, (_, index) => shot(`id${index}`)), 'many');
api.saveShotPosition(many.id, { shotId: 'id12', index: 12, tab: 'sound', scrollTop: 1720 });
let host = await mount(many);
assert.equal(host.list.scrollTop, 1720);
assert.equal(openButton(host.root, 'id12').props['aria-current'], 'true');
assert.equal(text(host.root.findByProps({ role: 'tab', 'aria-selected': true })), '声音');
await click(button(host.root, '本镜提示词'));
assert.deepEqual(prompts, ['id12']);
await click(button(host.root, '返回网格'));
assert.equal(host.focused['data-shot-open'], 'id12');
await click(openButton(host.root, 'id12'));
assert.equal(host.focused['data-shot-back'], true);
await click(host.root.findByProps({ 'aria-label': '下一镜头' }));
const activeTab = host.root.findByProps({ role: 'tab', 'aria-selected': true });
assert.equal(text(activeTab), '声音');
await act(async () => activeTab.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }));
host.list.scrollTop = 2220;
host.root.findByProps({ 'data-shot-list-scroller': 'true' }).props.onScroll();
await host.replace(episode([shot('other')], 'other'));
assert.equal(api.readShotPosition('other'), null);
await host.replace(many);
assert.deepEqual(api.readShotPosition('many'), { shotId: 'id13', index: 13, tab: 'review', scrollTop: 2220 });
await host.close();
host = await mount({ ...many, shots: many.shots.toReversed() });
assert.equal(openButton(host.root, 'id13').props['aria-current'], 'true');
assert.equal(api.readShotPosition('many').index, 3);
await host.replace({ ...host.project, shots: host.project.shots.filter((s) => s.id !== 'id13') });
assert.equal(api.readShotPosition('many').shotId, 'id12');
assert.match(text(host.root), /相邻/);
await click(button(host.root, '返回网格'));
const article = host.root.findByProps({ 'data-shot-id': 'id12' });
assert.equal(article.findAllByType('button').length, 2);
await click(article.findByProps({ 'aria-expanded': false }));
await click(button(article, '删除'));
await act(async () => alerts.pop().onConfirm());
assert.equal(host.focused['data-shot-open'], 'id11');
await click(button(host.root, '撤销删除'));
assert.equal(host.project.shots[3].id, 'id12');
assert.equal(host.focused['data-shot-open'], 'id12');
await host.close();
assert.equal(submissions.length, 0);
console.log('PASS >8 shots, tab/scroll persistence, episode switch, reorder, adjacent fallback, keyboard focus and undo');

host = await mount(episode(items, 'tray'));
await click(button(host.root, '仅失败'));
await act(async () => host.controller.openShot('002', 'sound'));
assert.equal(openButton(host.root, '002').props['aria-current'], 'true');
assert.equal(text(host.root.findByProps({ role: 'tab', 'aria-selected': true })), '声音');
assert.equal(api.readShotPosition('tray').shotId, '002');
await act(async () => host.controller.openShot('002', 'picture'));
assert.equal(text(host.root.findByProps({ role: 'tab', 'aria-selected': true })), '画面');
await host.close();
console.log('PASS task links reopen the inspector and select the exact tab, including filtered-out shots');

host = await mount(episode(items));
await click(button(host.root, '仅失败'));
assert.deepEqual(host.root.findAllByType('article').map((el) => el.props['data-shot-id']), ['003', '005']);
assert.match(text(openButton(host.root, '003')), /视频失败.*已保留上版视频/);
await click(button(host.root, '仅重试失败首帧'));
assert.equal(submissions.length, 0);
await act(async () => alerts.pop().onConfirm());
await act(() => wait());
assert.deepEqual(submissions.map(([type]) => type), ['image']);
assert.equal(host.project.shots[4].keyframes[0].imageUrl, 'frame:new');
assert.equal(host.project.shots[0].keyframes[0].imageUrl, 'start:001');
assert.equal(host.project.shots[3].keyframes[0].imageUrl, 'start:004');
await click(openButton(host.root, '003'));
const preview = host.root.findByProps({ 'data-video-inputs': true });
assert.match(text(preview), /首帧 1 张.*16:9.*参考图 1 张（模型不支持）/);
await click(host.root.findByProps({ 'data-task-action': 'video' }));
assert.match(alerts.at(-1).message, /重新计费/);
assert.equal(submissions.length, 1);
await act(async () => alerts.pop().onConfirm());
await act(() => wait());
assert.equal(submissions.length, 2);
const { shouldCancel, ...videoContext } = submissions[1][8];
assert.equal(shouldCancel(), false);
assert.deepEqual([...submissions[1].slice(2, 8), videoContext], ['start:003', undefined, 'sora-2', '16:9', 8, undefined, {
  episodeId: 'ep', projectId: 'project', shotId: '003', previousVideoUrl: 'video:old',
}]);
assert.deepEqual(host.project.shots[2].interval.videoUrlHistory, ['video:old']);
const simulatedFailure = new Error('Timeout waiting for provider');
deliverVideo = () => { throw simulatedFailure; };
const logError = console.error;
console.error = (...args) => { if (args[0] !== simulatedFailure) logError(...args); };
try {
  await click(host.root.findByProps({ 'data-task-action': 'video' }));
} finally {
  console.error = logError;
  deliverVideo = () => 'video:new';
}
const failedVideo = host.project.shots[2];
assert.equal(failedVideo.interval.videoUrl, 'video:new');
assert.equal(failedVideo.interval.status, 'failed');
assert.equal(api.getFailureReason(failedVideo, 'video', []), simulatedFailure.message);
await host.close();
assert.equal(shouldCancel(), true, 'leaving blocks video dispatch even during asynchronous input preparation');
console.log('PASS explicit retry, old asset history, untouched completed shots and exact 8-argument video submission');

const task = (shotId) => ({ shotId, mode: 'keyframes', modelId: 'sora-2', duration: 8 });
submissions.length = 0;
host = await mount(episode([
  shot('done', { keyframes: [], interval: { videoUrl: 'video:old', status: 'failed' } }),
  shot('cancel', { keyframes: [] }), shot('ready'), shot('unresolved', { keyframes: [] }),
  shot('grid', { videoInputMode: 'storyboard-grid', keyframes: [{ type: 'start', imageUrl: 'grid:existing' }],
    nineGrid: { imageUrl: 'grid:existing', status: 'completed', panels: [], layout: { panelCount: 4, rows: 2, cols: 2 } } }),
], 'auto'));
assert.equal(await host.controller.runAutoShotPlan(task('done')), true);
api.beginVideoTask({ episodeId: 'auto', projectId: 'project', shotId: 'unresolved' }, { model: 'sora-2', duration: 8, prompt: 'pending' });
assert.equal(await host.controller.runAutoShotPlan(task('unresolved')), false);
await assert.rejects(host.controller.runAutoShotPlan(task('cancel'), { shouldCancel: () => true }), new RegExp(api.AUTO_PRODUCTION_CANCELLED));
assert.equal(submissions.length, 0);
let stopped = false;
deliverImage = () => { stopped = true; return 'frame:in-flight'; };
let pending, duplicate;
await act(async () => {
  pending = host.controller.runAutoShotPlan(task('cancel'), { shouldCancel: () => stopped }).catch((err) => err.message);
  duplicate = await host.controller.runAutoShotPlan(task('cancel'));
});
assert.equal(duplicate, false);
assert.equal(await pending, api.AUTO_PRODUCTION_CANCELLED);
assert.deepEqual(submissions.map(([type]) => type), ['image']);
assert.equal(host.project.shots[1].keyframes[0].imageUrl, 'frame:in-flight');
await act(async () => { pending = host.controller.runAutoShotPlan(task('ready')); });
await act(() => wait(250));
assert.equal(await pending, true);
assert.deepEqual(submissions.map(([type]) => type), ['image', 'video']);
assert.equal(await host.controller.runAutoShotPlan(task('ready')), true);
assert.equal(submissions.length, 2);
await act(async () => {
  pending = host.controller.runAutoShotPlan({ ...task('grid'), mode: 'storyboard-grid', panelCount: 4 });
});
await act(() => wait(250));
assert.equal(await pending, true);
assert.deepEqual(submissions.map(([type]) => type), ['image', 'video', 'video']);
assert.equal(submissions[2][2], 'grid:existing');
await host.close();
assert.equal(requests, 0);
console.log('PASS automatic reuse and cancellation boundaries, no duplicate submissions, zero network calls');

submissions.length = 0;
host = await mount(episode([shot('first', { keyframes: [] }), shot('second', { keyframes: [] })], 'leaving'));
let complete;
deliverImage = () => new Promise(resolve => { complete = resolve; });
await click(button(host.root, '批量生成首帧'));
await act(async () => alerts.pop().onConfirm());
await act(() => wait());
assert.equal(submissions.length, 1);
await host.close();
const originalTimer = globalThis.setTimeout;
try {
  globalThis.setTimeout = (callback, ms, ...args) => originalTimer(callback, ms === 3000 ? 0 : ms, ...args);
  complete('first result');
  await wait(50);
  assert.equal(submissions.length, 1, 'leaving the stage must stop the remaining manual batch');
} finally {
  globalThis.setTimeout = originalTimer;
}
console.log('PASS leaving a pending manual batch prevents the next submission');
