import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { fixture, rawScript } from './director-test-fixture.mjs';

// Use the real agent controller, production services and repository. Replace only
// the dialog surface, confirmation dialog and network. No provider is contacted.
const temp = await mkdtemp(path.resolve('node_modules/.drama-actions-test-'));
const storage = new Map([['antsk_api_key', 'local-test']]);
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
};
globalThis.window = { localStorage, sessionStorage: localStorage, setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const alerts = [];
globalThis.confirmAction = (message, options) => {
  if (options.showCancel) options.onConfirm();
  else alerts.push(message);
};
let proposal, followUp, turns = 0, generation;
globalThis.fetch = async (url, options) => {
  if (url !== '/api/agent/drama/stream') return generation(url, options);
  const id = `call_${++turns}`;
  const toolCalls = (proposal || []).map((result, index) => ({
    id: `${id}_${index}`, name: result.actionType, status: 'success', result,
  }));
  const events = toolCalls.flatMap(call => ['tool:start', 'tool:end'].map(type => ({ type, toolCallId: call.id, toolName: call.name })));
  events.push({ type: 'done', reason: 'completed' });
  proposal = followUp;
  followUp = null;
  return new Response(JSON.stringify({ type: 'result', result: { text: toolCalls.length ? '' : '完成', toolCalls, events } }));
};
let renderer;
try {
  const outfile = path.join(temp, 'agent.mjs');
  await build({
    stdin: {
      contents: `export { default as Agent } from './components/DramaAgent';
        export * from './services/workspaceRepository';`,
      resolveDir: process.cwd(), loader: 'ts',
    },
    outfile, bundle: true, format: 'esm', platform: 'node', packages: 'external',
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl', '.css': 'empty' }, define: { 'import.meta.env': '{}' },
    plugins: [{ name: 'agent-dialog-probes', setup(builder) {
      builder.onResolve({ filter: /\/(DramaAgentChat|GlobalAlert)$/ }, args => ({ path: args.path, namespace: 'probe' }));
      builder.onLoad({ filter: /.*/, namespace: 'probe' }, () => ({
        contents: `export const useAlert = () => ({ showAlert: globalThis.confirmAction });
          export default 'agent-dialog';`,
      }));
    } }],
  });
  const api = await import(pathToFileURL(outfile).href);
  let project = api.createNewSeriesProject('测试项目');
  await api.saveSeriesProject(project);
  let episode = await api.saveEpisode({
    ...api.createNewEpisode(project.id, 'season', 1, '原片名'), rawScript, scriptData: structuredClone(fixture),
    shots: ['s1', 's2'].map(id => ({
      id, sceneId: 'scene-1', actionSummary: '李四悄悄关上机房的门，独自走入黑暗。', cameraMovement: '固定',
      shotSize: '全景', dialogue: '别回头。', characters: [], keyframes: [],
    })),
  });
  let selected = 's1';
  const session = new AbortController();
  const render = () => React.createElement(MemoryRouter, null, React.createElement(api.Agent, {
    open: true, signal: session.signal, project, episode, contextShotId: selected,
    updateEpisode(update) {
      episode = update(episode);
      renderer.unstable_flushSync(() => renderer.update(render()));
    },
    updateSeriesProjectState(patch) { project = { ...project, ...patch }; },
    persistEpisodeAndProject: (id, patch, next, guard) => api.saveSeriesProjectAndEpisode(id, patch, next, episode, guard),
  }));
  await act(async () => { renderer = create(render()); });
  const chat = () => renderer.root.findByType('agent-dialog').props;
  const propose = async (actionType, params) => {
    proposal = [params].flat().map(value => ({ actionType, params: value }));
    await act(() => chat().onSend('请按这个要求制作'));
    assert.equal(chat().pending?.actions[0].type, actionType, chat().messages.at(-1)?.content);
  };
  const approve = () => chat().onSend('', 'approve');
  const original = episode;
  const stopAtRequest = async (finish = null) => {
    const before = turns;
    let calls = 0;
    let aborted = false;
    generation = async (_url, options) => {
      calls++;
      options.signal?.addEventListener('abort', () => { aborted = true; });
      chat().onStop();
      if (finish) return finish();
      throw new DOMException('stopped', 'AbortError');
    };
    await act(approve);
    assert.equal(calls, 1, 'no subsequent generation or retry after stopping');
    if (!finish) assert.equal(aborted, true, 'text request must be aborted');
    assert.equal(turns, before, 'no further planning after stopping');
    assert.equal(session.signal.aborted, false, 'stopping a turn must not end the session');
    assert.equal(chat().activity, '');
    assert.equal(chat().messages.at(-1).tone, 'info');
    assert.deepEqual(alerts, []);
  };

  const edits = { changes: { rawScript: '新的故事。', title: '新片名', targetDuration: '88s' } };
  await propose('edit_script', edits);
  await stopAtRequest();
  assert.equal(episode, original);
  assert.equal((await api.loadEpisode(episode.id)).rawScript, rawScript);
  assert.equal((await api.loadSeriesProject(project.id)).targetDuration, original.targetDuration);
  await propose('edit_script', edits);
  generation = async () => new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n\n');
  await act(approve);
  assert.equal(chat().messages.at(-1).tone, 'error');
  assert.equal(episode, original, 'empty parse must not erase existing shots');
  await propose('edit_script', { changes: { targetDuration: '96s' } });
  await act(approve);
  assert.equal(project.targetDuration, '96s');
  assert.equal(episode.targetDuration, '96s');
  await act(() => chat().onRollback(chat().changes[0].id));
  assert.equal(project.targetDuration, original.targetDuration);
  assert.equal((await api.loadSeriesProject(project.id)).targetDuration, original.targetDuration);
  assert.equal((await api.loadEpisode(episode.id)).targetDuration, original.targetDuration);

  await propose('edit_shot', { changes: { dialogue: '不应写入' } });
  selected = 's2';
  await act(async () => renderer.update(render()));
  await act(approve);
  assert.equal(chat().messages.at(-1).tone, 'error');
  assert.deepEqual(episode.shots, original.shots);
  proposal = [{ actionType: 'generate_video', params: { shotIndex: 1 } }];
  followUp = [{ actionType: 'generate_keyframes', params: { scope: 'all' } }];
  await act(() => chat().onSend('只给第一镜做视频'));
  assert.equal(chat().pending, null, 'missing input must not expand into a whole-episode image batch');
  assert.match(chat().messages.at(-1).content, /补图范围/);
  proposal = [{ actionType: 'generate_video', params: { shotIndex: 1 } }];
  followUp = [{ actionType: 'generate_keyframes', params: { shotIndex: 1 } }];
  await act(() => chat().onSend('先给第一镜补起始画面'));
  assert.equal(chat().pending?.actions[0].type, 'generate_keyframes', 'a recommended mode is not a fixed mode');
  await act(() => chat().onSend('', 'cancel'));
  await propose('edit_asset', [
    { assetType: 'character', assetName: '张三', changes: { name: '李四的同事' } },
    { assetType: 'character', assetName: '李四', changes: { personality: '自信' } },
  ]);
  await act(approve);
  assert.equal(episode.scriptData.characters[0].name, '李四的同事');
  assert.equal(episode.scriptData.characters[0].personality, fixture.characters[0].personality);
  assert.equal(episode.scriptData.characters[1].personality, '自信');
  await act(() => chat().onRollback(chat().changes[0].id));
  await propose('generate_shots', {});
  await stopAtRequest();
  assert.deepEqual(episode.shots, original.shots);
  await propose('generate_asset_images', { assetType: 'scene', assetId: 'scene-1' });
  await stopAtRequest();
  assert.deepEqual(episode.scriptData.scenes, original.scriptData.scenes);
  await propose('generate_nine_grid', { shotIndex: 1, autoImage: true });
  await stopAtRequest();
  assert.deepEqual(episode.shots, original.shots);
  assert.equal(chat().changes.filter(item => item.status === 'open').length, 0);
  await propose('generate_keyframes', { shotIndex: 1, frameType: 'both' });
  await stopAtRequest(() => Response.json({ error: { message: 'busy' } }, { status: 429 }));
  assert.deepEqual(episode.shots, original.shots);
  await propose('generate_dubbing', { scope: 'all', mode: 'dialogue' });
  await stopAtRequest(() => Response.json({ audio: 'YXVkaW8=', choices: [{ message: { audio: { data: 'YXVkaW8=' } } }] }));
  assert.equal(episode.shots[0].dubbing.status, 'completed');
  assert.equal(episode.shots[1].dubbing, undefined);
  await act(() => chat().onRollback(chat().changes[0].id));
  assert.deepEqual(episode.shots, original.shots);
  console.log('Drama action regressions passed: stop, failed parse, atomic undo, stale selection and media boundaries.');
} finally {
  if (renderer) await act(async () => renderer.unmount());
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
