import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Edit2,
  Film,
  FileText,
  FolderOpen,
  Globe2,
  Loader2,
  MapPin,
  Package,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useProjectContext } from '../contexts/ProjectContext';
import { useAlert } from './GlobalAlert';
import {
  assessDestructiveEpisodeChange,
  createDestructiveChangeApproval,
  buildHighRiskOperationWarning,
} from '../services/destructiveChangeGuard';
import {
  createNewEpisode,
  createNewSeries,
  exportSeriesProjectData,
  getEpisodesByProject,
  getSeriesByProject,
  loadSeriesProject,
  saveEpisode,
  saveSeriesProject,
  saveSeries,
} from '../services/workspaceRepository';
import {
  getDefaultEpisodeTitle,
  getDefaultSeriesTitle,
  isDefaultEpisodeTitle,
  isPlaceholderProjectTitle,
} from '../services/projectNaming';
import type { ContentBrief, Episode, Series } from '../core/types';
import {
  useBackupTransfer,
  PROJECT_BACKUP_TRANSFER_MESSAGES,
  projectBackupFileName,
} from '../hooks/useBackupTransfer';
import { parseDurationToSeconds } from '../services/durationParser';
import { getWorldviewStats, normalizeWorldview } from '../services/worldviewService';
import { getEpisodeProductionStats, getProjectAssetStats } from '../services/projectOverviewStats';
import { readProjectPosition } from '../services/workspacePosition';
import { isCurrentDelivery } from '../services/deliveryReceipt';
import {
  adjustNovelBoundary,
  generateReviewedNovel,
  MAX_NOVEL_EPISODES,
  previewNovelSplit,
  type NovelBoundaryAction,
} from '../services/novelSplitPreview';
import {
  getNovelImportCharCount,
  NOVEL_IMPORT_MAX_CHARS,
} from '../constants/novelImport';

const NOVEL_DURATION_OPTIONS = [
  { labelKey: '30 秒', value: '30s' },
  { labelKey: '60 秒', value: '60s' },
  { labelKey: '2 分钟', value: '120s' },
  { labelKey: '5 分钟', value: '300s' },
];

const CUSTOM_NOVEL_DURATION_VALUE = 'custom';
const NOVEL_DURATION_OPTION_VALUES = new Set(NOVEL_DURATION_OPTIONS.map((option) => option.value));

const resolveNovelDurationDraft = (value?: string | null): { mode: string; customInput: string } => {
  const normalized = String(value || '').trim();
  if (!normalized) {
    return { mode: '60s', customInput: '' };
  }
  if (NOVEL_DURATION_OPTION_VALUES.has(normalized)) {
    return { mode: normalized, customInput: '' };
  }
  if (parseDurationToSeconds(normalized) !== null) {
    return { mode: CUSTOM_NOVEL_DURATION_VALUE, customInput: normalized };
  }
  return { mode: '60s', customInput: '' };
};

const getNovelTargetDurationValue = (mode: string, customInput: string): string =>
  mode === CUSTOM_NOVEL_DURATION_VALUE ? customInput.trim() : mode;

const isEmptyEpisodeScaffold = (episode: Episode): boolean => {
  return (
    episode.stage === 'script' &&
    !String(episode.rawScript || '').trim() &&
    !episode.scriptData &&
    (episode.shots || []).length === 0 &&
    !episode.isParsingScript &&
    (episode.renderLogs || []).length === 0 &&
    (episode.characterRefs || []).length === 0 &&
    (episode.sceneRefs || []).length === 0 &&
    (episode.propRefs || []).length === 0 &&
    !episode.scriptGenerationCheckpoint &&
    !episode.subtitleTrack &&
    !episode.deliveryReceipt &&
    !episode.aiEditTimeline &&
    !episode.cutosTimeline
  );
};

const ProjectOverview: React.FC = () => {
  const { t, i18n } = useTranslation('projectOverview');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { showAlert } = useAlert();
  const {
    project,
    loading,
    allSeries,
    allEpisodes,
    createSeries,
    createEpisode,
    removeSeries,
    removeEpisode,
    updateProject,
    reloadProject,
    getEpisodesForSeries,
  } = useProjectContext();

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [newSeriesName, setNewSeriesName] = useState('');
  const [showNewSeries, setShowNewSeries] = useState(false);
  const [expandedSeries, setExpandedSeries] = useState<Set<string>>(new Set());
  const [showNovelImport, setShowNovelImport] = useState(false);
  const [novelText, setNovelText] = useState('');
  const [novelSeriesName, setNovelSeriesName] = useState('');
  const [novelEpisodeCount, setNovelEpisodeCount] = useState('');
  const [novelTargetDurationMode, setNovelTargetDurationMode] = useState('60s');
  const [customNovelTargetDuration, setCustomNovelTargetDuration] = useState('');
  const [novelImportProgress, setNovelImportProgress] = useState('');
  const [selectedNovelFileName, setSelectedNovelFileName] = useState('');
  const [isNovelImporting, setIsNovelImporting] = useState(false);
  const [novelParts, setNovelParts] = useState<string[] | null>(null);
  const [isSavingDrafts, setIsSavingDrafts] = useState(false);
  const novelPartRefs = useRef<Array<HTMLTextAreaElement | null>>([]);
  const novelGeneration = useRef<AbortController | null>(null);
  const novelFileInputRef = useRef<HTMLInputElement | null>(null);
  const seriesSectionRef = useRef<HTMLDivElement | null>(null);
  const seriesIdsKey = allSeries.map((series) => series.id).join('|');
  const resolvedNovelTargetDuration = getNovelTargetDurationValue(novelTargetDurationMode, customNovelTargetDuration);
  const parsedNovelTargetDurationSeconds = parseDurationToSeconds(resolvedNovelTargetDuration);
  const hasCustomNovelTargetDurationInput = customNovelTargetDuration.trim().length > 0;
  const novelCharCount = getNovelImportCharCount(novelText);
  const isNovelTooLong = novelCharCount > NOVEL_IMPORT_MAX_CHARS;

  useEffect(() => () => novelGeneration.current?.abort(), []);

  useEffect(() => {
    if (typeof document === 'undefined' || loading || !project || !/^#resource-(character|scene|prop)$/.test(hash)) return;
    const target = document.getElementById(hash.slice(1));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'nearest' });
  }, [hash, loading, project?.id]);

  const formatNovelDurationLabel = (totalSeconds: number): string => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const parts: string[] = [];

    if (hours > 0) parts.push(tt('{{count}} 小时', { count: hours }));
    if (minutes > 0) parts.push(tt('{{count}} 分钟', { count: minutes }));
    if (seconds > 0 || parts.length === 0) parts.push(tt('{{count}} 秒', { count: seconds }));

    return parts.join(' ');
  };

  useEffect(() => {
    const validSeriesIds = new Set(allSeries.map((series) => series.id));

    setExpandedSeries((prev) => {
      const next = new Set<string>();
      prev.forEach((seriesId) => {
        if (validSeriesIds.has(seriesId)) {
          next.add(seriesId);
        }
      });

      if (allSeries.length === 1 && next.size === 0) {
        next.add(allSeries[0].id);
      }

      if (next.size === prev.size && Array.from(next).every((seriesId) => prev.has(seriesId))) {
        return prev;
      }

      return next;
    });
  }, [project?.id, seriesIdsKey]);

  const { isDataExporting, handleExportData } = useBackupTransfer({
    exporter: async () => {
      if (!project?.id) throw new Error(tt('当前项目不存在'));
      return exportSeriesProjectData(project.id);
    },
    exportFileName: (timestamp, extension) => projectBackupFileName(project?.id || 'unknown', timestamp, extension),
    showAlert,
    messages: PROJECT_BACKUP_TRANSFER_MESSAGES,
  });

  const getDefaultSeriesName = () => findReusableScaffold()?.series.title || getDefaultSeriesTitle(allSeries.length + 1);

  const applyNovelDurationDraft = (value?: string | null) => {
    const draft = resolveNovelDurationDraft(value);
    setNovelTargetDurationMode(draft.mode);
    setCustomNovelTargetDuration(draft.customInput);
  };

  const resetNovelImportModal = () => {
    setShowNovelImport(false);
    setNovelText('');
    setNovelSeriesName('');
    setNovelEpisodeCount('');
    setNovelParts(null);
    applyNovelDurationDraft(project?.targetDuration);
    setNovelImportProgress('');
    setSelectedNovelFileName('');
    if (novelFileInputRef.current) {
      novelFileInputRef.current.value = '';
    }
  };

  const openNovelImportModal = () => {
    setShowNovelImport(true);
    setNovelSeriesName((prev) => prev.trim() || getDefaultSeriesName());
    applyNovelDurationDraft(project?.targetDuration);
    setNovelImportProgress('');
  };

  const handleSaveTitle = () => {
    if (titleDraft.trim()) updateProject({ title: titleDraft.trim() });
    setEditingTitle(false);
  };

  const handleCreateSeries = async () => {
    if (!newSeriesName.trim()) return;
    const series = await createSeries(newSeriesName.trim());
    setNewSeriesName('');
    setShowNewSeries(false);
    setExpandedSeries((prev) => new Set(prev).add(series.id));
  };

  const handleCreateEpisode = async (seriesId: string) => {
    const episodes = getEpisodesForSeries(seriesId);
    const nextEpisodeNumber = episodes.reduce((maxEpisodeNumber, episode) => (
      Math.max(maxEpisodeNumber, episode.episodeNumber || 0)
    ), 0) + 1;
    await createEpisode(seriesId, getDefaultEpisodeTitle(nextEpisodeNumber));
  };

  const handleDeleteSeries = (id: string, title: string) => {
    showAlert(tt('确定删除剧集“{{title}}”及其所有集数吗？此操作不可撤销。', { title }), {
      type: 'warning',
      showCancel: true,
      onConfirm: () => removeSeries(id),
    });
  };

  const handleDeleteEpisode = (id: string, title: string) => {
    showAlert(tt('确定删除“{{title}}”吗？', { title }), {
      type: 'warning',
      showCancel: true,
      onConfirm: () => removeEpisode(id),
    });
  };

  const toggleSeries = (id: string) => {
    setExpandedSeries((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleUploadNovelFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const content = await file.text();
      if (!content.trim()) {
        showAlert(tt('选中的文件为空，请换一个小说文件或直接粘贴正文。'), { type: 'warning' });
        return;
      }
      const contentCharCount = getNovelImportCharCount(content);
      setNovelText(content);
      setSelectedNovelFileName(file.name);
      setNovelImportProgress(
        contentCharCount > NOVEL_IMPORT_MAX_CHARS
          ? tt('已载入文件：{{name}}（超过 5 万字上限，请拆分后再导入）', { name: file.name })
          : tt('已载入文件：{{name}}', { name: file.name })
      );
      if (contentCharCount > NOVEL_IMPORT_MAX_CHARS) {
        showAlert(tt('novel.tooLong'), { type: 'warning' });
      }
    } catch (error) {
      showAlert(tt('读取文件失败：{{message}}', { message: error instanceof Error ? error.message : tt('未知错误') }), { type: 'error' });
    } finally {
      event.target.value = '';
    }
  };

  const editNovelBoundary = (index: number, action: NovelBoundaryAction) => {
    if (!novelParts || isNovelImporting) return;
    const next = adjustNovelBoundary(novelParts, index, action, novelPartRefs.current[index]?.selectionStart ?? 0);
    if (!next) {
      showAlert(tt('novel.invalidBoundary'), { type: 'warning' });
      return;
    }
    setNovelParts(next);
  };

  const findReusableScaffold = (): { series: Series; episode: Episode } | null => {
    if (allSeries.length !== 1 || allEpisodes.length !== 1) {
      return null;
    }

    const series = allSeries[0];
    const episode = allEpisodes[0];
    if (!series || !episode || episode.seriesId !== series.id || !isEmptyEpisodeScaffold(episode)) {
      return null;
    }

    return { series, episode };
  };

  const handleImportNovel = async () => {
    if (!project || isNovelImporting || novelGeneration.current) return;
    const trimmedNovel = novelText.trim();
    const trimmedNovelCharCount = getNovelImportCharCount(trimmedNovel);
    const finalTargetDuration = getNovelTargetDurationValue(novelTargetDurationMode, customNovelTargetDuration);
    if (!trimmedNovel) {
      showAlert(tt('请先粘贴小说正文，或上传一个 `.txt/.md` 小说文件。'), { type: 'warning' });
      return;
    }

    if (trimmedNovelCharCount > NOVEL_IMPORT_MAX_CHARS) {
      showAlert(tt('novel.tooLong'), { type: 'warning' });
      return;
    }

    if (!finalTargetDuration) {
      showAlert(tt('请先填写单集目标时长。'), { type: 'warning' });
      return;
    }

    if (parsedNovelTargetDurationSeconds === null) {
      showAlert(tt('单集目标时长格式无效，请使用如 90s、3m、2m30s 或 2:30。'), { type: 'warning' });
      return;
    }

    const desiredEpisodeCount = novelEpisodeCount.trim() ? Number(novelEpisodeCount) : null;

    if (desiredEpisodeCount != null && (!/^\d+$/.test(novelEpisodeCount.trim()) || desiredEpisodeCount < 1 || desiredEpisodeCount > MAX_NOVEL_EPISODES)) {
      showAlert(tt('目标集数请填写 1 到 24 之间的整数，或留空让系统自动拆分。'), { type: 'warning' });
      return;
    }

    if (!novelParts) {
      const parts = previewNovelSplit(trimmedNovel, desiredEpisodeCount, parsedNovelTargetDurationSeconds);
      if (!parts.length) {
        showAlert(tt('novel.notEnoughText'), { type: 'warning' });
        return;
      }
      setNovelParts(parts);
      setNovelImportProgress('');
      return;
    }

    const controller = new AbortController();
    novelGeneration.current = controller;
    setIsNovelImporting(true);
    setNovelImportProgress(tt('正在分析小说并规划分集...'));

    try {
      const { generateNovelImportResult } = await import('../services/novelImportService');
      const importResult = await generateReviewedNovel(novelParts, {
        rawNovel: trimmedNovel,
        seriesTitle: novelSeriesName.trim() || getDefaultSeriesName(),
        language: project?.language || tt('中文'),
        targetDuration: finalTargetDuration,
        abortSignal: controller.signal,
        onProgress: setNovelImportProgress,
      }, generateNovelImportResult);

      const scaffold = findReusableScaffold();
      const [latest, series, episodes] = await Promise.all([
        loadSeriesProject(project.id),
        getSeriesByProject(project.id),
        scaffold ? getEpisodesByProject(project.id) : [],
      ]);
      controller.signal.throwIfAborted();
      // Generation can run for several minutes. Do not reuse a scaffold edited in another tab.
      const reusableScaffold = scaffold && series.length === 1 && episodes.length === 1 &&
        series[0].id === scaffold.series.id && episodes[0].id === scaffold.episode.id &&
        series[0].lastModified === scaffold.series.lastModified && episodes[0].lastModified === scaffold.episode.lastModified &&
        isEmptyEpisodeScaffold(episodes[0]) ? { series: series[0], episode: episodes[0] } : null;
      const targetSeriesTitle = (novelSeriesName.trim() || importResult.seriesTitle || getDefaultSeriesName()).trim();
      const importedBrief: ContentBrief = {
        ...(project?.contentBrief || {}),
        targetDuration: importResult.targetDuration,
        aspectRatio: project?.aspectRatio,
        styleReference: project?.visualStyle || '3d-animation',
        dubbingLanguage: importResult.language,
        approvalStatus: 'pending',
        approvedAt: undefined,
        approvedBy: undefined,
        approvedSourceFingerprint: undefined,
        approvedBriefFingerprint: undefined,
        version: (project?.contentBrief?.version || 0) + 1,
        updatedAt: Date.now(),
      };
      const targetSeries = reusableScaffold
        ? { ...reusableScaffold.series, title: targetSeriesTitle, lastModified: Date.now() }
        : createNewSeries(project.id, targetSeriesTitle, series.length);
      setIsSavingDrafts(true);
      setNovelImportProgress(tt('novel.saving'));

      if (reusableScaffold) {
        const [firstDraft] = importResult.episodes;
        const firstEpisode = {
          ...reusableScaffold.episode,
          title: firstDraft.title,
          stage: 'script' as const,
          rawScript: firstDraft.rawScript,
          targetDuration: importResult.targetDuration,
          language: importResult.language,
          visualStyle: project?.visualStyle || reusableScaffold.episode.visualStyle,
          aspectRatio: project?.aspectRatio,
          contentBrief: importedBrief,
          shotGenerationModel: importResult.model,
          scriptData: null,
          shots: [],
          isParsingScript: false,
          renderLogs: [],
          characterRefs: [],
          sceneRefs: [],
          propRefs: [],
          scriptGenerationCheckpoint: null,
          aiEditTimeline: null,
          cutosTimeline: null,
          lastModified: Date.now(),
        };
        const episodeAssessment = assessDestructiveEpisodeChange(reusableScaffold.episode, firstEpisode);
        if (episodeAssessment.requiresConfirmation) {
          const warning = buildHighRiskOperationWarning(tt('复用现有集数作为新分集草稿'), reusableScaffold.episode);
          const confirmed = await new Promise<boolean>((resolve) => {
            showAlert(
              warning || tt('该操作会覆盖当前集数中的内容。是否继续？'),
              {
                title: tt('高风险操作确认'),
                type: 'warning',
                showCancel: true,
                confirmText: tt('继续导入'),
                cancelText: tt('取消'),
                onConfirm: () => resolve(true),
                onCancel: () => resolve(false),
              }
            );
          });
          if (!confirmed) return;
        }

        controller.signal.throwIfAborted();
        await saveEpisode({
          ...firstEpisode,
          destructiveChangeApproval: episodeAssessment.requiresConfirmation
            ? createDestructiveChangeApproval(episodeAssessment.fingerprint, 'project-overview-reuse-scaffold')
            : undefined,
        }, reusableScaffold.episode);
      }

      await saveSeries(targetSeries);
      for (const draft of importResult.episodes.slice(reusableScaffold ? 1 : 0)) {
        await saveEpisode({
          ...createNewEpisode(project.id, targetSeries.id, draft.episodeNumber, draft.title, {
            aspectRatio: project.aspectRatio,
            targetDuration: importResult.targetDuration,
            visualStyle: project.visualStyle,
            contentBrief: importedBrief,
          }),
          rawScript: draft.rawScript,
          language: importResult.language,
          shotGenerationModel: importResult.model,
        });
      }

      const nextProjectTitle =
        isPlaceholderProjectTitle(latest.title) && importResult.projectTitle.trim()
          ? importResult.projectTitle.trim()
          : latest.title;
      const nextProjectDescription =
        !latest.description?.trim() && importResult.projectDescription.trim()
          ? importResult.projectDescription.trim()
          : latest.description;

      if (nextProjectTitle !== latest.title || nextProjectDescription !== latest.description) {
        await saveSeriesProject({
          ...latest,
          title: nextProjectTitle,
          description: nextProjectDescription,
        });
      }

      await reloadProject();
      setExpandedSeries((prev) => new Set(prev).add(targetSeries.id));
      resetNovelImportModal();

      showAlert(
        tt('已将小说拆分为 {{count}} 集草稿，并放入「{{title}}」。现在可以逐集进入创作。', {
          count: importResult.episodes.length,
          title: targetSeriesTitle,
        }),
        { type: 'success' }
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        showAlert(error instanceof Error ? error.message : tt('小说导入失败，请稍后重试。'), { type: 'error' });
      }
    } finally {
      novelGeneration.current = null;
      setIsSavingDrafts(false);
      setIsNovelImporting(false);
      setNovelImportProgress('');
    }
  };

  if (loading || !project) {
    return (
      <div className="min-h-screen bg-[var(--bg-base)] px-6 py-10 md:px-12" role="status" aria-live="polite" aria-busy="true">
        <span className="sr-only">{tt('正在加载项目…')}</span>
        <div className="mx-auto max-w-7xl animate-pulse space-y-8 motion-reduce:animate-none">
          <div className="space-y-4 border-b border-[var(--border-subtle)] pb-10">
            <div className="h-4 w-28 rounded bg-[var(--bg-elevated)]" />
            <div className="h-10 w-72 max-w-full rounded-lg bg-[var(--bg-elevated)]" />
            <div className="h-4 w-full max-w-2xl rounded bg-[var(--bg-elevated)]" />
            <div className="h-2 w-full rounded-full bg-[var(--bg-elevated)]" />
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-5">
                <div className="h-4 w-1/2 rounded bg-[var(--bg-elevated)]" />
                <div className="h-3 w-4/5 rounded bg-[var(--bg-elevated)]" />
                <div className="h-3 w-3/5 rounded bg-[var(--bg-elevated)]" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const worldview = normalizeWorldview(project.worldview);
  const worldviewStats = getWorldviewStats(worldview);
  const formatDate = (ts: number) =>
    new Date(ts).toLocaleDateString(i18n.resolvedLanguage, { year: 'numeric', month: '2-digit', day: '2-digit' });

  const getEpisodeDisplayTitle = (episodeNumber: number, title: string) => {
    const episodeTitle = (title || '').trim();
    const projectTitle = (project.title || '').trim();
    if (!episodeTitle) {
      return getDefaultEpisodeTitle(episodeNumber);
    }
    if (isDefaultEpisodeTitle(episodeTitle)) {
      return getDefaultEpisodeTitle(episodeNumber);
    }
    if (episodeNumber === 1 && projectTitle && episodeTitle === projectTitle) {
      return getDefaultEpisodeTitle(episodeNumber);
    }
    return episodeTitle;
  };

  const firstSeries = allSeries[0];
  const position = readProjectPosition(project.id);
  const lastEpisode = position && allEpisodes.find(ep => ep.id === position.episodeId && ep.projectId === project.id);
  const currentEpisode = lastEpisode || allSeries.map(series => getEpisodesForSeries(series.id)[0]).find(Boolean);
  const currentSeries = allSeries.find(series => series.id === currentEpisode?.seriesId);
  const episodeTitle = currentEpisode && getEpisodeDisplayTitle(currentEpisode.episodeNumber, currentEpisode.title);
  const episodeLabel = currentEpisode && [
    currentSeries?.title,
    getDefaultEpisodeTitle(currentEpisode.episodeNumber),
    episodeTitle && !isDefaultEpisodeTitle(episodeTitle) && episodeTitle,
  ].filter(Boolean).join(' · ');
  const production = currentEpisode && getEpisodeProductionStats(currentEpisode);
  const stageLabels: Record<Episode['stage'], string> = {
    script: tt('剧本策划'), assets: tt('视觉设定'), director: tt('镜头设计'), export: tt('剪辑交付'), prompts: tt('overview.prompts'),
  };
  const assetStats = getProjectAssetStats(project, allEpisodes);
  const categories = [
    { tab: 'character', label: tt('角色'), add: tt('添加角色'), icon: Users },
    { tab: 'scene', label: tt('场景'), add: tt('添加场景'), icon: MapPin },
    { tab: 'prop', label: tt('道具'), add: tt('添加道具'), icon: Package },
  ] as const;
  const setupChecklist = [
    { label: tt('剧集'), done: allSeries.length > 0 },
    { label: tt('集数'), done: allEpisodes.length > 0 },
    ...categories.map(({ label, tab }) => ({ label, done: assetStats[tab].total > 0 })),
  ];
  const openLibrary = (tab: keyof typeof assetStats, create = false) =>
    navigate(`/project/${project.id}/characters?tab=${tab}${create ? '&create=1' : ''}&from=overview`);
  const startEpisode = () => {
    if (currentEpisode) {
      navigate(`/project/${project.id}/episode/${currentEpisode.id}`);
    } else if (firstSeries) {
      void handleCreateEpisode(firstSeries.id);
    } else {
      setShowNewSeries(true);
      if (!newSeriesName.trim()) setNewSeriesName(getDefaultSeriesTitle());
      seriesSectionRef.current?.scrollIntoView({ block: 'nearest' });
    }
  };
  const glassPanelClass = 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)]';
  const glassCardClass = 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 backdrop-blur-sm';
  const glassChipClass = 'rounded-full border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 backdrop-blur-sm';

  return (
    <div
      className="min-h-screen bg-[var(--bg-base)] text-[var(--text-secondary)] px-4 py-6 md:px-10 md:py-8 font-sans selection:bg-[var(--selection-bg)]"
      style={{ '--border-subtle': 'var(--border-primary)' } as React.CSSProperties}
    >
      <div className="max-w-7xl mx-auto">
        <header>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-sm">
            <button onClick={() => navigate('/workspace')} className="group inline-flex items-center gap-1 py-2 hover:text-[var(--text-primary)]">
              <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
              {tt('返回项目列表')}
            </button>
            <div className="flex flex-wrap gap-2">
              <button onClick={openNovelImportModal} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-[var(--bg-hover)]">
                <BookOpen className="w-4 h-4" />
                {tt('导入整篇小说')}
              </button>
              <button onClick={handleExportData} disabled={isDataExporting} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-[var(--bg-hover)] disabled:opacity-60">
                <Database className="w-4 h-4" />
                {isDataExporting ? tt('导出中...') : tt('导出整项目')}
              </button>
            </div>
          </div>
          {editingTitle ? (
            <div className="flex items-center gap-3">
              <input
                value={titleDraft}
                aria-label={tt('overview.editTitle')}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleSaveTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                autoFocus
                className="min-w-0 flex-1 border-b border-[var(--border-secondary)] bg-transparent py-1 text-3xl text-[var(--text-primary)]"
              />
              <button aria-label={tt('保存标题')} onClick={handleSaveTitle} className="p-2">
                <Check className="w-5 h-5 text-[var(--success)]" />
              </button>
              <button aria-label={tt('取消')} onClick={() => setEditingTitle(false)} className="p-2">
                <X className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <h1 className="text-3xl font-medium tracking-tight text-[var(--text-primary)] md:text-4xl">
              <button
                className="group flex max-w-full items-center gap-3 text-left"
                onClick={() => {
                  setTitleDraft(project.title);
                  setEditingTitle(true);
                }}
                title={tt('overview.editTitle')}
              >
                <FolderOpen className="w-7 h-7 shrink-0 text-[var(--text-tertiary)]" />
                <span className="break-words min-w-0">{project.title}</span>
                <Edit2 className="w-4 h-4 shrink-0 text-[var(--text-tertiary)] transition-colors group-hover:text-[var(--text-primary)]" />
              </button>
            </h1>
          )}
          {project.description?.trim() && <p className="mt-2 max-w-3xl text-sm leading-6">{project.description}</p>}
          <p className="mt-2 text-sm text-[var(--text-tertiary)]">
            {tt('创建于 {{date}}', { date: formatDate(project.createdAt) })}
            {' · '}{tt('overview.seasons', { series: allSeries.length, episodes: allEpisodes.length })}
          </p>
          <section className={`mt-6 px-5 py-5 ${glassPanelClass}`} aria-label={tt('overview.production')}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm text-[var(--text-tertiary)]">
                  {lastEpisode ? tt('overview.lastEpisode') : tt('overview.production')}
                  {currentEpisode && ` · ${stageLabels[currentEpisode.stage]}`}
                </div>
                <h2 className="mt-2 break-words text-xl font-medium text-[var(--text-primary)]">
                  {episodeLabel || firstSeries?.title || tt('暂无剧集')}
                </h2>
                {position && !lastEpisode && currentEpisode && <p className="mt-1 text-sm">{tt('overview.missingEpisode')}</p>}
                {production && (
                  <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
                    <span>{tt('overview.shots', { count: production.shots })}</span>
                    <span>{tt('overview.images', { done: production.images, total: production.assets })}</span>
                    <span>{tt('overview.videos', { done: production.videos, total: production.shots })}</span>
                    <span>
                      {isCurrentDelivery(currentEpisode)
                        ? tt(currentEpisode.deliveryReceipt?.confirmedAt ? 'overview.confirmed' : 'overview.awaitingCheck')
                        : tt(currentEpisode.deliveryReceipt ? 'overview.changed' : 'overview.notExported')}
                    </span>
                  </p>
                )}
              </div>
              <button onClick={startEpisode} className="inline-flex items-center gap-2 rounded-xl bg-[var(--btn-primary-bg)] px-5 py-3 text-sm text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]">
                {currentEpisode
                  ? tt(lastEpisode ? 'overview.continue' : 'overview.open', { stage: stageLabels[currentEpisode.stage] })
                  : firstSeries ? tt('创建第一集') : tt('创建第一剧集')}
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--border-subtle)] pt-4 text-sm">
              <span>{tt('overview.setup', { done: setupChecklist.filter(item => item.done).length, total: setupChecklist.length })}</span>
              {setupChecklist.map(({ label, done }) => (
                <span key={label} className="inline-flex items-center gap-1 text-[var(--text-tertiary)]">
                  {done ? <Check aria-hidden className="h-4 w-4 text-[var(--accent-text)]" /> : <span aria-hidden>—</span>}
                  <span className="sr-only">{tt(done ? 'overview.present' : 'overview.absent')}</span>
                  {label}
                </span>
              ))}
            </div>
          </section>
        </header>

        <section className="my-7">
          <h2 className="text-xl font-medium text-[var(--text-primary)]">{tt('overview.assets')}</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--text-tertiary)]">{tt('overview.scope')}</p>
          <div className="mt-3 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {categories.map(({ tab, label, add, icon: Icon }) => (
              <div key={tab} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-3">
                <button
                  id={`resource-${tab}`}
                  onClick={() => openLibrary(tab)}
                  className="group flex flex-1 flex-wrap items-center gap-x-5 gap-y-1 text-left transition-colors hover:text-[var(--text-primary)]"
                >
                  <span className="flex min-w-36 items-center gap-2 text-base font-medium text-[var(--text-primary)]">
                    <Icon className="h-4 w-4 text-[var(--text-tertiary)]" />
                    {label} <span className="tabular-nums">{assetStats[tab].total}</span>
                    <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </span>
                  <span className="text-sm tabular-nums">{tt('overview.assetCounts', assetStats[tab])}</span>
                </button>
                <button onClick={() => openLibrary(tab, true)} className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-primary)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]">
                  <Plus className="h-4 w-4" />
                  {add}
                </button>
              </div>
            ))}
            <button onClick={() => navigate(`/project/${project.id}/worldview`)} className="group flex w-full flex-wrap items-center gap-x-5 gap-y-1 py-4 text-left transition-colors hover:text-[var(--text-primary)]">
              <span className="flex min-w-36 items-center gap-2 text-base font-medium text-[var(--text-primary)]">
                <Globe2 className="h-4 w-4 text-[var(--text-tertiary)]" />
                {tt('世界观')}
                <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
              <span className="text-sm">
                {worldviewStats.hasContent
                  ? [worldview.name, tt('overview.worldCounts', worldviewStats)].filter(Boolean).join(' · ')
                  : tt('overview.startWorld')}
              </span>
            </button>
          </div>
        </section>

        <section ref={seriesSectionRef} className={`mb-8 ${glassPanelClass} p-4 md:p-6`}>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
            <h2 className="mr-auto text-xl font-medium text-[var(--text-primary)]">{tt('剧集管理')}</h2>
            {allSeries.length > 1 && (
              <button
                onClick={() => setExpandedSeries(new Set(expandedSeries.size === allSeries.length ? [] : allSeries.map(series => series.id)))}
                className="rounded-lg px-3 py-2 text-sm hover:bg-[var(--bg-hover)]"
              >
                {tt(expandedSeries.size === allSeries.length ? 'overview.collapse' : 'overview.expand')}
              </button>
            )}
            <button
              onClick={() => setShowNewSeries(true)}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--btn-primary-bg)] px-4 py-2.5 text-sm text-[var(--btn-primary-text)] shadow-sm transition-colors hover:bg-[var(--btn-primary-hover)]"
            >
              <Plus className="w-4 h-4" />
              {tt('新建剧集')}
            </button>
          </div>

          {showNewSeries && (
            <div className={`mb-6 flex flex-wrap items-center gap-3 ${glassCardClass} p-4 shadow-sm`}>
              <input
                value={newSeriesName}
                onChange={(e) => setNewSeriesName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && handleCreateSeries()}
                aria-label={tt('剧集名称')}
                placeholder={tt('输入剧集名称，如“第二季”')}
                autoFocus
                className="min-w-0 flex-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/70 px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <button
                onClick={handleCreateSeries}
                className="rounded-full bg-[var(--btn-primary-bg)] px-4 py-2.5 text-sm text-[var(--btn-primary-text)]"
              >
                {tt('创建')}
              </button>
              <button
                onClick={() => {
                  setShowNewSeries(false);
                  setNewSeriesName('');
                }}
                className="rounded-full px-4 py-2.5 text-sm text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                {tt('取消')}
              </button>
            </div>
          )}

          {allSeries.length === 0 ? (
            <div className="rounded-[28px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-base)]/45 p-12 text-center text-[var(--text-muted)] backdrop-blur-sm">
              <Film className="mx-auto mb-4 h-10 w-10 opacity-30" />
              <p className="mb-2 text-sm">{tt('暂无剧集')}</p>
              <p className="text-xs">{tt('点击“新建剧集”开始创作')}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {allSeries.map((series) => {
                const episodes = getEpisodesForSeries(series.id);
                const isExpanded = expandedSeries.has(series.id);
                return (
                  <div key={series.id} className="overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-base)]/65 shadow-sm backdrop-blur-sm">
                    <div
                      className="flex cursor-pointer items-center justify-between px-6 py-5 transition-colors hover:bg-[var(--bg-hover)]"
                      onClick={() => toggleSeries(series.id)}
                    >
                      <div className="flex items-center gap-3">
                        <ChevronRight className={`h-4 w-4 text-[var(--text-muted)] transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                        <Film className="h-5 w-5 text-[var(--text-tertiary)]" />
                        <span className="text-base font-medium text-[var(--text-primary)]">{series.title}</span>
                        <span className={`px-3 py-1 text-xs text-[var(--text-tertiary)] ${glassChipClass}`}>{tt('{{count}} 集', { count: episodes.length })}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleCreateEpisode(series.id);
                          }}
                          className="rounded-full p-2 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          title={tt('添加新集')}
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                        <button
                          onClick={(event) => {
                            event.stopPropagation();
                            handleDeleteSeries(series.id, series.title);
                          }}
                          className="rounded-full p-2 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--error-text)]"
                          title={tt('删除剧集')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-base)]/35 backdrop-blur-sm">
                        {episodes.length === 0 ? (
                          <div className="px-6 py-8 text-center text-xs text-[var(--text-muted)]">
                            {tt('暂无集数')}
                            <button onClick={() => void handleCreateEpisode(series.id)} className="ml-2 text-[var(--accent-text)] hover:underline">
                              {tt('创建第一集')}
                            </button>
                          </div>
                        ) : (
                          <div className="divide-y divide-[var(--border-subtle)]">
                            {episodes.map((episode) => (
                              <div key={episode.id} className="group flex items-center justify-between px-6 py-4 transition-colors hover:bg-[var(--bg-hover)]">
                                <button
                                  onClick={() => navigate(`/project/${project.id}/episode/${episode.id}`)}
                                  className="flex flex-1 items-center gap-3 text-left"
                                >
                                  <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-base)]/70 text-xs text-[var(--text-tertiary)] backdrop-blur-sm">
                                    {episode.episodeNumber}
                                  </span>
                                  <div>
                                    <div className="text-sm text-[var(--text-primary)]">{getEpisodeDisplayTitle(episode.episodeNumber, episode.title)}</div>
                                    <div className="text-xs text-[var(--text-muted)]">
                                      {stageLabels[episode.stage]}
                                      {' · '}
                                      {formatDate(episode.lastModified)}
                                    </div>
                                  </div>
                                </button>
                                <div className="flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100">
                                  <button
                                    type="button"
                                    aria-label={tt('删除本集')}
                                    title={tt('删除本集')}
                                    onClick={() => handleDeleteEpisode(episode.id, getEpisodeDisplayTitle(episode.episodeNumber, episode.title))}
                                    className="rounded-full p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--error-text)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-base)]/45 px-6 py-3 backdrop-blur-sm">
                          <button
                            onClick={() => void handleCreateEpisode(series.id)}
                            className="flex items-center gap-2 text-sm text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
                          >
                            <Plus className="h-3 w-3" />
                            {tt('添加新集')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {showNovelImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-base)]/70 p-3 backdrop-blur-md md:p-6"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={tt('导入整篇小说', { defaultValue: '导入整篇小说' })}
            tabIndex={-1}
            className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] shadow-xl"
          >
            <button
              onClick={() => !isNovelImporting && resetNovelImportModal()}
              disabled={isNovelImporting}
              className="absolute right-4 top-4 rounded-full p-2 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
              title={tt('关闭')}
            >
              <X className="w-4 h-4" />
            </button>

            <div className="border-b border-[var(--border-subtle)] px-4 py-4 pr-14 md:pl-8">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)]">
                  <BookOpen className="w-5 h-5 text-[var(--accent-text)]" />
                </div>
                <div>
                  <h2 className="text-xl font-medium text-[var(--text-primary)]">{novelParts ? tt('novel.review', { count: novelParts.length }) : tt('导入整篇小说')}</h2>
                  <p className="mt-1 text-sm text-[var(--text-tertiary)]">
                    {tt(novelParts ? 'novel.boundaryHint' : 'novel.limits')}
                  </p>
                </div>
              </div>
            </div>

            <div key={novelParts ? 'preview' : 'source'} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-8">
              {novelParts ? (
                <div className="space-y-5">
                  <p className="text-sm">
                    {novelSeriesName.trim() || getDefaultSeriesName()} · {tt('单集目标时长：{{value}}', { value: resolvedNovelTargetDuration })} · {tt(findReusableScaffold() ? 'novel.reuse' : 'novel.newSeries')}
                  </p>
                  {novelParts.map((part, index) => (
                    <div key={index} className="space-y-2">
                      <label className="block">
                        <span className="font-medium text-[var(--text-primary)]">{tt('novel.part', { number: index + 1, count: part.length })}</span>
                        <textarea
                          ref={node => { novelPartRefs.current[index] = node; }}
                          value={part}
                          rows={4}
                          readOnly
                          className="mt-2 block w-full resize-y cursor-text rounded-xl border border-[var(--border-primary)] bg-[var(--bg-base)] p-3 text-sm leading-6 focus:border-[var(--accent-border)]"
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {(['start', 'end', 'split', 'merge'] as const).map(action => {
                          if (action === 'start' && !index) return null;
                          if ((action === 'end' || action === 'merge') && index === novelParts.length - 1) return null;
                          if (action === 'split' && novelParts.length >= MAX_NOVEL_EPISODES) return null;
                          return (
                            <button
                              key={action}
                              disabled={isNovelImporting}
                              onClick={() => editNovelBoundary(index, action)}
                              className="rounded-lg border border-[var(--border-primary)] px-3 py-2 text-sm hover:bg-[var(--bg-hover)] disabled:opacity-50"
                            >
                              {tt(`novel.${action}`)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
              <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(18rem,0.8fr)]">
                <label className="block">
                  <span className="mb-2 flex items-center justify-between text-sm">
                    {tt('小说正文')}
                    <span className={isNovelTooLong ? 'text-[var(--error)]' : 'text-[var(--text-tertiary)]'}>
                      {novelCharCount} / {NOVEL_IMPORT_MAX_CHARS} {tt('字')}
                    </span>
                  </span>
                  <textarea
                    autoFocus
                    value={novelText}
                    onChange={(e) => setNovelText(e.target.value)}
                    rows={10}
                    placeholder={tt('在这里粘贴整篇小说、长篇大纲，或上传 `.txt/.md` 文件后自动填充...')}
                    className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-4 py-3 text-sm leading-7 text-[var(--text-secondary)] transition-colors focus:border-[var(--accent-border)]"
                  />
                  {isNovelTooLong && (
                    <span className="mt-2 block text-sm text-[var(--error)]">{tt('novel.tooLong')}</span>
                  )}
                </label>
                <div className="min-w-0 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <div className="mb-2 text-xs text-[var(--text-secondary)]">{tt('剧集名称')}</div>
                    <input
                      value={novelSeriesName}
                      onChange={(e) => setNovelSeriesName(e.target.value)}
                      disabled={isNovelImporting}
                      placeholder={getDefaultSeriesName()}
                      className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-4 py-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--border-secondary)] disabled:opacity-60"
                    />
                  </label>
                  <label className="block">
                    <div className="mb-2 text-xs text-[var(--text-secondary)]">{tt('目标集数')}</div>
                    <input
                      value={novelEpisodeCount}
                      onChange={(e) => setNovelEpisodeCount(e.target.value)}
                      disabled={isNovelImporting}
                      inputMode="numeric"
                      placeholder={tt('留空自动拆分')}
                      className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-4 py-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--border-secondary)] disabled:opacity-60"
                    />
                  </label>
                </div>

                <div className="space-y-4">
                  <fieldset className="min-w-0">
                    <legend className="mb-2 text-xs text-[var(--text-secondary)]">{tt('单集目标时长')}</legend>
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
                        {NOVEL_DURATION_OPTIONS.map((option) => {
                          const isSelected = novelTargetDurationMode === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => setNovelTargetDurationMode(option.value)}
                              aria-pressed={isSelected}
                              disabled={isNovelImporting}
                              className={`rounded-2xl border px-3 py-3 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                                isSelected
                                  ? 'border-[var(--border-subtle)] bg-[var(--bg-sunken)] text-[var(--text-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {tt(option.labelKey)}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => setNovelTargetDurationMode(CUSTOM_NOVEL_DURATION_VALUE)}
                          aria-pressed={novelTargetDurationMode === CUSTOM_NOVEL_DURATION_VALUE}
                          disabled={isNovelImporting}
                          className={`col-span-2 rounded-2xl border px-3 py-3 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            novelTargetDurationMode === CUSTOM_NOVEL_DURATION_VALUE
                              ? 'border-[var(--border-subtle)] bg-[var(--bg-sunken)] text-[var(--text-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {tt('自定义')}
                        </button>
                      </div>

                      {novelTargetDurationMode === CUSTOM_NOVEL_DURATION_VALUE && (
                        <input
                          value={customNovelTargetDuration}
                          onChange={(e) => setCustomNovelTargetDuration(e.target.value)}
                          disabled={isNovelImporting}
                          placeholder={tt('输入时长，如 90s、3m、2:30')}
                          className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-4 py-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--border-secondary)] disabled:opacity-60"
                        />
                      )}

                      <div className="min-h-[40px] text-[11px] leading-5">
                        {parsedNovelTargetDurationSeconds !== null ? (
                          <p className="text-[var(--text-tertiary)]">
                            {tt('当前将按 {{seconds}} 秒（{{label}}）规划分集节奏。', {
                              seconds: parsedNovelTargetDurationSeconds,
                              label: formatNovelDurationLabel(parsedNovelTargetDurationSeconds),
                            })}
                          </p>
                        ) : novelTargetDurationMode === CUSTOM_NOVEL_DURATION_VALUE && hasCustomNovelTargetDurationInput ? (
                          <p className="text-[var(--error)]">{tt('时长格式无效，支持示例：90s、3m、2m30s、2:30。')}</p>
                        ) : novelTargetDurationMode === CUSTOM_NOVEL_DURATION_VALUE ? (
                          <p className="text-[var(--text-muted)]">{tt('支持格式：90s、3m、2m30s、2:30。')}</p>
                        ) : (
                          <p className="text-[var(--text-muted)]">{tt('也可以切到“自定义”输入任意时长，系统会自动按秒数估算拆分节奏。')}</p>
                        )}
                      </div>
                    </div>
                  </fieldset>

                  <div className="block">
                    <div className="mb-2 text-xs text-[var(--text-secondary)]">{tt('导入文件')}</div>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <input
                        ref={novelFileInputRef}
                        type="file"
                        accept=".txt,.md,text/plain,text/markdown"
                        onChange={handleUploadNovelFile}
                        className="hidden"
                      />
                      <button
                        onClick={() => novelFileInputRef.current?.click()}
                        disabled={isNovelImporting}
                        className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-4 py-2.5 text-sm text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <Upload className="w-4 h-4" />
                        {tt('上传 `.txt/.md`')}
                      </button>
                      <div className="min-w-0 text-xs leading-5 text-[var(--text-tertiary)]">
                        {selectedNovelFileName ? (
                          <span className="truncate block">{selectedNovelFileName}</span>
                        ) : (
                          tt('如果文本编码异常，建议直接粘贴正文。')
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                </div>
              </div>
              )}
            </div>

            <div className="border-t border-[var(--border-subtle)] px-6 py-4 md:px-8">
              {novelImportProgress && (
                <div role="status" className="mb-3 flex max-h-20 items-start gap-3 overflow-y-auto break-words text-sm text-[var(--text-secondary)]">
                  {isNovelImporting ? (
                    <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[var(--accent-text)]" />
                  ) : (
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                  )}
                  <div>{novelImportProgress}</div>
                </div>
              )}

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-[var(--text-tertiary)]">
                  {tt(novelParts ? 'novel.confirmHint' : 'novel.previewHint')}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      if (isNovelImporting) novelGeneration.current?.abort();
                      else if (novelParts) setNovelParts(null);
                      else resetNovelImportModal();
                    }}
                    disabled={isSavingDrafts}
                    className="rounded-full px-4 py-2.5 text-sm text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {tt(isNovelImporting ? 'novel.stop' : novelParts ? 'novel.back' : '取消')}
                  </button>
                  <button
                    onClick={() => void handleImportNovel()}
                    disabled={isNovelImporting || !novelText.trim() || isNovelTooLong}
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--btn-primary-bg)] px-5 py-3 text-sm text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isNovelImporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    {isNovelImporting
                      ? tt(isSavingDrafts ? 'novel.saving' : '正在拆分小说...')
                      : novelParts ? tt('novel.confirm', { count: novelParts.length }) : tt('novel.preview')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectOverview;
