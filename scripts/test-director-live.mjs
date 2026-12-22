// Opt-in paid integration test. Reads an existing local credential; never records it.
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture, rawScript, sourceDialogues, complexFixture, complexRawScript, complexSourceDialogues } from './director-test-fixture.mjs';

if (!process.argv.includes('--live')) throw new Error('Requires --live to authorize paid model calls.');
const label = process.argv.find(a => a.startsWith('--label='))?.split('=')[1] || 'current';
if (!/^[a-z0-9-]+$/i.test(label)) throw new Error('Invalid label');
const config = JSON.parse(await readFile(path.join(homedir(), '.bigbanana/config.json'), 'utf8'));
const key = process.env.BIGBANANA_TEST_KEY || config.token;
if (!key) throw new Error('No test credential configured');
const temp = await mkdtemp(path.join(tmpdir(), 'director-live-'));
const artifactDir = path.resolve('test-output/director');
await mkdir(artifactDir, { recursive: true });
const storage = new Map();
globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,String(v)), removeItem: k => storage.delete(k) };
const nativeFetch = globalThis.fetch;
let calls = [];
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options?.body || '{}');
  const call = { model: body.model, startedAt: new Date().toISOString(), status: null };
  calls.push(call);
  const started = Date.now();
  try {
    const response = await nativeFetch(url, options);
    call.status = response.status;
    // Drain a clone to retain raw model SSE for reproducible diagnosis, excluding headers.
    call.response = response.clone().text().then(text => { call.output = text; call.elapsedMs = Date.now() - started; });
    return response;
  } catch (error) { call.error = error.message; throw error; }
};
try {
  const outfile = path.join(temp, 'service.mjs');
  await build({ stdin: { contents: 'export * from "./services/ai/scriptService"; export {setGlobalApiKey} from "./services/ai/apiCore"; export {runStoryPreflight} from "./services/contentPreflightService"; export {DEFAULT_CHAT_MODEL_ID} from "./types/model";', resolveDir: process.cwd(), loader: 'ts' }, outfile, loader: { '.png': 'dataurl' }, logLevel: 'error', bundle: true, platform: 'node', format: 'esm', define: { 'import.meta.env': JSON.stringify({ VITE_ANTSK_API_PROXY_ENDPOINT: config.endpoint || 'https://api.antsk.cn' }) } });
  const api = await import(pathToFileURL(outfile).href);
  api.setGlobalApiKey(key);
  const initialPreflight = api.runStoryPreflight(activeRawScript, approvedBrief);
  approvedBrief.approvedSourceFingerprint = initialPreflight.sourceFingerprint;
  approvedBrief.approvedBriefFingerprint = initialPreflight.briefFingerprint;
  api.setScriptLogCallback(message => console.log('[progress]', message));
const complex = process.argv.includes('--complex');
let sharedInput = complex ? complexFixture : fixture;
const activeRawScript = complex ? complexRawScript : rawScript;
const activeSourceDialogues = complex ? complexSourceDialogues : sourceDialogues;
const approvedBrief = { audience: '短剧观众', audiencePainPoint: '需要快速获得情绪回报', topicPositioning: '连续剧内容', platform: '测试平台', hookStrategy: '开场钩子与结尾悬念', emotionGoal: '紧张并期待下一集', approvalStatus: 'approved', approvedBy: 'user', approvedAt: Date.now(), version: 1 };
  const reuse = process.argv.find(a => a.startsWith('--reuse-input='))?.slice('--reuse-input='.length);
  if (reuse) sharedInput = JSON.parse(await readFile(reuse,'utf8')).data;
  if (process.argv.includes('--full')) {
    const started = Date.now();
    const parsed = await api.parseScriptStructure(activeRawScript, '中文', api.DEFAULT_CHAT_MODEL_ID, { generationMode: 'novel-to-storyboard', contentBrief: approvedBrief });
    sharedInput = await api.enrichScriptDataVisuals(parsed, api.DEFAULT_CHAT_MODEL_ID, '3d-animation', '中文');
    sharedInput.targetDuration = '60s'; sharedInput.planningShotDuration = 8;
    await Promise.all(calls.map(c => c.response)); calls.forEach(c => delete c.response);
    await writeFile(path.join(artifactDir, `${label}-upstream.json`), JSON.stringify({ elapsedMs: Date.now()-started, data:sharedInput, calls },null,2));
  }
  for (const mode of (process.argv.includes('--authored-only') ? ['authored'] : process.argv.includes('--director-only') ? ['director'] : ['director','legacy'])) {
    calls = [];
    const data = structuredClone(sharedInput);
    if (mode === 'authored') {
      data.sourceMode = 'storyboard-to-storyboard';
      data.storyboardDrafts = activeSourceDialogues.map((dialogue,i) => ({id:`draft-${i+1}`,sceneRefId:data.scenes[i % data.scenes.length]?.id,order:i+1,dialogue,actionHint:'按原稿顺序承接动作',sourceText:`对白：${dialogue}`}));
    }
    const started = Date.now();
    let shots = [], error;
    try { shots = await api.generateShotList(data, api.DEFAULT_CHAT_MODEL_ID, { rawScript: activeRawScript, skipDirectorAgent: mode === 'legacy', generationMode:data.sourceMode, enableQualityCheck: true }); }
    catch (e) { error = e.message; }
    await Promise.all(calls.map(c => c.response));
    calls.forEach(c => delete c.response);
    const dialogues = shots.map(s => s.dialogue || '').join('\n');
    const normalizedSourceDialogues = activeSourceDialogues.map(line => line.replace(/^[^：:]{1,30}[：:]/, '').trim());
    const summary = { mode, elapsedMs: Date.now() - started, calls: calls.length, models: [...new Set(calls.map(c => c.model))], shotCount: shots.length, exactDialogueCoverage: normalizedSourceDialogues.filter(line => dialogues.includes(line)).length / normalizedSourceDialogues.length * 100, boundShots: shots.filter(s => s.characters?.length).length, validFrames: shots.every(s => ['start','end'].every(t => s.keyframes?.some(k => k.type === t && k.visualPrompt))), report: data.directorQualityReport, error };
    await writeFile(path.join(artifactDir, `${label}-${mode}.json`), JSON.stringify({summary, input: fixture, data, shots, calls}, null, 2));
    console.log('RESULT', JSON.stringify(summary));
    if (error) process.exitCode = 1;
  }
} finally { await rm(temp, { recursive: true, force: true }); }
