import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Plus, Link2, Loader2, Search, X } from 'lucide-react';
import { useProjectContext } from '../../contexts/ProjectContext';
import { useAlert } from '../GlobalAlert';
import type { AssetLibraryItem, Character, Scene, Prop, SeriesProject } from '../../core/types';
import { appendToProjectLibrary, convertImageToBase64, getAllAssetLibraryItems } from '../../services/workspaceRepository';
import { applyLibraryItemToSeriesProject } from '../../services/assetLibraryService';
import { getProjectAssetCatalog } from '../../services/projectOverviewStats';
import { getDefaultEpisodeTitle, isDefaultEpisodeTitle } from '../../services/projectNaming';
import { readProjectPosition } from '../../services/workspacePosition';
import AssetLibraryEditorCard, {
  getAssetIcon, getAssetSubtitle, getAssetTitle, matchesAsset, type LibraryAsset, type LibraryAssetType,
} from './AssetLibraryEditorCard';
import ExistingAssetPicker from './ExistingAssetPicker';
import LazyImage from '../LazyImage';
import { SkeletonCard } from '../ui';

type AddMode = 'manual' | 'episode' | 'global';

const TABS: Array<{ key: LibraryAssetType; label: string }> = [
  { key: 'character', label: '角色' },
  { key: 'scene', label: '场景' },
  { key: 'prop', label: '道具' },
];

const isValidTab = (value: string | null): value is LibraryAssetType =>
  value === 'character' || value === 'scene' || value === 'prop';

const createId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const formFieldClass = 'w-full min-w-0 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]';

const CharacterLibraryPage: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useTranslation('characterLibrary');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const [searchParams, setSearchParams] = useSearchParams();
  const { showAlert } = useAlert();
  const {
    project,
    loading,
    allEpisodes,
    allSeries,
    shareAssets,
    updateProjectState,
    updateCharacterInLibrary,
    removeCharacterFromLibrary,
    updateSceneInLibrary,
    removeSceneFromLibrary,
    updatePropInLibrary,
    removePropFromLibrary,
  } = useProjectContext();

  const [searchQuery, setSearchQuery] = useState('');
  const tab = searchParams.get('tab');
  const activeTab = isValidTab(tab) ? tab : 'character';
  const showAddModal = isValidTab(tab) && searchParams.get('create') === '1';
  const fromOverview = searchParams.get('from') === 'overview';
  const [saving, setSaving] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [newCharacterForm, setNewCharacterForm] = useState({ name: '', gender: '', age: '', personality: '' });
  const [newSceneForm, setNewSceneForm] = useState({ location: '', time: '', atmosphere: '' });
  const [newPropForm, setNewPropForm] = useState({ name: '', category: '', description: '' });

  const [mode, setMode] = useState<AddMode>('manual');
  const [selected, setSelected] = useState(new Set<string>());
  const [globalItems, setGlobalItems] = useState<AssetLibraryItem[] | null>(null);
  const [globalError, setGlobalError] = useState(false);
  const catalog = useMemo(() => project && getProjectAssetCatalog(project, allEpisodes), [project, allEpisodes]);
  const localOptions = useMemo(() => {
    const seriesNames = new Map(allSeries.map(series => [series.id, series.title]));
    return (catalog?.[activeTab].local || []).map(({ episode, asset }) => ({
      key: JSON.stringify([episode.id, asset.id]),
      episodeId: episode.id,
      asset,
      source: [seriesNames.get(episode.seriesId), getDefaultEpisodeTitle(episode.episodeNumber),
        !isDefaultEpisodeTitle(episode.title) && episode.title].filter(Boolean).join(' · '),
    }));
  }, [catalog, activeTab, allSeries, t]);

  useEffect(() => {
    if (!showAddModal || mode !== 'global') return;
    let cancelled = false;
    setGlobalError(false);
    setGlobalItems(null);
    getAllAssetLibraryItems().then(items => {
      if (!cancelled) setGlobalItems(items.filter(item => item.type === activeTab));
    }).catch(() => { if (!cancelled) setGlobalError(true); });
    return () => { cancelled = true; };
  }, [showAddModal, mode, activeTab]);

  if (loading || !project || !catalog) {
    return (
      <div className="min-h-screen bg-[var(--bg-base)] px-6 py-10 md:px-10" role="status" aria-live="polite" aria-busy="true">
        <span className="sr-only">{tt('加载中…')}</span>
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="animate-pulse space-y-3 motion-reduce:animate-none">
            <div className="h-7 w-56 rounded-lg bg-[var(--bg-elevated)]" />
            <div className="h-4 w-80 rounded bg-[var(--bg-elevated)]" />
          </div>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <SkeletonCard key={index} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const { shared, episodeCounts } = catalog[activeTab];
  const label = TABS.find(tab => tab.key === activeTab)!.label;
  const Icon = getAssetIcon(activeTab);
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredShared = shared.filter(asset => matchesAsset(activeTab, asset, normalizedQuery));
  const filteredLocal = localOptions.filter(({ asset, source }) => matchesAsset(activeTab, asset, normalizedQuery, source));
  const count = filteredShared.length + filteredLocal.length;
  const removeAsset = { character: removeCharacterFromLibrary, scene: removeSceneFromLibrary, prop: removePropFromLibrary }[activeTab];

  const position = !fromOverview && readProjectPosition(project.id);
  const returnEpisode = position && allEpisodes.find(ep => ep.projectId === project.id && ep.id === position.episodeId);
  const returnToOverview = () => navigate(`/project/${project.id}#resource-${activeTab}`, { replace: true });
  const changeMode = (nextMode: AddMode, initialKey?: string) => {
    setMode(nextMode);
    setSelected(new Set(initialKey ? [initialKey] : []));
    setGlobalItems(null);
  };
  const switchTab = (nextTab: LibraryAssetType, create = false, initialKey?: string) => {
    changeMode(initialKey ? 'episode' : 'manual', initialKey);
    if (activeTab !== nextTab) setSearchQuery('');
    const nextSearch = new URLSearchParams(searchParams);
    nextSearch.set('tab', nextTab);
    if (create) nextSearch.set('create', '1');
    else nextSearch.delete('create');
    setSearchParams(nextSearch, { replace: true });
  };

  const confirmDeleteAsset = (
    assetTypeLabel: string,
    assetName: string,
    refCount: number,
    onConfirm: () => void
  ) => {
    const msg =
      refCount > 0
        ? tt('{{assetType}}“{{assetName}}”已被 {{refCount}} 集引用，删除后各集中的引用副本将变为独立{{assetType}}。确定删除？', {
            assetType: tt(assetTypeLabel),
            assetName,
            refCount,
          })
        : tt('确定删除项目{{assetType}}“{{assetName}}”吗？', {
            assetType: tt(assetTypeLabel),
            assetName,
          });
    showAlert(msg, { type: 'warning', showCancel: true, onConfirm });
  };

  const uploadAssetImage = async <T extends Character | Scene | Prop>(
    asset: T,
    updater: (nextAsset: T) => void,
    file: File
  ) => {
    try {
      const base64 = await convertImageToBase64(file);
      updater({ ...asset, referenceImage: base64, status: 'completed' as const });
    } catch (error) {
      showAlert(
        tt('上传失败: {{message}}', {
          message: error instanceof Error ? error.message : tt('未知错误'),
        }),
        { type: 'error' }
      );
    }
  };

  const handleSaveAsset = (asset: LibraryAsset) => {
    if (activeTab === 'character') {
      updateCharacterInLibrary(asset as Character);
      return;
    }
    if (activeTab === 'scene') {
      updateSceneInLibrary(asset as Scene);
      return;
    }
    updatePropInLibrary(asset as Prop);
  };

  const requiredValue = activeTab === 'character' ? newCharacterForm.name : activeTab === 'scene' ? newSceneForm.location : newPropForm.name;
  const canAdd = mode === 'manual' ? !!requiredValue.trim() : selected.size > 0;
  const addToProject = async () => {
    if (mode === 'episode') {
      const sources = localOptions.filter(item => selected.has(item.key))
        .map(({ episodeId, asset }) => ({ episodeId, assetId: asset.id }));
      if (sources.length !== selected.size) throw new Error(tt('existing.changed'));
      await shareAssets(activeTab, sources);
      return;
    }
    if (mode === 'global') {
      const items = (globalItems || []).filter(item => selected.has(item.id));
      if (items.length !== selected.size) throw new Error(tt('existing.changed'));
      const next = await appendToProjectLibrary(project.id, latest => items.reduce(applyLibraryItemToSeriesProject, latest));
      updateProjectState(next);
      return;
    }
    let append: (latest: SeriesProject) => Partial<SeriesProject>;
    if (activeTab === 'character') {
      const nextCharacter: Character = {
        id: createId('char'),
        name: newCharacterForm.name.trim(),
        gender: newCharacterForm.gender.trim() || tt('未知'),
        age: newCharacterForm.age.trim() || tt('未知'),
        personality: newCharacterForm.personality.trim(),
        visualPrompt: '',
        coreFeatures: '',
        variations: [],
        version: 1,
      };
      append = latest => ({ characterLibrary: [...(latest.characterLibrary || []), nextCharacter] });
    } else if (activeTab === 'scene') {
      const nextScene: Scene = {
        id: createId('scene'),
        location: newSceneForm.location.trim(),
        time: newSceneForm.time.trim() || tt('未知时间'),
        atmosphere: newSceneForm.atmosphere.trim() || tt('常规'),
        visualPrompt: '',
        version: 1,
      };
      append = latest => ({ sceneLibrary: [...(latest.sceneLibrary || []), nextScene] });
    } else {
      const nextProp: Prop = {
        id: createId('prop'),
        name: newPropForm.name.trim(),
        category: newPropForm.category.trim() || tt('其他'),
        description: newPropForm.description.trim(),
        visualPrompt: '',
        version: 1,
      };
      append = latest => ({ propLibrary: [...(latest.propLibrary || []), nextProp] });
    }

    updateProjectState(await appendToProjectLibrary(project.id, append));
  };

  const handleAddAsset = async (goBack: boolean) => {
    if (saving || !canAdd) return;
    setSaving(true);
    try {
      // Returning to the overview mounts a new project provider, so persist before navigating.
      await addToProject();
      if (activeTab === 'character') setNewCharacterForm({ name: '', gender: '', age: '', personality: '' });
      if (activeTab === 'scene') setNewSceneForm({ location: '', time: '', atmosphere: '' });
      if (activeTab === 'prop') setNewPropForm({ name: '', category: '', description: '' });
      setSearchQuery('');
      if (goBack) returnToOverview();
      else switchTab(activeTab);
    } catch (error) {
      showAlert(tt('manual.saveError', { message: error instanceof Error ? error.message : tt('未知错误') }), { type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const modes = [
    { key: 'manual', label: tt(`existing.create.${activeTab}`) },
    { key: 'episode', label: `${tt(`existing.reuse.${activeTab}`)} (${localOptions.length})` },
    { key: 'global', label: tt('existing.global') },
  ] as const;

  return (
    <div className="min-h-screen bg-[var(--bg-base)] text-[var(--text-secondary)] px-4 py-6 md:px-10 md:py-8 font-sans">
      <div className="max-w-7xl mx-auto" inert={showAddModal || !!previewImage}>
        <header className="mb-8 border-b border-[var(--border-subtle)] pb-6">
          <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[var(--text-tertiary)]">
            <button onClick={returnToOverview} className="group flex items-center gap-1 py-2 hover:text-[var(--text-primary)]">
              <ChevronLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
              {tt('返回项目概览')}
            </button>
            {returnEpisode && (
              <button onClick={() => navigate(`/project/${project.id}/episode/${returnEpisode.id}`, { replace: true })} className="py-2 hover:text-[var(--text-primary)]">
                {tt('manual.returnEpisode', { title: returnEpisode.title })}
              </button>
            )}
          </div>
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-light text-[var(--text-primary)] tracking-tight flex items-center gap-3">
                <Icon className="w-6 h-6 text-[var(--accent-text)]" />
                {tt('项目资源')}
              </h1>
              <p className="text-xs text-[var(--text-muted)] mt-2 font-mono">
                {project.title} · {tt('当前项目内：角色 {{characters}} · 场景 {{scenes}} · 道具 {{props}}', {
                  characters: catalog.character.stats.total,
                  scenes: catalog.scene.stats.total,
                  props: catalog.prop.stats.total,
                })}
              </p>
            </div>
            <button
              onClick={() => switchTab(activeTab, true)}
              className="flex items-center gap-2 rounded-xl px-5 py-3 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] transition-colors text-sm font-medium"
            >
              <Plus className="w-4 h-4" />
              {tt(`添加${label}`)}
            </button>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-3 mb-6">
          <div className="flex flex-wrap rounded-lg overflow-hidden border border-[var(--border-primary)]">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                aria-pressed={activeTab === tab.key}
                onClick={() => switchTab(tab.key)}
                className={`px-3 py-2 text-sm font-medium transition-colors ${
                  activeTab === tab.key
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tt(tab.label)} ({catalog[tab.key].stats.total})
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[260px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label={tt(`搜索${label}...`)}
              placeholder={tt(`搜索${label}...`)}
              className="w-full pl-9 pr-3 py-2 bg-[var(--bg-primary)] border border-[var(--border-primary)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--border-secondary)] rounded"
            />
          </div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('{{count}} items', { count })}</div>
        </div>

        {count === 0 && (
          <div className="rounded-xl border border-dashed border-[var(--border-primary)] p-12 text-center text-[var(--text-muted)]">
            <Icon className="mx-auto mb-4 h-10 w-10 opacity-30" />
            <p className="text-sm">{normalizedQuery ? tt(`未找到匹配${label}`) : tt(`当前项目内暂无${label}`)}</p>
            {!normalizedQuery && <p className="mt-2 text-xs">{tt('existing.emptyHint')}</p>}
          </div>
        )}
        {filteredShared.length > 0 && (
          <section className="mb-8">
            <h2 className="mb-3 text-base font-medium text-[var(--text-primary)]">{tt('existing.shared')} · {filteredShared.length}</h2>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredShared.map(asset => {
                const refs = episodeCounts.get(asset.id) || 0;
                return (
                  <AssetLibraryEditorCard
                    key={`${activeTab}:${asset.id}`}
                    type={activeTab}
                    asset={asset}
                    refCount={refs}
                    onSave={handleSaveAsset}
                    onDelete={() => confirmDeleteAsset(label, getAssetTitle(activeTab, asset), refs, () => removeAsset(asset.id))}
                    onUploadImage={file => uploadAssetImage(asset, handleSaveAsset, file)}
                    onPreviewImage={setPreviewImage}
                  />
                );
              })}
            </div>
          </section>
        )}
        {filteredLocal.length > 0 && (
          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">{tt('existing.local')} · {filteredLocal.length}</h2>
            <p className="mb-4 mt-1 text-sm text-[var(--text-tertiary)]">{tt('existing.hint')}</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredLocal.map(({ key, asset, source }) => {
                const title = getAssetTitle(activeTab, asset);
                return (
                  <article key={key} className="overflow-hidden rounded-xl border border-[var(--border-primary)] bg-[var(--bg-primary)]">
                    {asset.referenceImage ? (
                      <button type="button" onClick={() => setPreviewImage(asset.referenceImage)}
                        className="block aspect-video w-full cursor-zoom-in bg-[var(--bg-elevated)]">
                        <LazyImage src={asset.referenceImage} alt={title} className="h-full w-full object-contain" />
                      </button>
                    ) : (
                      <div className="grid aspect-video place-items-center bg-[var(--bg-elevated)] text-[var(--text-muted)]"><Icon className="h-8 w-8 opacity-40" /></div>
                    )}
                    <div className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate font-medium text-[var(--text-primary)]" title={title}>{title}</h3>
                        <span className="truncate text-xs text-[var(--text-tertiary)]">{getAssetSubtitle(activeTab, asset)}</span>
                      </div>
                      <p className="mt-1 truncate text-sm text-[var(--text-tertiary)]" title={source}>{source}</p>
                      <button type="button" onClick={() => switchTab(activeTab, true, key)}
                        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-primary)] px-3 py-2 text-sm hover:bg-[var(--bg-hover)]">
                        <Link2 aria-hidden className="h-4 w-4" />{tt('existing.share')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay-light)] p-4 backdrop-blur-sm" onClick={() => !saving && switchTab(activeTab)}>
          <form
            role="dialog"
            aria-modal="true"
            aria-label={tt(`添加项目${label}`)}
            tabIndex={-1}
            className="max-h-[calc(100dvh-2rem)] overflow-y-auto w-full max-w-lg rounded-2xl bg-[var(--bg-primary)] border border-[var(--border-primary)] p-5 outline-none shadow-xl"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (!saving && e.key === 'Escape') switchTab(activeTab); }}
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddAsset(fromOverview);
            }}
          >
            <h3 className="text-lg font-medium text-[var(--text-primary)]">
              {tt(`添加项目${label}`)}
            </h3>
            <fieldset disabled={saving} className="min-w-0">
              <div className="my-4 flex flex-wrap gap-1 rounded-lg bg-[var(--bg-elevated)] p-1">
                {modes.map(item => (
                  <button type="button" key={item.key} aria-pressed={mode === item.key}
                    onClick={() => { if (item.key !== mode) changeMode(item.key); }}
                    className={`flex-1 whitespace-nowrap rounded-md px-2 py-2 text-sm ${mode === item.key
                      ? 'bg-[var(--bg-primary)] font-medium text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'}`}>
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="mb-4 text-sm leading-6 text-[var(--text-tertiary)]">
                {tt(mode === 'manual' ? 'manual.scope' : mode === 'episode' ? 'existing.scope' : 'existing.globalScope')}
              </p>
              {mode === 'episode' && (
                <ExistingAssetPicker type={activeTab} options={localOptions} selected={selected} onChange={setSelected}
                  emptyText={tt('existing.emptyLocal')} />
              )}
              {mode === 'global' && (globalItems ? (
                <ExistingAssetPicker type={activeTab} selected={selected} onChange={setSelected}
                  options={globalItems.map(item => ({ key: item.id, asset: item.data, source: item.projectName || tt('existing.global') }))}
                  emptyText={tt('existing.emptyGlobal')} />
              ) : (
                <p role="status" className="p-4 text-center text-sm">{tt(globalError ? 'existing.loadError' : '加载中…')}</p>
              ))}
              {mode === 'manual' && activeTab === 'character' && (
                <div className="space-y-3">
                  <input
                    required
                    aria-label={tt('角色名称')}
                    value={newCharacterForm.name}
                    onChange={(e) => setNewCharacterForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder={tt('角色名称 *')}
                    className={formFieldClass}
                    autoFocus
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      value={newCharacterForm.gender}
                      onChange={(e) => setNewCharacterForm((prev) => ({ ...prev, gender: e.target.value }))}
                      placeholder={tt('性别')}
                      aria-label={tt('性别')}
                      className={formFieldClass}
                    />
                    <input
                      value={newCharacterForm.age}
                      onChange={(e) => setNewCharacterForm((prev) => ({ ...prev, age: e.target.value }))}
                      placeholder={tt('年龄')}
                      aria-label={tt('年龄')}
                      className={formFieldClass}
                    />
                  </div>
                  <textarea
                    value={newCharacterForm.personality}
                    onChange={(e) => setNewCharacterForm((prev) => ({ ...prev, personality: e.target.value }))}
                    placeholder={tt('性格描述')}
                    rows={2}
                    aria-label={tt('性格描述')}
                    className={formFieldClass}
                  />
                </div>
              )}

              {mode === 'manual' && activeTab === 'scene' && (
                <div className="space-y-3">
                  <input
                    required
                    aria-label={tt('场景地点')}
                    value={newSceneForm.location}
                    onChange={(e) => setNewSceneForm((prev) => ({ ...prev, location: e.target.value }))}
                    placeholder={tt('场景地点 *')}
                    className={formFieldClass}
                    autoFocus
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      value={newSceneForm.time}
                      onChange={(e) => setNewSceneForm((prev) => ({ ...prev, time: e.target.value }))}
                      placeholder={tt('时间')}
                      aria-label={tt('时间')}
                      className={formFieldClass}
                    />
                    <input
                      value={newSceneForm.atmosphere}
                      onChange={(e) => setNewSceneForm((prev) => ({ ...prev, atmosphere: e.target.value }))}
                      placeholder={tt('氛围')}
                      aria-label={tt('氛围')}
                      className={formFieldClass}
                    />
                  </div>
                </div>
              )}

              {mode === 'manual' && activeTab === 'prop' && (
                <div className="space-y-3">
                  <input
                    required
                    aria-label={tt('道具名称')}
                    value={newPropForm.name}
                    onChange={(e) => setNewPropForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder={tt('道具名称 *')}
                    className={formFieldClass}
                    autoFocus
                  />
                  <input
                    value={newPropForm.category}
                    onChange={(e) => setNewPropForm((prev) => ({ ...prev, category: e.target.value }))}
                    placeholder={tt('道具分类')}
                    aria-label={tt('道具分类')}
                    className={formFieldClass}
                  />
                  <textarea
                    value={newPropForm.description}
                    onChange={(e) => setNewPropForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder={tt('道具描述')}
                    rows={2}
                    aria-label={tt('道具描述')}
                    className={formFieldClass}
                  />
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 mt-5 text-sm">
                <button
                  type="button"
                  onClick={() => switchTab(activeTab)}
                  className="rounded-lg px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  {tt('取消')}
                </button>
                {fromOverview && (
                  <button
                    type="button"
                    disabled={!canAdd}
                    onClick={() => void handleAddAsset(false)}
                    className="rounded-lg px-3 py-2 border border-[var(--border-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  >
                    {tt('manual.addAndStay')}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!canAdd || saving}
                  className="inline-flex items-center gap-2 rounded-lg px-4 py-2 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
                >
                  {saving && <Loader2 aria-hidden className="w-4 h-4 animate-spin" />}
                  {fromOverview ? tt('manual.addAndReturn') : tt('添加')}
                </button>
              </div>
            </fieldset>
          </form>
        </div>
      )}

      {previewImage && (
        <div role="dialog" aria-modal="true" aria-label={tt('common:preview.previewAlt')}
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-[var(--overlay-full)] p-6"
          onKeyDown={e => { if (e.key === 'Escape') setPreviewImage(null); }} onClick={() => setPreviewImage(null)}>
          <button type="button" autoFocus aria-label={tt('common:actions.close')} className="absolute right-5 top-5 p-2 text-[var(--overlay-foreground)]">
            <X className="h-6 w-6" />
          </button>
          <img src={previewImage} alt={tt('common:preview.previewAlt')} className="max-w-[90vw] max-h-[90vh] object-contain" />
        </div>
      )}
    </div>
  );
};

export default CharacterLibraryPage;
