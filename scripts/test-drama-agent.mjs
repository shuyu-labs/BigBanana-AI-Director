import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import kodeSdk from '@shareai-lab/kode-sdk';

// Exercise the real SDK's restore path. Only the upstream model is simulated.
const original = { cwd: process.cwd(), fetch, window: globalThis.window };
const temp = await mkdtemp(path.join(tmpdir(), 'bigbanana-drama-test-'));
try {
  const outfile = path.join(temp, 'loop.mjs');
  await build({
    stdin: {
      contents: `export * from './services/dramaAgentLoop';
        export * from './services/dramaAgentSessionService';
        export * from './services/agentWorkspaceService';
        export * from './components/drama-agent-context';
        export { default as i18n } from './locales';`,
      resolveDir: original.cwd, loader: 'ts',
    },
    outfile, bundle: true, platform: 'node', format: 'esm',
  });
  const api = await import(pathToFileURL(outfile).href);
  process.chdir(temp);
  const { streamDramaAgentTurn } = await import('../server/agent/kodeRuntime.mjs');
  const agentId = 'local-drama-agent-test';
  const modelConfig = { model: 'gpt-6.1-sol', apiBase: 'https://local.invalid', apiKey: 'fixture-first' };
  const calls = [];
  const tool = (id, name, args) => ({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
  const text = value => ({ type: 'message', content: [{ type: 'output_text', text: value }] });
  const replies = [
    tool('r1', 'inspect_shots', { shotIndex: 17 }), text('先看看原来的画面。'),
    tool('w1', 'edit_shot', { shotIndex: 17, changes: { shotSize: '近景' } }), text('改成近景。'),
    tool('w2', 'edit_shot', { shotId: 's17', changes: { shotSize: '特写' } }), text('改成特写。'),
    text('第 17 镜改好了。'),
  ];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body), authorization: options.headers.Authorization });
    return Response.json({ status: 'completed', output: [replies.shift()] });
  };
  const run = input => streamDramaAgentTurn({ agentId, systemPrompt: api.buildDramaAgentKodeSystemPrompt(), input, modelConfig });
  const selected = {
    id: 's17', dialogue: '别回头。', shotSize: '全景',
    keyframes: [{ type: 'start', imageUrl: 'large-media-must-not-leak' }],
    interval: { videoUrl: 'private-video-url' },
  };
  const episode = { shots: [...Array.from({ length: 16 }, () => ({})), selected] };
  const resolve = (params, selectedId) => api.resolveDramaShotTargets(episode.shots, params, selectedId);
  assert.deepEqual(resolve({}, 's17'), [selected]);
  assert.deepEqual(resolve({ shotIndex: 17, shotId: 's17' }), [selected]);
  assert.deepEqual(resolve({ shotRange: { start: 17, end: 17 } }), [selected]);
  assert.equal(resolve({ scope: 'all' }, 's17').length, 17);
  for (const params of [
    { shotIndex: 16, shotId: 's17' }, { scope: 'all', shotId: 's17' }, { shotId: '' },
    { shotIndex: '17' }, { shotIndex: 1.5 }, { shotRange: { start: 17, end: 18 } },
    { shotRange: { start: 1, end: 4 }, shotIndex: 17 }, { scope: 'some' },
  ]) assert.deepEqual(resolve(params, 's17'), []);
  assert.deepEqual(resolve({}), []);
  assert.deepEqual(resolve({}, 'deleted'), []);
  assert.equal(api.detectAgentWorkspaceRoute('转场怎么做？').target, null);
  assert.equal(api.detectAgentWorkspaceRoute('How do I use green screen').target, null);
  assert.equal(api.detectAgentWorkspaceRoute('请给片段添加转场').target, 'cutos-editor');
  const signature = action => api.actionSignature(action, [selected]);
  const step = (result, executed = []) => api.decideDramaStep(result, new Set(executed), signature);
  const read = step(await run('帮我改第 17 镜。'));
  assert.equal(read.kind, 'inspect');
  const inspection = api.inspectShots(episode, [selected]);
  assert.match(inspection, /别回头/);
  assert.doesNotMatch(inspection, /large-media|private-video/);
  assert.equal(JSON.parse(inspection).shots[0].shotIndex, 17);
  assert.equal(JSON.parse(api.inspectShots(episode, episode.shots)).shots.length, 6);
  const history = [{ iteration: 1, toolResults: [{ ...read.actions[0], success: true, summary: inspection }] }];

  // Simulate a session created by a previous version without the read-only tool.
  const store = new kodeSdk.JSONStore(path.join(temp, '.kode-bigbanana'));
  const info = await store.loadInfo(agentId);
  assert.equal(info.metadata.modelConfig.apiKey, undefined);
  info.metadata.tools = info.metadata.tools.filter(tool => tool.name !== 'inspect_shots');
  await store.saveInfo(agentId, info);
  modelConfig.apiKey = 'fixture-current';
  modelConfig.endpoint = '/v1/responses/';
  const proposal = await run(api.toolHistoryContext(history));
  assert.equal(step(proposal).kind, 'approve');
  assert.ok(calls[2].body.tools.some(tool => tool.name === 'inspect_shots'));
  assert.equal(calls[2].authorization, 'Bearer fixture-current');
  assert.match(JSON.stringify(calls[2].body.input), /别回头/);
  assert.equal(api.resolvePendingApprovalIntent('只改成特写，别动对白'), null);
  assert.equal(api.resolvePendingApprovalIntent('确认执行？'), null);
  assert.equal(api.resolvePendingApprovalIntent('确认执行。'), 'approve');
  assert.equal(api.resolvePendingApprovalIntent('取消'), 'cancel');
  const revised = await run('只改成特写，别动对白');
  const approval = step(revised);
  assert.equal(approval.kind, 'approve');
  assert.equal(approval.actions[0].params.changes.shotSize, '特写');
  const completed = { ...approval.actions[0], success: true, summary: '已修改景别' };
  history.push({ iteration: 2, toolResults: [completed] });
  assert.equal(step(await run(api.toolHistoryContext(history))).kind, 'answer');
  assert.equal(calls.length, 7);
  assert.ok(calls.every(call => call.url === 'https://local.invalid/v1/responses'));
  assert.match(JSON.stringify(calls.at(-1).body.input), /已修改景别/);
  assert.match(JSON.stringify(calls.at(-1).body.input), /帮我改第 17 镜/);

  const duplicate = signature({ type: 'edit_shot', params: { changes: { shotSize: '特写' }, shotIndex: 17 } });
  assert.equal(step(revised, [duplicate]).kind, 'repeat');
  assert.equal(step({ ...proposal, toolCalls: [...proposal.toolCalls, ...proposal.toolCalls] }).actions.length, 1);
  assert.equal(step({ ...proposal, events: [{ type: 'done', reason: 'interrupted' }] }).kind, 'incomplete');
  assert.equal(step({ ...proposal, toolCalls: [] }).kind, 'incomplete');
  const call = proposal.toolCalls[0];
  const conflict = { ...call, result: { ...call.result, params: { shotIndex: 1 } } };
  assert.equal(step({ ...proposal, toolCalls: [call, conflict] }).kind, 'incomplete');
  for (const drop of ['tool:start', 'tool:end', 'done']) {
    assert.equal(step({ ...proposal, events: proposal.events.filter(e => e.type !== drop) }).kind, 'incomplete');
  }
  assert.equal(step({ ...proposal, toolCalls: [null] }).kind, 'incomplete');
  assert.equal(step({ ...proposal, events: [null] }).kind, 'incomplete');
  assert.equal(step({ ...proposal, toolCalls: [...proposal.toolCalls, { status: 'error' }] }).kind, 'incomplete');
  assert.equal(step({ ...proposal, toolCalls: Array(7).fill(proposal.toolCalls[0]) }).kind, 'incomplete');
  assert.equal(step({ text: '', toolCalls: [] }).kind, 'incomplete');
  assert.ok(api.buildProjectCapabilityReply(null, episode).length < 170);

  await api.i18n.changeLanguage('en');
  assert.match(api.buildProjectCapabilityReply(null, episode), /17 shots/);
  assert.match(api.getDramaAgentWorkflowTemplates()[0].prompt, /30-second teaser/);

  const storage = new Map();
  globalThis.window = { localStorage: {
    get length() { return storage.size; }, key: i => [...storage.keys()][i],
    setItem: (key, value) => storage.set(key, value), getItem: key => storage.get(key), removeItem: key => storage.delete(key),
  } };
  const messages = [
    { id: 'old', role: 'assistant', content: '我是你的漫剧制作 Agent。我既能解释整个项目的全局能力，也能继续调度剧本。' },
    { id: 'user', role: 'user', content: '换成特写' },
  ];
  for (const id of ['user-1:p:e', 'user-1:p:e2', 'user-10:p:e']) api.saveDramaAgentEpisodeMessages(id, messages);
  assert.deepEqual(api.loadDramaAgentEpisodeMessages('user-1:p:e').map(m => m.id), ['user']);
  api.clearDramaAgentMessagesForScope('user-1');
  assert.deepEqual(api.loadDramaAgentEpisodeMessages('user-1:p:e2'), []);
  assert.equal(api.loadDramaAgentEpisodeMessages('user-10:p:e').length, 1);
  const key = [...storage.keys()][0];
  for (const malformed of ['null', '{', '{"messages":{}}', '{"messages":[null]}']) {
    storage.set(key, malformed);
    assert.deepEqual(api.loadDramaAgentEpisodeMessages('user-10:p:e'), []);
  }
  storage.set(key, JSON.stringify({ messages: [null, { ...messages[1], toolCalls: [null], kodeEvents: [null] }] }));
  assert.equal(api.loadDramaAgentEpisodeMessages('user-10:p:e')[0].content, '换成特写');
  window.localStorage.setItem = () => { throw new DOMException('storage full', 'QuotaExceededError'); };
  assert.equal(api.saveDramaAgentEpisodeMessages('user-10:p:e', messages), false);
  assert.equal(api.saveDramaAgentProjectMemory('user-10:p', api.createEmptyDramaAgentMemory()), false);
  assert.equal(api.saveDramaAgentEpisodeMessages('user-10:p:e', []), true);
  assert.equal(storage.size, 0);
  Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
  assert.equal(api.loadDramaAgentProjectMemory('blocked').brief.targetDuration, undefined);
  assert.deepEqual(api.loadDramaAgentEpisodeMessages('blocked'), []);
  console.log('Drama agent regression passed: SDK resume, targeted edits, revised approval, tool lifecycle, routing and storage failures.');
} finally {
  globalThis.fetch = original.fetch;
  globalThis.window = original.window;
  process.chdir(original.cwd);
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
