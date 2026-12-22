import React, { useMemo, useRef, useState } from 'react';
import { DEFAULT_CHAT_MODEL_ID } from '../../types/model';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BookKey,
  ChevronLeft,
  ChevronDown,
  Copy,
  Globe2,
  History,
  Layers3,
  Link2,
  Loader2,
  Map as MapIcon,
  MapPinned,
  Music4,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import i18n from '../../locales';
import { useProjectContext } from '../../contexts/ProjectContext';
import { useAlert } from '../GlobalAlert';
import {
  generateImage,
  getActiveChatModel,
  generateWorldCharacterAnchorsFromStory,
  generateWorldFactionsFromStory,
  generateWorldHistoricalEventsFromStory,
  generateWorldLocationFromStory,
  generateWorldLocationSeedsFromStory,
  generateWorldMapDraftFromStory,
  generateWorldRegionFromStory,
  generateWorldRulesFromStory,
  generateWorldviewFromStory,
  generateWorldviewSeedFromStory,
} from '../../services/aiService';
import { convertImageToBase64, loadSeriesProject, saveSeriesProject } from '../../services/workspaceRepository';
import {
  buildSuggestedWorldMapPrompt,
  buildWorldviewPromptBlock,
  createWorldCharacterAnchorDraft,
  createWorldFactionDraft,
  createWorldHistoricalEventDraft,
  createWorldLocationDraft,
  createWorldRegionDraft,
  createWorldRuleDraft,
  getWorldviewStats,
  hasWorldviewContent,
  normalizeWorldview,
} from '../../services/worldviewService';
import type {
  Episode,
  WorldCharacterAnchor,
  WorldFaction,
  WorldHistoricalEvent,
  WorldLocation,
  WorldRegion,
  WorldRule,
  Worldview,
} from '../../core/types';

type WorldviewTab = 'settings' | 'map' | 'regions' | 'locations';
type WorldviewTextField =
  | 'name'
  | 'concept'
  | 'era'
  | 'climate'
  | 'techLevel'
  | 'culturalTone'
  | 'coreConflict'
  | 'consistencyRules'
  | 'visualIdentity'
  | 'soundtrackDirection';

const tw = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`worldview:${key}`, { defaultValue: key, ...options });

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

const TABS: Array<{ key: WorldviewTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'settings', label: 'editor.tabs.settings', icon: Globe2 },
  { key: 'map', label: 'editor.tabs.map', icon: MapIcon },
  { key: 'regions', label: 'editor.tabs.regions', icon: Layers3 },
  { key: 'locations', label: 'editor.tabs.locations', icon: MapPinned },
];

const SURFACE =
  'rounded-3xl border border-[var(--border-primary)] bg-[var(--bg-primary)] shadow-[0_18px_60px_rgba(0,0,0,0.16)]';
const INPUT =
  'w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]';
const TEXTAREA = `${INPUT} min-h-[112px] resize-y`;
const BUTTON_BASE =
  'inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-[0.18em] transition-colors disabled:cursor-not-allowed disabled:opacity-70';
const PRIMARY_BUTTON = `${BUTTON_BASE} bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]`;
const SECONDARY_BUTTON = `${BUTTON_BASE} border border-[var(--border-secondary)] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)]`;
const DANGER_BUTTON = `${BUTTON_BASE} border border-[var(--error-border)] text-[var(--error-text)] hover:bg-[var(--error-bg)]`;

const WORLD_FIELDS: Array<{
  key: WorldviewTextField;
  label: string;
  placeholder: string;
  multiline?: boolean;
  span?: 'half' | 'full';
}> = [
  { key: 'name', label: 'editor.fields.world.name.label', placeholder: 'editor.fields.world.name.placeholder', span: 'half' },
  { key: 'era', label: 'editor.fields.world.era.label', placeholder: 'editor.fields.world.era.placeholder', span: 'half' },
  { key: 'climate', label: 'editor.fields.world.climate.label', placeholder: 'editor.fields.world.climate.placeholder', span: 'half' },
  { key: 'techLevel', label: 'editor.fields.world.techLevel.label', placeholder: 'editor.fields.world.techLevel.placeholder', span: 'half' },
  {
    key: 'culturalTone',
    label: 'editor.fields.world.culturalTone.label',
    placeholder: 'editor.fields.world.culturalTone.placeholder',
    multiline: true,
    span: 'half',
  },
  {
    key: 'coreConflict',
    label: 'editor.fields.world.coreConflict.label',
    placeholder: 'editor.fields.world.coreConflict.placeholder',
    multiline: true,
    span: 'half',
  },
  {
    key: 'concept',
    label: 'editor.fields.world.concept.label',
    placeholder: 'editor.fields.world.concept.placeholder',
    multiline: true,
    span: 'full',
  },
  {
    key: 'consistencyRules',
    label: 'editor.fields.world.consistencyRules.label',
    placeholder: 'editor.fields.world.consistencyRules.placeholder',
    multiline: true,
    span: 'full',
  },
  {
    key: 'visualIdentity',
    label: 'editor.fields.world.visualIdentity.label',
    placeholder: 'editor.fields.world.visualIdentity.placeholder',
    multiline: true,
    span: 'full',
  },
  {
    key: 'soundtrackDirection',
    label: 'editor.fields.world.soundtrackDirection.label',
    placeholder: 'editor.fields.world.soundtrackDirection.placeholder',
    multiline: true,
    span: 'full',
  },
];

const REGION_FIELDS: Array<{
  key: keyof Omit<WorldRegion, 'id'>;
  label: string;
  placeholder: string;
  multiline?: boolean;
  span?: 'half' | 'full';
}> = [
  { key: 'name', label: 'editor.fields.region.name.label', placeholder: 'editor.fields.region.name.placeholder', span: 'half' },
  { key: 'climate', label: 'editor.fields.region.climate.label', placeholder: 'editor.fields.region.climate.placeholder', span: 'half' },
  { key: 'terrain', label: 'editor.fields.region.terrain.label', placeholder: 'editor.fields.region.terrain.placeholder', span: 'half' },
  { key: 'architecture', label: 'editor.fields.region.architecture.label', placeholder: 'editor.fields.region.architecture.placeholder', span: 'half' },
  {
    key: 'summary',
    label: 'editor.fields.region.summary.label',
    placeholder: 'editor.fields.region.summary.placeholder',
    multiline: true,
    span: 'full',
  },
  { key: 'culture', label: 'editor.fields.region.culture.label', placeholder: 'editor.fields.region.culture.placeholder', multiline: true, span: 'half' },
  { key: 'visualStyle', label: 'editor.fields.region.visualStyle.label', placeholder: 'editor.fields.region.visualStyle.placeholder', multiline: true, span: 'half' },
  { key: 'colorPalette', label: 'editor.fields.region.colorPalette.label', placeholder: 'editor.fields.region.colorPalette.placeholder', span: 'half' },
  {
    key: 'musicStyle',
    label: 'editor.fields.region.musicStyle.label',
    placeholder: 'editor.fields.region.musicStyle.placeholder',
    multiline: true,
    span: 'half',
  },
  {
    key: 'ambientSound',
    label: 'editor.fields.region.ambientSound.label',
    placeholder: 'editor.fields.region.ambientSound.placeholder',
    multiline: true,
    span: 'half',
  },
  { key: 'landmarks', label: 'editor.fields.region.landmarks.label', placeholder: 'editor.fields.region.landmarks.placeholder', multiline: true, span: 'half' },
];

const LOCATION_FIELDS: Array<{
  key: keyof Omit<WorldLocation, 'id' | 'regionId'>;
  label: string;
  placeholder: string;
  multiline?: boolean;
  span?: 'half' | 'full';
}> = [
  { key: 'name', label: 'editor.fields.location.name.label', placeholder: 'editor.fields.location.name.placeholder', span: 'half' },
  { key: 'type', label: 'editor.fields.location.type.label', placeholder: 'editor.fields.location.type.placeholder', span: 'half' },
  {
    key: 'summary',
    label: 'editor.fields.location.summary.label',
    placeholder: 'editor.fields.location.summary.placeholder',
    multiline: true,
    span: 'full',
  },
  {
    key: 'visualAnchor',
    label: 'editor.fields.location.visualAnchor.label',
    placeholder: 'editor.fields.location.visualAnchor.placeholder',
    multiline: true,
    span: 'half',
  },
  {
    key: 'storyFunction',
    label: 'editor.fields.location.storyFunction.label',
    placeholder: 'editor.fields.location.storyFunction.placeholder',
    multiline: true,
    span: 'half',
  },
  { key: 'bestTime', label: 'editor.fields.location.bestTime.label', placeholder: 'editor.fields.location.bestTime.placeholder', span: 'half' },
  { key: 'mood', label: 'editor.fields.location.mood.label', placeholder: 'editor.fields.location.mood.placeholder', span: 'half' },
  {
    key: 'musicCue',
    label: 'editor.fields.location.musicCue.label',
    placeholder: 'editor.fields.location.musicCue.placeholder',
    multiline: true,
    span: 'full',
  },
];

const FACTION_FIELDS: Array<{
  key: keyof Omit<WorldFaction, 'id'>;
  label: string;
  placeholder: string;
  multiline?: boolean;
  span?: 'half' | 'full';
}> = [
  { key: 'name', label: 'editor.fields.faction.name.label', placeholder: 'editor.fields.faction.name.placeholder', span: 'half' },
  { key: 'powerBase', label: 'editor.fields.faction.powerBase.label', placeholder: 'editor.fields.faction.powerBase.placeholder', span: 'half' },
  { key: 'summary', label: 'editor.fields.faction.summary.label', placeholder: 'editor.fields.faction.summary.placeholder', multiline: true, span: 'full' },
  { key: 'goals', label: 'editor.fields.faction.goals.label', placeholder: 'editor.fields.faction.goals.placeholder', multiline: true, span: 'half' },
  { key: 'ideology', label: 'editor.fields.faction.ideology.label', placeholder: 'editor.fields.faction.ideology.placeholder', multiline: true, span: 'half' },
  { key: 'relationships', label: 'editor.fields.faction.relationships.label', placeholder: 'editor.fields.faction.relationships.placeholder', multiline: true, span: 'half' },
  { key: 'visualStyle', label: 'editor.fields.faction.visualStyle.label', placeholder: 'editor.fields.faction.visualStyle.placeholder', multiline: true, span: 'half' },
  { key: 'musicStyle', label: 'editor.fields.faction.musicStyle.label', placeholder: 'editor.fields.faction.musicStyle.placeholder', multiline: true, span: 'full' },
];

const RULE_FIELDS: Array<{
  key: keyof Omit<WorldRule, 'id'>;
  label: string;
  placeholder: string;
  multiline?: boolean;
  span?: 'half' | 'full';
}> = [
  { key: 'name', label: 'editor.fields.rule.name.label', placeholder: 'editor.fields.rule.name.placeholder', span: 'half' },
  { key: 'scope', label: 'editor.fields.rule.scope.label', placeholder: 'editor.fields.rule.scope.placeholder', span: 'half' },
  { key: 'summary', label: 'editor.fields.rule.summary.label', placeholder: 'editor.fields.rule.summary.placeholder', multiline: true, span: 'full' },
  { key: 'impact', label: 'editor.fields.rule.impact.label', placeholder: 'editor.fields.rule.impact.placeholder', multiline: true, span: 'half' },
  { key: 'exceptions', label: 'editor.fields.rule.exceptions.label', placeholder: 'editor.fields.rule.exceptions.placeholder', multiline: true, span: 'half' },
];

const EVENT_FIELDS: Array<{
  key: keyof Omit<WorldHistoricalEvent, 'id' | 'involvedFactionIds' | 'relatedRegionIds'>;
  label: string;
  placeholder: string;
  multiline?: boolean;
  span?: 'half' | 'full';
}> = [
  { key: 'name', label: 'editor.fields.event.name.label', placeholder: 'editor.fields.event.name.placeholder', span: 'half' },
  { key: 'era', label: 'editor.fields.event.era.label', placeholder: 'editor.fields.event.era.placeholder', span: 'half' },
  { key: 'summary', label: 'editor.fields.event.summary.label', placeholder: 'editor.fields.event.summary.placeholder', multiline: true, span: 'full' },
  { key: 'consequences', label: 'editor.fields.event.consequences.label', placeholder: 'editor.fields.event.consequences.placeholder', multiline: true, span: 'full' },
];

const CHARACTER_ANCHOR_FIELDS: Array<{
  key: keyof Omit<WorldCharacterAnchor, 'id' | 'factionId' | 'homeRegionId' | 'homeLocationId'>;
  label: string;
  placeholder: string;
  multiline?: boolean;
  span?: 'half' | 'full';
}> = [
  { key: 'characterName', label: 'editor.fields.characterAnchor.characterName.label', placeholder: 'editor.fields.characterAnchor.characterName.placeholder', span: 'half' },
  { key: 'worldviewRole', label: 'editor.fields.characterAnchor.worldviewRole.label', placeholder: 'editor.fields.characterAnchor.worldviewRole.placeholder', multiline: true, span: 'half' },
  { key: 'worldviewNeed', label: 'editor.fields.characterAnchor.worldviewNeed.label', placeholder: 'editor.fields.characterAnchor.worldviewNeed.placeholder', multiline: true, span: 'half' },
  { key: 'taboo', label: 'editor.fields.characterAnchor.taboo.label', placeholder: 'editor.fields.characterAnchor.taboo.placeholder', multiline: true, span: 'half' },
  { key: 'signatureMotif', label: 'editor.fields.characterAnchor.signatureMotif.label', placeholder: 'editor.fields.characterAnchor.signatureMotif.placeholder', multiline: true, span: 'full' },
];

const WORLD_CORE_FIELDS = WORLD_FIELDS.filter((field) =>
  ['name', 'concept', 'era', 'coreConflict', 'visualIdentity', 'consistencyRules'].includes(field.key)
);

const REGION_CORE_FIELDS = REGION_FIELDS.filter((field) =>
  ['name', 'summary', 'terrain', 'architecture', 'visualStyle', 'colorPalette', 'landmarks'].includes(String(field.key))
);

const LOCATION_CORE_FIELDS = LOCATION_FIELDS.filter((field) =>
  ['name', 'type', 'summary', 'visualAnchor', 'storyFunction', 'bestTime', 'mood'].includes(String(field.key))
);

const FACTION_CORE_FIELDS = FACTION_FIELDS.filter((field) =>
  ['name', 'powerBase', 'summary', 'goals', 'relationships', 'visualStyle'].includes(String(field.key))
);

const RULE_CORE_FIELDS = RULE_FIELDS.filter((field) =>
  ['name', 'scope', 'summary', 'impact'].includes(String(field.key))
);

const DisclosureCard: React.FC<{
  title: string;
  description?: string;
  children: React.ReactNode;
}> = ({ title, description, children }) => (
  <details className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)]">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-[var(--text-primary)]">
      <div>
        <div>{tw(title)}</div>
        {description ? <p className="mt-1 text-xs leading-5 text-[var(--text-tertiary)]">{tw(description)}</p> : null}
      </div>
      <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform [details[open]_&]:rotate-180" />
    </summary>
    <div className="border-t border-[var(--border-subtle)] p-4">{children}</div>
  </details>
);

const Field: React.FC<{
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  multiline?: boolean;
}> = ({ label, value, onChange, placeholder, multiline = false }) => (
  <label className="flex flex-col gap-2">
    <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tw(label)}</span>
    {multiline ? (
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder ? tw(placeholder) : undefined}
        className={TEXTAREA}
      />
    ) : (
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder ? tw(placeholder) : undefined}
        className={INPUT}
      />
    )}
  </label>
);

const SectionCard: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, description, action, children }) => (
  <section className={`${SURFACE} overflow-hidden`}>
    <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-5 py-4 md:flex-row md:items-center md:justify-between">
      <div>
        <h2 className="text-base font-semibold text-[var(--text-primary)]">{tw(title)}</h2>
        {description ? <p className="mt-1 text-sm leading-6 text-[var(--text-tertiary)]">{tw(description)}</p> : null}
      </div>
      {action}
    </div>
    <div className="p-5">{children}</div>
  </section>
);

const StatCard: React.FC<{
  label: string;
  value: string | number;
  hint?: string;
}> = ({ label, value, hint }) => (
  <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-primary)] px-4 py-4">
    <div className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tw(label)}</div>
    <div className="mt-2 text-2xl font-light text-[var(--text-primary)]">{value}</div>
    {hint ? <div className="mt-2 text-xs leading-5 text-[var(--text-tertiary)]">{tw(hint)}</div> : null}
  </div>
);

const EmptyState: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, description, action }) => (
  <div className="rounded-2xl border border-dashed border-[var(--border-primary)] bg-[var(--bg-sunken)] px-6 py-14 text-center">
    <Icon className="mx-auto h-10 w-10 text-[var(--text-muted)] opacity-40" />
    <p className="mt-4 text-base font-medium text-[var(--text-primary)]">{tw(title)}</p>
    <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-[var(--text-tertiary)]">{tw(description)}</p>
    {action ? <div className="mt-5 flex flex-wrap justify-center gap-3">{action}</div> : null}
  </div>
);

const confirmDangerousWorldviewChange = (
  showAlert: ReturnType<typeof useAlert>['showAlert'],
  title: string,
  message: string,
  confirmText: string,
  onConfirm: () => void
) => {
  showAlert(tw(message), {
    title: tw(title),
    type: 'warning',
    showCancel: true,
    confirmText: tw(confirmText),
    cancelText: tw('editor.actions.cancel'),
    onConfirm,
  });
};

const ActionButton: React.FC<{
  label: string;
  onClick: () => void;
  icon?: React.ComponentType<{ className?: string }>;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
}> = ({ label, onClick, icon: Icon, loading = false, disabled = false, variant = 'secondary' }) => {
  const className =
    variant === 'primary' ? PRIMARY_BUTTON : variant === 'danger' ? DANGER_BUTTON : SECONDARY_BUTTON;

  return (
    <button onClick={onClick} disabled={disabled || loading} className={className}>
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : Icon ? <Icon className="h-3.5 w-3.5" /> : null}
      {tw(label)}
    </button>
  );
};

const normalizeStoryText = (value?: string | null): string =>
  String(value || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const truncateStoryText = (value: string, maxChars: number): string => {
  const normalized = normalizeStoryText(value);
  if (!normalized) return '';
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trim()}...`;
};

const buildEpisodeStoryBlock = (episode: Episode, translate: TranslateFn): string => {
  const parts: string[] = [];
  const title = normalizeStoryText(episode.title);
  if (title) {
    parts.push(translate('editor.storySource.block.title', { value: title }));
  }

  const rawScript = normalizeStoryText(episode.rawScript);
  if (rawScript) {
    parts.push(rawScript);
  } else if (episode.scriptData) {
    const logline = normalizeStoryText(episode.scriptData.logline);
    if (logline) {
      parts.push(translate('editor.storySource.block.logline', { value: logline }));
    }

    const storyParagraphs = Array.isArray(episode.scriptData.storyParagraphs)
      ? episode.scriptData.storyParagraphs
          .map((paragraph, index) => `${index + 1}. ${normalizeStoryText(paragraph.text)}`)
          .filter((item) => item.trim().length > 0)
          .join('\n')
      : '';

    if (storyParagraphs) {
      parts.push(translate('editor.storySource.block.paragraphs', { value: storyParagraphs }));
    }
  }

  return normalizeStoryText(parts.join('\n\n'));
};

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy copy
  }

  if (typeof document === 'undefined') {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
};

const isFulfilled = <T,>(result: PromiseSettledResult<T>): result is PromiseFulfilledResult<T> =>
  result.status === 'fulfilled';

const mergeById = <T extends { id: string }>(currentItems: T[], nextItems: T[]): T[] => {
  const nextMap = new Map(nextItems.map((item) => [item.id, item] as const));
  const merged = currentItems.map((item) => nextMap.get(item.id) || item);
  nextItems.forEach((item) => {
    if (!merged.some((existing) => existing.id === item.id)) {
      merged.push(item);
    }
  });
  return merged;
};

const WorldviewEditorScreen: React.FC = () => {
  const { t } = useTranslation('worldview');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const tv = (key: string, options?: Record<string, unknown>) => tt(`editor.${key}`, options);
  const navigate = useNavigate();
  const { showAlert } = useAlert();
  const { project, loading, updateProject, updateProjectState, allEpisodes } = useProjectContext();
  const [activeTab, setActiveTab] = useState<WorldviewTab>('settings');
  const [firstRule, setFirstRule] = useState('');
  const [savingRule, setSavingRule] = useState(false);
  const [showFullEditor, setShowFullEditor] = useState(false);
  const [isGeneratingWorldview, setIsGeneratingWorldview] = useState(false);
  const [worldviewGenerationStage, setWorldviewGenerationStage] = useState('');
  const [isGeneratingMapDraft, setIsGeneratingMapDraft] = useState(false);
  const [isGeneratingMapImage, setIsGeneratingMapImage] = useState(false);
  const [generatingRegionId, setGeneratingRegionId] = useState<string | null>(null);
  const [generatingLocationId, setGeneratingLocationId] = useState<string | null>(null);
  const mapFileInputRef = useRef<HTMLInputElement | null>(null);

  const worldview = useMemo(() => normalizeWorldview(project?.worldview), [project?.worldview]);
  const stats = useMemo(() => getWorldviewStats(worldview), [worldview]);
  const preferredLanguage = useMemo(
    () => project?.language || allEpisodes.find((episode) => episode.language)?.language || tt('editor.language.chinese'),
    [allEpisodes, project?.language]
  );
  const preferredModel = useMemo(
    () =>
      getActiveChatModel()?.id ||
      allEpisodes.find((episode) => String(episode.shotGenerationModel || '').trim())?.shotGenerationModel ||
      DEFAULT_CHAT_MODEL_ID,
    [allEpisodes]
  );
  const worldviewStorySource = useMemo(() => {
    const sections: string[] = [];
    let remaining = 18000;

    const pushSection = (title: string, content?: string | null, perSectionLimit: number = 4200) => {
      const normalized = truncateStoryText(content || '', Math.min(perSectionLimit, remaining));
      if (!normalized || remaining <= 0) return;

      const block = `${title}\n${normalized}`;
      if (block.length > remaining) {
        const allowedContent = Math.max(0, remaining - title.length - 4);
        if (allowedContent <= 40) return;
        sections.push(`${title}\n${truncateStoryText(normalized, allowedContent)}`);
        remaining = 0;
        return;
      }

      sections.push(block);
      remaining -= block.length + 2;
    };

    pushSection(
      tv('storySource.projectInfo'),
      [
        project?.title ? tv('storySource.projectTitle', { value: project.title }) : '',
        project?.description ? tv('storySource.projectDescription', { value: project.description }) : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      2400
    );

    [...allEpisodes]
      .sort((a, b) => a.episodeNumber - b.episodeNumber)
      .forEach((episode) => {
        if (remaining <= 120) return;
        const storyBlock = buildEpisodeStoryBlock(episode, tt);
        if (!storyBlock) return;
        pushSection(tv('storySource.episode', { number: episode.episodeNumber }), storyBlock, 4200);
      });

    return sections.join('\n\n').trim();
  }, [allEpisodes, project?.description, project?.title]);
  const storySourceEpisodes = useMemo(
    () =>
      [...allEpisodes]
        .sort((a, b) => a.episodeNumber - b.episodeNumber)
        .map((episode) => ({
          episode,
          storyBlock: buildEpisodeStoryBlock(episode, tt),
        }))
        .filter((entry) => entry.storyBlock.length > 0),
    [allEpisodes]
  );
  const worldviewPromptPreview = useMemo(
    () =>
      buildWorldviewPromptBlock(worldview, {
        mode: 'structure',
        maxChars: 1800,
      }),
    [worldview]
  );
  const worldviewSourcePreview = useMemo(() => truncateStoryText(worldviewStorySource, 1200), [worldviewStorySource]);
  const regionNameById = useMemo(
    () => new Map(worldview.regions.map((region) => [region.id, region.name || tv('fallbacks.untitledRegion')])),
    [worldview.regions]
  );
  const worldviewHealthLabel = useMemo(() => {
    if (!hasWorldviewContent(worldview)) return tv('health.draftPending');
    if (stats.regionCount === 0 || stats.locationCount === 0) return tv('health.structurePending');
    if (!stats.hasMap) return tv('health.refinementReady');
    return tv('health.established');
  }, [stats, worldview]);
  const worldviewHealthHint = useMemo(() => {
    if (!hasWorldviewContent(worldview)) return tv('health.hintDraftPending');
    if (stats.regionCount === 0) return tv('health.hintAddRegions');
    if (stats.locationCount === 0) return tv('health.hintAddLocations');
    if (!stats.hasMap) return tv('health.hintAddMap');
    return tv('health.hintReady');
  }, [stats, worldview]);
  const worldviewGenerationLabel = useMemo(
    () =>
      isGeneratingWorldview
        ? tv('generation.loadingStage', {
            stage: worldviewGenerationStage ? tt(worldviewGenerationStage) : tv('generation.processing'),
          })
        : tv('generation.fromStory'),
    [isGeneratingWorldview, worldviewGenerationStage]
  );
  const structureOverview = useMemo(
    () => stats.regionCount + stats.locationCount,
    [stats.locationCount, stats.regionCount]
  );
  const workflowCards = useMemo(
    () => [
      {
        title: tv('workflow.parser.title'),
        desc: tv('workflow.parser.description'),
      },
      {
        title: tv('workflow.rewriting.title'),
        desc: tv('workflow.rewriting.description'),
      },
      {
        title: tv('workflow.characterScene.title'),
        desc: tv('workflow.characterScene.description'),
      },
      {
        title: tv('workflow.shotContinuity.title'),
        desc: tv('workflow.shotContinuity.description'),
      },
    ],
    [tv]
  );

  const updateWorldview = (updater: (prev: Worldview) => Worldview) => {
    updateProject({
      worldview: updater(normalizeWorldview(project?.worldview)),
    });
  };

  const setWorldField = (field: WorldviewTextField, value: string) => {
    updateWorldview((prev) => ({ ...prev, [field]: value }));
  };

  const updateRegion = (regionId: string, updater: (prev: WorldRegion) => WorldRegion) => {
    updateWorldview((prev) => ({
      ...prev,
      regions: prev.regions.map((region) => (region.id === regionId ? updater(region) : region)),
    }));
  };

  const updateLocation = (locationId: string, updater: (prev: WorldLocation) => WorldLocation) => {
    updateWorldview((prev) => ({
      ...prev,
      locations: prev.locations.map((location) => (location.id === locationId ? updater(location) : location)),
    }));
  };

  const updateFaction = (factionId: string, updater: (prev: WorldFaction) => WorldFaction) => {
    updateWorldview((prev) => ({
      ...prev,
      factions: prev.factions.map((faction) => (faction.id === factionId ? updater(faction) : faction)),
    }));
  };

  const updateRule = (ruleId: string, updater: (prev: WorldRule) => WorldRule) => {
    updateWorldview((prev) => ({
      ...prev,
      rules: prev.rules.map((rule) => (rule.id === ruleId ? updater(rule) : rule)),
    }));
  };

  const updateHistoricalEvent = (
    eventId: string,
    updater: (prev: WorldHistoricalEvent) => WorldHistoricalEvent
  ) => {
    updateWorldview((prev) => ({
      ...prev,
      historicalEvents: prev.historicalEvents.map((event) => (event.id === eventId ? updater(event) : event)),
    }));
  };

  const updateCharacterAnchor = (
    anchorId: string,
    updater: (prev: WorldCharacterAnchor) => WorldCharacterAnchor
  ) => {
    updateWorldview((prev) => ({
      ...prev,
      characterAnchors: prev.characterAnchors.map((anchor) => (anchor.id === anchorId ? updater(anchor) : anchor)),
    }));
  };

  const addRegion = () => {
    updateWorldview((prev) => ({
      ...prev,
      regions: [...prev.regions, createWorldRegionDraft()],
    }));
    setActiveTab('regions');
  };

  const addLocation = () => {
    updateWorldview((prev) => ({
      ...prev,
      locations: [...prev.locations, createWorldLocationDraft(prev.regions[0]?.id)],
    }));
    setActiveTab('locations');
  };

  const addFaction = () => {
    updateWorldview((prev) => ({
      ...prev,
      factions: [...prev.factions, createWorldFactionDraft()],
    }));
  };

  const addRule = () => {
    updateWorldview((prev) => ({
      ...prev,
      rules: [...prev.rules, createWorldRuleDraft()],
    }));
  };

  const addHistoricalEvent = () => {
    updateWorldview((prev) => ({
      ...prev,
      historicalEvents: [...prev.historicalEvents, createWorldHistoricalEventDraft()],
    }));
  };

  const addCharacterAnchor = () => {
    updateWorldview((prev) => ({
      ...prev,
      characterAnchors: [...prev.characterAnchors, createWorldCharacterAnchorDraft()],
    }));
  };

  const deleteRegion = (region: WorldRegion) => {
      showAlert(tv('confirmations.deleteRegion.inlineMessage', { name: region.name || tv('fallbacks.untitledRegion') }), {
        type: 'warning',
        showCancel: true,
        confirmText: tv('actions.deleteRegion'),
        cancelText: tv('actions.cancel'),
      onConfirm: () => {
        updateWorldview((prev) => ({
          ...prev,
          regions: prev.regions.filter((item) => item.id !== region.id),
          locations: prev.locations.map((location) =>
            location.regionId === region.id ? { ...location, regionId: undefined } : location
          ),
        }));
      },
    });
  };

  const deleteLocation = (location: WorldLocation) => {
    showAlert(tv('confirmations.deleteLocation.inlineMessage', { name: location.name || tv('fallbacks.untitledLocation') }), {
      type: 'warning',
      showCancel: true,
      confirmText: tv('actions.deleteLocation'),
      cancelText: tv('actions.cancel'),
      onConfirm: () => {
        updateWorldview((prev) => ({
          ...prev,
          locations: prev.locations.filter((item) => item.id !== location.id),
        }));
      },
    });
  };

  const deleteFaction = (faction: WorldFaction) => {
    updateWorldview((prev) => ({
      ...prev,
      factions: prev.factions.filter((item) => item.id !== faction.id),
      historicalEvents: prev.historicalEvents.map((event) => ({
        ...event,
        involvedFactionIds: event.involvedFactionIds.filter((id) => id !== faction.id),
      })),
      characterAnchors: prev.characterAnchors.map((anchor) =>
        anchor.factionId === faction.id ? { ...anchor, factionId: undefined } : anchor
      ),
    }));
  };

  const deleteRule = (rule: WorldRule) => {
    updateWorldview((prev) => ({
      ...prev,
      rules: prev.rules.filter((item) => item.id !== rule.id),
    }));
  };

  const deleteHistoricalEvent = (event: WorldHistoricalEvent) => {
    updateWorldview((prev) => ({
      ...prev,
      historicalEvents: prev.historicalEvents.filter((item) => item.id !== event.id),
    }));
  };

  const deleteCharacterAnchor = (anchor: WorldCharacterAnchor) => {
    updateWorldview((prev) => ({
      ...prev,
      characterAnchors: prev.characterAnchors.filter((item) => item.id !== anchor.id),
    }));
  };

  const confirmDeleteRegion = (region: WorldRegion) => {
    const linkedLocationCount = worldview.locations.filter((location) => location.regionId === region.id).length;
    confirmDangerousWorldviewChange(
      showAlert,
      'editor.actions.deleteRegion',
      [
        tv('confirmations.deleteRegion.title', { name: region.name || tv('fallbacks.untitledRegion') }),
        '',
        linkedLocationCount > 0
          ? tv('confirmations.deleteRegion.impact', { count: linkedLocationCount })
          : tv('confirmations.deleteRegion.safe'),
      ].join('\n'),
      'editor.actions.deleteRegion',
      () => {
        updateWorldview((prev) => ({
          ...prev,
          regions: prev.regions.filter((item) => item.id !== region.id),
          locations: prev.locations.map((location) =>
            location.regionId === region.id ? { ...location, regionId: undefined } : location
          ),
        }));
      }
    );
  };

  const confirmDeleteLocation = (location: WorldLocation) => {
    confirmDangerousWorldviewChange(
      showAlert,
      'editor.actions.deleteLocation',
      tv('confirmations.deleteLocation.title', {
        name: location.name || tv('fallbacks.untitledLocation'),
      }),
      'editor.actions.deleteLocation',
      () => {
        updateWorldview((prev) => ({
          ...prev,
          locations: prev.locations.filter((item) => item.id !== location.id),
        }));
      }
    );
  };

  const confirmDeleteFaction = (faction: WorldFaction) => {
    const linkedEventCount = worldview.historicalEvents.filter((event) => event.involvedFactionIds.includes(faction.id)).length;
    const linkedAnchorCount = worldview.characterAnchors.filter((anchor) => anchor.factionId === faction.id).length;
    confirmDangerousWorldviewChange(
      showAlert,
      'editor.actions.deleteFaction',
      [
        tv('confirmations.deleteFaction.title', { name: faction.name || tv('fallbacks.untitledFaction') }),
        '',
        linkedEventCount > 0 ? tv('confirmations.deleteFaction.eventImpact', { count: linkedEventCount }) : null,
        linkedAnchorCount > 0 ? tv('confirmations.deleteFaction.anchorImpact', { count: linkedAnchorCount }) : null,
      ].filter(Boolean).join('\n'),
      'editor.actions.deleteFaction',
      () => deleteFaction(faction)
    );
  };

  const confirmDeleteRule = (rule: WorldRule) => {
    confirmDangerousWorldviewChange(
      showAlert,
      'editor.actions.deleteRule',
      tv('confirmations.deleteRule.title', {
        name: rule.name || tv('fallbacks.untitledRule'),
      }),
      'editor.actions.deleteRule',
      () => deleteRule(rule)
    );
  };

  const confirmDeleteHistoricalEvent = (event: WorldHistoricalEvent) => {
    confirmDangerousWorldviewChange(
      showAlert,
      'editor.actions.deleteHistoricalEvent',
      tv('confirmations.deleteHistoricalEvent.title', {
        name: event.name || tv('fallbacks.untitledEvent'),
      }),
      'editor.actions.deleteEvent',
      () => deleteHistoricalEvent(event)
    );
  };

  const confirmDeleteCharacterAnchor = (anchor: WorldCharacterAnchor) => {
    confirmDangerousWorldviewChange(
      showAlert,
      'editor.actions.deleteCharacterAnchor',
      tv('confirmations.deleteCharacterAnchor.title', {
        name: anchor.characterName || tv('fallbacks.untitledCharacter'),
      }),
      'editor.actions.deleteAnchor',
      () => deleteCharacterAnchor(anchor)
    );
  };

  const ensureStorySource = (actionKey: string): string | null => {
    const storySource = worldviewStorySource.trim();
    if (storySource) {
      return storySource;
    }

    showAlert(tv('alerts.noStorySource', { action: tv(actionKey) }), {
      type: 'warning',
    });
    return null;
  };

  const handleUploadMap = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const base64 = await convertImageToBase64(file);
      updateWorldview((prev) => ({
        ...prev,
        map: {
          ...prev.map,
          image: base64,
        },
      }));
      showAlert(tv('alerts.mapUploadSuccess'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tv('alerts.mapUploadFailed'), { type: 'error' });
    } finally {
      event.target.value = '';
    }
  };

  const fillSuggestedMapPrompt = () => {
    updateWorldview((prev) => ({
      ...prev,
      map: {
        ...prev.map,
        prompt: buildSuggestedWorldMapPrompt(prev),
      },
    }));
    showAlert(tv('alerts.mapPromptSuggested'), { type: 'success' });
  };

  const confirmRefreshWorldview = (): Promise<boolean> =>
    new Promise((resolve) => {
      if (!hasWorldviewContent(worldview)) {
        resolve(true);
        return;
      }

      showAlert(tv('alerts.refreshWorldviewWarning'), {
        type: 'warning',
        showCancel: true,
        confirmText: tv('actions.continueGeneration'),
        cancelText: tv('actions.cancel'),
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });

  const handleGenerateWorldview = async () => {
      const storySource = ensureStorySource('actions.generateWorldview');
    if (!storySource) return;

    const shouldContinue = await confirmRefreshWorldview();
    if (!shouldContinue) return;

    setIsGeneratingWorldview(true);
    try {
      const generated = await generateWorldviewFromStory({
        projectTitle: project?.title,
        projectDescription: project?.description,
        storyText: storySource,
        currentWorldview: worldview,
        language: preferredLanguage,
        model: preferredModel,
      });

      updateProject({
        worldview: normalizeWorldview({
          ...generated,
          map: {
            ...generated.map,
            image: generated.map.image || worldview.map.image,
          },
        }),
      });
      setActiveTab('settings');
      showAlert(tv('alerts.worldviewGenerated'), {
        type: 'success',
      });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tv('alerts.worldviewGenerateFailed'), {
        type: 'error',
      });
    } finally {
      setIsGeneratingWorldview(false);
    }
  };

  const handleGenerateWorldviewPipeline = async () => {
    const storySource = ensureStorySource('actions.generateWorldview');
    if (!storySource) return;

    const shouldContinue = await confirmRefreshWorldview();
    if (!shouldContinue) return;

    setIsGeneratingWorldview(true);
    setWorldviewGenerationStage('editor.generation.stages.framework');
    try {
      const requestBase = {
        projectTitle: project?.title,
        projectDescription: project?.description,
        storyText: storySource,
        language: preferredLanguage,
        model: preferredModel,
      };
      let partialFailureCount = 0;
      let workingWorldview = worldview;
      const commitWorldview = (nextWorldview: Worldview) => {
        const normalized = normalizeWorldview({
          ...nextWorldview,
          map: {
            ...nextWorldview.map,
            image: nextWorldview.map.image || workingWorldview.map.image,
          },
        });
        workingWorldview = normalized;
        updateProject({ worldview: normalized });
        return normalized;
      };

      const seededWorldview = await generateWorldviewSeedFromStory({
        ...requestBase,
        currentWorldview: workingWorldview,
      });
      commitWorldview(seededWorldview);
      setActiveTab('settings');

      setWorldviewGenerationStage('editor.generation.stages.structureParallel');
      const [mapResults, factionResults, ruleResults, regionResults] = await Promise.all([
        Promise.allSettled([
          generateWorldMapDraftFromStory({
            ...requestBase,
            currentWorldview: workingWorldview,
          }),
        ]),
        Promise.allSettled([
          generateWorldFactionsFromStory({
            ...requestBase,
            currentWorldview: workingWorldview,
          }),
        ]),
        Promise.allSettled([
          generateWorldRulesFromStory({
            ...requestBase,
            currentWorldview: workingWorldview,
          }),
        ]),
        Promise.allSettled(
          workingWorldview.regions.map((region) =>
            generateWorldRegionFromStory({
              ...requestBase,
              currentWorldview: workingWorldview,
              targetRegion: region,
            })
          )
        ),
      ]);

      const mapResult = mapResults[0];
      const factionResult = factionResults[0];
      const ruleResult = ruleResults[0];
      const successfulRegions = regionResults.filter(isFulfilled).map((result) => result.value);
      partialFailureCount += [mapResult, factionResult, ruleResult].filter((result) => result.status === 'rejected').length;
      partialFailureCount += regionResults.filter((result) => result.status === 'rejected').length;

      commitWorldview({
        ...workingWorldview,
        map: isFulfilled(mapResult)
          ? {
              ...workingWorldview.map,
              prompt: mapResult.value.prompt || workingWorldview.map.prompt,
              notes: mapResult.value.notes || workingWorldview.map.notes,
            }
          : workingWorldview.map,
        factions:
          isFulfilled(factionResult) && factionResult.value.length > 0 ? factionResult.value : workingWorldview.factions,
        rules: isFulfilled(ruleResult) && ruleResult.value.length > 0 ? ruleResult.value : workingWorldview.rules,
        regions: successfulRegions.length > 0 ? mergeById(workingWorldview.regions, successfulRegions) : workingWorldview.regions,
      });

      setWorldviewGenerationStage('editor.generation.stages.locationCompletion');
      const locationSeedResults = await Promise.allSettled([
        generateWorldLocationSeedsFromStory({
          ...requestBase,
          currentWorldview: workingWorldview,
        }),
      ]);
      const locationSeedResult = locationSeedResults[0];
      partialFailureCount += locationSeedResult.status === 'rejected' ? 1 : 0;
      if (isFulfilled(locationSeedResult) && locationSeedResult.value.length > 0) {
        commitWorldview({
          ...workingWorldview,
          locations: locationSeedResult.value,
        });
      }

      const locationTargets = workingWorldview.locations;
      if (locationTargets.length > 0) {
        const locationResults = await Promise.allSettled(
          locationTargets.map((location) =>
            generateWorldLocationFromStory({
              ...requestBase,
              currentWorldview: workingWorldview,
              targetLocation: location,
              preferredRegionId: location.regionId,
            })
          )
        );
        const successfulLocations = locationResults.filter(isFulfilled).map((result) => result.value);
        partialFailureCount += locationResults.filter((result) => result.status === 'rejected').length;
        if (successfulLocations.length > 0) {
          commitWorldview({
            ...workingWorldview,
            locations: mergeById(workingWorldview.locations, successfulLocations),
          });
        }
      }

      setWorldviewGenerationStage('editor.generation.stages.historyAndCharacters');
      const [historicalEventResults, characterAnchorResults] = await Promise.all([
        Promise.allSettled([
          generateWorldHistoricalEventsFromStory({
            ...requestBase,
            currentWorldview: workingWorldview,
          }),
        ]),
        Promise.allSettled([
          generateWorldCharacterAnchorsFromStory({
            ...requestBase,
            currentWorldview: workingWorldview,
          }),
        ]),
      ]);
      const historicalEventResult = historicalEventResults[0];
      const characterAnchorResult = characterAnchorResults[0];
      partialFailureCount += [historicalEventResult, characterAnchorResult].filter((result) => result.status === 'rejected').length;

      commitWorldview({
        ...workingWorldview,
        historicalEvents:
          isFulfilled(historicalEventResult) && historicalEventResult.value.length > 0
            ? historicalEventResult.value
            : workingWorldview.historicalEvents,
        characterAnchors:
          isFulfilled(characterAnchorResult) && characterAnchorResult.value.length > 0
            ? characterAnchorResult.value
            : workingWorldview.characterAnchors,
      });

      showAlert(
        partialFailureCount > 0
          ? tv('alerts.worldviewPipelinePartial', {
              count: partialFailureCount,
            })
          : tv('alerts.worldviewPipelineComplete'),
        {
          type: partialFailureCount > 0 ? 'warning' : 'success',
        }
      );
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tv('alerts.worldviewGenerateFailed'), {
        type: 'error',
      });
    } finally {
      setIsGeneratingWorldview(false);
      setWorldviewGenerationStage('');
    }
  };

  const handleGenerateMapDraft = async () => {
    const storySource = ensureStorySource('actions.prepareMapPrompt');
    if (!storySource) return;

    setIsGeneratingMapDraft(true);
    try {
      const mapDraft = await generateWorldMapDraftFromStory({
        projectTitle: project?.title,
        projectDescription: project?.description,
        storyText: storySource,
        currentWorldview: worldview,
        language: preferredLanguage,
        model: preferredModel,
      });

      updateWorldview((prev) => ({
        ...prev,
        map: {
          ...prev.map,
          prompt: mapDraft.prompt || prev.map.prompt,
          notes: mapDraft.notes || prev.map.notes,
        },
      }));
      showAlert(tv('alerts.mapDraftGenerated'), {
        type: 'success',
      });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tv('alerts.mapDraftFailed'), {
        type: 'error',
      });
    } finally {
      setIsGeneratingMapDraft(false);
    }
  };

  const handleGenerateMapImage = async () => {
    const prompt = worldview.map.prompt || buildSuggestedWorldMapPrompt(worldview);
    if (!prompt.trim()) {
      showAlert(tv('alerts.mapImageMissingPrompt'), {
        type: 'warning',
      });
      return;
    }

    setIsGeneratingMapImage(true);
    try {
      let optimizedPrompt = '';
      const imageUrl = await generateImage(
        prompt,
        [],
        '16:9',
        false,
        false,
        'no characters, no portrait, no watermark, no UI, no screenshot, no photoreal satellite photo',
        {
          referencePackType: 'scene',
          onAutoOptimizedPrompt: ({ optimizedPrompt: nextPrompt }) => {
            optimizedPrompt = String(nextPrompt || '').trim();
          }
        }
      );

      updateWorldview((prev) => ({
        ...prev,
        map: {
          ...prev.map,
          prompt: optimizedPrompt || prompt,
          image: imageUrl,
        },
      }));
      showAlert(tv('alerts.mapImageGenerated'), {
        type: 'success',
      });
    } catch (error) {
      const optimizedPrompt =
        error instanceof Error && typeof (error as any).optimizedPrompt === 'string'
          ? String((error as any).optimizedPrompt || '').trim()
          : '';
      if (optimizedPrompt) {
        updateWorldview((prev) => ({
          ...prev,
          map: {
            ...prev.map,
            prompt: optimizedPrompt,
          },
        }));
      }
      showAlert(error instanceof Error ? error.message : tv('alerts.mapImageFailed'), {
        type: 'error',
      });
    } finally {
      setIsGeneratingMapImage(false);
    }
  };

  const handleGenerateRegionDraft = async (region: WorldRegion, mode: 'refine' | 'create' = 'refine') => {
    const storySource = ensureStorySource('actions.generateRegion');
    if (!storySource) return;

    setGeneratingRegionId(region.id);
    try {
      const generated = await generateWorldRegionFromStory({
        projectTitle: project?.title,
        projectDescription: project?.description,
        storyText: storySource,
        currentWorldview: worldview,
        targetRegion: region,
        language: preferredLanguage,
        model: preferredModel,
      });

      updateWorldview((prev) => ({
        ...prev,
        regions: prev.regions.map((item) => (item.id === region.id ? { ...generated, id: region.id } : item)),
      }));

      showAlert(mode === 'create' ? tv('alerts.regionGeneratedCreate') : tv('alerts.regionGeneratedRefined'), {
        type: 'success',
      });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tv('alerts.regionGenerateFailed'), {
        type: 'error',
      });
    } finally {
      setGeneratingRegionId(null);
    }
  };

  const handleGenerateLocationDraft = async (
    location: WorldLocation,
    mode: 'refine' | 'create' = 'refine'
  ) => {
    const storySource = ensureStorySource('actions.generateLocation');
    if (!storySource) return;

    setGeneratingLocationId(location.id);
    try {
      const generated = await generateWorldLocationFromStory({
        projectTitle: project?.title,
        projectDescription: project?.description,
        storyText: storySource,
        currentWorldview: worldview,
        targetLocation: location,
        preferredRegionId: location.regionId,
        language: preferredLanguage,
        model: preferredModel,
      });

      updateWorldview((prev) => ({
        ...prev,
        locations: prev.locations.map((item) =>
          item.id === location.id
            ? {
                ...generated,
                id: location.id,
                regionId: generated.regionId || item.regionId,
              }
            : item
        ),
      }));

      showAlert(mode === 'create' ? tv('alerts.locationGeneratedCreate') : tv('alerts.locationGeneratedRefined'), {
        type: 'success',
      });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tv('alerts.locationGenerateFailed'), {
        type: 'error',
      });
    } finally {
      setGeneratingLocationId(null);
    }
  };

  const handleAddAiRegion = async () => {
    const draft = createWorldRegionDraft();
    updateWorldview((prev) => ({
      ...prev,
      regions: [...prev.regions, draft],
    }));
    setActiveTab('regions');
    await handleGenerateRegionDraft(draft, 'create');
  };

  const handleAddAiLocation = async () => {
    const draft = createWorldLocationDraft(worldview.regions[0]?.id);
    updateWorldview((prev) => ({
      ...prev,
      locations: [...prev.locations, draft],
    }));
    setActiveTab('locations');
    await handleGenerateLocationDraft(draft, 'create');
  };

  const handleCopyPromptPreview = async () => {
    if (!worldviewPromptPreview) {
      showAlert(tv('alerts.promptPreviewEmpty'), { type: 'warning' });
      return;
    }

    const copied = await copyTextToClipboard(worldviewPromptPreview);
    showAlert(copied ? tv('alerts.promptPreviewCopied') : tv('alerts.copyFailed'), {
      type: copied ? 'success' : 'error',
    });
  };

  const renderSettingsTab = () => (
    <div className="space-y-6">
      <SectionCard
        title="editor.settings.factionSection.title"
        description="section_faction_layer_description"
        action={<ActionButton label="editor.settings.factionSection.addAction" onClick={addFaction} icon={Shield} />}
      >
        {worldview.factions.length === 0 ? (
          <EmptyState
            icon={Shield}
            title="editor.settings.factionSection.emptyTitle"
            description="editor.settings.factionSection.emptyDescription"
            action={<ActionButton label="editor.settings.factionSection.addAction" onClick={addFaction} icon={Plus} />}
          />
        ) : (
          <div className="space-y-4">
            {worldview.factions.map((faction, index) => (
              <div key={faction.id} className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[11px] font-mono text-[var(--text-tertiary)]">
                      {String(index + 1).padStart(2, '0')}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">{faction.name || tv('fallbacks.untitledFaction')}</div>
                      <div className="mt-1 text-xs text-[var(--text-tertiary)]">{faction.powerBase || tv('fallbacks.factionBasePending')}</div>
                    </div>
                  </div>
                  <ActionButton label="editor.actions.delete" onClick={() => confirmDeleteFaction(faction)} icon={Trash2} variant="danger" />
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {FACTION_CORE_FIELDS.map((field) => (
                    <div key={field.key} className={field.span === 'full' ? 'md:col-span-2' : ''}>
                      <Field
                        label={field.label}
                        value={faction[field.key]}
                        onChange={(value) => updateFaction(faction.id, (prev) => ({ ...prev, [field.key]: value }))}
                        placeholder={field.placeholder}
                        multiline={field.multiline}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="editor.settings.ruleSection.title"
        description="editor.settings.ruleSection.description"
        action={<ActionButton label="editor.settings.ruleSection.addAction" onClick={addRule} icon={BookKey} />}
      >
        {worldview.rules.length === 0 ? (
          <EmptyState
            icon={BookKey}
            title="editor.settings.ruleSection.emptyTitle"
            description="editor.settings.ruleSection.emptyDescription"
            action={<ActionButton label="editor.settings.ruleSection.addAction" onClick={addRule} icon={Plus} />}
          />
        ) : (
          <div className="space-y-4">
            {worldview.rules.map((rule, index) => (
              <div key={rule.id} className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[11px] font-mono text-[var(--text-tertiary)]">
                      {String(index + 1).padStart(2, '0')}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">{rule.name || tv('fallbacks.untitledRule')}</div>
                      <div className="mt-1 text-xs text-[var(--text-tertiary)]">{rule.scope || tv('fallbacks.ruleScopePending')}</div>
                    </div>
                  </div>
                  <ActionButton label="editor.actions.delete" onClick={() => confirmDeleteRule(rule)} icon={Trash2} variant="danger" />
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {RULE_CORE_FIELDS.map((field) => (
                    <div key={field.key} className={field.span === 'full' ? 'md:col-span-2' : ''}>
                      <Field
                        label={field.label}
                        value={rule[field.key]}
                        onChange={(value) => updateRule(rule.id, (prev) => ({ ...prev, [field.key]: value }))}
                        placeholder={field.placeholder}
                        multiline={field.multiline}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="editor.settings.coreWorldview.title"
        description="section_core_worldview_description"
      >
        <div className="grid gap-4 md:grid-cols-2">
          {WORLD_CORE_FIELDS.map((field) => (
            <div key={field.key} className={field.span === 'full' ? 'md:col-span-2' : ''}>
              <Field
                label={field.label}
                value={worldview[field.key]}
                onChange={(value) => setWorldField(field.key, value)}
                placeholder={field.placeholder}
                multiline={field.multiline}
              />
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-4 py-3 text-sm leading-6 text-[var(--text-tertiary)]">
          {tv('settings.coreWorldview.retainedCoreHint')}
        </div>
      </SectionCard>

      <DisclosureCard
        title="editor.settings.longForm.title"
        description="section_long_form_additions_description"
      >
        <div className="space-y-5">
          <DisclosureCard
            title="disclosure_ai_workflow_debug_title"
            description="editor.settings.longForm.debugDisclosureDescription"
          >
            <div className="space-y-5">
              <SectionCard
                title="editor.settings.longForm.effectSection.title"
                description="editor.settings.longForm.effectSection.description"
              >
                <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
                  {workflowCards.map((item) => (
                    <div key={item.title} className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                      <div className="flex items-center gap-2 text-[var(--text-primary)]">
                        <Sparkles className="h-4 w-4 text-[var(--accent-text)]" />
                        <span className="text-sm font-semibold">{item.title}</span>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-[var(--text-tertiary)]">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </SectionCard>

              <SectionCard
                title="editor.settings.longForm.sourceSummary.title"
                description="editor.settings.longForm.sourceSummary.description"
              >
                <div className="grid gap-4 xl:grid-cols-[0.92fr_1.08fr]">
                  <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <StatCard label="editor.storySource.stats.episodeCount.label" value={storySourceEpisodes.length} hint="editor.storySource.stats.episodeCount.hint" />
                      <StatCard label="editor.storySource.stats.characterCount.label" value={worldviewStorySource.length} hint="editor.storySource.stats.characterCount.hint" />
                      <StatCard
                        label="editor.storySource.stats.mapPrompt.label"
                        value={worldview.map.prompt ? tv('page.hiddenStats.ready') : tv('page.hiddenStats.pending')}
                        hint="editor.storySource.stats.mapPrompt.hint"
                      />
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {storySourceEpisodes.length > 0 ? (
                        storySourceEpisodes.slice(0, 10).map(({ episode }) => (
                          <span
                            key={episode.id}
                            className="rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-3 py-1 text-xs text-[var(--text-secondary)]"
                          >
                            {tv('storySource.episode', { number: episode.episodeNumber })}
                            {episode.title?.trim() ? ` · ${episode.title.trim()}` : ''}
                          </span>
                        ))
                      ) : (
                        <span className="text-sm text-[var(--text-tertiary)]">{tv('storySource.emptyEpisodes')}</span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                    <div className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tv('storySource.samplePreviewTitle')}</div>
                    <div className="mt-3 max-h-[280px] overflow-auto rounded-xl border border-[var(--border-primary)] bg-[var(--bg-primary)] p-4 text-sm leading-6 text-[var(--text-secondary)] whitespace-pre-wrap">
                      {worldviewSourcePreview || tv('storySource.samplePreviewEmpty')}
                    </div>
                  </div>
                </div>
              </SectionCard>

              <SectionCard
                title="editor.preview.injectionTitle"
                description="editor.preview.injectionDescription"
                action={<ActionButton label="editor.preview.copyAction" onClick={handleCopyPromptPreview} icon={Copy} />}
              >
                <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                    <div className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tv('preview.continuityTitle')}</div>
                  <div className="mt-3 max-h-[320px] overflow-auto rounded-xl border border-[var(--border-primary)] bg-[var(--bg-primary)] p-4 font-mono text-xs leading-6 text-[var(--text-secondary)] whitespace-pre-wrap">
                    {worldviewPromptPreview || tv('preview.continuityEmpty')}
                  </div>
                </div>
              </SectionCard>
            </div>
          </DisclosureCard>
          <SectionCard
            title="editor.settings.historySection.title"
            description="editor.settings.historySection.description"
            action={<ActionButton label="editor.settings.historySection.addAction" onClick={addHistoricalEvent} icon={History} />}
          >
            {worldview.historicalEvents.length === 0 ? (
              <EmptyState
                icon={History}
                title="editor.settings.historySection.emptyTitle"
                description="empty_historical_events_description"
                action={<ActionButton label="editor.settings.historySection.addAction" onClick={addHistoricalEvent} icon={Plus} />}
              />
            ) : (
              <div className="space-y-4">
                {worldview.historicalEvents.map((event, index) => (
                  <div key={event.id} className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                    <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[11px] font-mono text-[var(--text-tertiary)]">
                          {String(index + 1).padStart(2, '0')}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-[var(--text-primary)]">{event.name || tv('fallbacks.untitledEvent')}</div>
                          <div className="mt-1 text-xs text-[var(--text-tertiary)]">{event.era || tv('fallbacks.eventEraPending')}</div>
                        </div>
                      </div>
                      <ActionButton label="editor.actions.delete" onClick={() => confirmDeleteHistoricalEvent(event)} icon={Trash2} variant="danger" />
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      {EVENT_FIELDS.map((field) => (
                        <div key={field.key} className={field.span === 'full' ? 'md:col-span-2' : ''}>
                          <Field
                            label={field.label}
                            value={event[field.key]}
                            onChange={(value) =>
                              updateHistoricalEvent(event.id, (prev) => ({ ...prev, [field.key]: value }))
                            }
                            placeholder={field.placeholder}
                            multiline={field.multiline}
                          />
                        </div>
                      ))}
                      <label className="flex flex-col gap-2 md:col-span-2">
                        <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tv('settings.historySection.relatedFactionsLabel')}</span>
                        <select
                          multiple
                          value={event.involvedFactionIds}
                          onChange={(evt) =>
                            updateHistoricalEvent(event.id, (prev) => ({
                              ...prev,
                              involvedFactionIds: Array.from(evt.target.selectedOptions).map((option) => option.value),
                            }))
                          }
                          className={`${INPUT} min-h-[120px]`}
                        >
                          {worldview.factions.map((faction) => (
                            <option key={faction.id} value={faction.id}>
                              {faction.name || tv('fallbacks.untitledFaction')}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-2 md:col-span-2">
                        <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tv('settings.historySection.relatedRegionsLabel')}</span>
                        <select
                          multiple
                          value={event.relatedRegionIds}
                          onChange={(evt) =>
                            updateHistoricalEvent(event.id, (prev) => ({
                              ...prev,
                              relatedRegionIds: Array.from(evt.target.selectedOptions).map((option) => option.value),
                            }))
                          }
                          className={`${INPUT} min-h-[120px]`}
                        >
                          {worldview.regions.map((region) => (
                            <option key={region.id} value={region.id}>
                              {region.name || tv('fallbacks.untitledRegion')}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="editor.settings.characterAnchorSection.title"
            description="editor.settings.characterAnchorSection.description"
            action={<ActionButton label="editor.settings.characterAnchorSection.addAction" onClick={addCharacterAnchor} icon={Users} />}
          >
            {worldview.characterAnchors.length === 0 ? (
              <EmptyState
                icon={Users}
                title="editor.settings.characterAnchorSection.emptyTitle"
                description="editor.settings.characterAnchorSection.emptyDescription"
                action={<ActionButton label="editor.settings.characterAnchorSection.addAction" onClick={addCharacterAnchor} icon={Plus} />}
              />
            ) : (
              <div className="space-y-4">
                {worldview.characterAnchors.map((anchor, index) => (
                  <div key={anchor.id} className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4">
                    <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[11px] font-mono text-[var(--text-tertiary)]">
                          {String(index + 1).padStart(2, '0')}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-[var(--text-primary)]">{anchor.characterName || tv('fallbacks.untitledCharacter')}</div>
                          <div className="mt-1 text-xs text-[var(--text-tertiary)]">{anchor.worldviewRole || tv('fallbacks.anchorRolePending')}</div>
                        </div>
                      </div>
                      <ActionButton label="editor.actions.delete" onClick={() => confirmDeleteCharacterAnchor(anchor)} icon={Trash2} variant="danger" />
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      {CHARACTER_ANCHOR_FIELDS.map((field) => (
                        <div key={field.key} className={field.span === 'full' ? 'md:col-span-2' : ''}>
                          <Field
                            label={field.label}
                            value={anchor[field.key]}
                            onChange={(value) =>
                              updateCharacterAnchor(anchor.id, (prev) => ({ ...prev, [field.key]: value }))
                            }
                            placeholder={field.placeholder}
                            multiline={field.multiline}
                          />
                        </div>
                      ))}
                      <label className="flex flex-col gap-2">
                        <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tv('settings.characterAnchorSection.factionLabel')}</span>
                        <select
                          value={anchor.factionId || ''}
                          onChange={(evt) =>
                            updateCharacterAnchor(anchor.id, (prev) => ({
                              ...prev,
                              factionId: evt.target.value || undefined,
                            }))
                          }
                          className={`${INPUT} pr-10`}
                        >
                          <option value="">{tt('select_unassigned_faction')}</option>
                          {worldview.factions.map((faction) => (
                            <option key={faction.id} value={faction.id}>
                              {faction.name || tv('fallbacks.untitledFaction')}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-2">
                        <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tt('field_home_region')}</span>
                        <select
                          value={anchor.homeRegionId || ''}
                          onChange={(evt) =>
                            updateCharacterAnchor(anchor.id, (prev) => ({
                              ...prev,
                              homeRegionId: evt.target.value || undefined,
                            }))
                          }
                          className={`${INPUT} pr-10`}
                        >
                          <option value="">{tv('selects.unassignedRegion')}</option>
                          {worldview.regions.map((region) => (
                            <option key={region.id} value={region.id}>
                              {region.name || tv('fallbacks.untitledRegion')}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-2 md:col-span-2">
                        <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tt('field_home_location')}</span>
                        <select
                          value={anchor.homeLocationId || ''}
                          onChange={(evt) =>
                            updateCharacterAnchor(anchor.id, (prev) => ({
                              ...prev,
                              homeLocationId: evt.target.value || undefined,
                            }))
                          }
                          className={`${INPUT} pr-10`}
                        >
                          <option value="">{tt('select_unassigned_location')}</option>
                          {worldview.locations.map((location) => (
                            <option key={location.id} value={location.id}>
                              {location.name || tv('fallbacks.untitledLocation')}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      </DisclosureCard>
    </div>
  );

  const renderMapTab = () => (
    <div className="space-y-6">
      <SectionCard
        title="editor.mapSection.title"
        description="editor.mapSection.description"
        action={
          <div className="flex flex-wrap gap-3">
            <ActionButton
              label={isGeneratingMapDraft ? 'editor.mapSection.organizeLoadingAction' : 'editor.mapSection.organizeAction'}
              onClick={handleGenerateMapDraft}
              icon={Sparkles}
              loading={isGeneratingMapDraft}
              variant="primary"
            />
            <ActionButton
              label={isGeneratingMapImage ? 'editor.mapSection.generateImageLoadingAction' : 'editor.mapSection.generateImageAction'}
              onClick={handleGenerateMapImage}
              icon={MapIcon}
              loading={isGeneratingMapImage}
            />
            <ActionButton label="editor.mapSection.uploadAction" onClick={() => mapFileInputRef.current?.click()} icon={Upload} />
          </div>
        }
      >
        <input
          ref={mapFileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleUploadMap}
        />

        <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
          <div className="overflow-hidden rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)]">
            {worldview.map.image ? (
              <img
                src={worldview.map.image}
                alt={worldview.name || tv('mapSection.imageAlt')}
                className="h-full min-h-[340px] w-full object-cover"
              />
            ) : (
              <div className="flex min-h-[340px] flex-col items-center justify-center px-6 text-center text-[var(--text-muted)]">
                <MapIcon className="h-12 w-12 opacity-30" />
                <p className="mt-4 text-base font-medium text-[var(--text-primary)]">{tv('mapSection.emptyTitle')}</p>
                <p className="mt-2 max-w-md text-sm leading-6">
                  {tv('mapSection.emptyDescription')}
                </p>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <Field
              label="editor.mapSection.promptField.label"
              value={worldview.map.prompt || ''}
              onChange={(value) =>
                updateWorldview((prev) => ({
                  ...prev,
                  map: { ...prev.map, prompt: value },
                }))
              }
              placeholder="editor.mapSection.promptField.placeholder"
              multiline
            />

            <Field
              label="editor.mapSection.notesField.label"
              value={worldview.map.notes || ''}
              onChange={(value) =>
                updateWorldview((prev) => ({
                  ...prev,
                  map: { ...prev.map, notes: value },
                }))
              }
              placeholder="editor.mapSection.notesField.placeholder"
              multiline
            />

            <div className="flex flex-wrap gap-3">
              <ActionButton label="editor.mapSection.suggestPromptAction" onClick={fillSuggestedMapPrompt} icon={RefreshCw} />
              {worldview.map.image ? (
                <ActionButton
                  label="editor.mapSection.clearAction"
                  onClick={() =>
                    updateWorldview((prev) => ({
                      ...prev,
                      map: { ...prev.map, image: '' },
                    }))
                  }
                  icon={Trash2}
                  variant="danger"
                />
              ) : null}
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );

  const renderRegionsTab = () => (
    <div className="space-y-6">
      <SectionCard
        title="editor.regionSection.title"
        description="editor.regionSection.description"
        action={
          <div className="flex flex-wrap gap-3">
            <ActionButton
              label={generatingRegionId ? 'editor.regionSection.aiBusyAction' : 'editor.regionSection.aiAddAction'}
              onClick={handleAddAiRegion}
              icon={Sparkles}
              disabled={!!generatingRegionId}
              variant="primary"
            />
            <ActionButton label="editor.regionSection.blankAddAction" onClick={addRegion} icon={Plus} disabled={!!generatingRegionId} />
          </div>
        }
      >
        {worldview.regions.length === 0 ? (
          <EmptyState
            icon={Layers3}
            title="editor.regionSection.emptyTitle"
            description="editor.regionSection.emptyDescription"
            action={
              <>
                <ActionButton
                  label={generatingRegionId ? 'editor.regionSection.aiBusyAction' : 'editor.regionSection.aiAddAction'}
                  onClick={handleAddAiRegion}
                  icon={Sparkles}
                  disabled={!!generatingRegionId}
                  variant="primary"
                />
                <ActionButton label="editor.regionSection.blankAddAction" onClick={addRegion} icon={Plus} disabled={!!generatingRegionId} />
              </>
            }
          />
        ) : (
          <div className="space-y-4">
            {worldview.regions.map((region, index) => {
              const linkedLocationCount = worldview.locations.filter((location) => location.regionId === region.id).length;

              return (
                <div
                  key={region.id}
                  className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4"
                >
                  <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[11px] font-mono text-[var(--text-tertiary)]">
                        {String(index + 1).padStart(2, '0')}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {region.name || tv('fallbacks.untitledRegion')}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--text-tertiary)]">
                          <span className="inline-flex items-center gap-1.5">
                            <Link2 className="h-3.5 w-3.5" />
                            {tv('regionSection.linkedLocations', { count: linkedLocationCount })}
                          </span>
                          {region.musicStyle ? <span>{tv('regionSection.musicReady')}</span> : <span>{tv('regionSection.musicPending')}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <ActionButton
                        label={generatingRegionId === region.id ? 'editor.regionSection.generatingAction' : 'editor.regionSection.generateAction'}
                        onClick={() => handleGenerateRegionDraft(region)}
                        icon={Sparkles}
                        loading={generatingRegionId === region.id}
                        disabled={!!generatingRegionId && generatingRegionId !== region.id}
                      />
                      <ActionButton label="editor.actions.delete" onClick={() => confirmDeleteRegion(region)} icon={Trash2} variant="danger" />
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    {REGION_CORE_FIELDS.map((field) => (
                      <div key={field.key} className={field.span === 'full' ? 'md:col-span-2' : ''}>
                        <Field
                          label={field.label}
                          value={region[field.key]}
                          onChange={(value) => updateRegion(region.id, (prev) => ({ ...prev, [field.key]: value }))}
                          placeholder={field.placeholder}
                          multiline={field.multiline}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );

  const renderLocationsTab = () => (
    <div className="space-y-6">
      <SectionCard
        title="editor.locationSection.title"
        description="editor.locationSection.description"
        action={
          <div className="flex flex-wrap gap-3">
            <ActionButton
              label={generatingLocationId ? 'editor.locationSection.aiBusyAction' : 'editor.locationSection.aiAddAction'}
              onClick={handleAddAiLocation}
              icon={Sparkles}
              disabled={!!generatingLocationId}
              variant="primary"
            />
            <ActionButton label="editor.locationSection.blankAddAction" onClick={addLocation} icon={Plus} disabled={!!generatingLocationId} />
          </div>
        }
      >
        {worldview.locations.length === 0 ? (
          <EmptyState
            icon={MapPinned}
            title="editor.locationSection.emptyTitle"
            description="editor.locationSection.emptyDescription"
            action={
              <>
                <ActionButton
                  label={generatingLocationId ? 'editor.locationSection.aiBusyAction' : 'editor.locationSection.aiAddAction'}
                  onClick={handleAddAiLocation}
                  icon={Sparkles}
                  disabled={!!generatingLocationId}
                  variant="primary"
                />
                <ActionButton
                  label="editor.locationSection.blankAddAction"
                  onClick={addLocation}
                  icon={Plus}
                  disabled={!!generatingLocationId}
                />
              </>
            }
          />
        ) : (
          <div className="space-y-4">
            {worldview.locations.map((location, index) => (
              <div
                key={location.id}
                className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] p-4"
              >
                <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[11px] font-mono text-[var(--text-tertiary)]">
                      {String(index + 1).padStart(2, '0')}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {location.name || tv('fallbacks.untitledLocation')}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--text-tertiary)]">
                        <span>
                          {location.regionId
                            ? tv('locationSection.assignedRegion', { name: regionNameById.get(location.regionId) || tv('fallbacks.untitledRegion') })
                            : tv('selects.unassignedRegion')}
                        </span>
                        {location.musicCue ? <span>{tv('locationSection.musicReady')}</span> : <span>{tv('locationSection.musicPending')}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <ActionButton
                      label={generatingLocationId === location.id ? 'editor.locationSection.generatingAction' : 'editor.locationSection.generateAction'}
                      onClick={() => handleGenerateLocationDraft(location)}
                      icon={Sparkles}
                      loading={generatingLocationId === location.id}
                      disabled={!!generatingLocationId && generatingLocationId !== location.id}
                    />
                    <ActionButton label="editor.actions.delete" onClick={() => confirmDeleteLocation(location)} icon={Trash2} variant="danger" />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <Field
                    label="editor.fields.location.name.label"
                    value={location.name}
                    onChange={(value) => updateLocation(location.id, (prev) => ({ ...prev, name: value }))}
                    placeholder="editor.fields.location.name.placeholder"
                  />

                  <label className="flex flex-col gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">
                      {tv('locationSection.regionLabel')}
                    </span>
                    <select
                      value={location.regionId || ''}
                      onChange={(event) =>
                        updateLocation(location.id, (prev) => ({
                          ...prev,
                          regionId: event.target.value || undefined,
                        }))
                      }
                      className={`${INPUT} pr-10`}
                    >
                      <option value="">{tv('selects.unassignedRegion')}</option>
                      {worldview.regions.map((region) => (
                        <option key={region.id} value={region.id}>
                          {region.name || tv('fallbacks.untitledRegion')}
                        </option>
                      ))}
                    </select>
                  </label>

                  <Field
                    label="editor.fields.location.type.label"
                    value={location.type}
                    onChange={(value) => updateLocation(location.id, (prev) => ({ ...prev, type: value }))}
                    placeholder="editor.fields.location.type.placeholder"
                  />

                  {LOCATION_CORE_FIELDS.filter((field) => field.key !== 'name' && field.key !== 'type').map((field) => (
                    <div key={field.key} className={field.span === 'full' ? 'md:col-span-3' : ''}>
                      <Field
                        label={field.label}
                        value={location[field.key]}
                        onChange={(value) => updateLocation(location.id, (prev) => ({ ...prev, [field.key]: value }))}
                        placeholder={field.placeholder}
                        multiline={field.multiline}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );

  if (loading || !project) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-base)]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--border-primary)] border-t-[var(--accent-border)]" />
      </div>
    );
  }

  if (!stats.hasContent && !showFullEditor) {
    const goBack = () => navigate(`/project/${project.id}`);
    const saveRule = async (returnToProject: boolean) => {
      if (savingRule) return;
      const summary = firstRule.trim();
      if (!summary) {
        setShowFullEditor(true);
        return;
      }
      const rule = { ...createWorldRuleDraft(), name: tt('quick.rule'), summary };
      setSavingRule(true);
      try {
        const latest = await loadSeriesProject(project.id);
        const world = normalizeWorldview(latest.worldview);
        const next = { ...latest, worldview: { ...world, rules: [...world.rules, rule] } };
        await saveSeriesProject(next);
        updateProjectState(next);
        if (returnToProject) goBack();
      } catch (error) {
        showAlert(tt('quick.saveError', { message: error instanceof Error ? error.message : String(error) }), { type: 'error' });
      } finally {
        setSavingRule(false);
      }
    };
    return (
      <div className="min-h-screen bg-[var(--bg-base)] px-5 py-8 text-[var(--text-secondary)] md:px-10">
        <div className="mx-auto max-w-3xl">
          <button
            onClick={() => firstRule.trim()
              ? showAlert(tt('quick.discard'), { type: 'warning', showCancel: true, confirmText: tt('quick.skip'), onConfirm: goBack })
              : goBack()}
            disabled={savingRule}
            className="inline-flex items-center gap-1 py-2 text-sm hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-4 w-4" />
            {tt('quick.skip')}
          </button>
          <h1 className="mt-6 text-3xl font-medium text-[var(--text-primary)]">{tt('quick.title')}</h1>
          <p className="mt-2 text-sm leading-6">{tt('quick.hint')}</p>
          <label className="mt-6 block text-sm">
            {tt('quick.rule')}
            <textarea
              autoFocus
              rows={7}
              value={firstRule}
              disabled={savingRule}
              onChange={event => setFirstRule(event.target.value)}
              placeholder={tt('quick.example')}
              className="mt-2 block w-full rounded-xl border border-[var(--border-primary)] bg-[var(--bg-primary)] px-4 py-3 text-base leading-7 text-[var(--text-primary)] focus:border-[var(--accent-border)]"
            />
          </label>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <button disabled={savingRule} onClick={() => void saveRule(false)} className="py-3 hover:underline">
              {tt(firstRule.trim() ? 'quick.saveAndEdit' : 'quick.advanced')}
            </button>
            <button
              disabled={savingRule || !firstRule.trim()}
              onClick={() => void saveRule(true)}
              className="rounded-xl bg-[var(--btn-primary-bg)] px-5 py-3 text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
            >
              {tt('quick.save')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-base)] px-6 py-8 text-[var(--text-secondary)] md:px-10 xl:px-12">
      <div className="mx-auto max-w-7xl">
        <button
          onClick={() => navigate(`/project/${project.id}`)}
          className="group inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.2em] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
        >
          <ChevronLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
          {tv('page.backToProject')}
        </button>

        <section className="mt-6 rounded-[32px] border border-[var(--border-primary)] bg-[linear-gradient(135deg,rgba(255,255,255,0.04),rgba(255,255,255,0.015))] p-6 shadow-[0_22px_70px_rgba(0,0,0,0.16)]">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-stretch xl:justify-between">
            <div className="flex flex-1 flex-col justify-center gap-5 xl:self-stretch">
              <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-3 py-1 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--text-muted)]">
                <Music4 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                {tt('World Bible')}
              </div>
              <h1 className="mt-4 text-3xl font-light tracking-tight text-[var(--text-primary)] md:text-4xl">{tv('page.title')}</h1>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--text-tertiary)] md:text-base">
                {tv('page.subtitle')}
              </p>
            </div>

              <div className="flex flex-wrap gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--text-muted)]">
              <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-3 py-1">
                {tv('page.sourceEpisodes', { count: allEpisodes.length })}
              </span>
              <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-3 py-1">
                {tv('page.defaultPath')}
              </span>
              <span className="rounded-full border border-[var(--accent-border)] bg-[var(--bg-sunken)] px-3 py-1 text-[var(--text-secondary)]">
                {tv('page.currentStatus', { value: worldviewHealthLabel })}
              </span>
              </div>
            </div>

            <div className="flex flex-col gap-3 xl:min-w-[540px]">
              <div className="rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-4 py-4">
                <div className="text-[11px] font-mono uppercase tracking-[0.22em] text-[var(--text-muted)]">{tv('page.healthOverview')}</div>
                <div className="mt-2 text-base font-semibold text-[var(--text-primary)]">{worldviewHealthLabel}</div>
                <p className="mt-2 text-sm leading-6 text-[var(--text-tertiary)]">{worldviewHealthHint}</p>
              </div>
              <div className="flex flex-wrap gap-3 xl:justify-end">
                <ActionButton
                    label={worldviewGenerationLabel}
                    onClick={handleGenerateWorldviewPipeline}
                  icon={Sparkles}
                  loading={isGeneratingWorldview}
                  variant="primary"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard label="editor.page.overview.structure.label" value={structureOverview} hint="editor.page.overview.structure.hint" />
                <StatCard label="editor.page.overview.sceneAnchors.label" value={stats.linkedLocationCount} hint="editor.page.overview.sceneAnchors.hint" />
                <StatCard label="editor.page.overview.factionLayer.label" value={stats.factionCount} hint="editor.page.overview.factionLayer.hint" />
              </div>
              <div className="flex flex-wrap gap-2 text-xs leading-5 text-[var(--text-secondary)]">
                <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-3 py-1">
                  {stats.hasMap ? tv('page.tags.mapReady') : tv('page.tags.mapPending')}
                </span>
                <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-3 py-1">
                  {tv('page.tags.linkedLocationsSummary', { linked: stats.linkedLocationCount, total: stats.locationCount || 0 })}
                </span>
                <span className="rounded-full border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-3 py-1">
                  {tv('page.tags.partialAiCompletion')}
                </span>
              </div>
              <div className="hidden rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-sunken)] px-4 py-3 text-xs leading-6 text-[var(--text-tertiary)]">
                {tv('page.hiddenSummary', { count: allEpisodes.length })}
              </div>
              <div className="hidden grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label="editor.page.hiddenStats.region.label" value={stats.regionCount} hint="editor.page.hiddenStats.region.hint" />
                <StatCard label="editor.page.hiddenStats.location.label" value={stats.locationCount} hint="editor.page.hiddenStats.location.hint" />
                <StatCard label="editor.page.hiddenStats.linked.label" value={stats.linkedLocationCount} hint="editor.page.hiddenStats.linked.hint" />
                <StatCard label="editor.page.hiddenStats.map.label" value={stats.hasMap ? tv('page.hiddenStats.ready') : tv('page.hiddenStats.pending')} hint="editor.page.hiddenStats.map.hint" />
              </div>
            </div>
          </div>
        </section>

        <div className="mt-8 flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-4">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition-all ${
                  active
                    ? 'border-[var(--accent-border)] bg-[var(--bg-sunken)] text-[var(--text-primary)]'
                    : 'border-[var(--border-primary)] text-[var(--text-tertiary)] hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tt(tab.label)}
              </button>
            );
          })}
        </div>

        <div className="mt-8">
          {activeTab === 'settings' && renderSettingsTab()}
          {activeTab === 'map' && renderMapTab()}
          {activeTab === 'regions' && renderRegionsTab()}
          {activeTab === 'locations' && renderLocationsTab()}
        </div>
      </div>
    </div>
  );
};

export default WorldviewEditorScreen;
