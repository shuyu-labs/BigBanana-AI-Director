import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture, sourceDialogues } from './director-test-fixture.mjs';

const temp = await mkdtemp(path.join(tmpdir(), 'director-regression-'));
const storage = new Map();
globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,String(v)), removeItem: k => storage.delete(k) };
let responses = [], prompts = [];
let defaultChatModel;
globalThis.fetch = async (_url, options) => {
  const body = JSON.parse(options.body);
  prompts.push(body.messages[0].content);
  assert.equal(body.model, defaultChatModel);
  if (!responses.length) throw new Error('Unexpected model call');
  let response = responses.shift();
  if (typeof response === 'function') response = response();
  if (response instanceof Error) throw response;
  if (response instanceof Response) return response;
  const content = typeof response === 'string' ? response : JSON.stringify(response);
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
const approvedBrief = { audience: '回归测试观众', audiencePainPoint: '需要快速理解冲突', topicPositioning: '悬疑短剧', platform: '测试平台', hookStrategy: '开场悬念，结尾反转', emotionGoal: '紧张后释然', approvalStatus: 'approved', approvedBy: 'user', approvedAt: Date.now(), version: 1 };
let approvedPreflight;
const input = () => ({ ...structuredClone(fixture), targetDuration: '16s', scenes: structuredClone(fixture.scenes.slice(0,1)), storyParagraphs: structuredClone(fixture.storyParagraphs.slice(0,1)), contentBrief: structuredClone(approvedBrief), preflightReport: structuredClone(approvedPreflight) });
const analysis = () => ({ dialogueLines: sourceDialogues.slice(0,2).map((text,i) => ({ id: `d${i+1}`, text, speakerName: fixture.characters[i].name, speakerCharacterId: fixture.characters[i].id, sceneId: 'scene-1', sourceText: text })), beats: [0,1].map(i => ({ id: `b${i}`, sceneId:'scene-1', order:i+1, purpose:i ? 'conflict':'setup', sourceText:sourceDialogues[i], visibleAction:i ? '李四转身领路' : '张三冲进大厅', characterNames:[fixture.characters[i].name], dialogueIds:[`d${i+1}`], entryState:'大厅入口', exitState:i ? '两人离开大厅':'张三站在李四左侧' })) });
const render = () => ({ shots: [0,1].map(i => ({ id:`duplicate-id`, beatId:`beat-${i+1}`, actionSummary:i ? '李四转身领路，张三跟随' : '张三冲进大厅，在李四左侧停下', dialogue:sourceDialogues[i], dialogueIds:[`dialogue-${i+1}`], speakerCharacterId:`char-${i+1}`, characters:['char-1','char-2'], props:['prop-1'], continuityIn:'张三站在李四左侧', continuityOut:'张三跟随李四离开', keyframes:[{type:'start',visualPrompt:'蓝光大厅中短发张三在长发李四左侧，3d-animation，起始构图'},{type:'end',visualPrompt:'李四领路，张三跟随走向机房，3d-animation，动作结果'}] })) });
const plan = { scenePlans:[{sceneId:'scene-1',shotCount:2}] };
const cleanCritic = { issues:[], continuityRisks:[] };
const reset = list => { responses = list; prompts = []; };
try {
  const outfile = path.join(temp,'service.mjs');
  await build({ stdin:{contents:'export * from "./services/ai/scriptService"; export * from "./services/ai/directorAgentService"; export {setGlobalApiKey} from "./services/ai/apiCore"; export {runStoryPreflight, assessContentQuality} from "./services/contentPreflightService"; export {DEFAULT_CHAT_MODEL_ID} from "./types/model";',resolveDir:process.cwd(),loader:'ts'},outfile,bundle:true,format:'esm',platform:'node',loader:{'.png':'dataurl'},logLevel:'error',define:{'import.meta.env':JSON.stringify({VITE_ANTSK_API_PROXY_ENDPOINT:'https://api.antsk.cn'})} });
  const api = await import(pathToFileURL(outfile).href);
  api.setGlobalApiKey('offline-test-credential');
  const initialPreflight = api.runStoryPreflight(fixture.storyParagraphs[0].text, approvedBrief);
  approvedBrief.approvedSourceFingerprint = initialPreflight.sourceFingerprint;
  approvedBrief.approvedBriefFingerprint = initialPreflight.briefFingerprint;
  approvedPreflight = api.runStoryPreflight(fixture.storyParagraphs[0].text, approvedBrief);
  let passed = 0;
  const test = async (name, fn) => { await fn(); passed++; console.log(`PASS ${name}`); };
  defaultChatModel = api.DEFAULT_CHAT_MODEL_ID;
  const options = { model: defaultChatModel };

  await test('script parsing accepts missing or partial Brief without approval', async () => {
    for (const contentBrief of [undefined, {}, { audience: '可选受众' }]) {
      reset([input()]);
      const data = await api.parseScriptStructure(fixture.storyParagraphs[0].text, '中文', defaultChatModel, { contentBrief });
      assert.equal(data.characters.length, 2);
      assert.equal(prompts.length, 1);
      if (contentBrief?.audience) assert.match(prompts[0], /可选受众/);
    }
  });
  await test('storyboard generation accepts missing Brief and stale approval metadata', async () => {
    for (const contentBrief of [undefined, { audience: '可选受众', approvalStatus: 'pending' }, { ...approvedBrief, approvedSourceFingerprint: 'stale' }]) {
      const data = input();
      data.contentBrief = contentBrief;
      delete data.preflightReport;
      reset([analysis(), plan, render(), cleanCritic]);
      const shots = await api.generateShotList(data, defaultChatModel);
      assert.equal(shots.length, 2);
      assert.ok(prompts.length >= 3);
      if (contentBrief?.audience === '可选受众') assert.ok(prompts.some(prompt => prompt.includes('可选受众')));
    }
  });
  await test('visual enrichment accepts optional Brief and includes supplied prompt context', async () => {
    for (const contentBrief of [undefined, { audience: '视觉制作的可选受众' }]) {
      const data = { ...input(), characters: [], scenes: [], props: [], contentBrief };
      delete data.preflightReport;
      reset([{ moodKeywords: ['cinematic'], lightingStyle: 'soft light' }]);
      const enriched = await api.enrichScriptDataVisuals(data, defaultChatModel, '3d-animation', '中文', { onlyMissing: true });
      assert.equal(enriched.artDirection.lightingStyle, 'soft light');
      assert.equal(prompts.length, 1);
      if (contentBrief) assert.match(prompts[0], /视觉制作的可选受众/);
      else assert.doesNotMatch(prompts[0], /内容 Brief（可选提示词补充）/);
    }
  });

  await test('valid IDs, beat names, props, speaker and frames survive normalization', async () => {
    reset([analysis(),plan,render(),cleanCritic]);
    const data=input(); const {shots,report}=await api.runDirectorStoryboardPipeline(data,options);
    assert.equal(report.dialogueCoverage,100); assert.equal(report.characterBindingRate,100);
    assert.deepEqual(data.storyBeats[0].characterIds,['char-1']);
    assert.equal(shots[1].speakerCharacterId,'char-2'); assert.deepEqual(shots[0].props,['prop-1']);
    assert.equal(new Set(shots.flatMap(s=>s.keyframes.map(f=>f.id))).size,4);
    assert.equal(report.repairCount,0);
  });
  await test('minutes use the shared duration parser', async () => {
    const rendered=render(); rendered.shots.push(...structuredClone(rendered.shots));
    reset([analysis(),{scenePlans:[{sceneId:'scene-1',shotCount:4}]},rendered,cleanCritic]);
    await api.runDirectorStoryboardPipeline({...input(),targetDuration:'1分钟',planningShotDuration:15},options);
    assert.match(prompts[1],/目标 60 秒/);
  });
  await test('shot budget is advisory and continuity beats win', async () => {
    const rendered=render();
    rendered.shots.push({ ...structuredClone(rendered.shots[1]), id:'extra', beatId:'beat-2', dialogue:'', dialogueIds:[], actionSummary:'李四停下确认张三已经跟上，随后才进入走廊' });
    reset([analysis(),plan,rendered,cleanCritic]);
    const result=await api.runDirectorStoryboardPipeline(input(),options);
    assert.equal(result.shots.length,3);
    assert.equal(result.report.beatCoverage,100);
  });
  await test('missing or altered text cannot claim coverage via dialogue IDs', async () => {
    const rendered=render(); rendered.shots[0].dialogue='已改写的台词';
    reset([analysis(),plan,rendered,cleanCritic]);
    const {report}=await api.runDirectorStoryboardPipeline(input(),options);
    assert.equal(report.dialogueCoverage,50); assert.match(report.summary,/风险/);
  });
  await test('different speakers are never counted as one fully covered shot', async () => {
    const rendered=render(); rendered.shots[0].dialogue=sourceDialogues.slice(0,2).join(' '); rendered.shots[1].dialogue='';
    reset([analysis(),plan,rendered,cleanCritic]);
    const {report}=await api.runDirectorStoryboardPipeline(input(),options);
    assert.equal(report.dialogueCoverage,50);
  });
  await test('long dialogue remains complete', async () => {
    const long='长台词'.repeat(140); const a=analysis(); a.dialogueLines[0].text=long;
    const data=input(); data.storyParagraphs[0].text=`张三：${long}\n李四：${sourceDialogues[1]}`;
    const rendered=render(); rendered.shots[0].dialogue=long;
    reset([a,plan,rendered,cleanCritic]);
    const {shots,report}=await api.runDirectorStoryboardPipeline(data,options);
    assert.equal(shots[0].dialogue,long); assert.equal(report.dialogueCoverage,100); assert.ok(report.continuityRisks.some(r=>r.includes('时长')));
  });
  await test('malformed keyframes are normalized without a TypeError', async () => {
    const rendered=render(); rendered.shots[0].keyframes={find:'not-callable'};
    reset([analysis(),plan,rendered,cleanCritic]);
    const {shots}=await api.runDirectorStoryboardPipeline(input(),options);
    assert.equal(shots[0].keyframes.length,2);
  });
  await test('unknown character fails instead of silently emptying binding', async () => {
    const rendered=render(); rendered.shots[0].characters=['未知小林'];
    reset([analysis(),plan,rendered]);
    await assert.rejects(()=>api.runDirectorStoryboardPipeline(input(),options),/未知角色/);
  });
  await test('pre-abort and mid-analysis abort neither call fallback nor mutate metadata', async () => {
    const controller=new AbortController(); controller.abort(); reset([]);
    await assert.rejects(()=>api.generateShotList(input(),defaultChatModel,{abortSignal:controller.signal}),/cancelled/);
    assert.equal(prompts.length,0);
    const active=new AbortController(); const data=input(); const snapshot=structuredClone(data);
    reset([()=>{active.abort(); return analysis();}]);
    await assert.rejects(()=>api.generateShotList(data,defaultChatModel,{abortSignal:active.signal}),/cancelled/);
    assert.deepEqual(data,snapshot); assert.equal(prompts.length,1);
  });
  await test('broken JSON and HTTP errors propagate to the legacy fallback', async () => {
    for (const failure of ['invalid json',new Response('{"error":{"message":"test failure"}}',{status:400})]) {
      reset([failure,{scenes:[]},render()]);
      const data=input(); data.directorQualityReport={score:100};
      const logs=[]; api.setScriptLogCallback(m=>logs.push(m));
      const shots=await api.generateShotList(data,defaultChatModel,{});
      assert.equal(shots.length,2); assert.equal(data.directorQualityReport,undefined);
      assert.ok(logs.some(m=>m.includes('回退')));
    }
  });
  await test('repair rounds are bounded and final risks reflect reinspection', async () => {
    const issue={issues:[{shotId:'shot-1',severity:'high',message:'人物位置需核对',patch:{continuityOut:'张三仍在大厅'}}],continuityRisks:[{message:'道具归属仍需检查'}]};
    reset([analysis(),plan,render(),issue,issue,issue]);
    const {report}=await api.runDirectorStoryboardPipeline(input(),options);
    assert.equal(report.repairCount,2); assert.equal(prompts.length,6); assert.equal(report.repairHistory.length,2);
    assert.ok(report.continuityRisks.includes('道具归属仍需检查')); assert.ok(!report.continuityRisks.includes('[object Object]'));
  });
  await test('maxRepairRounds zero and quality disabled do not run repairs', async () => {
    reset([analysis(),plan,render(),{issues:[{shotId:'shot-1',severity:'high',message:'风险',patch:{dialogue:''}}],continuityRisks:[]}]);
    const zero=await api.runDirectorStoryboardPipeline(input(),{...options,maxRepairRounds:0}); assert.equal(zero.report.repairCount,0); assert.equal(prompts.length,4);
    reset([analysis(),plan,render()]);
    await api.runDirectorStoryboardPipeline(input(),{...options,enableQualityCheck:false}); assert.equal(prompts.length,3);
  });
  await test('prop-only patch with empty placeholders cannot erase action or frames', async () => {
    const rendered=render();
    reset([analysis(),plan,rendered,{issues:[{shotId:'shot-1',severity:'medium',message:'补充道具',patch:{props:['prop-1'],actionSummary:'',dialogue:'',beatId:'',characters:[],keyframes:[],continuityOut:''}}],continuityRisks:[]},cleanCritic]);
    const {shots,report}=await api.runDirectorStoryboardPipeline(input(),options);
    assert.equal(shots[0].actionSummary,rendered.shots[0].actionSummary);
    assert.equal(shots[0].dialogue,rendered.shots[0].dialogue);
    assert.equal(shots[0].keyframes[0].visualPrompt,rendered.shots[0].keyframes[0].visualPrompt);
    assert.deepEqual(shots[0].props,['prop-1']); assert.equal(report.repairCount,1); assert.equal(report.continuityRisks.length,0);
  });
  await test('80k+ source chunking preserves the exact tail', async () => {
    const source=('段落内容\n').repeat(16000)+'最后一段不能丢';
    const chunks=api.splitDirectorSource(source);
    assert.ok(chunks.length>1); assert.equal(chunks.join(''),source); assert.ok(chunks.every(c=>c.length<=12000));
  });
  await test('long structure parsing remaps colliding chunk IDs without dropping the ending', async () => {
    const source='甲'.repeat(12001)+'\n最后的证据';
    const first=input(); first.storyParagraphs[0].text='开场';
    const last=input(); last.scenes[0].location='最后机房'; last.storyParagraphs[0].text='最后的证据';
    reset([first,last]);
    const longBrief = structuredClone(approvedBrief);
    const longPreflight = api.runStoryPreflight(source, longBrief);
    longBrief.approvedSourceFingerprint = longPreflight.sourceFingerprint;
    longBrief.approvedBriefFingerprint = longPreflight.briefFingerprint;
    const data=await api.parseScriptStructure(source,'中文',defaultChatModel,{ contentBrief: longBrief });
    assert.equal(data.characters.length,2); assert.equal(data.scenes.length,2);
    assert.equal(data.storyParagraphs.at(-1).text,'最后的证据');
    assert.equal(data.storyParagraphs.at(-1).sceneRefId,data.scenes[1].id);
    assert.ok(prompts.at(-1).includes('最后的证据'));
  });
  await test('content quality parses minute durations before rhythm checks', async () => {
    const report = api.assessContentQuality({
      ...input(),
      targetDuration: '1分钟',
      storyBeats: [
        { id:'beat-1', sceneId:'scene-1', order:1, purpose:'hook', sourceText:'开场', visibleAction:'开场', characterIds:[], dialogueIds:[], entryState:'', exitState:'', hookType:'opening', emotionTarget:'期待', timeRange:{start:0,end:20}, retentionCheckpoint:true },
        { id:'beat-2', sceneId:'scene-1', order:2, purpose:'result', sourceText:'结尾', visibleAction:'结尾', characterIds:[], dialogueIds:[], entryState:'', exitState:'', hookType:'cliffhanger', emotionTarget:'追剧欲', timeRange:{start:20,end:55}, retentionCheckpoint:true },
      ],
    });
    assert.equal(report.rhythmScore, 85);
    assert.equal(report.checks.find((check) => check.key === 'rhythm')?.passed, true);
  });
  await test('unchanged director input reuses media; changed quality invalidates reuse', async () => {
    reset([analysis(),plan,render(),cleanCritic]);
    const data=input();
    const shots=await api.generateShotList(data,defaultChatModel,{});
    shots[0].keyframes[0].imageUrl='data:image/png;base64,test';
    reset([]);
    const reused=await api.generateShotList(structuredClone(data),defaultChatModel,{reuseUnchangedScenes:true,previousScriptData:data,previousShots:shots});
    assert.equal(prompts.length,0); assert.equal(reused[0].keyframes[0].imageUrl,shots[0].keyframes[0].imageUrl);
    reset([analysis(),plan,render()]);
    const regenerated=await api.generateShotList(structuredClone(data),defaultChatModel,{reuseUnchangedScenes:true,previousScriptData:data,previousShots:shots,enableQualityCheck:false});
    assert.equal(prompts.length,3); assert.equal(regenerated[0].qualityAssessment,undefined);
  });
  await test('authored storyboard keeps shot order and exact dialogue', async () => {
    const data=input(); data.contentBrief = { audience: '原稿分镜的可选受众' }; delete data.preflightReport;
    data.storyboardDrafts=[0,1].map(i=>({id:`draft-${i}`,sceneRefId:'scene-1',order:i+1,sourceText:`画面：原稿动作${i+1}\n对白：${sourceDialogues[i]}`,dialogue:sourceDialogues[i],actionHint:`原稿动作${i+1}`}));
    reset([{scenes:[]},render()]);
    const shots=await api.generateShotList(data,defaultChatModel,{generationMode:'storyboard-to-storyboard',enableQualityCheck:false});
    assert.deepEqual(shots.map(s=>s.dialogue),sourceDialogues.slice(0,2));
    assert.match(shots[0].actionSummary,/原稿动作1/); assert.match(shots[1].actionSummary,/原稿动作2/);
    assert.ok(!prompts.some(p=>p.includes('原文块 1')));
    assert.ok(prompts.some(p=>p.includes('原稿分镜的可选受众')));
  });
  console.log(`${passed} regression checks passed`);
} finally { await rm(temp,{recursive:true,force:true}); }
