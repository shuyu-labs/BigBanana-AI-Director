import React from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Edit2, Upload, ArrowRight, ArrowLeft, Sparkles, Wand2, Trash2 } from 'lucide-react';
import { Keyframe } from '../../core/types';
import LazyImage from '../LazyImage';

interface KeyframeEditorProps {
  startKeyframe?: Keyframe;
  endKeyframe?: Keyframe;
  showEndFrame?: boolean;
  isEndFrameOptional?: boolean;
  endFrameHint?: string;
  canCopyPrevious: boolean;
  canCopyNext: boolean;
  isAIOptimizing?: boolean;
  useAIEnhancement: boolean;
  onToggleAIEnhancement: () => void;
  onGenerateKeyframe: (type: 'start' | 'end') => void;
  onUploadKeyframe: (type: 'start' | 'end') => void;
  onDeleteEndKeyframe: () => void;
  onUseHistory: (type: 'start' | 'end', imageUrl: string) => void;
  onEditPrompt: (type: 'start' | 'end', prompt: string) => void;
  onOptimizeWithAI: (type: 'start' | 'end') => void;
  onOptimizeBothWithAI: () => void;
  onCopyPrevious: () => void;
  onCopyNext: () => void;
  onImageClick: (url: string, title: string) => void;
}

const KeyframeEditor: React.FC<KeyframeEditorProps> = ({
  startKeyframe,
  endKeyframe,
  showEndFrame = true,
  isEndFrameOptional = false,
  endFrameHint,
  canCopyPrevious,
  canCopyNext,
  isAIOptimizing = false,
  useAIEnhancement,
  onToggleAIEnhancement,
  onGenerateKeyframe,
  onUploadKeyframe,
  onDeleteEndKeyframe,
  onUseHistory,
  onEditPrompt,
  onOptimizeWithAI,
  onOptimizeBothWithAI,
  onCopyPrevious,
  onCopyNext,
  onImageClick,
}) => {
  const { t } = useTranslation('shotExecution');
  const renderKeyframePanel = (
    type: 'start' | 'end',
    label: string,
    keyframe?: Keyframe
  ) => {
    const isGenerating = keyframe?.status === 'generating';
    const hasFailed = keyframe?.status === 'failed';
    const history = (keyframe?.imageUrlHistory || []).filter(Boolean);

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap justify-between items-center">
          <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
            {label}
          </label>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onOptimizeWithAI(type)}
              disabled={isAIOptimizing}
              className="p-1 text-[var(--accent-text)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title={t('keyframe.optimizePromptTitle', { label })}
            >
              {isAIOptimizing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
            </button>
            {keyframe?.visualPrompt && (
              <button
                onClick={() => onEditPrompt(type, keyframe.visualPrompt!)}
                className="p-1 text-[var(--warning-text)] hover:text-[var(--text-primary)] transition-colors"
                title={t('keyframe.editPromptTitle', { label })}
              >
                <Edit2 className="w-3 h-3" />
              </button>
            )}
            {type === 'end' && keyframe?.imageUrl && !isGenerating && (
              <button
                onClick={onDeleteEndKeyframe}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--error-text)] transition-colors"
                title={t('keyframe.deleteEndFrameTitle')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="aspect-video bg-[var(--bg-base)] rounded-lg border border-[var(--border-primary)] overflow-hidden relative group">
          {keyframe?.imageUrl ? (
            <>
              <button type="button" className="block h-full w-full" onClick={() => onImageClick(keyframe.imageUrl!, label)}>
                <LazyImage
                  src={keyframe.imageUrl}
                  className="h-full w-full object-contain"
                  alt={label}
                  eager
                />
              </button>
              <div className="absolute inset-0 bg-[var(--bg-base)]/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                <span className="text-[var(--text-primary)] text-xs font-mono">{t('keyframe.preview')}</span>
              </div>
              {isGenerating && (
                <div
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[var(--bg-base)]/70 text-[var(--text-primary)] backdrop-blur-[1px] pointer-events-none"
                  role="status"
                  aria-live="polite"
                >
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
                  <span className="text-[11px] font-medium">{t('keyframe.regenerating')}</span>
                </div>
              )}
            </>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-[var(--text-muted)] p-2">
              {isGenerating ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin mb-2 text-[var(--accent)]" />
                  <span className="text-[11px] text-[var(--text-tertiary)]">{t('keyframe.generating')}</span>
                </>
              ) : hasFailed ? (
                <>
                  <span className="text-xs font-semibold text-[var(--error-text)]">{t('keyframe.failed')}</span>
                </>
              ) : (
                <span className="text-[11px] text-center">{t('keyframe.notGenerated')}</span>
              )}
            </div>
          )}
        </div>

        {hasFailed && keyframe?.imageUrl && <p className="text-xs text-[var(--error-text)]">{t('status.previous', { task: label })}</p>}
        <div className="flex flex-wrap gap-2">
          {!isGenerating && (
            <>
              <button
                data-task-action={type}
                onClick={() => onGenerateKeyframe(type)}
                disabled={isGenerating}
                className="flex-1 py-1.5 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1 disabled:opacity-50"
              >
                {hasFailed ? t('keyframe.retry') : keyframe?.imageUrl ? t('keyframe.regenerate') : t('keyframe.generate')}
              </button>
              <button
                onClick={() => onUploadKeyframe(type)}
                className="flex-1 py-1.5 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1"
              >
                <Upload className="w-3 h-3" />
                {t('keyframe.upload')}
              </button>
            </>
          )}
        </div>

        {history.length > 0 && (
          <details className="space-y-2 text-xs text-[var(--text-secondary)]">
            <summary className="cursor-pointer">{t('keyframe.history')} · {t('keyframe.versions', { count: history.length })}</summary>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {history.map((img, index) => (
                <div key={`${index}-${img.slice(0, 12)}`} className="w-20 shrink-0">
                  <button
                    onClick={() => onImageClick(img, `${label} ${index + 1}`)}
                    className="w-full h-12 rounded overflow-hidden border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors"
                    title={t('keyframe.viewLargeImage')}
                  >
                    <LazyImage src={img} alt={`${label} ${index + 1}`} className="w-full h-full object-cover" />
                  </button>
                  <button
                    onClick={() => onUseHistory(type, img)}
                    disabled={isGenerating}
                    className="mt-1 w-full py-1 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded border border-[var(--border-secondary)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    {t('keyframe.use')}
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}

        {type === 'start' && canCopyPrevious && !keyframe?.imageUrl && (
          <button
            onClick={onCopyPrevious}
            className="w-full py-1.5 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1 border border-[var(--border-secondary)]"
          >
            <ArrowRight className="w-3 h-3" />
            {t('keyframe.copyPreviousEnd')}
          </button>
        )}

        {type === 'end' && canCopyNext && !keyframe?.imageUrl && (
          <button
            onClick={onCopyNext}
            className="w-full py-1.5 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1 border border-[var(--border-secondary)]"
          >
            <ArrowLeft className="w-3 h-3" />
            {t('keyframe.copyNextStart')}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-primary)] pb-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--text-tertiary)]">{t('keyframe.aiEnhancement')}</span>
          <button
            onClick={onToggleAIEnhancement}
            aria-label={t('keyframe.aiEnhancement')}
            aria-pressed={useAIEnhancement}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
              useAIEnhancement ? 'bg-[var(--accent)]' : 'bg-[var(--border-secondary)]'
            }`}
            title={
              useAIEnhancement
                ? t('keyframe.aiEnhancementOn')
                : t('keyframe.aiEnhancementOff')
            }
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[var(--btn-primary-bg)] transition-transform ${
                useAIEnhancement ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {showEndFrame && (
          <button
            onClick={onOptimizeBothWithAI}
            disabled={isAIOptimizing}
            className="px-3 py-1.5 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            title={t('keyframe.optimizeBothTitle')}
          >
            {isAIOptimizing ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{t('keyframe.optimizing')}</span>
              </>
            ) : (
              <>
                <Wand2 className="w-3 h-3" />
                  <span>{t('keyframe.optimizeBoth')}</span>
              </>
            )}
          </button>
        )}
      </div>

      {showEndFrame && isEndFrameOptional && endFrameHint && (
        <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-bg)] px-3 py-2 text-[11px] leading-relaxed text-[var(--accent-text)]">
          {endFrameHint}
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(168px,100%),1fr))] gap-4">
        {renderKeyframePanel('start', t('keyframe.startFrame'), startKeyframe)}
        {showEndFrame &&
          renderKeyframePanel(
            'end',
            isEndFrameOptional ? t('keyframe.endFrameOptional') : t('keyframe.endFrame'),
            endKeyframe
          )}
      </div>
    </div>
  );
};

export default KeyframeEditor;
