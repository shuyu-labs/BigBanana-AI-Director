import React, { useEffect, useMemo, useRef } from 'react';
import { Plus, RotateCw, BrainCircuit, Wand2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { STYLES } from './constants';
import { ScriptGenerationMode } from '../../core/types';
import type { EpisodeSaveState } from '../../services/scriptRecovery';

interface Props {
  script: string;
  generationMode: ScriptGenerationMode;
  scriptSoftLimit: number;
  scriptHardLimit: number;
  onChange: (value: string) => void;
  onContinue: () => void;
  onRewrite: () => void;
  onSelectionChange: (start: number, end: number) => void;
  selectedText: string;
  rewriteInstruction: string;
  onRewriteInstructionChange: (value: string) => void;
  onRewriteSelection: () => void;
  onUndoRewrite: () => void;
  canUndoRewrite: boolean;
  isLocked?: boolean;
  isContinuing: boolean;
  isRewriting: boolean;
  autoFocus?: boolean;
  saveState?: EpisodeSaveState;
  onSave?: () => void;
}

const ScriptEditor: React.FC<Props> = ({
  script,
  generationMode,
  scriptSoftLimit,
  scriptHardLimit,
  onChange,
  onContinue,
  onRewrite,
  onSelectionChange,
  selectedText,
  rewriteInstruction,
  onRewriteInstructionChange,
  onRewriteSelection,
  onUndoRewrite,
  canUndoRewrite,
  isLocked = false,
  isContinuing,
  isRewriting,
  autoFocus,
  saveState,
  onSave,
}) => {
  const { t } = useTranslation('storyPlanning');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const stats = useMemo(
    () => ({
      characters: script.length,
      lines: script.split('\n').length,
    }),
    [script]
  );
  const selectedCount = selectedText.length;
  const selectedPreview = selectedCount > 220 ? `${selectedText.slice(0, 220)}...` : selectedText;
  const scriptLengthStatus: 'normal' | 'warning' | 'error' =
    stats.characters > scriptHardLimit
      ? 'error'
      : stats.characters > scriptSoftLimit
        ? 'warning'
        : 'normal';
  const scriptLimitHint =
    scriptLengthStatus === 'error'
      ? t('scriptEditor.limitError', { current: stats.characters, limit: scriptHardLimit })
      : scriptLengthStatus === 'warning'
        ? t('scriptEditor.limitWarning', {
            current: stats.characters,
            limit: scriptHardLimit,
            softLimit: scriptSoftLimit,
          })
        : t('scriptEditor.limitNormal', { softLimit: scriptSoftLimit });
  const scriptLimitTextClass =
    scriptLengthStatus === 'error'
      ? 'text-[var(--error-text)]'
      : scriptLengthStatus === 'warning'
        ? 'text-[var(--warning-text)]'
        : 'text-[var(--text-muted)]';
  const scriptLimitDotClass =
    scriptLengthStatus === 'error'
      ? 'bg-[var(--error)]'
      : scriptLengthStatus === 'warning'
        ? 'bg-[var(--warning)]'
        : 'bg-[var(--border-primary)]';

  const isBusy = isLocked || isContinuing || isRewriting;
  const isBaseDisabled = isBusy || !script.trim();
  const canRewriteSelection = !isBusy && selectedText.trim().length > 0 && rewriteInstruction.trim().length > 0;
  const canUndo = !isBusy && canUndoRewrite;
  const isStoryboardMode = generationMode === 'storyboard-to-storyboard';
  const editorPlaceholder = isStoryboardMode
    ? t('scriptEditor.storyboardPlaceholder')
    : t('scriptEditor.novelPlaceholder');
  const storyboardTemplates = useMemo(
    () => [
      {
        title: t('scriptEditor.templateA.title'),
        content: t('scriptEditor.templateA.content'),
      },
      {
        title: t('scriptEditor.templateB.title'),
        content: t('scriptEditor.templateB.content'),
      },
    ],
    [t]
  );

  const reportSelection = (target: HTMLTextAreaElement) => {
    onSelectionChange(target.selectionStart ?? 0, target.selectionEnd ?? 0);
  };

  const insertTemplate = (content: string, button: HTMLButtonElement) => {
    const area = textareaRef.current;
    if (!area || isBusy) return;
    const at = area.selectionEnd;
    const insert = `${at && script[at - 1] !== '\n' ? '\n' : ''}${content}\n`;
    onChange(script.slice(0, at) + insert + script.slice(at));
    button.closest('details')?.removeAttribute('open');
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(at + insert.length, at + insert.length);
      reportSelection(area);
    });
  };

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const syncHeight = () => {
      textarea.style.height = '0px';
      textarea.style.height = `${Math.max(textarea.scrollHeight, 520)}px`;
    };

    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [script, generationMode]);

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[var(--bg-base)] relative">
      <div className="min-h-14 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-1 px-4 py-2 bg-[var(--bg-base)] shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-1.5 h-1.5 rounded-full bg-[var(--border-secondary)]"></div>
          <span className="text-xs font-bold text-[var(--text-tertiary)]">{t('scriptEditor.title')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 [&>button]:min-h-9 [&>button]:whitespace-nowrap">
          <button
            onClick={onContinue}
            disabled={isBaseDisabled}
            className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all shadow-sm ${
              isBaseDisabled ? STYLES.button.disabled : STYLES.button.primary
            }`}
          >
            {isContinuing ? (
              <>
                <BrainCircuit className="w-3.5 h-3.5 animate-spin" />
                {t('scriptEditor.aiContinueLoading')}
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                {t('scriptEditor.aiContinue')}
              </>
            )}
          </button>
          <button
            onClick={onRewrite}
            disabled={isBaseDisabled}
            className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all shadow-sm ${
              isBaseDisabled ? STYLES.button.disabled : STYLES.button.primary
            }`}
          >
            {isRewriting ? (
              <>
                <BrainCircuit className="w-3.5 h-3.5 animate-spin" />
                {t('scriptEditor.aiRewriteLoading')}
              </>
            ) : (
              <>
                <RotateCw className="w-3.5 h-3.5" />
                {t('scriptEditor.aiRewrite')}
              </>
            )}
          </button>
          <button
            onClick={onRewriteSelection}
            disabled={!canRewriteSelection}
            className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all shadow-sm ${
              canRewriteSelection ? STYLES.button.primary : STYLES.button.disabled
            }`}
          >
            {isRewriting ? (
              <>
                <BrainCircuit className="w-3.5 h-3.5 animate-spin" />
                {t('scriptEditor.selectionRewriteLoading')}
              </>
            ) : (
              <>
                <Wand2 className="w-3.5 h-3.5" />
                {t('scriptEditor.selectionRewrite')}
              </>
            )}
          </button>
          <button
            onClick={onUndoRewrite}
            disabled={!canUndo}
            className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all shadow-sm ${
              canUndo ? STYLES.button.secondary : STYLES.button.disabled
            }`}
          >
            <Undo2 className="w-3.5 h-3.5" />
            {t('scriptEditor.undoRewrite')}
          </button>
          <span className="hidden 2xl:inline text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-widest">
            {t('scriptEditor.markdownSupported')}
          </span>
        </div>
      </div>

      {selectedCount > 0 && <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-base)]">
        <div className="flex items-center gap-3">
          <input
            value={rewriteInstruction}
            onChange={(e) => onRewriteInstructionChange(e.target.value)}
            disabled={isBusy}
            placeholder={t('scriptEditor.rewriteInstructionPlaceholder')}
            className="flex-1 min-w-0 bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] px-3 py-2 text-sm rounded-md placeholder:text-[var(--text-muted)]"
          />
          <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">
            {selectedCount > 0
              ? t('scriptEditor.selectedCharacters', { count: selectedCount })
              : t('scriptEditor.selectParagraph')}
          </span>
        </div>
        {selectedCount > 0 && (
          <div className="mt-2 rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2">
            <div className="mb-1 text-[11px] font-mono uppercase tracking-wider text-[var(--warning-text)]">
              {t('scriptEditor.lockedSelection')}
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap max-h-24 overflow-y-auto">
              {selectedPreview}
            </p>
          </div>
        )}
      </div>}

      <div className="flex-1 overflow-y-auto">
        <div className="w-full max-w-4xl mx-auto min-h-full py-4 px-4 sm:px-8">
          <details className="mb-3 border-b border-[var(--border-primary)] pb-2">
            <summary className="cursor-pointer text-sm leading-9 text-[var(--accent-text)] font-semibold">
              {isStoryboardMode ? t('scriptEditor.storyboardToStoryboard') : t('scriptEditor.novelToStoryboard')}
              <span className="ml-3 font-normal text-xs text-[var(--text-muted)]">{t('scriptEditor.inputGuide')}</span>
            </summary>
            <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
              {isStoryboardMode ? t('scriptEditor.storyboardModeDescription') : t('scriptEditor.novelModeDescription')}
            </p>
            {isStoryboardMode ? (
              <div className="mt-4 grid gap-3 xl:grid-cols-2">
                {storyboardTemplates.map((template) => (
                  <div key={template.title} className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-base)]/80 p-3">
                    <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">{template.title}</div>
                    <pre className="whitespace-pre-wrap font-mono text-xs leading-6 text-[var(--text-secondary)]">
                      {template.content}
                    </pre>
                    <button type="button" disabled={isBusy} className="mt-2 px-3 min-h-9 text-xs font-semibold text-[var(--btn-primary-text)] bg-[var(--btn-primary-bg)] rounded-md" onClick={event => insertTemplate(template.content, event.currentTarget)}>
                      {t('scriptEditor.insertTemplate')}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-base)]/70 px-3 py-2 text-xs leading-6 text-[var(--text-muted)]">
                {t('scriptEditor.recommendedInput')}
              </div>
            )}
          </details>
          <textarea
            ref={textareaRef}
            autoFocus={autoFocus}
            aria-label={t('scriptEditor.title')}
            value={script}
            onChange={(e) => onChange(e.target.value)}
            readOnly={isBusy}
            aria-busy={isBusy}
            onSelect={(e) => reportSelection(e.currentTarget)}
            onMouseUp={(e) => reportSelection(e.currentTarget)}
            onKeyUp={(e) => reportSelection(e.currentTarget)}
            className="block w-full min-h-[52vh] overflow-hidden bg-transparent pb-10 text-[var(--text-primary)] font-serif text-[17px] leading-[30px] resize-none outline-none focus:outline-none focus-visible:outline-none placeholder:text-[var(--text-muted)] selection:bg-[var(--accent-bg)]"
            placeholder={editorPlaceholder}
            spellCheck={false}
          />
        </div>
      </div>

      <div className="min-h-10 border-t border-[var(--border-subtle)] bg-[var(--bg-base)] px-4 flex flex-wrap items-center justify-between gap-x-4 text-xs select-none">
        <div className={`flex items-center gap-1.5 ${scriptLimitTextClass}`}>
          <div className={`w-1.5 h-1.5 rounded-full ${scriptLimitDotClass}`}></div>
          <span>{scriptLimitHint}</span>
        </div>
        <div className="flex items-center gap-4 text-[var(--text-muted)]">
          <span>{t('scriptEditor.characters', { count: stats.characters })}</span>
          <span>{t('scriptEditor.lines', { count: stats.lines })}</span>
          {saveState && <button type="button" className="min-h-9 underline disabled:no-underline" onClick={onSave}
            disabled={saveState === 'saved' || saveState === 'saving'} title={t('studio:status.saveNow')}>
            {t(`studio:status.${saveState}`)}
          </button>}
        </div>
      </div>
    </div>
  );
};

export default ScriptEditor;
