import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Film, Search, X } from 'lucide-react';
import { WorkspaceEpisode, PromptVersion } from '../../core/types';
import { PromptCategory, EditingPrompt } from './constants';
import { 
  savePromptEdit, 
  rollbackPromptEdit,
  getPromptVersionsForEdit,
  filterCharacters, 
  filterScenes, 
  filterProps,
  filterShots 
} from './utils';
import CharacterSection from './CharacterSection';
import SceneSection from './SceneSection';
import PropSection from './PropSection';
import KeyframeSection from './KeyframeSection';
import TemplateSection from './TemplateSection';
import { readShotPosition } from '../../services/workspacePosition';
import { findSceneByIdCompat, getShotDisplayKey } from '../../services/storyboardIdUtils';
import {
  PromptTemplatePath,
  resolvePromptTemplateConfig,
  searchPromptTemplateFields,
} from '../../services/promptTemplateService';

interface Props {
  project: WorkspaceEpisode;
  selectedShotId?: string;
  onOpenShot: (shotId: string) => void;
  updateProject: (updates: Partial<WorkspaceEpisode> | ((prev: WorkspaceEpisode) => WorkspaceEpisode)) => void;
}

type SectionKey = 'templates' | 'characters' | 'scenes' | 'props' | 'shots';

const SECTION_KEYS: SectionKey[] = ['templates', 'characters', 'scenes', 'props', 'shots'];

const StagePrompts: React.FC<Props> = ({ project, updateProject, selectedShotId, onOpenShot }) => {
  const { t } = useTranslation('stagePrompts');
  const [shotId, setShotId] = useState(selectedShotId);
  const index = project.shots.findIndex(shot => shot.id === shotId);
  const target = project.shots[index];
  const number = target ? getShotDisplayKey(target.id, index) : '';
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<PromptCategory>(target ? 'keyframes' : 'all');
  const [editingPrompt, setEditingPrompt] = useState<EditingPrompt>(null);
  const [expandedSections, setExpandedSections] = useState<Set<SectionKey>>(
    new Set<SectionKey>(SECTION_KEYS)
  );
  const templateConfig = useMemo(
    () => resolvePromptTemplateConfig(project.promptTemplateOverrides),
    [project.promptTemplateOverrides]
  );
  const variablesFor = (shot?: WorkspaceEpisode['shots'][number]) => ({
    lang: project.language, language: project.language, visualStyle: project.visualStyle,
    aspectRatio: project.aspectRatio, targetDuration: project.targetDuration,
    actionSummary: shot?.actionSummary, cameraMovement: shot?.cameraMovement, shotSize: shot?.shotSize,
    dialogue: shot?.dialogue, duration: shot?.interval?.duration,
    sceneLocation: shot && findSceneByIdCompat(project.scriptData?.scenes, shot.sceneId)?.location,
  });
  const previewShot = useMemo(() => {
    const last = readShotPosition(project.id);
    return target ?? project.shots.find(item => item.id === last?.shotId) ?? project.shots[0];
  }, [project.id, project.shots, target]);

  const toggleSection = (section: SectionKey) => {
    const newExpanded = new Set(expandedSections);
    if (newExpanded.has(section)) {
      newExpanded.delete(section);
    } else {
      newExpanded.add(section);
    }
    setExpandedSections(newExpanded);
  };

  const handleStartEdit = (
    type: 'character' | 'character-variation' | 'scene' | 'prop' | 'keyframe' | 'video',
    id: string,
    currentValue: string,
    variationId?: string,
    shotId?: string
  ) => {
    setEditingPrompt({ type, id, value: currentValue, variationId, shotId });
  };

  const handleSaveEdit = () => {
    if (!editingPrompt) return;

    updateProject((prev: WorkspaceEpisode) => savePromptEdit(prev, editingPrompt));
    setEditingPrompt(null);
  };

  const handleCancelEdit = () => {
    setEditingPrompt(null);
  };

  const handlePromptChange = (value: string) => {
    if (editingPrompt) {
      setEditingPrompt({ ...editingPrompt, value });
    }
  };

  const editingVersions: PromptVersion[] = getPromptVersionsForEdit(project, editingPrompt);

  const handleRollbackVersion = (versionId: string) => {
    if (!editingPrompt) return;
    const { project: nextProject, restoredPrompt } = rollbackPromptEdit(
      project,
      {
        type: editingPrompt.type,
        id: editingPrompt.id,
        variationId: editingPrompt.variationId,
        shotId: editingPrompt.shotId,
      },
      versionId
    );
    if (!restoredPrompt) return;
    updateProject(nextProject);
    setEditingPrompt({ ...editingPrompt, value: restoredPrompt });
  };

  const setAllSectionsExpanded = (expanded: boolean) => {
    setExpandedSections(expanded ? new Set<SectionKey>(SECTION_KEYS) : new Set<SectionKey>());
  };

  // Search first, then apply category filter
  const searchedTemplateFields = useMemo(
    () => searchPromptTemplateFields(templateConfig, searchQuery),
    [templateConfig, searchQuery]
  );
  const searchedCharacters = filterCharacters(project.scriptData?.characters || [], searchQuery);
  const searchedScenes = filterScenes(project.scriptData?.scenes || [], searchQuery);
  const searchedProps = filterProps(project.scriptData?.props || [], searchQuery);
  const searchedShots = filterShots(project.shots, searchQuery).filter(shot => !target || shot === target);

  const filteredTemplateFields = category === 'all' || category === 'templates'
    ? searchedTemplateFields
    : [];

  const filteredCharacters = category === 'all' || category === 'characters'
    ? searchedCharacters
    : [];

  const filteredScenes = category === 'all' || category === 'scenes'
    ? searchedScenes
    : [];

  const filteredProps = category === 'all' || category === 'props'
    ? searchedProps
    : [];

  const filteredShots = category === 'all' || category === 'keyframes'
    ? searchedShots
    : [];

  const totalCharacters = project.scriptData?.characters.length || 0;
  const totalScenes = project.scriptData?.scenes.length || 0;
  const totalProps = project.scriptData?.props.length || 0;
  const totalShots = project.shots.length || 0;
  const totalTemplates = searchPromptTemplateFields(templateConfig, '').length;
  const totalItems = totalTemplates + totalCharacters + totalScenes + totalProps + totalShots;
  const visibleItems =
    filteredTemplateFields.length +
    filteredCharacters.length +
    filteredScenes.length +
    filteredProps.length +
    filteredShots.length;
  const hasNoData = totalItems === 0;
  const hasFilteredResults = visibleItems > 0;
  const categoryLabels: Record<PromptCategory, string> = {
    all: t('categories.all'),
    templates: t('categories.templates'),
    characters: t('categories.characters'),
    scenes: t('categories.scenes'),
    props: t('categories.props'),
    keyframes: t('categories.keyframes'),
  };

  const categoryCounts: Record<PromptCategory, number> = {
    all: searchedTemplateFields.length + searchedCharacters.length + searchedScenes.length + searchedProps.length + searchedShots.length,
    templates: searchedTemplateFields.length,
    characters: searchedCharacters.length,
    scenes: searchedScenes.length,
    props: searchedProps.length,
    keyframes: searchedShots.length,
  };
  const categoryOptions: PromptCategory[] = ['all', 'templates', 'characters', 'scenes', 'props', 'keyframes'];
  const editingCategoryLabel = editingPrompt
    ? (() => {
        switch (editingPrompt.type) {
          case 'character':
          case 'character-variation':
            return categoryLabels.characters;
          case 'scene':
            return categoryLabels.scenes;
          case 'prop':
            return categoryLabels.props;
          case 'keyframe':
          case 'video':
            return categoryLabels.keyframes;
          default:
            return categoryLabels.all;
        }
      })()
    : null;

  return (
    <div className="h-full bg-[var(--bg-secondary)] flex flex-col">
      {/* Header */}
      <div className="border-b border-[var(--border-primary)] bg-[var(--bg-base)]/85 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-5 py-4 space-y-3 max-h-[42dvh] overflow-auto">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[var(--text-primary)] mb-1">{t('page.title')}</h1>
              {target ? <div className="flex flex-wrap items-center gap-4 text-sm">
                <span>{t('review.scope', { number })}</span>
                <button type="button" className="text-[var(--accent-text)] underline min-h-9" onClick={() => onOpenShot(target.id)}>{t('review.return', { number })}</button>
                <button type="button" className="underline min-h-9" onClick={() => setShotId(undefined)}>{t('review.all')}</button>
              </div> : <p className="text-sm text-[var(--text-tertiary)]">{t('page.description')}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="text-xs px-3 py-1.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)] font-mono">
                {t('page.totalItems', { count: totalItems })}
              </span>
              <span className="text-xs px-3 py-1.5 rounded-full bg-[var(--accent-bg)] border border-[var(--accent-border)] text-[var(--accent-text)] font-mono">
                {t('page.currentResults', { count: visibleItems })}
              </span>
              {editingPrompt && (
                <span className="text-xs px-3 py-1.5 rounded-full bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning-text)]">
                  {t('page.editing', { label: editingCategoryLabel })}
                </span>
              )}
            </div>
          </div>

          {/* 筛选区：第一行搜索，第二行分类与展开控制，避免 8 个控件挤在同一行 */}
          {!target && <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)]" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('page.searchPlaceholder')}
                aria-label={t('page.searchPlaceholder')}
                className="w-full bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] pl-10 pr-11 py-2.5 rounded-lg text-sm focus:border-[var(--accent)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors"
                  aria-label={t('page.clearSearch')}
                  title={t('page.clearSearch')}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">
                  {t('page.filterLabel', { defaultValue: '筛选' })}
                </span>
                {categoryOptions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setCategory(option)}
                    aria-pressed={category === option}
                    className={`inline-flex min-h-8 items-center rounded-full border px-3 text-xs transition-colors ${
                      category === option
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-on)]'
                        : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--accent-border)]'
                    }`}
                  >
                    {categoryLabels[option]} · {categoryCounts[option]}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 xl:ml-auto">
                <span className="hidden text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)] sm:inline">
                  {t('page.viewLabel', { defaultValue: '视图' })}
                </span>
                <button
                  type="button"
                  onClick={() => setAllSectionsExpanded(true)}
                  className="inline-flex min-h-8 items-center rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-secondary)]"
                >
                  {t('page.expandAll')}
                </button>
                <button
                  type="button"
                  onClick={() => setAllSectionsExpanded(false)}
                  className="inline-flex min-h-8 items-center rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-secondary)]"
                >
                  {t('page.collapseAll')}
                </button>
              </div>
            </div>
          </div>}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        <div className="p-6 max-w-7xl mx-auto space-y-6">
          {(category === 'all' || category === 'templates') && (
            <TemplateSection
              variables={variablesFor(previewShot)}
              shotCount={project.shots.length}
              templateConfig={templateConfig}
              templateOverrides={project.promptTemplateOverrides}
              visiblePaths={new Set<PromptTemplatePath>(filteredTemplateFields.map((field) => field.path))}
              isExpanded={expandedSections.has('templates')}
              onToggle={() => toggleSection('templates')}
              onUpdateOverrides={(nextOverrides) => updateProject({ promptTemplateOverrides: nextOverrides })}
            />
          )}

          {project.scriptData && (
            <>
              <CharacterSection
                characters={filteredCharacters}
                isExpanded={expandedSections.has('characters')}
                onToggle={() => toggleSection('characters')}
                editingPrompt={editingPrompt}
                editingVersions={editingVersions}
                onStartEdit={handleStartEdit}
                onSaveEdit={handleSaveEdit}
                onCancelEdit={handleCancelEdit}
                onPromptChange={handlePromptChange}
                onRollbackVersion={handleRollbackVersion}
              />

              <SceneSection
                scenes={filteredScenes}
                isExpanded={expandedSections.has('scenes')}
                onToggle={() => toggleSection('scenes')}
                editingPrompt={editingPrompt}
                editingVersions={editingVersions}
                onStartEdit={handleStartEdit}
                onSaveEdit={handleSaveEdit}
                onCancelEdit={handleCancelEdit}
                onPromptChange={handlePromptChange}
                onRollbackVersion={handleRollbackVersion}
              />

              <PropSection
                props={filteredProps}
                isExpanded={expandedSections.has('props')}
                onToggle={() => toggleSection('props')}
                editingPrompt={editingPrompt}
                editingVersions={editingVersions}
                onStartEdit={handleStartEdit}
                onSaveEdit={handleSaveEdit}
                onCancelEdit={handleCancelEdit}
                onPromptChange={handlePromptChange}
                onRollbackVersion={handleRollbackVersion}
              />
            </>
          )}

          {project.shots.length > 0 && (
            <KeyframeSection
              shots={filteredShots}
              allShots={project.shots}
              variablesFor={variablesFor}
              onOpenShot={onOpenShot}
              scriptData={project.scriptData}
              isExpanded={expandedSections.has('shots')}
              onToggle={() => toggleSection('shots')}
              editingPrompt={editingPrompt}
              editingVersions={editingVersions}
              onStartEdit={handleStartEdit}
              onSaveEdit={handleSaveEdit}
              onCancelEdit={handleCancelEdit}
              onPromptChange={handlePromptChange}
              onRollbackVersion={handleRollbackVersion}
            />
          )}

          {/* No Filter Results */}
          {!hasNoData && !hasFilteredResults && (
            <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-8 text-center">
              <p className="text-base text-[var(--text-secondary)] mb-2">{t('page.noFilteredTitle')}</p>
              <p className="text-sm text-[var(--text-tertiary)] mb-4">
                {t('page.noFilteredHint')}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {!!searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-xs px-3 py-1.5 rounded-md bg-[var(--bg-base)] border border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--border-secondary)]"
                  >
                    {t('page.clearSearch')}
                  </button>
                )}
                {category !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCategory('all')}
                    className="text-xs px-3 py-1.5 rounded-md bg-[var(--accent)] border border-[var(--accent)] text-[var(--accent-on)]"
                  >
                    {t('page.viewAllCategories')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Empty State */}
          {hasNoData && (
            <div className="text-center py-16 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
              <div className="text-[var(--text-muted)] mb-4">
                <Film className="w-16 h-16 mx-auto mb-4 opacity-50" />
                <p className="text-lg">{t('page.noDataTitle')}</p>
                <p className="text-sm mt-2">{t('page.noDataHint')}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StagePrompts;
