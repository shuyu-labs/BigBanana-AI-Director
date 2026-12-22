import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, afterEach, test } from 'node:test';
import { compileFunction } from 'node:vm';
import { build } from 'esbuild';
import JSZip from 'jszip';
import 'fake-indexeddb/auto';

const require = createRequire(import.meta.url);
const { createElement: h } = require('react');
const { act, create } = require('react-test-renderer');
const { MemoryRouter, Routes, Route, useLocation } = require('react-router-dom');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
};
globalThis.window = { localStorage, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout };
globalThis.fetch = async () => { throw Error('Unexpected network request'); };
globalThis.overviewAlerts = [];
globalThis.modelPrompts = [];

// Keep the real project provider, IndexedDB repository, route components and novel planner.
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'ts',
    contents: `
      export { default as Overview } from './components/ProjectOverview';
      export { default as Library } from './components/CharacterLibrary';
      export { default as World } from './components/WorldviewEditor';
      export { ProjectProvider, useProjectContext } from './contexts/ProjectContext';
      export { default as i18n } from './locales';
      export { repositoryDb } from './services/workspaceDatabase';
      export * from './services/workspaceRepository';
      export * from './services/workspacePosition';
      export * from './services/projectOverviewStats';
      export * from './services/novelSplitPreview';
      export * from './services/backupImportArchive';
      export * from './hooks/useBackupTransfer';
    `,
  },
  write: false, bundle: true, format: 'cjs', platform: 'node', packages: 'external',
  supported: { 'dynamic-import': false },
  loader: { '.png': 'empty', '.css': 'empty' }, define: { 'import.meta.env': '{}' },
  plugins: [{
    name: 'local-probes',
    setup(builder) {
      builder.onResolve({ filter: /\/(GlobalAlert|aiService)$/ }, ({ path }) => ({ path, namespace: 'probe' }));
      builder.onLoad({ filter: /.*/, namespace: 'probe' }, () => ({
        contents: `
          export const useAlert = () => ({ showAlert: (...args) => globalThis.overviewAlerts.push(args) });
          export const getActiveChatModel = () => null;
          export const checkApiKey = () => {};
          export const retryOperation = run => run();
          export const parseJsonWithRecovery = JSON.parse;
          export const chatCompletion = async (prompt, model, temperature) => {
            globalThis.modelPrompts.push(prompt);
            return temperature === 0.45 ? JSON.stringify({ rawScript: prompt.includes('移到下一集') ? '草稿乙' : '草稿甲' }) : '{}';
          };
          const unexpected = () => { throw Error('Unexpected generation') };
          export {
            unexpected as generateImage, unexpected as generateWorldCharacterAnchorsFromStory,
            unexpected as generateWorldFactionsFromStory, unexpected as generateWorldHistoricalEventsFromStory,
            unexpected as generateWorldLocationFromStory, unexpected as generateWorldLocationSeedsFromStory,
            unexpected as generateWorldMapDraftFromStory, unexpected as generateWorldRegionFromStory,
            unexpected as generateWorldRulesFromStory, unexpected as generateWorldviewFromStory,
            unexpected as generateWorldviewSeedFromStory
          };
        `,
      }));
    },
  }],
});
const module = { exports: {} };
compileFunction(bundle.outputFiles[0].text, ['module', 'exports', 'require'])(module, module.exports, require);
const api = module.exports;
let renderer;
const find = type => renderer.root.findAllByType(type);
const text = node => typeof node === 'string' ? node : node.children.map(text).join('');
const button = label => find('button').find(node => text(node).includes(label));
const click = async label => act(async () => {
  const target = button(label);
  assert.ok(target && !target.props.disabled, `Expected enabled button: ${label}`);
  await target.props.onClick();
});
const input = async (node, value) => act(async () => node.props.onChange({ target: { value } }));
const waitFor = async predicate => {
  const deadline = Date.now() + 4000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, `Timed out: ${text(renderer.root).slice(0, 180)}`);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
};
const Location = () => {
  const { pathname, search, hash } = useLocation();
  return h('location-probe', { url: pathname + search + hash });
};
const currentUrl = () => find('location-probe')[0].props.url;
const mount = async (page, options) => act(async () => { renderer = create(page, options); });
const open = async path => {
  const screen = component => h(api.ProjectProvider, {}, h(component));
  await mount(h(MemoryRouter, { initialEntries: [path] }, h(Location), h(Routes, {},
    h(Route, { path: '/project/:projectId', element: screen(api.Overview) }),
    h(Route, { path: '/project/:projectId/characters', element: screen(api.Library) }),
    h(Route, { path: '/project/:projectId/worldview', element: screen(api.World) }),
    h(Route, { path: '*', element: h('workspace-probe') }),
  )), { createNodeMock: node => node.type === 'textarea'
    ? { selectionStart: node.props.value.indexOf('移到下一集') } : null });
  await waitFor(() => find('h1').length);
};
const emptyProject = async () => {
  const project = api.createNewSeriesProject('测试');
  project.aspectRatio = '16:9';
  const season = api.createNewSeries(project.id, '第一季', 0);
  const episode = api.createNewEpisode(project.id, season.id, 1, '开篇', { aspectRatio: '16:9' });
  await api.saveSeriesProject(project);
  await api.saveSeries(season);
  await api.saveEpisode(episode);
  return { project, season, episode };
};
const assets = (n, key) => Array.from({ length: n }, (_, index) => ({
  id: `${key}-${index}`, name: '同名', location: '同名', referenceImage: index < 2 ? 'reference' : '',
}));
const sampleBackup = () => {
  const project = {
    ...api.createNewSeriesProject('样例'), aspectRatio: '16:9',
    characterLibrary: assets(2, 'c'), sceneLibrary: assets(2, 's'), propLibrary: assets(2, 'p'),
  };
  const season = api.createNewSeries(project.id, '第一季', 0);
  const episode = n => api.createNewEpisode(project.id, season.id, n, n === 1 ? '开篇' : '尾声', { aspectRatio: '16:9' });
  const linked = (n, key) => assets(n, key).map((item, index) =>
    index < 2 ? { ...item, id: `local-${item.id}`, libraryId: item.id } : item);
  const first = {
    ...episode(1),
    scriptData: { characters: linked(4, 'c'), scenes: linked(5, 's'), props: linked(4, 'p') },
    shots: Array.from({ length: 8 }, (_, n) => ({
      id: `shot-${n}`, sceneId: 's-2', keyframes: [], characters: [],
      interval: { videoUrl: n < 2 ? 'https://example.invalid/video.mp4' : '' },
    })),
  };
  const second = { ...episode(2), stage: 'prompts', scriptData: { characters: linked(1, 'c'), scenes: [], props: [] } };
  return { stores: { projects: [], seriesProjects: [project], series: [season], episodes: [first, second], assetLibrary: [] } };
};
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  renderer = undefined;
  for (const table of api.repositoryDb.tables) await table.clear();
  storage.clear();
  overviewAlerts.length = modelPrompts.length = 0;
  await api.i18n.changeLanguage('zh');
});
after(() => api.repositoryDb.close());

test('overview opens the selected project form and persists each type without changing any episode', async () => {
  const { project } = await emptyProject();
  const original = await api.repositoryDb.episodes.toArray();
  await open(`/project/${project.id}`);
  for (const [tab, label, key] of [['character', '角色', 'name'], ['scene', '场景', 'location'], ['prop', '道具', 'name']]) {
    await click(`添加${label}`);
    await waitFor(() => find('form').length);
    assert.ok(currentUrl().includes(`characters?tab=${tab}&create=1`));
    assert.equal(find('form')[0].props['aria-label'], `添加项目${label}`);
    await input(find('input').find(node => node.props.required), `测试${label}`);
    await act(async () => find('form')[0].props.onSubmit({ preventDefault() {} }));
    await waitFor(() => currentUrl().endsWith(`#resource-${tab}`) && button(`添加${label}`));
    const saved = await api.loadSeriesProject(project.id);
    assert.equal(saved[`${tab}Library`][0][key], `测试${label}`);
  }
  assert.deepEqual(await api.repositoryDb.episodes.toArray(), original);
  assert.match(text(renderer.root), /建项准备 5\/5/);
  assert.match(text(renderer.root), /视频 0\/0/);
});

test('saving an open asset form preserves newer project edits and shared items from another tab', async () => {
  const { project } = await emptyProject();
  await open(`/project/${project.id}/characters?tab=scene&create=1`);
  await input(find('input').find(node => node.props.required), '本地场景');
  await api.saveSeriesProject({ ...project, title: '外部修改', sceneLibrary: assets(1, 's') });
  await act(async () => find('form')[0].props.onSubmit({ preventDefault() {} }));
  await waitFor(() => !find('form').length);
  const updated = await api.loadSeriesProject(project.id);
  assert.equal(updated.title, '外部修改');
  assert.deepEqual(updated.sceneLibrary.map(item => item.location), ['同名', '本地场景']);
});

test('shared IDs count once; same-name locals stay distinct; resume follows the actual last episode', async () => {
  const backup = sampleBackup();
  const [project] = backup.stores.seriesProjects;
  const [first, second] = backup.stores.episodes;
  const stats = api.getProjectAssetStats(project, [first, second]);
  assert.deepEqual([stats.character.total, stats.scene.total, stats.prop.total], [4, 5, 4]);
  assert.equal(stats.character.shared, 2);
  assert.equal(stats.character.references, 3);
  assert.deepEqual(api.getEpisodeProductionStats(first), { shots: 8, videos: 2, images: 6, assets: 13 });
  await api.importIndexedDBData(backup);
  api.saveProjectPosition({ ...second, title: '旧标题' });
  await open(`/project/${project.id}`);
  assert.match(text(renderer.root), /上次编辑.*提示词库.*第一季 · 第\s*2\s*集 · 尾声/);
  await click('继续 · 提示词库');
  assert.equal(currentUrl(), `/project/${project.id}/episode/${second.id}`);
});

test('overview totals open the actual episode resources and allow linking existing characters without duplicating them', async () => {
  const { project, episode } = await emptyProject();
  const characters = assets(8, 'c').map((item, index) => ({
    ...item, name: `角色甲${index}`, variations: [{ id: `look-${index}`, name: '日常' }],
  }));
  const original = await api.saveEpisode({ ...episode,
    scriptData: { characters, scenes: [], props: assets(3, 'p') },
    shots: [{ id: 'shot', characters: ['c-1'], characterVariations: { 'c-1': 'look-1' }, keyframes: [] }],
  });
  await open(`/project/${project.id}`);
  await click('分集独有 8');
  await waitFor(() => button('返回项目概览'));
  assert.ok(button('角色 (8)') && button('场景 (0)') && button('道具 (3)'));
  for (const character of characters) assert.ok(text(renderer.root).includes(character.name));
  await input(find('input').find(node => node.props.placeholder === '搜索角色...'), '甲1');
  assert.ok(!text(renderer.root).includes('角色甲0'));
  await click('加入共享库');
  await click('取消');
  assert.deepEqual(await api.repositoryDb.episodes.get(episode.id), original);
  await click('添加角色');
  await click('引用已有角色');
  const boxes = find('input').filter(node => node.props.type === 'checkbox');
  assert.equal(boxes.length, 8);
  await act(async () => boxes[1].props.onChange({ target: { checked: true } }));
  await click('添加并留在库中');
  await waitFor(() => !find('form').length && text(renderer.root).includes('1 集引用'));
  assert.ok(button('角色 (8)'));
  const shared = (await api.loadSeriesProject(project.id)).characterLibrary;
  assert.equal(shared.length, 1);
  assert.equal(shared[0].name, '角色甲1');
  assert.deepEqual(shared[0].variations, characters[1].variations);
  assert.equal(shared[0].referenceImage, 'reference');
  const saved = await api.repositoryDb.episodes.get(episode.id);
  assert.deepEqual(saved.shots, original.shots);
  assert.deepEqual(saved.scriptData.characters[1], { ...characters[1], libraryId: shared[0].id, libraryVersion: 1 });
  assert.deepEqual(saved.characterRefs, [{ characterId: shared[0].id, syncedVersion: 1, syncStatus: 'synced' }]);
  await click('道具 (3)');
  await click('加入共享库');
  await click('全选');
  await act(async () => find('form')[0].props.onSubmit({ preventDefault() {} }));
  await waitFor(() => currentUrl().endsWith('#resource-prop') && button('分集独有 7'));
  assert.ok(button('共享 3 · 分集独有 0 · 共享引用 3 次'));
  assert.equal((await api.loadEpisode(episode.id)).propRefs.length, 3);
});

test('sharing is scoped to the source episode, keeps the latest data and cleans up orphaned links atomically', async () => {
  const { project, season, episode } = await emptyProject();
  const scene = { id: 'same-local-id', location: '同名', libraryId: 'deleted', libraryVersion: 5 };
  const create = ep => api.saveEpisode({ ...ep, scriptData: { characters: [], scenes: [scene], props: [] } });
  const first = await create(episode);
  const second = await create(api.createNewEpisode(project.id, season.id, 2, '尾声', { aspectRatio: '16:9' }));
  const source = ep => ({ episodeId: ep.id, assetId: scene.id });
  await api.saveSeriesProject({ ...project, title: '新标题', sceneLibrary: [{ id: scene.id, location: '同名' }] });
  const latest = await api.saveEpisode({ ...second, rawScript: '较新的剧本', scriptData: {
    ...second.scriptData, scenes: [{ ...scene, referenceImage: '新参考图' }],
  } }, second);
  const other = await emptyProject();
  const foreign = await create(other.episode);
  await assert.rejects(api.shareEpisodeAssets(project.id, 'scene', [source(first), source(foreign)]));
  assert.deepEqual(await api.repositoryDb.episodes.get(first.id), first);
  assert.equal((await api.loadSeriesProject(project.id)).sceneLibrary.length, 1);
  await api.shareEpisodeAssets(project.id, 'scene', [source(first), source(second)]);
  const sp = await api.loadSeriesProject(project.id);
  assert.equal(sp.title, '新标题');
  assert.equal(new Set(sp.sceneLibrary.map(item => item.id)).size, 3);
  const [a, b] = await api.getEpisodesByProject(project.id);
  assert.equal(b.rawScript, latest.rawScript);
  assert.notEqual(b.storageRevision, latest.storageRevision);
  assert.notEqual(a.sceneRefs[0].sceneId, b.sceneRefs[0].sceneId);
  assert.deepEqual(b.sceneRefs, [{ sceneId: b.scriptData.scenes[0].libraryId, syncedVersion: 1, syncStatus: 'synced' }]);
  assert.equal(sp.sceneLibrary.find(item => item.id === b.sceneRefs[0].sceneId).referenceImage, '新参考图');
  assert.deepEqual(api.getProjectAssetStats(sp, [a, b]).scene, { total: 3, shared: 3, local: 0, references: 2 });
  await assert.rejects(api.shareEpisodeAssets(project.id, 'scene', [source(first)]));
  assert.equal((await api.loadSeriesProject(project.id)).sceneLibrary.length, 3);
  await assert.rejects(api.saveEpisode(latest, latest), api.EpisodeSaveConflictError);
});

test('a failed episode write rolls back the project entry, then retry waits for pending episode edits', async () => {
  const { project, episode } = await emptyProject();
  const before = await api.saveEpisode({ ...episode, scriptData: { characters: assets(1, 'c'), scenes: [], props: [] } });
  const share = () => api.shareEpisodeAssets(project.id, 'character', [{ episodeId: episode.id, assetId: 'c-0' }]);
  const table = api.repositoryDb.episodes;
  const bulkPut = table.bulkPut;
  table.bulkPut = async function (...args) {
    await bulkPut.apply(this, args);
    throw new Error('injected write failure');
  };
  try {
    await assert.rejects(share(), /injected write failure/);
  } finally {
    table.bulkPut = bulkPut;
  }
  assert.deepEqual(await table.get(episode.id), before);
  assert.deepEqual((await api.loadSeriesProject(project.id)).characterLibrary, []);
  const edit = api.saveEpisode({ ...before, rawScript: '排队中的修改' }, before);
  const [, result] = await Promise.all([edit, share()]);
  assert.equal(result.episodes[0].rawScript, '排队中的修改');
  assert.equal(result.episodes[0].characterRefs[0].characterId, result.project.characterLibrary[0].id);
});

test('add dialog imports only the selected global asset type, leaving the global entry and episodes unchanged', async () => {
  const { project, episode } = await emptyProject();
  const original = await api.repositoryDb.episodes.get(episode.id);
  const item = { id: 'global', name: '旧友', type: 'character', updatedAt: 1,
    data: { id: 'original', name: '旧友', variations: [], libraryId: 'other-project', libraryVersion: 3 } };
  await api.saveAssetToLibrary(item);
  await api.saveAssetToLibrary({ ...item, type: 'prop', id: 'other' });
  await open(`/project/${project.id}/characters?tab=character&create=1`);
  await click('从资产库导入');
  await waitFor(() => button('全选'));
  assert.equal(find('input').filter(node => node.props.type === 'checkbox').length, 1);
  await click('全选');
  await act(async () => find('form')[0].props.onSubmit({ preventDefault() {} }));
  await waitFor(() => button('角色 (1)'));
  const saved = await api.loadSeriesProject(project.id);
  assert.equal(saved.characterLibrary[0].name, item.name);
  assert.notEqual(saved.characterLibrary[0].id, item.data.id);
  assert.equal(saved.characterLibrary[0].libraryId, undefined);
  assert.equal(saved.characterLibrary[0].version, 1);
  assert.deepEqual(await api.repositoryDb.assetLibrary.get(item.id), item);
  assert.deepEqual(await api.repositoryDb.episodes.get(episode.id), original);
});

test('missing last episode falls back to a live episode, not a new empty season', async () => {
  const { project, episode } = await emptyProject();
  await api.saveSeries(api.createNewSeries(project.id, '空季', -1));
  api.saveProjectPosition({ ...episode, id: 'deleted' });
  await open(`/project/${project.id}`);
  assert.doesNotMatch(text(renderer.root), /上次编辑/);
  assert.match(text(renderer.root), /首个可用单集/);
  await click('进入剧本策划');
  assert.ok(currentUrl().endsWith(`/episode/${episode.id}`));
});

test('novel cursor edits preserve the complete source and enforce size, count and Unicode boundaries', () => {
  const source = '第一章\n甲🌅乙\n第二章\n丙丁';
  const split = api.previewNovelSplit(source, null, 60);
  assert.equal(split.length, 2);
  assert.equal(api.adjustNovelBoundary(split, 0, 'split', source.indexOf('🌅') + 1), null);
  const adjusted = api.adjustNovelBoundary(split, 0, 'end', source.indexOf('乙'));
  assert.ok(adjusted[1].startsWith('乙'));
  assert.deepEqual(api.adjustNovelBoundary(adjusted, 1, 'start', 2), split);
  assert.deepEqual(api.adjustNovelBoundary(split, 0, 'merge', 0), [source]);
  assert.equal(api.previewNovelSplit('甲'.repeat(50000), 24, 60).join('').length, 50000);
  assert.deepEqual(api.previewNovelSplit('甲'.repeat(50001), 24, 60), []);
  assert.deepEqual(api.previewNovelSplit(source, 25, 60), []);
});

test('novel preview makes no requests or writes; reviewed boundaries drive the real draft import', async () => {
  const { project, season, episode } = await emptyProject();
  await open(`/project/${project.id}`);
  await click('导入整篇小说');
  const source = '第一章\n天亮了。\n移到下一集。\n第二章\n上路。';
  await input(find('textarea')[0], source);
  await click('预览分集');
  await click('本集到光标处结束');
  assert.equal(find('textarea').map(node => node.props.value).join(''), source);
  assert.ok(find('textarea')[1].props.value.startsWith('移到下一集'));
  assert.equal(modelPrompts.length, 0);
  assert.equal((await api.repositoryDb.episodes.get(episode.id)).rawScript, '');
  await click('确认生成 2 集草稿');
  await waitFor(() => overviewAlerts.length);
  assert.equal(overviewAlerts.at(-1)[1].type, 'success', overviewAlerts.at(-1)[0]);
  const imported = await api.getEpisodesByProject(project.id);
  imported.sort((a, b) => a.episodeNumber - b.episodeNumber);
  assert.equal(imported[0].id, episode.id);
  assert.deepEqual((await api.getSeriesByProject(project.id)).map(s => s.title), [season.title]);
  assert.deepEqual(imported.map(ep => ep.rawScript), ['草稿甲', '草稿乙']);
});

test('empty world can be skipped or created with one manual rule', async () => {
  const { project } = await emptyProject();
  await open(`/project/${project.id}/worldview`);
  assert.equal(find('textarea').length, 1);
  await click('暂时跳过');
  assert.equal((await api.loadSeriesProject(project.id)).worldview.rules.length, 0);
  await waitFor(() => button('世界观'));
  await click('世界观');
  await waitFor(() => find('textarea').length);
  await input(find('textarea')[0], '午夜停钟。');
  await click('保存规则并返回');
  await waitFor(() => button('世界观'));
  assert.equal((await api.loadSeriesProject(project.id)).worldview.rules[0].summary, '午夜停钟。');
});

test('empty restore and conflict copy show the same scoped counts before and after; cancel is inert', async () => {
  const backup = sampleBackup();
  const file = new File([JSON.stringify(backup)], 'project.json');
  let transfer;
  const receipts = [];
  const Probe = () => {
    transfer = api.useBackupTransfer({
      showAlert: (...args) => overviewAlerts.push(args),
      onImportSuccess: result => receipts.push(result),
    });
    return null;
  };
  await mount(h(Probe));
  const choose = async () => act(async () => transfer.handleImportFileChange({ target: { files: [file] } }));
  await choose();
  const [message, confirmation] = overviewAlerts.at(-1);
  assert.match(message, /项目 1 · 季 1 · 集 2\n项目资源 6.*\n全局资产 0/);
  await act(async () => confirmation.onCancel());
  await act(async () => confirmation.onConfirm());
  assert.equal(await api.repositoryDb.seriesProjects.count(), 0);
  await choose();
  await act(async () => overviewAlerts.at(-1)[1].onConfirm());
  assert.ok(message.startsWith(overviewAlerts.at(-1)[0]));
  assert.deepEqual([receipts[0].projects, receipts[0].series, receipts[0].episodes, receipts[0].projectAssets, receipts[0].assets], [1, 1, 2, 6, 0]);
  await api.i18n.changeLanguage('en');
  await choose();
  assert.match(overviewAlerts.at(-1)[0], /Matching IDs: 4.*\n· Project · 样例 → 样例/);
  assert.equal(overviewAlerts.at(-1)[1].confirmText, 'Save a copy');
  await act(async () => overviewAlerts.at(-1)[1].onConfirm());
  assert.equal(await api.repositoryDb.seriesProjects.count(), 2);
  assert.match(overviewAlerts.at(-1)[0], /Projects 1 · Seasons 1 · Episodes 2/);
});

test('copy remaps ownership, keeps scoped references and cannot overwrite the source; stale merge is rejected', async () => {
  const backup = sampleBackup();
  const [project] = backup.stores.seriesProjects;
  const [episode] = backup.stores.episodes;
  backup.stores.assetLibrary.push({ id: 'global', name: '全局', projectId: episode.id, updatedAt: 100, data: { id: 'prop' } });
  await api.importIndexedDBData(backup);
  const reviewed = await api.previewIndexedDBImport(backup);
  await api.saveSeriesProject({ ...project, title: '本地新稿' });
  await assert.rejects(api.importIndexedDBData(backup, { mode: 'merge', reviewedItems: reviewed.items }), /数据已变化/);
  const receipt = await api.importIndexedDBData(backup, { mode: 'copy' });
  assert.deepEqual(receipt, reviewed.summary);
  assert.equal((await api.loadSeriesProject(project.id)).title, '本地新稿');
  const copy = (await api.getAllSeriesProjects()).find(row => row.id !== project.id);
  const [season] = await api.getSeriesByProject(copy.id);
  const copied = (await api.getEpisodesByProject(copy.id)).find(row => row.episodeNumber === 1);
  assert.notEqual(copied.id, episode.id);
  assert.notEqual(season.id, episode.seriesId);
  assert.equal(copied.seriesId, season.id);
  assert.equal(copied.scriptData.characters[0].libraryId, copy.characterLibrary[0].id);
  const duplicateAsset = (await api.getAllAssetLibraryItems()).find(row => row.id !== 'global');
  assert.equal(duplicateAsset.projectId, copied.id);
  const fresh = await api.previewIndexedDBImport(backup);
  await api.importIndexedDBData(backup, { mode: 'merge', reviewedItems: fresh.items });
  assert.equal((await api.loadSeriesProject(project.id)).title, project.title);
});

test('flat episode backups report one restored project, season and episode without mutating input', async () => {
  const [episode] = sampleBackup().stores.episodes;
  const backup = await api.exportProjectData(episode);
  const before = structuredClone(backup);
  const { summary } = await api.previewIndexedDBImport(backup);
  assert.deepEqual([summary.projects, summary.series, summary.episodes, summary.projectAssets], [1, 1, 1, 13]);
  assert.deepEqual(await api.importIndexedDBData(backup), summary);
  assert.deepEqual(backup, before);
  assert.equal((await api.repositoryDb.episodes.toArray())[0].characterRefs.length, 4);
});

test('stale full saves and atomic Brief edits keep the latest saved episode and project', async () => {
  const backup = sampleBackup();
  await api.importIndexedDBData(backup);
  const [project] = backup.stores.seriesProjects;
  const [episode] = backup.stores.episodes;
  const baseline = await api.loadEpisode(episode.id);
  await api.saveEpisodeStage(episode.id, 'prompts');
  const result = await api.saveEpisode({ ...baseline, stage: 'prompts', rawScript: '最新正文' }, baseline);
  assert.notEqual(result.storageRevision, baseline.storageRevision);
  const stale = { ...baseline, rawScript: '另一个标签页的旧稿' };
  await assert.rejects(api.saveEpisode(stale, baseline), api.EpisodeSaveConflictError);
  await assert.rejects(api.saveSeriesProjectAndEpisode(project.id, { title: '不可提交' }, stale, baseline),
    api.EpisodeSaveConflictError);
  assert.equal((await api.loadSeriesProject(project.id)).title, project.title);
  assert.equal((await api.loadEpisode(episode.id)).rawScript, '最新正文');

  const reviewed = await api.previewIndexedDBImport(backup);
  await api.importIndexedDBData(backup, { mode: 'merge', reviewedItems: reviewed.items });
  await assert.rejects(api.saveEpisode({ ...result, rawScript: '恢复前打开的稿件' }, result),
    api.EpisodeSaveConflictError);
  assert.equal((await api.loadEpisode(episode.id)).rawScript, episode.rawScript);
});

test('agent undo checks shared defaults in the episode transaction without overwriting other project edits', async () => {
  const backup = sampleBackup();
  await api.importIndexedDBData(backup);
  const [episode] = backup.stores.episodes;
  const before = await api.loadEpisode(episode.id);
  const project = await api.loadSeriesProject(before.projectId);
  const after = await api.saveSeriesProjectAndEpisode(project.id, { targetDuration: '96s' },
    { ...before, targetDuration: '96s' }, before, { expectedSettings: { targetDuration: project.targetDuration } });
  const undo = signal => api.saveSeriesProjectAndEpisode(project.id, { targetDuration: project.targetDuration },
    before, after.episode, { expectedSettings: { targetDuration: '96s' }, signal });
  await assert.rejects(undo(AbortSignal.abort()), { name: 'AbortError' });
  await api.saveSeriesProject({ ...after.project, targetDuration: '75s' });
  await assert.rejects(undo(), api.EpisodeSaveConflictError);
  assert.equal((await api.loadSeriesProject(project.id)).targetDuration, '75s');
  assert.equal((await api.loadEpisode(before.id)).targetDuration, '96s');
  await api.saveSeriesProject({ ...after.project, title: '另一处编辑' });
  const restored = await undo();
  assert.equal(restored.project.title, '另一处编辑');
  assert.equal(restored.project.targetDuration, project.targetDuration);
  assert.equal(restored.episode.targetDuration, before.targetDuration);
});

test('overlapping library edits both reach linked episodes and preserve a newer saved script', async () => {
  const backup = sampleBackup();
  const [project] = backup.stores.seriesProjects;
  const [episode] = backup.stores.episodes;
  await api.importIndexedDBData(backup);
  let context;
  const Probe = () => { context = api.useProjectContext(); return null; };
  await mount(h(MemoryRouter, { initialEntries: [`/project/${project.id}`] }, h(Routes, {},
    h(Route, { path: '/project/:projectId', element: h(api.ProjectProvider, {}, h(Probe)) })
  )));
  await waitFor(() => context?.allEpisodes.length === 2);

  // A different editor saves after the library's episode list has loaded.
  const baseline = await api.loadEpisode(episode.id);
  await api.saveEpisode({ ...baseline, rawScript: '已保存的较新正文' }, baseline);

  const table = api.repositoryDb.episodes;
  const put = table.put;
  let release;
  table.put = async function (...args) {
    if (!release) await api.repositoryDb.constructor.waitFor(new Promise(resolve => { release = resolve; }));
    return put.apply(this, args);
  };
  try {
    await act(async () => context.updateCharacterInLibrary({ ...context.project.characterLibrary[0], name: '更新角色' }));
    await waitFor(() => Boolean(release));
    await act(async () => context.updateSceneInLibrary({ ...context.project.sceneLibrary[0], location: '更新场景' }));
    release();
    await waitFor(() => context.allEpisodes[0]?.scriptData.scenes[0]?.location === '更新场景');

    const stored = await api.loadEpisode(episode.id);
    assert.equal(stored.rawScript, '已保存的较新正文');
    assert.equal(stored.scriptData.characters[0].name, '更新角色');
    assert.equal(stored.scriptData.scenes[0].location, '更新场景');
    assert.deepEqual(stored.shots, baseline.shots);
  } finally {
    release?.();
    table.put = put;
  }
});

test('ZIP preview never restores OPFS; packaged media is materialized on confirmation and missing media blocks import', async () => {
  const backup = sampleBackup();
  const [episode] = backup.stores.episodes;
  episode.shots[0].interval.videoUrl = '__bb_media__/opfs/clip.mp4';
  episode.shots[1].interval.videoUrlHistory = ['blob:device-only'];
  backup.opfsVideos = { files: [{ fileName: 'clip.mp4', path: 'opfs/clip.mp4', ref: 'opfs://video/clip.mp4' }] };
  const zip = new JSZip();
  zip.file('backup.json', JSON.stringify(backup));
  const inspect = async () => api.inspectBackupArchive(new File([await zip.generateAsync({ type: 'uint8array' })], 'project.zip'));
  const broken = await inspect();
  assert.equal(broken.media.missing, 1);
  await assert.rejects(broken.materialize());
  zip.file('opfs/clip.mp4', new Uint8Array([1, 2, 3]));
  let opfsAccess = 0;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { storage: { getDirectory: async () => { opfsAccess++; throw Error('Unexpected OPFS access'); } } },
  });
  const archive = await inspect();
  await api.previewIndexedDBImport(archive.payload);
  assert.equal(opfsAccess, 0);
  assert.equal(await api.repositoryDb.episodes.count(), 0);
  assert.deepEqual(archive.media, { packaged: 1, embedded: 0, external: 1, local: 1, missing: 0 });
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete globalThis.navigator;
  const restored = await archive.materialize();
  assert.equal(restored.stores.episodes[0].shots[0].interval.videoUrl, 'data:video/mp4;base64,AQID');
});
