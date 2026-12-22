import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { compileFunction } from 'node:vm';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';

const require = createRequire(import.meta.url);
const { createElement: h, StrictMode } = require('react');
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
const requests = [];
globalThis.fetch = async (path) => {
  requests.push(path);
  assert.match(path, /^\/showcase\/dragon-girl(?:-poster\.jpg|\.mp4)$/);
  return new Response(await readFile(new URL('../public' + path, import.meta.url)), {
    headers: { 'content-type': path.endsWith('.jpg') ? 'image/jpeg' : 'video/mp4' },
  });
};
globalThis.FileReader = class {
  async readAsDataURL(blob) {
    this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;
    this.onloadend();
  }
};

// Exercise the actual routes, UI and repository without invoking model services or a browser.
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'ts',
    contents: `
      export { default as Hub } from './components/ProjectHub';
      export { default as Onboarding } from './components/Onboarding';
      export * from './services/workspaceRepository';
      export * from './services/workspacePosition';
      export { repositoryDb } from './services/workspaceDatabase';
    `,
  },
  write: false, bundle: true, format: 'cjs', platform: 'node', packages: 'external',
  loader: { '.jpg': 'empty', '.png': 'empty' }, define: { 'import.meta.env': '{}' },
  plugins: [{
    name: 'first-use-boundaries',
    setup(builder) {
      builder.onResolve({ filter: /\/(ThemeContext|GlobalAlert|LanguageSwitcher|aiService)$/ }, ({ path }) =>
        ({ path, namespace: 'test-boundary' }));
      builder.onLoad({ filter: /.*/, namespace: 'test-boundary' }, () => ({
        contents: `export const useTheme = () => ({ theme: 'light', toggleTheme() {} });
          export const useAlert = () => ({ showAlert() { throw Error('Unexpected alert') } });
          export const verifyApiKey = () => { throw Error('Unexpected verification') };
          export default () => null;`,
      }));
    },
  }],
});
const module = { exports: {} };
compileFunction(bundle.outputFiles[0].text, ['module', 'exports', 'require'])(module, module.exports, require);
const api = module.exports;

function Location() {
  const { pathname, search } = useLocation();
  return h('route-probe', { path: pathname + search });
}
const workspace = (search, canStart = true) => h(StrictMode, {}, h(MemoryRouter, { initialEntries: ['/workspace' + search] },
  h(Location), h(Routes, {},
    h(Route, { path: '/workspace', element: h(api.Hub, { canStart }) }),
    h(Route, { path: '*', element: h('editor-probe') }),
  ),
));
let renderer;
const mount = async element => act(async () => { renderer = create(element); });
const unmount = async () => act(async () => { renderer.unmount(); });
const find = type => renderer.root.findAllByType(type);
const path = () => find('route-probe')[0].props.path;
const text = node => typeof node === 'string' ? node : node.children.map(text).join('');
const waitFor = async predicate => {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for first-use state');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
};
const submitTwice = async () => {
  const { onSubmit } = find('form')[0].props;
  await act(async () => {
    onSubmit({ preventDefault() {} });
    onSubmit({ preventDefault() {} });
  });
  await waitFor(() => path().startsWith('/project/'));
};

try {
  for (const [option, label] of [['script', '从剧本开始'], ['example', '看看示例项目'], ['create', '创建我的第一部短剧'], [null, '跳过引导']]) {
    const choices = [];
    let closed = 0;
    await mount(h(MemoryRouter, {}, h(api.Onboarding, { onComplete: () => closed++, onQuickStart: next => choices.push(next) })));
    const choose = find('button').find(node => text(node).includes(label)).props.onClick;
    await act(async () => { choose(); choose(); });
    assert.deepEqual(choices, option ? [option] : []);
    assert.equal(closed, 1);
    await unmount();
  }
  console.log('PASS three distinct onboarding choices, skip, repeated clicks');

  const listeners = new Set();
  let closed = false;
  let restored = false;
  globalThis.document = {
    activeElement: { focus() { restored = true; } },
    addEventListener(event, listener) { if (event === 'keydown') listeners.add(listener); },
    removeEventListener(event, listener) { if (event === 'keydown') listeners.delete(listener); },
  };
  await mount(h(MemoryRouter, {}, h(api.Onboarding, { onComplete: () => { closed = true; } })));
  await act(async () => { find('button').find(node => text(node).includes('配置生成服务')).props.onClick(); });
  const footer = text(find('footer')[0]);
  for (const label of ['稍后配置', '体验示例', '验证并继续']) assert.ok(footer.includes(label));
  restored = false;
  await act(async () => { listeners.forEach(listener => listener({ key: 'Escape', preventDefault() {} })); });
  assert.equal(closed, true);
  await unmount();
  assert.equal(restored, true);
  delete globalThis.document;
  console.log('PASS optional setup has accessible exits and restores focus on escape');

  await mount(workspace('?start=script', false));
  await waitFor(() => text(find('main')[0]).includes('从备份恢复'));
  assert.equal(find('input').some(input => input.props.type === 'search'), false);
  assert.equal(find('form').length, 0);
  assert.equal((await api.getAllSeriesProjects()).length, 0);
  await act(async () => renderer.update(workspace('?start=script', true)));
  await waitFor(() => path().startsWith('/project/'));
  const [draft] = await api.getAllSeriesProjects();
  const [episode] = await api.getEpisodesByProject(draft.id);
  assert.equal(path(), `/project/${draft.id}/episode/${episode.id}?focus=script`);
  assert.equal(episode.rawScript, '');
  assert.equal(episode.stage, 'script');
  assert.equal((await api.getAllSeriesProjects()).length, 1);
  await unmount();
  console.log('PASS no write before consent, one draft under Strict Mode, empty library and script route');

  await mount(workspace('?start=create'));
  await act(async () => {
    find('input').find(node => node.props.type === 'text').props.onChange({ target: { value: '  测试片  ' } });
    find('input').find(node => node.props.value === '9:16').props.onChange();
  });
  await act(async () => { assert.equal((await api.getAllSeriesProjects()).length, 1); });
  await submitTwice();
  const named = await api.loadSeriesProject(path().split('/').at(-1));
  assert.equal(named.title, '测试片');
  assert.equal(named.aspectRatio, '9:16');
  assert.equal((await api.getEpisodesByProject(named.id))[0].aspectRatio, '9:16');
  assert.equal((await api.getAllSeriesProjects()).length, 2);
  await unmount();
  console.log('PASS title and aspect are saved together once, only after submit');

  await mount(workspace('?start=example'));
  assert.equal(find('video')[0].props.autoPlay, undefined);
  assert.equal(requests.length, 0);
  await act(async () => { assert.equal((await api.getAllSeriesProjects()).length, 2); });
  await submitTwice();
  const example = await api.loadEpisode(path().split('/').at(-1));
  assert.ok(example.rawScript.includes('霜龙') && example.scriptData.storyboardDrafts.length);
  assert.match(example.shots[0].keyframes[0].imageUrl, /^data:image\/jpeg;base64,/);
  assert.match(example.shots[0].interval.videoUrl, /^data:video\/mp4;base64,/);
  assert.equal(api.readShotPosition(example.id).shotId, example.shots[0].id);
  assert.equal(requests.length, 2);
  assert.equal((await api.getAllSeriesProjects()).length, 3);
  await unmount();
  console.log('PASS manual sample preview and a persistent offline copy with real media, no generation calls');

  episode.shots = ['a', 'b', 'c'].map(id => ({ id, sceneId: 'scene', actionSummary: id, characters: [], keyframes: [] }));
  episode.shots[2].interval = { status: 'failed' };
  await api.saveEpisode(episode);
  api.saveProjectPosition(episode);
  api.saveShotPosition(episode.id, { shotId: 'c', index: 0 });
  const newer = api.createNewEpisode(draft.id, episode.seriesId, 2);
  await api.saveEpisode(newer);
  const links = () => find('a').filter(node => node.props.href?.startsWith(`/project/${draft.id}`));
  await mount(workspace(''));
  await waitFor(() => links().some(link => text(link).includes('镜头 003')));
  assert.ok(links().some(link => link.props.href.endsWith(episode.id) && text(link).includes('视频生成失败')));
  assert.ok(links().some(link => link.props.href === `/project/${draft.id}` && text(link) === '项目概览'));
  await unmount();
  await api.deleteEpisode(episode.id);
  await mount(workspace(''));
  await waitFor(() => text(find('main')[0]).includes('上次编辑的剧集已移除'));
  assert.ok(!links().some(link => link.props.href.includes('/episode/')));
  await unmount();
  console.log('PASS resume by stored episode and reordered shot ID; deleted episode cannot silently open another');
} finally {
  api.repositoryDb.close();
}
