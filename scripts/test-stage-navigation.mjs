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

// Exercise the real router, workspace, navigation, project context and repository.
// Only expensive stage bodies and unrelated dialogs are replaced with render probes.
const temp = await mkdtemp(path.resolve('node_modules/.stage-navigation-test-'));
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
};
globalThis.window = {
  localStorage, sessionStorage: localStorage, innerWidth: 1440, innerHeight: 800, setTimeout, clearTimeout,
  addEventListener() {}, removeEventListener() {},
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.stageTestAlerts = [];
let api;
let failed = 0;
let passed = 0;
const test = async (name, run) => {
  try {
    await run();
    passed++;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL ${name}\n${error.stack}`);
  }
};

try {
  const outfile = path.join(temp, 'workspace.mjs');
  await build({
    stdin: {
      contents: `
        export { default as StudioRoot } from './StudioRoot';
        export * from './services/workspaceRepository';
        export { repositoryDb } from './services/workspaceDatabase';
        export * from './services/contentPreflightService';
        export * from './services/scriptRecovery';
        export { getTasks, trackLocalJobs } from './services/productionTasks';
        export { default as i18n } from './locales';
      `,
      resolveDir: process.cwd(), loader: 'ts',
    },
    outfile, bundle: true, format: 'esm', platform: 'node', packages: 'external',
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl', '.css': 'empty' },
    define: { 'import.meta.env': '{}' },
    plugins: [{
      name: 'workspace-render-probes',
      setup(builder) {
        builder.onResolve({ filter: /components\// }, args => {
          if (!args.importer.endsWith('StudioRoot.tsx')) return;
          if (['/WorkflowNav', '/DramaAgentLauncher', '/Onboarding/constants'].some(name => args.path.endsWith(name))) return;
          return { path: args.path, namespace: 'render-probe' };
        });
        builder.onResolve({ filter: /LanguageSwitcher$/ }, () => ({ path: 'language', namespace: 'test-boundary' }));
        builder.onLoad({ filter: /.*/, namespace: 'render-probe' }, args => {
          if (args.path.endsWith('/GlobalAlert')) return {
            contents: `const showAlert = (...args) => globalThis.stageTestAlerts.push(args);
              export const useAlert = () => ({ showAlert });`,
          };
          return {
            contents: `import React from 'react';
              export const shouldShowOnboarding = () => false;
              export const resetOnboarding = () => {};
              export default function RenderProbe(props) {
                return React.createElement('render-probe', { ...props, component: ${JSON.stringify(args.path)} });
              }`,
            resolveDir: process.cwd(),
          };
        });
        builder.onResolve({ filter: /contexts\/ThemeContext$/ }, () => ({ path: 'theme', namespace: 'test-boundary' }));
        builder.onResolve({ filter: /lib\/seo$/ }, () => ({ path: 'seo', namespace: 'test-boundary' }));
        builder.onLoad({ filter: /.*/, namespace: 'test-boundary' }, args => ({
          contents: args.path === 'language' ? 'export default function LanguageSwitcher() { return null; }' : args.path === 'theme'
            ? `export const useTheme = () => ({ theme: 'light', toggleTheme() {} });`
            : 'export const applyDocumentSeo = () => {};',
        }));
      },
    }],
  });
  api = await import(pathToFileURL(outfile).href);
  const brief = {
    audience: '悬疑短剧观众', audiencePainPoint: '期待真相揭晓',
    platform: '抖音', hookStrategy: '开场危机，结尾反转',
    targetDuration: '60s', aspectRatio: '9:16', styleReference: '3d-animation',
    version: 1, updatedAt: 1000,
  };
  const initialReport = api.runStoryPreflight(rawScript, brief);
  const approvedBrief = {
    ...brief, approvalStatus: 'approved', approvedBy: 'user', approvedAt: 1000,
    approvedSourceFingerprint: initialReport.sourceFingerprint,
    approvedBriefFingerprint: initialReport.briefFingerprint,
  };
  const report = api.runStoryPreflight(rawScript, approvedBrief);
  const project = { ...api.createNewSeriesProject('页面切换回归测试'), aspectRatio: '9:16' };
  await api.saveSeriesProject(project);
  const episode = () => ({
    ...api.createNewEpisode(project.id, 'navigation-series', 1, '测试单集', { aspectRatio: '9:16' }),
    rawScript, contentBrief: structuredClone(approvedBrief),
    scriptData: { ...structuredClone(fixture), contentBrief: structuredClone(approvedBrief), preflightReport: structuredClone(report) },
    shots: [{ id: 'saved-shot', sceneId: 'scene-1', actionSummary: '已有镜头', characters: [],
      keyframes: [{ id: 'saved-frame', type: 'start', status: 'completed', imageUrl: 'data:image/png;base64,c2F2ZWQ=' }],
      interval: { id: 'saved-video', status: 'completed', videoUrl: 'https://example.com/saved.mp4' } }],
  });

  for (const stage of ['assets', 'director', 'export', 'prompts']) {
    await test(`legacy episode keeps ${stage} after saving and reopening, including existing media`, async () => {
      const legacy = episode();
      legacy.stage = stage;
      delete legacy.contentBrief;
      delete legacy.scriptData.contentBrief;
      delete legacy.scriptData.preflightReport;
      await api.saveEpisode(legacy);
      const reopened = await api.loadEpisode(legacy.id);
      assert.equal(reopened.stage, stage);
      assert.deepEqual(reopened.shots, legacy.shots);
      assert.equal(reopened.scriptData.preflightReport, undefined);
    });
  }

  await test('stage and aspect-ratio metadata saves preserve episode media without full-record saves', async () => {
    const current = episode();
    await api.saveEpisode(current);
    const beforeMetadataUpdates = await api.repositoryDb.episodes.get(current.id);
    await api.saveEpisodeStage(current.id, 'director');
    await api.saveEpisodeAspectRatio(current.id, '16:9');

    const stored = await api.repositoryDb.episodes.get(current.id);
    assert.equal(stored.stage, 'director');
    assert.equal(stored.aspectRatio, '16:9');
    assert.deepEqual(stored.shots, beforeMetadataUpdates.shots);
    assert.deepEqual(stored.scriptData, beforeMetadataUpdates.scriptData);
  });

  await test('metadata-only Brief synchronization preserves valid approval evidence', async () => {
    const current = episode();
    current.contentBrief.updatedAt = 2000;
    current.contentBrief.version = 2;
    await api.saveEpisode(current);
    const reopened = await api.loadEpisode(current.id);
    assert.deepEqual(reopened.scriptData.preflightReport, report);
    assert.deepEqual(reopened.contentBrief, current.contentBrief);
  });

  await test('reopening an interrupted three-view job unlocks the sheet without losing its previous image', async () => {
    const current = episode();
    current.scriptData.characters[0].threeView = { status: 'generating', imageUrl: 'previous' };
    await api.saveEpisode(current);
    const reopened = await api.loadEpisode(current.id);
    assert.deepEqual(reopened.scriptData.characters[0].threeView, { status: 'failed', imageUrl: 'previous' });
  });

  for (const change of ['script', 'brief', 'approval']) {
    await test(`${change} changes keep the selected page, media and generation checkpoint`, async () => {
      const current = episode();
      current.stage = 'director';
      current.scriptGenerationCheckpoint = { configKey: 'existing-input', step: 'shots', scriptData: structuredClone(current.scriptData) };
      if (change === 'script') current.rawScript += '\n他们发现新的秘密。';
      if (change === 'brief') current.contentBrief.platform = '哔哩哔哩';
      if (change === 'approval') current.contentBrief.approvalStatus = 'pending';
      await api.saveEpisode(current);
      const reopened = await api.loadEpisode(current.id);
      assert.equal(reopened.stage, 'director');
      assert.deepEqual(reopened.shots, current.shots);
      assert.deepEqual(reopened.scriptGenerationCheckpoint, current.scriptGenerationCheckpoint);
    });
  }

  const findStage = renderer => renderer.root.findAllByType('render-probe')
    .find(node => /\/(StoryPlanning|VisualDevelopment|ShotExecution|DeliveryCenter|StagePrompts)$/.test(node.props.component));
  const waitFor = async predicate => {
    const deadline = Date.now() + 3000;
    while (!predicate()) {
      assert.ok(Date.now() < deadline, 'workspace did not reach the expected state');
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    }
  };
  const mount = async current => {
    await api.saveEpisode(current);
    let renderer;
    await act(async () => {
      renderer = create(React.createElement(MemoryRouter, {
        initialEntries: [`/project/${project.id}/episode/${current.id}`],
      }, React.createElement(api.StudioRoot)));
    });
    await waitFor(() => !!findStage(renderer));
    return renderer;
  };
  const clickStage = async (renderer, index) => {
    const button = renderer.root.findAllByType('button')
      .filter(node => node.props.className?.includes('workflow-nav__item '))[index];
    assert.ok(button, 'actual workflow navigation button must exist');
    await act(async () => { button.props.onClick(); });
  };

  const openTool = async (renderer, label, name) => {
    const button = renderer.root.findByProps({ 'aria-label': api.i18n.t(`workflow:${label}`) });
    await act(async () => button.props.onClick({ detail: 1 }));
    const tool = () => renderer.root.findAllByType('render-probe').find(node => node.props.component === `./components/${name}`);
    await waitFor(() => !!tool());
    return tool();
  };

  await test('generation tasks share the save row and update as a frame is generated and saved', async () => {
    const current = episode();
    const renderer = await mount(current);
    try {
      const tasks = renderer.root.findByProps({ 'aria-label': api.i18n.t('workflow:tasks') });
      const save = renderer.root.findByProps({ 'aria-label': '已保存 · 立即保存' });
      assert.equal(tasks.parent, save.parent);
      assert.equal(renderer.root.findByType('nav').findAllByType('button').length, 5);
      assert.equal(save.props.disabled, true);
      assert.equal(tasks.props['aria-haspopup'], 'dialog');
      assert.equal(tasks.props.title, '生成任务');

      const frame = current.shots[0].keyframes[0];
      frame.status = 'generating';
      let running;
      await act(async () => { running = api.trackLocalJobs(current, []); });
      assert.match(tasks.findByType('svg').props.className, /animate-spin/);
      assert.equal(tasks.props['aria-description'], '处理中: 1');
      frame.status = 'completed';
      frame.imageUrl = 'data:image/png;base64,bmV3';
      await act(async () => { api.trackLocalJobs(current, running); });
      assert.doesNotMatch(tasks.findByType('svg').props.className, /animate-spin/);
      assert.equal(tasks.props['aria-description'], '已返回 · 待写入: 1');
      await act(async () => { await api.saveEpisode(current); await api.loadEpisode(current.id); });
      assert.equal(tasks.props.title, '生成任务');
      assert.equal(tasks.findAllByType('span').length, 1, 'saved history has no badge');
    } finally { await act(async () => renderer.unmount()); }
  });

  await test('the task badge flags unknown and failed results, not saved history', async () => {
    const current = episode();
    const jobs = ['unknown', 'failed', 'saved'].map(status => ({
      id: status, projectId: project.id, episodeId: current.id, kind: 'video', target: 'saved-shot', startedAt: 1, status,
    }));
    localStorage.setItem(`bigbanana:tasks:${current.id}`, JSON.stringify(jobs));
    const renderer = await mount(current);
    try {
      const tasks = renderer.root.findByProps({ 'aria-label': api.i18n.t('workflow:tasks') });
      const badge = tasks.findAllByType('span').find(node => node.props['aria-hidden']);
      assert.deepEqual(badge.children, ['2']);
      assert.match(badge.props.className, /bg-orange/);
      assert.equal(tasks.props['aria-description'], '结果未知: 1 · 服务商确认失败: 1');
      const tray = await openTool(renderer, 'tasks', 'ProductionTray');
      assert.equal(tray.props.tasks.length, 3, 'opening the tray still includes history');
    } finally { await act(async () => renderer.unmount()); }
  });

  await test('task links activate the mounted shot controller instead of only changing storage', async () => {
    const current = episode();
    current.stage = 'director';
    const renderer = await mount(current);
    try {
      const opened = [];
      findStage(renderer).props.onRegisterController({ openShot: (...args) => opened.push(args) });
      const tray = await openTool(renderer, 'tasks', 'ProductionTray');
      await act(async () => tray.props.onOpenShot('saved-shot', 'sound'));
      assert.deepEqual(opened, [['saved-shot', 'sound']]);
      assert.equal(findStage(renderer).props.component, './components/ShotExecution');
    } finally { await act(async () => renderer.unmount()); }
  });

  await test('the mascot replaces the sidebar agent and dragging it does not open a session', async () => {
    const renderer = await mount(episode());
    try {
      const label = { 'aria-label': api.i18n.t('workflow:agent') };
      assert.equal(renderer.root.findByType('aside').findAllByProps(label).length, 0);
      const launcher = renderer.root.findByProps(label);
      assert.equal(launcher.props['aria-haspopup'], 'dialog');
      assert.ok(launcher.findByType('img').props.src);
      let position;
      const pointer = { isPrimary: true, button: 0, pointerId: 1, currentTarget: {
        setPointerCapture() {}, hasPointerCapture: () => true, getBoundingClientRect: () => ({ bottom: 780 }),
        style: { setProperty: (_, value) => { position = value; } },
      } };
      await act(async () => {
        launcher.props.onPointerDown({ ...pointer, clientY: 730 });
        launcher.props.onPointerMove({ ...pointer, clientY: 600 });
        launcher.props.onClick({ detail: 1 });
      });
      assert.equal(position, '150px');
      assert.equal(launcher.props.hidden, false);
      assert.equal(renderer.root.findAllByProps({ component: './components/DramaAgent' }).length, 0);
      await act(async () => launcher.props.onClick({ detail: 0 }));
      assert.equal(launcher.props.hidden, true, 'keyboard activation still opens the dialog after a drag');
    } finally { await act(async () => renderer.unmount()); }
  });

  await test('hiding the agent keeps its session; confirmed navigation stops it and reopening gets a new signal', async () => {
    const renderer = await mount(episode());
    try {
      const agent = await openTool(renderer, 'agent', 'DramaAgent');
      const { signal, setOpen, onGeneratingChange } = agent.props;
      await act(async () => { onGeneratingChange(true); setOpen(false); });
      assert.equal(signal.aborted, false);
      const resumed = await openTool(renderer, 'agent', 'DramaAgent');
      await waitFor(() => resumed.props.open === true);
      assert.equal(resumed.props.open, true);
      assert.equal(resumed.props.signal, signal);
      await act(async () => setOpen(false));
      await clickStage(renderer, 1);
      assert.equal(signal.aborted, false);
      await act(async () => globalThis.stageTestAlerts.at(-1)[1].onConfirm());
      assert.equal(signal.aborted, true);
      const reopened = await openTool(renderer, 'agent', 'DramaAgent');
      assert.notEqual(reopened.props.signal, signal);
      assert.equal(reopened.props.signal.aborted, false);
    } finally { await act(async () => renderer.unmount()); }
  });

  await test('reopening reconciles a missed receipt only when the matching media reached IndexedDB', async () => {
    const current = episode();
    await api.saveEpisode(current);
    const frame = current.shots[0].keyframes[0];
    frame.status = 'generating';
    const running = api.trackLocalJobs(current, []);
    frame.status = 'completed';
    frame.imageUrl = 'data:image/png;base64,bmV3';
    api.trackLocalJobs(current, running);
    await api.loadEpisode(current.id);
    assert.equal(api.getTasks(current.id)[0].status, 'received', 'older stored version is not a receipt');
    await api.saveEpisode(current);
    await api.loadEpisode(current.id);
    assert.equal(api.getTasks(current.id)[0].status, 'saved');
  });

  for (const state of ['legacy', 'changed-script', 'approved', 'empty']) {
    await test(`${state} workspace can switch to all stages and return to story planning`, async () => {
      const current = episode();
      if (state === 'legacy') delete current.scriptData.preflightReport;
      if (state === 'changed-script') current.rawScript += '\n剧本发生修改。';
      if (state === 'empty') { current.rawScript = ''; current.scriptData = null; current.shots = []; }
      const renderer = await mount(current);
      globalThis.stageTestAlerts.length = 0;
      try {
        for (const [index, name] of [[1, 'VisualDevelopment'], [2, 'ShotExecution'], [3, 'DeliveryCenter'], [4, 'StagePrompts'], [0, 'StoryPlanning']]) {
          await clickStage(renderer, index);
          assert.equal(findStage(renderer).props.component, `./components/${name}`);
          assert.equal(globalThis.stageTestAlerts.length, 0, 'browsing must not show a regeneration alert');
          assert.deepEqual(findStage(renderer).props.project.shots, current.shots);
        }
      } finally {
        await act(async () => renderer.unmount());
      }
    });
  }

  await test('an immediate reload recovers pending text and manual save acknowledges only the committed revision', async () => {
    const current = episode();
    const next = `${current.rawScript}\n未落盘的最后一行`;
    const renderer = await mount(current);
    try {
      await act(async () => findStage(renderer).props.updateProject({ rawScript: next }));
      assert.equal(findStage(renderer).props.saveState, 'unsaved');
      assert.equal(api.recoveryFor(current).text, next);
      assert.notEqual((await api.repositoryDb.episodes.get(current.id)).rawScript, next);
    } finally {
      await act(async () => renderer.unmount());
    }
    const reopened = await mount(current);
    try {
      assert.equal(findStage(reopened).props.project.rawScript, next);
      await act(async () => findStage(reopened).props.onSave());
      await waitFor(() => findStage(reopened).props.saveState === 'saved');
      assert.equal((await api.loadEpisode(current.id)).rawScript, next);
      assert.equal(api.recoveryFor(current), null);
    } finally {
      await act(async () => reopened.unmount());
    }
  });
  await test('a draft never silently replaces a newer stored version', async () => {
    const current = episode();
    api.rememberScript({ ...current, rawScript: '修改版' }, current.rawScript);
    current.rawScript = '另一标签的版本';
    globalThis.stageTestAlerts.length = 0;
    const renderer = await mount(current);
    try {
      assert.equal(findStage(renderer).props.project.rawScript, current.rawScript);
      const [, dialog] = globalThis.stageTestAlerts.at(-1);
      assert.equal(dialog.showCancel, true);
      await act(async () => dialog.onConfirm());
      assert.equal(findStage(renderer).props.project.rawScript, '修改版');
    } finally {
      await act(async () => renderer.unmount());
    }
  });

  await test('leaving while a save is pending writes the final edit before navigating', async () => {
    const current = episode();
    const renderer = await mount(current);
    const table = api.repositoryDb.episodes;
    const put = table.put;
    let release;
    table.put = async function (...args) {
      // Keep the IndexedDB transaction active during the artificial test delay.
      if (!release) await api.repositoryDb.constructor.waitFor(new Promise(resolve => { release = resolve; }));
      return put.apply(this, args);
    };
    try {
      const update = findStage(renderer).props.updateProject;
      await act(async () => update({ rawScript: '离开时的正文' }));
      await act(async () => findStage(renderer).props.onOpenAccount('/account'));
      await waitFor(() => !!release);
      await act(async () => update({ rawScript: '慢写入期间的最后一行' }));
      release();
      await waitFor(() => !findStage(renderer));
      const saved = await api.loadEpisode(current.id);
      assert.equal(saved.rawScript, '慢写入期间的最后一行');
      assert.equal(api.recoveryFor(saved), null);
    } finally {
      release?.();
      table.put = put;
      await act(async () => renderer.unmount());
    }
  });

  await test('leaving an active generation still requires confirmation and cleans interrupted state', async () => {
    const current = episode();
    const renderer = await mount(current);
    globalThis.stageTestAlerts.length = 0;
    try {
      await act(async () => findStage(renderer).props.onGeneratingChange(true));
      await clickStage(renderer, 1);
      assert.equal(findStage(renderer).props.component, './components/StoryPlanning');
      assert.equal(globalThis.stageTestAlerts.length, 1);
      const [, options] = globalThis.stageTestAlerts[0];
      assert.equal(options.showCancel, true);
      await act(async () => options.onConfirm());
      assert.equal(findStage(renderer).props.component, './components/VisualDevelopment');
      assert.equal(findStage(renderer).props.project.isParsingScript, false);
    } finally {
      await act(async () => renderer.unmount());
    }
  });
  await test('saving an empty or partial Brief preserves the active stage, production settings and media', async () => {
    const current = episode();
    current.stage = 'assets';
    const renderer = await mount(current);
    try {
      for (const draft of [{}, { audience: '可选受众', targetDuration: '自由节奏' }]) {
        const editor = renderer.root.findAllByType('render-probe').find(node => node.props.component === './components/ContentBriefEditor');
        await act(async () => editor.props.onSave(draft));
        assert.equal(findStage(renderer).props.component, './components/VisualDevelopment');
        const saved = await api.loadEpisode(current.id);
        assert.equal(saved.stage, 'assets');
        assert.equal(saved.targetDuration, current.targetDuration);
        assert.equal(saved.visualStyle, current.visualStyle);
        assert.equal(saved.contentBrief.audience || '', draft.audience || '');
        assert.equal(saved.contentBrief.targetDuration || '', draft.targetDuration || '');
        assert.deepEqual(saved.shots, current.shots);
      }
    } finally {
      await act(async () => renderer.unmount());
    }
  });
  console.log(`Stage navigation regression: ${passed} passed, ${failed} failed.`);
  if (failed) process.exitCode = 1;
} finally {
  api?.repositoryDb.close();
  // temp is created directly inside this workspace's node_modules.
  assert.equal(path.dirname(temp), path.resolve('node_modules'));
  await rm(temp, { recursive: true, force: true });
}
