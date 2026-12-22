import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import React from 'react';
import { act, create } from 'react-test-renderer';

// ---------------------------------------------------------------------------
// 环境桩：localStorage / window / Audio / document / URL
// ---------------------------------------------------------------------------
const storage = new Map();
const localStorageStub = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
};

globalThis.localStorage = localStorageStub;
globalThis.window = {
  localStorage: localStorageStub,
  setTimeout,
  clearTimeout,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.__voiceAlerts = [];

// Fake Audio: 设置 src 后异步回调 onloadedmetadata，duration 固定为 4s
class FakeAudio {
  constructor() {
    this.duration = 0;
    this.preload = '';
    this.onloadedmetadata = null;
    this.onerror = null;
    this._src = '';
  }
  set src(value) {
    this._src = value;
    setTimeout(() => {
      this.duration = 4;
      if (typeof this.onloadedmetadata === 'function') this.onloadedmetadata();
    }, 0);
  }
  get src() {
    return this._src;
  }
}
globalThis.Audio = FakeAudio;

const createdDownloads = [];
globalThis.document = {
  createElement: () => ({
    click() { createdDownloads.push(this.download || 'download'); },
    setAttribute() {},
    style: {},
    href: '',
    download: '',
  }),
  body: { appendChild() {}, removeChild() {} },
};
globalThis.URL.createObjectURL = () => 'blob:mock-url';
globalThis.URL.revokeObjectURL = () => {};

const temp = await mkdtemp(path.resolve('node_modules/.voice-layer-test-'));
let passed = 0;
let failed = 0;

const test = async (name, run) => {
  try {
    await run();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}\n${error.stack}`);
  }
};

const textOf = (node) => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node) return '';
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (Array.isArray(node.children)) return node.children.map(textOf).join('');
  return '';
};

const findButton = (root, text) => {
  const clickable = root.findAll((node) => typeof node.props?.onClick === 'function' && textOf(node).includes(text));
  assert.ok(clickable.length, `未找到按钮：${text}`);
  const hostButton = clickable.find((node) => node.type === 'button');
  return hostButton || clickable[clickable.length - 1];
};

const makeShot = (overrides = {}) => ({
  id: 's1',
  sceneId: 'sc1',
  actionSummary: '夜色渐深',
  dialogue: '',
  characters: [],
  keyframes: [],
  interval: { duration: 5 },
  ...overrides,
});

const makeEpisode = (overrides = {}) => ({
  id: 'ep1',
  projectId: 'proj1',
  seriesId: 'series1',
  episodeNumber: 1,
  title: '第一集',
  createdAt: 1,
  lastModified: 1,
  stage: 'export',
  rawScript: '',
  scriptGenerationMode: 'novel-to-storyboard',
  targetDuration: '60s',
  language: '中文',
  visualStyle: 'anime',
  shotGenerationModel: 'gpt-6.1-sol',
  scriptData: {
    title: '测试剧集',
    genre: '剧情',
    logline: '',
    characters: [],
    scenes: [],
    props: [],
    storyParagraphs: [],
  },
  shots: [],
  isParsingScript: false,
  renderLogs: [],
  characterRefs: [],
  sceneRefs: [],
  propRefs: [],
  ...overrides,
});

let api;

try {
  const outfile = path.join(temp, 'voice-layer.mjs');
  await build({
    stdin: {
      contents: `
        export * as voiceCast from './services/voiceCastService';
        export * as batch from './services/dubbingBatchService';
        export * as subtitle from './services/subtitleService';
        export * as events from './services/voiceLayerEvents';
        export { default as SubtitlePanel } from './components/DeliveryCenter/SubtitlePanel';
        export { default as DubbingPanel } from './components/ShotExecution/DubbingPanel';
        export { default as DubbingBatchModal } from './components/ShotExecution/DubbingBatchModal';
        export { default as VoiceBindingModal } from './components/VisualDevelopment/VoiceBindingModal';
        export { default as i18n } from './locales';
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    packages: 'external',
    loader: { '.png': 'dataurl', '.css': 'empty' },
    define: { 'import.meta.env': '{}' },
    plugins: [
      {
        name: 'voice-layer-test-stubs',
        setup(builder) {
          builder.onResolve({ filter: /\/GlobalAlert$/ }, () => ({ path: 'alert-stub', namespace: 'stub' }));
          builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: `
              import React from 'react';
              export const useAlert = () => ({
                showAlert: (...args) => { (globalThis.__voiceAlerts ||= []).push(args); },
                closeAlert: () => {},
              });
              export const AlertProvider = ({ children }) => React.createElement(React.Fragment, null, children);
            `,
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });

  api = await import(pathToUrl(outfile));

  // -------------------------------------------------------------------------
  // A. 音色解析优先级
  // -------------------------------------------------------------------------
  await test('音色解析：无绑定回退音频模型默认音色', async () => {
    const episode = makeEpisode();
    const shot = makeShot();
    const resolved = api.voiceCast.resolveInheritedVoice(episode, shot);
    assert.equal(resolved.source, 'model-default');
    assert.equal(resolved.modelId, 'gpt-audio-1.5');
    assert.equal(resolved.voiceId, 'alloy');
  });

  await test('音色解析：角色绑定优先于剧集旁白默认', async () => {
    const episode = makeEpisode({
      audioDefaults: {
        modelId: 'gpt-audio-1.5',
        narrationVoice: { modelId: 'gpt-audio-1.5', voiceId: 'cedar', label: 'Cedar' },
      },
      scriptData: {
        ...makeEpisode().scriptData,
        characters: [
          {
            id: 'c1',
            name: '李明',
            gender: '男',
            age: '20',
            personality: '冷静',
            variations: [],
            voiceProfile: { modelId: 'gpt-audio-1.5', voiceId: 'coral' },
          },
        ],
      },
    });
    const shot = makeShot({ speakerCharacterId: 'c1' });
    const resolved = api.voiceCast.resolveInheritedVoice(episode, shot);
    assert.equal(resolved.source, 'character');
    assert.equal(resolved.voiceId, 'coral');
    assert.equal(resolved.characterName, '李明');
  });

  await test('音色解析：剧本重建后按角色名继承音色', async () => {
    const episode = makeEpisode({
      voiceCastByName: { 李明: { modelId: 'gpt-audio-1.5', voiceId: 'sage' } },
      scriptData: {
        ...makeEpisode().scriptData,
        characters: [
          { id: 'c-new', name: '李明', gender: '男', age: '20', personality: '', variations: [] },
        ],
      },
    });
    const shot = makeShot({ speakerCharacterId: 'c-new' });
    const resolved = api.voiceCast.resolveInheritedVoice(episode, shot);
    assert.equal(resolved.source, 'character');
    assert.equal(resolved.voiceId, 'sage');
  });

  await test('音色解析：旁白镜头使用剧集旁白默认', async () => {
    const episode = makeEpisode({
      audioDefaults: {
        modelId: 'gpt-audio-1.5',
        narrationVoice: { modelId: 'gpt-audio-1.5', voiceId: 'cedar' },
      },
    });
    const resolved = api.voiceCast.resolveInheritedVoice(episode, makeShot());
    assert.equal(resolved.source, 'episode-default');
    assert.equal(resolved.voiceId, 'cedar');
  });

  await test('音色解析：手动覆盖与恢复继承判定', async () => {
    const episode = makeEpisode({
      audioDefaults: {
        modelId: 'gpt-audio-1.5',
        narrationVoice: { modelId: 'gpt-audio-1.5', voiceId: 'cedar' },
      },
    });
    const shot = makeShot();
    const manual = api.voiceCast.resolveVoiceWithSelection(episode, shot, {
      modelId: 'gpt-audio-1.5',
      voice: 'alloy',
    });
    assert.equal(manual.source, 'manual');
    assert.equal(manual.voiceId, 'alloy');

    const same = api.voiceCast.resolveVoiceWithSelection(episode, shot, {
      modelId: 'gpt-audio-1.5',
      voice: 'cedar',
    });
    assert.equal(same.source, 'episode-default');
  });

  await test('音色解析：绑定模型已下架时自动回退并保留可用来源', async () => {
    const episode = makeEpisode({
      audioDefaults: {
        modelId: 'gpt-audio-1.5',
        narrationVoice: { modelId: 'gpt-audio-1.5', voiceId: 'cedar' },
      },
      scriptData: {
        ...makeEpisode().scriptData,
        characters: [
          {
            id: 'c1',
            name: '李明',
            gender: '男',
            age: '20',
            personality: '',
            variations: [],
            voiceProfile: { modelId: 'removed-audio-model', voiceId: 'coral' },
          },
        ],
      },
    });
    const resolved = api.voiceCast.resolveInheritedVoice(episode, makeShot({ speakerCharacterId: 'c1' }));
    assert.equal(resolved.source, 'episode-default');
    assert.equal(resolved.voiceId, 'cedar');
  });

  await test('音色绑定：非法音色 ID 归一为模型默认音色并生成展示名', async () => {
    const binding = api.voiceCast.createVoiceBinding('gpt-audio-1.5', 'not-a-real-voice');
    assert.equal(binding.voiceId, 'alloy');
    assert.equal(binding.label, 'Alloy · 通用中性');
    assert.equal(api.voiceCast.getVoiceLabel('coral'), 'Coral · 明亮亲和');
  });

  // -------------------------------------------------------------------------
  // B. 批量配音服务
  // -------------------------------------------------------------------------
  const buildBatchEpisode = () =>
    makeEpisode({
      audioDefaults: {
        modelId: 'gpt-audio-1.5',
        narrationVoice: { modelId: 'gpt-audio-1.5', voiceId: 'cedar' },
      },
      scriptData: {
        ...makeEpisode().scriptData,
        characters: [
          {
            id: 'c1',
            name: '李明',
            gender: '男',
            age: '20',
            personality: '',
            variations: [],
            voiceProfile: { modelId: 'gpt-audio-1.5', voiceId: 'coral' },
          },
        ],
      },
      shots: [
        makeShot({
          id: 's1',
          speakerCharacterId: 'c1',
          dialogue: '你好',
          dubbing: { mode: 'dialogue', text: '你好', modelId: 'gpt-audio-1.5', voice: 'coral', status: 'completed', audioUrl: 'data:audio/wav;base64,AA' },
        }),
        makeShot({ id: 's2', actionSummary: '夜色渐深' }),
        makeShot({ id: 's3', actionSummary: '', dialogue: '' }),
        makeShot({ id: 's4', actionSummary: '动作', dubbing: { mode: 'narration', text: '失败文本', modelId: 'gpt-audio-1.5', status: 'failed', error: '超时' } }),
        makeShot({ id: 's5', speakerCharacterId: 'c1', dialogue: '原文台词', dubbing: { mode: 'dialogue', text: '编辑过', modelId: 'gpt-audio-1.5', status: 'pending' } }),
      ],
    });

  await test('批量预检：模式/文本来源/状态/音色解析正确', async () => {
    const items = api.batch.buildDubbingBatchItems(buildBatchEpisode());
    assert.equal(items.length, 5);
    assert.equal(items[0].mode, 'dialogue');
    assert.equal(items[0].status, 'completed');
    assert.equal(items[0].voiceSource, 'character');
    assert.equal(items[0].voiceId, 'coral');
    assert.equal(items[0].characterName, '李明');

    assert.equal(items[1].mode, 'narration');
    assert.equal(items[1].text, '夜色渐深');
    assert.equal(items[1].status, 'missing');
    assert.equal(items[1].voiceSource, 'episode-default');
    assert.equal(items[1].voiceId, 'cedar');

    assert.equal(items[2].status, 'no-text');
    assert.equal(items[3].status, 'failed');
    assert.equal(items[3].text, '失败文本');
    assert.equal(items[3].textSource, 'dubbing');
    assert.equal(items[4].text, '编辑过');
    assert.equal(items[4].textSource, 'dubbing');
  });

  await test('单镜、批量与助手共用音色优先级，重绑不影响手动覆盖', async () => {
    const episode = buildBatchEpisode();
    const [bound, , , , manual] = episode.shots;
    bound.dubbing.voiceSource = 'character';
    manual.dubbing = { ...manual.dubbing, voiceSource: 'manual', voice: 'alloy' };
    const binding = api.voiceCast.createVoiceBinding('gpt-audio-1.5', 'verse');
    const changed = api.voiceCast.withCharacterVoiceBinding(episode, 'c1', binding);
    assert.equal(changed.voiceCastByName['李明'].voiceId, 'verse');
    assert.equal(episode.scriptData.characters[0].voiceProfile.voiceId, 'coral');
    const items = api.batch.buildDubbingBatchItems(changed);
    assert.equal(items[0].voiceId, 'verse');
    assert.equal(items[4].voiceId, 'alloy');
    assert.equal(items[4].voiceSource, 'manual');
    assert.equal(api.voiceCast.resolveDubbingInput(changed, bound, { mode: 'narration' }).voice.voiceId, 'cedar');
    assert.equal(api.voiceCast.resolveDubbingInput(changed, manual, { voice: 'coral' }).voice.voiceId, 'coral');
    const cleared = api.voiceCast.withCharacterVoiceBinding(changed, 'c1');
    assert.equal(cleared.voiceCastByName, undefined);
    assert.equal(api.voiceCast.resolveDubbingInput(cleared, bound).voice.voiceId, 'cedar');
  });

  await test('批量恢复：刷新后残留 generating 标为 failed 且不重复标记', async () => {
    const episode = makeEpisode({
      shots: [
        makeShot({ id: 's1', dubbing: { mode: 'narration', text: 'x', modelId: 'gpt-audio-1.5', status: 'generating' } }),
        makeShot({ id: 's2', dubbing: { mode: 'narration', text: 'y', modelId: 'gpt-audio-1.5', status: 'completed', audioUrl: 'a' } }),
      ],
    });
    const recovered = api.batch.recoverInterruptedDubbing(episode);
    assert.ok(recovered);
    assert.equal(recovered.shots[0].dubbing.status, 'failed');
    assert.match(recovered.shots[0].dubbing.error, /中断/);
    assert.equal(recovered.shots[1].dubbing.status, 'completed');
    assert.equal(api.batch.recoverInterruptedDubbing(recovered), null);
  });

  await test('批量执行：串行成功并回调状态', async () => {
    const items = api.batch.buildDubbingBatchItems(buildBatchEpisode()).filter((item) => item.text && item.status !== 'completed');
    const states = [];
    const calls = [];
    const result = await api.batch.runDubbingBatch({
      items,
      language: '中文',
      shouldPause: () => false,
      shouldStop: () => false,
      onShotState: (shotId, dubbing) => states.push([shotId, dubbing.status, dubbing.voice, dubbing.voiceSource]),
      generate: async (options) => {
        calls.push(options);
        return { audioDataUrl: 'data:audio/wav;base64,BB', transcript: options.text, usedModel: options.model, usedVoice: options.voice, usedFormat: 'wav' };
      },
    });
    assert.equal(result.success, 3);
    assert.equal(result.failed, 0);
    assert.equal(result.paused, false);
    assert.equal(result.stopped, false);
    assert.deepEqual(calls.map((c) => c.voice), ['cedar', 'cedar', 'coral']);
    assert.deepEqual(states.filter(([, status]) => status === 'completed').length, 3);
  });

  await test('批量执行：单条失败不阻断后续并记录错误', async () => {
    const items = api.batch.buildDubbingBatchItems(buildBatchEpisode()).filter((item) => item.text && item.status !== 'completed');
    const states = [];
    const result = await api.batch.runDubbingBatch({
      items,
      language: '中文',
      shouldPause: () => false,
      shouldStop: () => false,
      onShotState: (shotId, dubbing) => states.push([shotId, dubbing.status, dubbing.error]),
      generate: async (options) => {
        if (options.text === '夜色渐深') throw new Error('TTS 限流');
        return { audioDataUrl: 'data:audio/wav;base64,BB', transcript: options.text, usedModel: options.model, usedVoice: options.voice, usedFormat: 'wav' };
      },
    });
    assert.equal(result.success, 2);
    assert.equal(result.failed, 1);
    assert.ok(states.some(([shotId, status, error]) => shotId === 's2' && status === 'failed' && String(error).includes('TTS 限流')));
  });

  await test('批量执行：暂停在当前条完成后生效，剩余项不再发起', async () => {
    const items = api.batch.buildDubbingBatchItems(buildBatchEpisode()).filter((item) => item.text && item.status !== 'completed');
    let processed = 0;
    const result = await api.batch.runDubbingBatch({
      items,
      language: '中文',
      shouldPause: () => processed >= 1,
      shouldStop: () => false,
      onShotState: () => { processed += 1; },
      generate: async (options) => ({ audioDataUrl: 'data:audio/wav;base64,BB', transcript: options.text, usedModel: options.model, usedVoice: options.voice, usedFormat: 'wav' }),
    });
    assert.equal(result.paused, true);
    assert.equal(result.processedIds.length, 1);
    assert.equal(result.success, 1);
  });

  await test('批量执行：立即停止不处理任何镜头', async () => {
    const items = api.batch.buildDubbingBatchItems(buildBatchEpisode()).filter((item) => item.text && item.status !== 'completed');
    let called = 0;
    const result = await api.batch.runDubbingBatch({
      items,
      language: '中文',
      shouldPause: () => false,
      shouldStop: () => true,
      onShotState: () => { called += 1; },
      generate: async () => { throw new Error('should not be called'); },
    });
    assert.equal(result.stopped, true);
    assert.equal(result.processedIds.length, 0);
    assert.equal(called, 0);
  });

  // -------------------------------------------------------------------------
  // C. 字幕服务
  // -------------------------------------------------------------------------
  await test('字幕切分：按句末标点与逗号切分，超长硬切', async () => {
    const pieces = api.subtitle.splitTextForSubtitles('你终于来了。我等了很久，真的很久很久，久到我以为你不会再回来了！好的');
    assert.equal(pieces[0], '你终于来了。');
    assert.ok(pieces.every((piece) => piece.length <= 36));
    assert.ok(pieces.length >= 3);
    const long = '一'.repeat(80);
    const hard = api.subtitle.splitTextForSubtitles(long);
    assert.ok(hard.every((piece) => piece.length <= 36));
    assert.equal(hard.join('').length, 80);

    // 英文句号切句，且不切开小数/版本号
    const english = api.subtitle.splitTextForSubtitles('Hello world. How are you? Version 3.5 is out.');
    assert.equal(english.length, 3);
    assert.equal(english[0], 'Hello world.');
    assert.equal(english[2], 'Version 3.5 is out.');
  });

  await test('字幕生成：短镜头多片段不丢句，时间轴铺满且递增', async () => {
    const text = '第一句。第二句。第三句。第四句。第五句。第六句。第七句。第八句。第九句。第十句。';
    const episode = makeEpisode({
      shots: [makeShot({ id: 's1', actionSummary: text, interval: { duration: 3 } })],
    });
    const cues = api.subtitle.buildSubtitleCues(episode, {});
    assert.equal(cues.length, 10, `应保留全部 10 条，实际 ${cues.length}`);
    assert.equal(cues[0].startMs, 0);
    assert.equal(cues[cues.length - 1].endMs, 3000);
    for (let i = 1; i < cues.length; i += 1) {
      assert.ok(cues[i].startMs >= cues[i - 1].endMs - 1, 'cue 不应重叠');
      assert.ok(cues[i].endMs > cues[i].startMs, 'cue 时长必须为正');
    }
    // 时长充足时仍保证每条 ≥ 800ms
    const roomy = makeEpisode({
      shots: [makeShot({ id: 's1', actionSummary: '第一句。第二句。', interval: { duration: 6 } })],
    });
    const roomyCues = api.subtitle.buildSubtitleCues(roomy, {});
    assert.equal(roomyCues.length, 2);
    assert.ok(roomyCues[0].endMs - roomyCues[0].startMs >= 800);
    assert.equal(roomyCues[1].endMs, 6000);
  });

  await test('字幕生成：配音对齐与估算混合，时间轴连续', async () => {
    const episode = makeEpisode({
      shots: [
        makeShot({ id: 's1', actionSummary: '夜色渐深', interval: { duration: 5 } }),
        makeShot({ id: 's2', actionSummary: '动作', dialogue: '你终于来了。', interval: { duration: 3 }, dubbing: { mode: 'dialogue', text: '你终于来了，我等了很久。', modelId: 'gpt-audio-1.5', status: 'completed', audioUrl: 'data:audio/wav;base64,AA' } }),
        makeShot({ id: 's3', actionSummary: '', dialogue: '', interval: { duration: 4 } }),
      ],
    });
    const cues = api.subtitle.buildSubtitleCues(episode, { s2: 4000 });
    assert.equal(cues.length, 2);
    assert.equal(cues[0].timingSource, 'estimated');
    assert.equal(cues[0].startMs, 0);
    assert.equal(cues[0].endMs, 5000);
    assert.equal(cues[1].timingSource, 'dubbing');
    assert.equal(cues[1].startMs, 5000);
    assert.equal(cues[1].endMs, 9000);
    assert.equal(cues[1].shotId, 's2');
  });

  await test('SRT 序列化与解析往返一致，非法块被跳过并报告', async () => {
    const cues = [
      { id: 'c1', startMs: 0, endMs: 1800, text: '第一句', shotId: 's1' },
      { id: 'c2', startMs: 1800, endMs: 3600, text: '第二句\n换行', shotId: 's1' },
    ];
    const srt = api.subtitle.serializeSrt(cues);
    assert.match(srt, /00:00:00,000 --> 00:00:01,800/);
    const parsed = api.subtitle.parseSrt(srt);
    assert.equal(parsed.cues.length, 2);
    assert.equal(parsed.cues[0].text, '第一句');
    assert.equal(parsed.cues[1].text, '第二句\n换行');
    assert.equal(parsed.skipped.length, 0);

    const bad = api.subtitle.parseSrt('1\n00:00:01,000 --> 00:00:02,000\nhello\n\n2\ninvalid\nfoo\n\n3\n00:00:05,000 --> 00:00:04,000\nback\n\n4\n00:00:06,000 --> 00:00:07,000\n');
    assert.equal(bad.cues.length, 1);
    assert.deepEqual(bad.skipped.map((item) => item.reason), ['invalidTime', 'invalidRange', 'emptyText']);
  });

  await test('SRT 导入：按时间重叠匹配镜头并支持覆盖/追加合并', async () => {
    const episode = makeEpisode({
      shots: [
        makeShot({ id: 's1', interval: { duration: 5 } }),
        makeShot({ id: 's2', interval: { duration: 5 } }),
      ],
    });
    const imported = api.subtitle.assignShotIdsByTimeline(
      [
        { startMs: 5200, endMs: 7000, text: '第二镜', timingSource: 'srt' },
        { startMs: 1000, endMs: 3000, text: '第一镜', timingSource: 'srt' },
        { startMs: 20000, endMs: 22000, text: '超出时间轴', timingSource: 'srt' },
      ],
      episode,
      {}
    );
    assert.equal(imported[0].shotId, 's2');
    assert.equal(imported[1].shotId, 's1');
    assert.equal(imported[2].shotId, undefined);

    const existing = [{ id: 'e1', startMs: 0, endMs: 1000, text: '已有', shotId: 's1' }];
    const appended = api.subtitle.mergeImportedCues(existing, imported, 'append');
    assert.equal(appended.length, 4);
    assert.ok(appended[0].startMs <= appended[1].startMs);
    const replaced = api.subtitle.mergeImportedCues(existing, imported, 'replace');
    assert.equal(replaced.length, 3);
    assert.equal(replaced[0].text, '第二镜');
  });

  await test('字幕待更新标记：仅开启自动同步且存在镜头字幕时生效', async () => {
    const baseTrack = {
      enabled: true,
      source: 'dubbing',
      cues: [{ id: 'c1', shotId: 's1', startMs: 0, endMs: 1000, text: 'x', timingSource: 'dubbing' }],
      style: { fontSize: 'md', position: 'bottom', outline: true },
      updatedAt: 1,
    };
    const episodeOff = makeEpisode({ subtitleTrack: { ...baseTrack, autoSync: false } });
    assert.equal(api.subtitle.markSubtitleStaleForShot(episodeOff, 's1'), null);

    const episodeOn = makeEpisode({ subtitleTrack: { ...baseTrack, autoSync: true } });
    const marked = api.subtitle.markSubtitleStaleForShot(episodeOn, 's1');
    assert.ok(marked);
    assert.deepEqual(marked.subtitleTrack.staleShotIds, ['s1']);
    assert.equal(api.subtitle.markSubtitleStaleForShot(marked, 's1'), null);
    assert.equal(api.subtitle.markSubtitleStaleForShot(episodeOn, 's-unknown'), null);
  });

  await test('镜头对白、配音完成与清除同步标记，修改运镜不误报', async () => {
    const episode = makeEpisode({ shots: [makeShot({ dialoguePlan: { text: '仅有计划对白' } })],
      subtitleTrack: { enabled: true, autoSync: true, cues: [{ id: 'c1', shotId: 's1', text: '仅有计划对白' }] } });
    const edit = (ep, changes) => api.subtitle.updateShotWithSubtitleSync(ep, 's1', shot => ({ ...shot, ...changes }));
    assert.equal(api.subtitle.getShotSubtitleText(episode.shots[0]), '仅有计划对白');
    assert.equal(edit(episode, { cameraMovement: '推进' }).subtitleTrack, episode.subtitleTrack);
    assert.deepEqual(edit(episode, { dialogue: '修改后的对白' }).subtitleTrack.staleShotIds, ['s1']);
    const dubbed = edit(episode, { dubbing: { status: 'completed', audioUrl: 'new', text: '仅有计划对白' } });
    assert.deepEqual(dubbed.subtitleTrack.staleShotIds, ['s1']);
    const fresh = { ...dubbed, subtitleTrack: episode.subtitleTrack };
    assert.deepEqual(edit(fresh, { dubbing: undefined }).subtitleTrack.staleShotIds, ['s1']);
  });

  await test('字幕重新生成：清除待更新标记并保留样式/开关', async () => {
    const episode = makeEpisode({
      shots: [makeShot({ id: 's1', actionSummary: '夜色渐深' })],
      subtitleTrack: {
        enabled: true,
        source: 'dubbing',
        cues: [],
        style: { fontSize: 'lg', position: 'top', outline: false },
        burnIn: true,
        autoSync: true,
        staleShotIds: ['s1'],
        updatedAt: 1,
      },
    });
    const next = api.subtitle.buildSubtitleTrack(episode, {}, episode.subtitleTrack);
    assert.equal(next.cues.length, 1);
    assert.equal(next.style.fontSize, 'lg');
    assert.equal(next.style.position, 'top');
    assert.equal(next.style.outline, false);
    assert.equal(next.burnIn, true);
    assert.equal(next.autoSync, true);
    assert.equal(next.staleShotIds, undefined);
  });

  await test('字幕辅助：音频时长测量、活动 cue 查询与文件名', async () => {
    const episode = makeEpisode({
      shots: [
        makeShot({ id: 's1', dubbing: { mode: 'narration', text: 'a', modelId: 'gpt-audio-1.5', status: 'completed', audioUrl: 'data:audio/wav;base64,AA' } }),
        makeShot({ id: 's2' }),
      ],
    });
    const durations = await api.subtitle.measureEpisodeDubbingDurations(episode);
    assert.equal(durations.s1, 4000);
    assert.equal(durations.s2, undefined);

    const cues = [
      { id: 'c1', startMs: 0, endMs: 1000, text: 'a' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: 'b' },
    ];
    assert.equal(api.subtitle.findActiveCueAt(cues, 1200)?.text, 'b');
    assert.equal(api.subtitle.findActiveCueAt(cues, 2500), undefined);

    const named = makeEpisode({ episodeNumber: 3, scriptData: { ...makeEpisode().scriptData, title: '剧/名:测试' } });
    assert.equal(api.subtitle.buildSrtFileName(named), '剧_名_测试_EP03.srt');
    assert.equal(api.subtitle.secondsInputToMs('1.5'), 1500);
    assert.ok(Number.isNaN(api.subtitle.secondsInputToMs('abc')));
  });

  // -------------------------------------------------------------------------
  // D. 本地事件日志
  // -------------------------------------------------------------------------
  await test('事件日志：写入读取、环形上限 200 条、可序列化', async () => {
    localStorageStub.removeItem('bigbanana:voice-layer-events:v1');
    for (let i = 0; i < 205; i += 1) {
      api.events.logVoiceEvent('dubbing_single_generated', { index: i });
    }
    const events = api.events.readVoiceEvents();
    assert.equal(events.length, 200);
    assert.equal(events[0].payload.index, 5);
    assert.equal(events[199].payload.index, 204);
    const serialized = JSON.parse(api.events.serializeVoiceEvents());
    assert.equal(serialized.length, 200);
  });

  // -------------------------------------------------------------------------
  // E. 组件真实渲染测试
  // -------------------------------------------------------------------------
  await test('组件 DubbingPanel：展示继承来源并以角色音色发起生成', async () => {
    const episode = buildBatchEpisode();
    const shot = episode.shots[4];
    const calls = [];
    let renderer;
    await act(async () => {
      renderer = create(
        React.createElement(api.DubbingPanel, {
          shot,
          episode,
          onGenerateDubbing: (...args) => calls.push(args),
          onClearDubbing: () => {},
        })
      );
    });
    const renderedText = textOf(renderer.toJSON());
    assert.ok(renderedText.includes('继承角色：李明'), `缺少来源标签：${renderedText.slice(0, 200)}`);
    const generateButton = findButton(renderer.root, '生成配音');
    await act(async () => generateButton.props.onClick());
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'dialogue');
    assert.equal(calls[0][2], 'gpt-audio-1.5');
    assert.equal(calls[0][3], 'coral');
    assert.equal(calls[0][4], 'character');
    await act(async () => renderer.unmount());
  });

  await test('组件 DubbingPanel：新镜头读取对白计划，切换旁白使用剧集默认', async () => {
    const episode = buildBatchEpisode();
    const shot = makeShot({ dialoguePlan: { speakerCharacterId: 'c1', text: '我在这里。' } });
    const calls = [];
    let renderer;
    await act(async () => {
      renderer = create(React.createElement(api.DubbingPanel, { episode, shot,
        onGenerateDubbing: (...args) => calls.push(args), onClearDubbing() {} }));
    });
    await act(async () => findButton(renderer.root, '生成配音').props.onClick());
    assert.deepEqual(calls[0], ['dialogue', '我在这里。', 'gpt-audio-1.5', 'coral', 'character']);
    await act(async () => findButton(renderer.root, '旁白').props.onClick());
    await act(async () => findButton(renderer.root, '生成配音').props.onClick());
    assert.deepEqual(calls[1], ['narration', shot.actionSummary, 'gpt-audio-1.5', 'cedar', 'episode-default']);
    await act(async () => renderer.unmount());
  });

  await test('组件 SubtitlePanel：生成字幕、编辑文本、撤销、导出 SRT', async () => {
    localStorageStub.removeItem('bigbanana:voice-layer-events:v1');
    let current = makeEpisode({
      shots: [
        makeShot({ id: 's1', actionSummary: '夜色渐深', interval: { duration: 5 } }),
        makeShot({
          id: 's2',
          dialogue: '你终于来了。',
          interval: { duration: 3 },
          dubbing: { mode: 'dialogue', text: '你终于来了，我等了很久。', modelId: 'gpt-audio-1.5', status: 'completed', audioUrl: 'data:audio/wav;base64,AA' },
        }),
      ],
    });
    const updateProject = (updater) => {
      current = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
    };
    let renderer;
    await act(async () => {
      renderer = create(React.createElement(api.SubtitlePanel, { project: current, updateProject }));
    });

    await act(async () => {
      findButton(renderer.root, '生成字幕').props.onClick();
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    assert.ok(current.subtitleTrack, '应写入 subtitleTrack');
    assert.equal(current.subtitleTrack.cues.length, 2);
    assert.equal(current.subtitleTrack.cues[0].timingSource, 'estimated');
    assert.equal(current.subtitleTrack.cues[1].timingSource, 'dubbing');

    // 重新渲染以同步受控内容
    await act(async () => {
      renderer.update(React.createElement(api.SubtitlePanel, { project: current, updateProject }));
    });

    const textareas = renderer.root.findAllByType('textarea');
    assert.ok(textareas.length >= 2);
    await act(async () => {
      textareas[0].props.onBlur({ target: { value: '修改后的字幕' } });
    });
    assert.equal(current.subtitleTrack.cues[0].text, '修改后的字幕');
    assert.equal(current.subtitleTrack.cues[0].timingSource, 'manual');

    await act(async () => {
      renderer.update(React.createElement(api.SubtitlePanel, { project: current, updateProject }));
    });
    await act(async () => {
      findButton(renderer.root, '撤销').props.onClick();
    });
    assert.equal(current.subtitleTrack.cues[0].text, '夜色渐深');

    await act(async () => {
      renderer.update(React.createElement(api.SubtitlePanel, { project: current, updateProject }));
    });
    const beforeDownloads = createdDownloads.length;
    await act(async () => {
      findButton(renderer.root, '导出 SRT').props.onClick();
    });
    assert.ok(createdDownloads.length >= beforeDownloads);
    assert.ok(api.events.readVoiceEvents().some((event) => event.name === 'subtitle_srt_exported'));
    assert.ok(api.events.readVoiceEvents().some((event) => event.name === 'subtitle_generated'));
    await act(async () => renderer.unmount());
  });

  await test('组件 DubbingPanel：继承音色变化时自动跟随（不误判为手动覆盖）', async () => {
    const shot = makeShot({ id: 's1', actionSummary: '夜色渐深' });
    const episodeA = makeEpisode({
      audioDefaults: { modelId: 'gpt-audio-1.5', narrationVoice: { modelId: 'gpt-audio-1.5', voiceId: 'cedar' } },
      shots: [shot],
    });
    const episodeB = makeEpisode({
      audioDefaults: { modelId: 'gpt-audio-1.5', narrationVoice: { modelId: 'gpt-audio-1.5', voiceId: 'verse' } },
      shots: [shot],
    });
    const calls = [];
    let renderer;
    await act(async () => {
      renderer = create(
        React.createElement(api.DubbingPanel, {
          shot,
          episode: episodeA,
          onGenerateDubbing: (...args) => calls.push(args),
          onClearDubbing: () => {},
        })
      );
    });
    await act(async () => {
      renderer.update(
        React.createElement(api.DubbingPanel, {
          shot,
          episode: episodeB,
          onGenerateDubbing: (...args) => calls.push(args),
          onClearDubbing: () => {},
        })
      );
    });
    await act(async () => findButton(renderer.root, '生成配音').props.onClick());
    assert.equal(calls.length, 1);
    assert.equal(calls[0][3], 'verse');
    assert.equal(calls[0][4], 'episode-default');
    await act(async () => renderer.unmount());
  });

  await test('组件 VoiceBindingModal：失效模型绑定时回退到可用模型再保存', async () => {
    const character = {
      id: 'c1',
      name: '李明',
      gender: '男',
      age: '20',
      personality: '',
      variations: [],
      voiceProfile: { modelId: 'removed-audio-model', voiceId: 'coral' },
    };
    const episode = makeEpisode({
      scriptData: { ...makeEpisode().scriptData, characters: [character] },
    });
    const saved = [];
    let renderer;
    await act(async () => {
      renderer = create(
        React.createElement(api.VoiceBindingModal, {
          character,
          episode,
          onSave: (binding) => saved.push(binding),
          onClose: () => {},
        })
      );
    });
    await act(async () => findButton(renderer.root, '保存').props.onClick());
    assert.equal(saved.length, 1);
    assert.equal(saved[0].modelId, 'gpt-audio-1.5');
    // 模型回退到可用模型，兼容的旧音色 coral 予以保留
    assert.equal(saved[0].voiceId, 'coral');
    await act(async () => renderer.unmount());
  });

  await test('组件 DubbingBatchModal：切换范围后勾选集合正确重算', async () => {
    const episode = buildBatchEpisode();
    const updates = [], bindings = [];
    let renderer;
    await act(async () => {
      renderer = create(
        React.createElement(api.DubbingBatchModal, {
          open: true,
          project: episode,
          language: '中文',
          onClose: () => {},
          onUpdateShotDubbing: (id, value) => updates.push([id, value.status]),
          onBindVoice: (id, value) => bindings.push([id, value.voiceId]),
          formatError: (error) => String(error?.message || error),
        })
      );
    });
    assert.ok(textOf(renderer.toJSON()).includes('将处理 3 条'));
    await act(async () => findButton(renderer.root, '设置李明的音色').props.onClick());
    await act(async () => findButton(renderer.root, '保存').props.onClick());
    assert.deepEqual(bindings, [['c1', 'coral']]);
    const radios = renderer.root.findAll((node) => node.type === 'input' && node.props?.type === 'radio');
    await act(async () => radios[1].props.onChange());
    assert.ok(textOf(renderer.toJSON()).includes('将处理 4 条'), '全部重生成应包含已完成镜头');
    await act(async () => findButton(renderer.root, '开始批量配音').props.onClick());
    assert.match(textOf(renderer.toJSON()), /重新生成 4 条配音，其中 1 条已有音频将被替换/);
    assert.deepEqual(updates, []);
    await act(async () => findButton(renderer.root, '取消').props.onClick());
    assert.deepEqual(updates, []);
    await act(async () => findButton(renderer.root, '开始批量配音').props.onClick());
    await act(async () => findButton(renderer.root, '确认重新生成').props.onClick());
    assert.equal(updates.filter(([,status]) => status === 'generating').length, 4);
    await act(async () => renderer.unmount());
  });

  await test('组件 DubbingBatchModal：暂停继续累计结果，最后一条暂停不会卡住', async () => {
    const episode = buildBatchEpisode();
    let renderer;
    const states = [];
    await act(async () => {
      renderer = create(React.createElement(api.DubbingBatchModal, {
        open: true, project: episode, language: '中文', onClose() {}, formatError: String,
        onUpdateShotDubbing: (id, value) => {
          if (value.status === 'generating') states.push(id);
        },
      }));
    });
    // Flush the running UI before the offline audio call rejects in the next microtask.
    for (const [index, label] of ['开始批量配音', '继续', '继续'].entries()) {
      act(() => findButton(renderer.root, label).props.onClick());
      await act(async () => findButton(renderer.root, '暂停').props.onClick());
      assert.equal(states.length, index + 1);
    }
    assert.deepEqual(states, ['s2', 's4', 's5']);
    assert.match(textOf(renderer.toJSON()), /成功 0 条，失败 3 条/);
    assert.ok(findButton(renderer.root, '重试失败项'));
    await act(async () => renderer.unmount());
  });

  await test('组件 DubbingBatchModal：预检渲染、开始后失败可重试', async () => {
    const episode = buildBatchEpisode();
    const updates = [];
    let renderer;
    await act(async () => {
      renderer = create(
        React.createElement(api.DubbingBatchModal, {
          open: true,
          project: episode,
          language: '中文',
          onClose: () => {},
          onUpdateShotDubbing: (shotId, dubbing) => updates.push([shotId, dubbing.status, dubbing.voiceSource]),
          formatError: (error) => String(error?.message || error),
        })
      );
    });
    const tableText = textOf(renderer.toJSON());
    assert.ok(tableText.includes('#01'));
    assert.ok(tableText.includes('跳过：无文本'));
    assert.ok(tableText.includes('未绑定音色') === false);

    await act(async () => {
      findButton(renderer.root, '开始批量配音').props.onClick();
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    // 无 API Key：3 条待处理镜头全部失败，且每条都有 generating -> failed 记录
    assert.equal(updates.filter(([, status]) => status === 'generating').length, 3);
    assert.equal(updates.filter(([, status]) => status === 'failed').length, 3);
    assert.ok(textOf(renderer.toJSON()).includes('失败'));
    const retryButtons = renderer.root.findAll((node) => typeof node.props?.onClick === 'function' && textOf(node).includes('重试'));
    assert.ok(retryButtons.length >= 1, '应出现失败重试入口');
    assert.ok(api.events.readVoiceEvents().some((event) => event.name === 'dubbing_batch_started'));
    assert.ok(api.events.readVoiceEvents().some((event) => event.name === 'dubbing_batch_finished'));
    await act(async () => renderer.unmount());
  });

  console.log(`Voice layer regression: ${passed} passed, ${failed} failed.`);
  if (failed) process.exitCode = 1;
} finally {
  // temp 位于当前工作区 node_modules 下，只清理本次创建的临时目录
  assert.equal(path.dirname(temp), path.resolve('node_modules'));
  await rm(temp, { recursive: true, force: true });
}

function pathToUrl(filePath) {
  return `file:///${filePath.replace(/\\/g, '/')}`;
}
