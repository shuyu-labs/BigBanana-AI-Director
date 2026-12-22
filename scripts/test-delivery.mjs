import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';
import JSZip from 'jszip';
import React from 'react';
import { act, create } from 'react-test-renderer';

const stubs = {
  GlobalAlert: 'export const useAlert = () => ({ showAlert() {} })',
  useBackupTransfer: 'export const useBackupTransfer = () => ({}); export const episodeBackupFileName = () => ""',
  workspaceRepository: 'export const exportProjectData = () => ({})',
  agentWorkspaceService: 'export const peekAgentHandoff = () => null; export const AGENT_HANDOFF_EVENT = "handoff"',
  aiEditService: 'export const getAiEditFilterCss = () => "none"',
  jianyingExportService: 'export const exportJianyingDraft = () => { throw new Error("unexpected draft export") }',
  CutOSEditor: 'export default () => null',
  VideoPlayerModal: 'export default () => null',
  RenderLogsModal: 'export default () => null',
  'editor-context': `export const useEditor = () => globalThis.editor;
    export const PIXELS_PER_SECOND = 10, DEFAULT_CLIP_TRANSFORM = {}, DEFAULT_CLIP_EFFECTS = {}`,
  dialog: `export const Dialog = ({children}) => children, DialogContent = Dialog, DialogDescription = Dialog,
    DialogHeader = Dialog, DialogTitle = Dialog`,
  'framer-motion': `export const AnimatePresence = ({children}) => children, motion = { button: 'button', div: 'div' }`,
};
const bundle = await build({
  stdin: {
    contents: `
      export * from './services/exportService';
      export * from './services/deliveryReceipt';
      export * from './services/deliveryAssets';
      export * from './services/deliveryPlan';
      export * from './services/subtitleService';
      export * from './components/DeliveryCenter/utils';
      export * from './components/DeliveryCenter/CutOSEditor/projectAdapter';
      export * from './components/DeliveryCenter/CutOSEditor/export-modal';
      export { default as DeliveryCenter } from './components/DeliveryCenter';
      export { default as i18n } from './locales';
    `,
    resolveDir: process.cwd(), loader: 'ts',
  },
  write: false, bundle: true, format: 'cjs', platform: 'node', packages: 'external',
  supported: { 'dynamic-import': false }, define: { 'import.meta.env': '{}' },
  plugins: [{
    name: 'delivery-offline',
    setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) => {
        const name = path.split('/').at(-1);
        if (Object.hasOwn(stubs, name)) return { path: name, namespace: 'stub' };
        if (name === 'ui') return { path: createRequire(import.meta.url).resolve('../components/ui/Button.tsx') };
      });
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: stubs[path] }));
    },
  }],
});
const entry = { exports: {} };
new Function('module', 'require', bundle.outputFiles[0].text)(entry, createRequire(import.meta.url));
const api = entry.exports;

const mp4 = Buffer.from('\0\0\0\x14ftypisom\0\0\0\0isom', 'latin1');
const webm = Buffer.from('\x1a\x45\xdf\xa3webm', 'latin1');
const png = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
const jpg = Buffer.from('\xff\xd8\xff\xe0', 'latin1');
const wav = Buffer.from('RIFF\0\0\0\0WAVE', 'latin1');
const data = (mime, bytes) => `data:${mime};base64,${bytes.toString('base64')}`;
const episode = (size = 8, available = [1, 4]) => ({
  id: 'episode', title: 'Example', episodeNumber: 1, targetDuration: '60s',
  shots: Array.from({ length: size }, (_, index) => ({
    id: `s${index + 1}`, dialogue: `line ${index + 1}`, keyframes: [],
    interval: { duration: 8, videoUrl: available.includes(index + 1) ? `fixture:${index + 1}` : undefined },
  })),
});
const downloads = [];
const objects = new Map();
const requests = [];
let blocked = [];
let recording = 'ok';
let audioEnabled = true;
let mediaDuration = 8;
let decodeFailure = false;
const subtitlesDrawn = [];
const playing = new Set();

globalThis.fetch = async (url) => {
  assert.match(url, /^fixture:/, 'No network requests in delivery tests');
  requests.push(url);
  return blocked.includes(url)
    ? new Response(null, { status: 404 })
    : new Response(mp4, { headers: { 'content-type': 'video/mp4' } });
};
globalThis.URL.createObjectURL = (blob) => {
  const url = `blob:fixture-${objects.size}`;
  objects.set(url, blob);
  return url;
};
globalThis.URL.revokeObjectURL = (url) => objects.delete(url);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = (fn) => {
  queueMicrotask(() => {
    for (const element of playing) element.currentTime++;
    fn();
  });
  return 1;
};
globalThis.cancelAnimationFrame = () => {};
const track = { stop() {} };
class FakeCanvas {
  captureStream() { return { getVideoTracks: () => [track], getTracks: () => [track], addTrack() {} }; }
  getContext() {
    return {
      save() {}, restore() {}, drawImage() {}, strokeText() {}, fillRect() {},
      measureText: () => ({ width: 1 }), fillText: (text) => subtitlesDrawn.push(text),
    };
  }
}
class FakeMedia {
  currentTime = 0;
  videoWidth = 640;
  videoHeight = 360;
  duration = mediaDuration;
  readyState = 4;
  set src(_) {
    queueMicrotask(() => {
      if (decodeFailure) this.onerror?.();
      else { this.onloadeddata?.(); this.oncanplay?.(); }
    });
  }
  async play() { playing.add(this); }
  pause() { playing.delete(this); }
  removeAttribute() {}
  load() {}
}
class FakeRecorder {
  static isTypeSupported(mime) { return mime.startsWith('video/webm'); }
  start() { this.state = 'recording'; }
  pause() { this.state = 'paused'; }
  resume() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    if (recording === 'error') this.onerror();
    if (recording !== 'empty') this.ondataavailable({ data: new Blob([recording === 'wrong' ? mp4 : webm]) });
    this.onstop();
  }
}
globalThis.MediaRecorder = FakeRecorder;
globalThis.HTMLCanvasElement = FakeCanvas;
globalThis.AudioContext = class {
  state = 'running';
  createMediaStreamDestination() { return { stream: { getAudioTracks: () => audioEnabled ? [track] : [] } }; }
  createMediaElementSource() { return { connect() {}, disconnect() {} }; }
  async close() {}
};
globalThis.window = { AudioContext, addEventListener() {}, removeEventListener() {} };
globalThis.document = {
  createElement(tag) {
    if (tag === 'canvas') return new FakeCanvas();
    if (tag === 'video' || tag === 'audio') return new FakeMedia();
    return { click() { downloads.push({ name: this.download, blob: objects.get(this.href) }); } };
  },
  body: { appendChild() {}, removeChild() {} },
};

const inspectZip = async () => {
  const zip = await JSZip.loadAsync(await downloads.at(-1).blob.arrayBuffer());
  return { zip, manifest: JSON.parse(await zip.file('manifest.json').async('string')) };
};
const segments = (report) => api.downloadMasterVideo(episode(), report, { mode: 'segments-zip' });

test('full master requires a nonempty exact count; neither references nor rounded percentages are receipts', async () => {
  for (const [n, have] of [[0, 0], [8, 2], [100, 99], [200, 199], [200, 200]]) {
    const project = episode(n, Array.from({ length: have }, (_, i) => i + 1));
    const complete = have > 0 && have === n;
    assert.equal(api.calculateProgress(project) === 100, complete);
    assert.equal(api.hasAllShotVideos(project), complete);
    assert.equal(api.isCurrentDelivery(project), false);
    if (!complete) await assert.rejects(api.downloadMasterVideo(project), { code: 'incomplete' });
    else assert.equal(api.videoExportBlocker(project, 'master-video'), undefined);
  }
  assert.equal(requests.length, 0);
});

test('ZIP preserves 001/004, stable IDs, omitted shots and never includes URLs in the manifest', async () => {
  await segments();
  const { zip, manifest } = await inspectZip();
  assert.deepEqual(Object.keys(zip.files).sort(), ['manifest.json', 'shot_001.mp4', 'shot_004.mp4']);
  assert.deepEqual(manifest.files.map((file) => file.id), ['s1', 's4']);
  assert.equal(manifest.missingShots.length, 6);
  assert.equal(JSON.stringify(manifest).includes('fixture:'), false);
});

test('a failed 004 requires explicit partial consent, retries only 004, and never downloads an empty archive', async () => {
  blocked = ['fixture:4'];
  requests.length = downloads.length = 0;
  const progress = [];
  const report = (phase, value) => progress.push(value);
  const result = await segments(report);
  assert.equal(result.type, 'review');
  await assert.rejects(api.downloadReviewedArchive(result.batch, false), { code: 'consent' });
  assert.equal(downloads.length, 0);
  const partial = await api.downloadReviewedArchive(result.batch, true, report);
  assert.equal(partial.failed, 1);
  assert.ok(progress.every((n) => n < 100));
  const { zip, manifest } = await inspectZip();
  assert.equal(zip.file('shot_004.mp4'), null);
  assert.deepEqual(manifest.files.map(({ shotNumber, status }) => [shotNumber, status]), [['001', 'success'], ['004', 'failed']]);
  blocked = [];
  assert.equal((await api.retryArchive(result.batch)).succeeded, 2);
  assert.deepEqual(requests, ['fixture:1', 'fixture:4', 'fixture:4']);
  blocked = ['fixture:1', 'fixture:4'];
  const failed = await segments(report);
  await assert.rejects(api.downloadReviewedArchive(failed.batch, true), { code: 'noFiles' });
  assert.equal(downloads.length, 2);
  blocked = [];
});

test('source inventory includes prop-only, voice-only, history-only and grid-only episodes; headers win over names and MIME', async () => {
  const image = data('image/jpeg', png);
  const prop = { id: 'a', name: 'Phone', referenceImage: image };
  const voice = { audioUrl: data('audio/mpeg', wav), outputFormat: 'mp3' };
  const history = { imageUrlHistory: [data('image/png', jpg)], type: 'start', id: 'frame' };
  const grid = { imageUrl: image };
  for (const part of [
    { scriptData: { props: [prop] } }, { shots: [{ dubbing: voice }] },
    { shots: [{ keyframes: [history] }] }, { shots: [{ nineGrid: grid }] },
  ]) {
    const project = { ...episode(0), ...part };
    assert.ok(api.hasDownloadableAssets(project));
    assert.equal(api.collectSourceAssets(project).length, 1);
  }
  const project = { ...episode(0),
    scriptData: { props: [prop, { ...prop, id: 'b', name: 'phone' }] },
    shots: [{ id: 's1', keyframes: [history], nineGrid: grid, dubbing: voice }],
  };
  const result = await api.downloadSourceAssets(project);
  assert.equal(result.succeeded, 5);
  assert.deepEqual(result.renamed, ['props/phone_2.png']);
  const { zip } = await inspectZip();
  assert.deepEqual(await zip.file('props/Phone.png').async('nodebuffer'), png);
  assert.deepEqual(await zip.file('shots/shot_001_start_frame_history_01.jpg').async('nodebuffer'), jpg);
  assert.deepEqual(await zip.file('dubbing/shot_001.wav').async('nodebuffer'), wav);
  project.shots[0].nineGrid = { imageUrl: data('image/png', Buffer.from('not an image')) };
  assert.equal((await api.downloadSourceAssets(project)).type, 'review');
});

test('script / rough cut / saved edit keep original shot numbers, trims, speed, leading silence and repeated uses', () => {
  const project = episode();
  project.subtitleTrack = api.buildSubtitleTrack(project);
  assert.equal(api.shotPlan(project).durationMs, 64_000);
  assert.equal(api.calculateEstimatedDuration(project), 16);
  const rough = api.currentCutPlan(project);
  assert.deepEqual(api.mapSubtitleCues(project, rough).map((c) => [c.shotId, c.endMs]), [['s1', 8000], ['s4', 16000]]);
  const timeline = api.projectToCutOSTimeline(project);
  assert.match(timeline.clips[1].label, /4$/);
  const trimmed = { ...timeline.clips[1], startTime: 0, mediaOffset: 20, sourceDuration: 40, duration: 32, playbackRate: 1.25 };
  project.cutosTimeline = { ...timeline, clips: [trimmed, { ...trimmed, id: 'duplicate', startTime: 32 }] };
  assert.equal(api.projectToCutOSTimeline(project).clips.length, 2);
  const saved = api.currentCutPlan(project);
  const cue = { id: 'late', shotId: 's4', startMs: 27000, endMs: 31000, text: 'after silence', timingSource: 'srt' };
  assert.deepEqual(api.mapSubtitleCues(project, saved, [cue]).map((c) => [c.startMs, c.endMs]), [[800, 3200], [4000, 6400]]);
  project.cutosTimeline.clips[1].startTime = 50;
  assert.equal(api.videoExportBlocker(project, 'current-cut').code, 'complex');
});

test('missing encoder, media, audio, recorder failure, empty or mislabeled output never become ZIP or success', async () => {
  const project = episode(1, [1]);
  downloads.length = requests.length = 0;
  globalThis.MediaRecorder = undefined;
  await assert.rejects(api.downloadMasterVideo(project), { code: 'encoder' });
  assert.equal(requests.length, 0);
  globalThis.MediaRecorder = FakeRecorder;
  decodeFailure = true;
  await assert.rejects(api.prepareMasterVideo(project), { code: 'unreadable', clip: '#001' });
  decodeFailure = false;
  mediaDuration = 1;
  await assert.rejects(api.prepareMasterVideo(project), { code: 'tooShort' });
  mediaDuration = 8;
  const prepared = await api.prepareMasterVideo(project);
  audioEnabled = false;
  await assert.rejects(api.downloadMasterVideo(project, null, { prepared }), { code: 'audio' });
  audioEnabled = true;
  for (recording of ['error', 'empty', 'wrong']) {
    await assert.rejects(api.downloadMasterVideo(project, null, { prepared }), { code: recording === 'wrong' ? 'format' : 'encoding' });
  }
  recording = 'ok';
  project.shots[0].interval.duration = 7;
  await assert.rejects(api.downloadMasterVideo(project, null, { prepared }), { code: 'stale' });
  assert.equal(downloads.length, 0);
});

test('current-cut WebM and sidecar only contain the two mapped cues, never a full master receipt', async () => {
  const project = episode();
  project.subtitleTrack = { ...api.buildSubtitleTrack(project), burnIn: true, exportWithMaster: true };
  const result = await api.downloadMasterVideo(project, null, { mode: 'current-cut' });
  assert.equal(result.receipt, undefined);
  assert.deepEqual(downloads.slice(-2).map((file) => file.name), ['Example_cut.webm', 'Example_EP01_cut.srt']);
  assert.deepEqual([...new Set(subtitlesDrawn)], ['line 1', 'line 4']);
  const srt = api.parseSrt(await downloads.at(-1).blob.text());
  assert.deepEqual(srt.cues.map((cue) => cue.endMs), [8000, 16000]);
});

const text = (instance) => typeof instance === 'string' ? instance : (instance.children || []).map(text).join('');
const button = (renderer, label) => {
  const found = renderer.root.findAllByType('button').find((node) => text(node).includes(label));
  assert.ok(found, `Missing button: ${label}`);
  return found;
};
const click = async (renderer, label) => {
  const node = button(renderer, label);
  assert.ok(!node.props.disabled);
  await act(async () => { await node.props.onClick(); });
};

test('delivery UI: separate preflight, real generation, explicit confirmation and invalidation on content edits', async () => {
  await api.i18n.changeLanguage('zh');
  let project = episode(1, [1]);
  const updateProject = (patch) => { project = typeof patch === 'function' ? patch(project) : { ...project, ...patch }; };
  const screen = () => React.createElement(api.DeliveryCenter, { project, updateProject });
  let renderer;
  await act(async () => { renderer = create(screen()); });
  await click(renderer, '预检整集母版');
  assert.equal(project.deliveryReceipt, undefined);
  await click(renderer, '生成整集母版');
  assert.ok(api.isCurrentDelivery(project));
  assert.equal(project.deliveryReceipt.confirmedAt, undefined);
  assert.equal(downloads.at(-1).name, project.deliveryReceipt.fileName);
  await act(async () => { renderer.update(screen()); });
  await click(renderer, '已核对，确认交付');
  assert.ok(project.deliveryReceipt.confirmedAt);
  assert.ok(api.isCurrentDelivery({ ...project, lastModified: Date.now(), stage: 'director' }));
  assert.equal(api.isCurrentDelivery({ ...project, subtitleTrack: api.buildSubtitleTrack(project) }), false);
  assert.equal(api.isCurrentDelivery({ ...project, cutosTimeline: api.projectToCutOSTimeline(project) }), false);
  assert.equal(api.isCurrentDelivery({ ...project, deliveryReceipt: { ...project.deliveryReceipt, fileName: 'example_segments.zip' } }), false);
  const original = project.shots[0].interval.videoUrl;
  project.shots[0].interval.videoUrl = original.replace(':1', ':2');
  assert.equal(api.isCurrentDelivery(project), false);
  await act(async () => { renderer.update(screen()); });
  assert.match(text(renderer.root), /上次母版已过期/);
  await act(async () => { renderer.unmount(); });
});

test('partial ZIP review asks for consent in the active locale and never offers an empty ZIP', async () => {
  await api.i18n.changeLanguage('zh');
  const project = episode();
  let renderer;
  blocked = ['fixture:4'];
  downloads.length = 0;
  try {
    await act(async () => { renderer = create(React.createElement(api.DeliveryCenter, { project, updateProject() {} })); });
    await click(renderer, '分镜包');
    assert.match(text(renderer.root), /全片 8 镜 · 本次 2 个视频片段 · 未生成 6 镜/);
    await click(renderer, '下载 2 个分镜');
    assert.match(text(renderer.root), /重试 004/);
    assert.match(text(renderer.root), /仍下载 1 项/);
    assert.equal(downloads.length, 0);
    await act(async () => { await api.i18n.changeLanguage('en'); });
    assert.match(text(renderer.root), /Download 1 anyway/);
    await click(renderer, 'Cancel ZIP');
    blocked.push('fixture:1');
    await click(renderer, 'Download 2 clips');
    assert.match(text(renderer.root), /Retry failed files/);
    assert.doesNotMatch(text(renderer.root), /anyway/);
    assert.equal(downloads.length, 0);
  } finally {
    blocked = [];
    await act(async () => { renderer.unmount(); });
  }
});

test('English preflight shows 60/64/16 seconds, blocks incomplete masters and lets users choose cut or script SRT', async () => {
  await api.i18n.changeLanguage('en');
  const project = episode();
  project.subtitleTrack = api.buildSubtitleTrack(project);
  let renderer;
  await act(async () => { renderer = create(React.createElement(api.DeliveryCenter, { project, updateProject() {} })); });
  assert.equal(button(renderer, 'Preflight Full master').props.disabled, true);
  assert.match(text(renderer.root), /60s.*64 sec.*16 sec/);
  await click(renderer, 'Current cut');
  await click(renderer, 'Export SRT');
  assert.equal(api.parseSrt(await downloads.at(-1).blob.text()).cues.length, 2);
  const scope = renderer.root.findByProps({ 'aria-label': 'SRT scope' });
  await act(async () => scope.props.onChange({ target: { value: 'script' } }));
  await click(renderer, 'Export SRT');
  assert.equal(api.parseSrt(await downloads.at(-1).blob.text()).cues.length, 8);
  await act(async () => { renderer.unmount(); });
});

test('CutOS reports missing tracks and identifies local MP4 transcoding before encoding', async () => {
  await api.i18n.changeLanguage('en');
  const { clips, media } = api.projectToCutOSTimeline(episode());
  globalThis.editor = { timelineClips: clips, mediaFiles: media.slice(0, 1), trackMuted: {}, trackVisible: {} };
  const dialog = () => React.createElement(api.ExportModal, { open: true, onOpenChange() {} });
  let renderer;
  await act(async () => { renderer = create(dialog()); });
  assert.equal(button(renderer, 'Export').props.disabled, true);
  assert.match(text(renderer.root), /missing or unreadable/);
  globalThis.editor.mediaFiles = media;
  await act(async () => { renderer.update(dialog()); });
  await click(renderer, 'MP4');
  assert.match(text(renderer.root), /local service will convert WebM to MP4/);
  await act(async () => { renderer.unmount(); });
});
