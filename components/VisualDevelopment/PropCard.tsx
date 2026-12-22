import React from 'react';
import { Package, Check, Loader2, Trash2, Edit2, AlertCircle, FolderPlus, Upload, X, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Prop } from '../../core/types';
import PromptEditor from './PromptEditor';
import ImageUploadButton from './ImageUploadButton';
import InlineEditableText from './InlineEditableText';
import LazyImage from '../LazyImage';

interface PropCardProps {
  prop: Prop;
  isGenerating: boolean;
  shapeReferenceImage?: string;
  onGenerate: () => void;
  onUpload: (file: File) => void;
  onUploadShapeReference: (file: File) => void;
  onClearShapeReference: () => void;
  onPromptSave: (newPrompt: string) => void;
  onImageClick: (imageUrl: string) => void;
  onUseHistory: (imageUrl: string) => void;
  onDelete: () => void;
  onUpdateInfo: (updates: { name?: string; category?: string; description?: string }) => void;
  onAddToLibrary: () => void;
  onAiAssist: () => void;
  isAiExtracting?: boolean;
}

const PropCard: React.FC<PropCardProps> = ({
  prop,
  isGenerating,
  shapeReferenceImage,
  onGenerate,
  onUpload,
  onUploadShapeReference,
  onClearShapeReference,
  onPromptSave,
  onImageClick,
  onUseHistory,
  onDelete,
  onUpdateInfo,
  onAddToLibrary,
  onAiAssist,
  isAiExtracting = false,
}) => {
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const history = (prop.referenceImageHistory || []).filter(Boolean);

  const handleShapeReferenceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onUploadShapeReference(file);
    e.target.value = '';
  };

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-primary)] rounded-xl overflow-hidden flex flex-col group hover:border-[var(--border-secondary)] transition-all hover:shadow-lg">
      <div
        role={prop.referenceImage ? 'button' : undefined}
        tabIndex={prop.referenceImage ? 0 : undefined}
        aria-label={prop.referenceImage ? `${prop.name} · 查看参考图` : undefined}
        className="aspect-video bg-[var(--bg-elevated)] relative cursor-pointer focus-visible:outline-none"
        onClick={() => prop.referenceImage && onImageClick(prop.referenceImage)}
        onKeyDown={(event) => {
          if (!prop.referenceImage) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onImageClick(prop.referenceImage);
          }
        }}
      >
        {prop.referenceImage ? (
          <>
            <LazyImage src={prop.referenceImage} alt={prop.name} className="w-full h-full object-cover" />
            <div className="absolute top-2 right-2 p-1 bg-[var(--accent)] text-[var(--accent-on)] rounded shadow-lg backdrop-blur">
              <Check className="w-3 h-3" />
            </div>
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-[var(--text-muted)] p-4 text-center">
            {isGenerating ? (
              <>
                <Loader2 className="w-10 h-10 mb-3 animate-spin text-[var(--accent)]" />
                <span className="text-[11px] text-[var(--text-tertiary)]">{t('common:status.generating')}</span>
              </>
            ) : prop.status === 'failed' ? (
              <>
                <AlertCircle className="w-10 h-10 mb-3 text-[var(--error)]" />
                <span className="text-[11px] text-[var(--error)] mb-2">{t('visualDevelopment:propCard.failed')}</span>
                <ImageUploadButton
                  variant="inline"
                  size="small"
                  onUpload={onUpload}
                  onGenerate={onGenerate}
                  isGenerating={isGenerating}
                  uploadLabel={t('common:actions.upload')}
                  generateLabel={t('common:actions.retry')}
                />
              </>
            ) : (
              <>
                <Package className="w-10 h-10 mb-3 opacity-10" />
                <ImageUploadButton
                  variant="inline"
                  size="medium"
                  onUpload={onUpload}
                  onGenerate={onGenerate}
                  isGenerating={isGenerating}
                  uploadLabel={t('common:actions.upload')}
                  generateLabel={t('common:actions.generate')}
                />
              </>
            )}
          </div>
        )}
      </div>

      <div className="p-3 border-t border-[var(--border-primary)] bg-[var(--bg-base)]">
        <div className="flex items-start gap-3 mb-1">
          <InlineEditableText
            value={prop.name}
            onSave={(next) => onUpdateInfo({ name: next })}
            inputClassName="font-bold text-[var(--text-secondary)] text-sm bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-2 py-1 flex-1 min-w-0 focus:outline-none focus:border-[var(--accent)]"
            renderDisplay={(value, startEdit) => (
              <div className="flex items-center gap-2 flex-1 min-w-0 group/name">
                <h3 className="font-bold text-[var(--text-secondary)] text-sm truncate" title={value}>{value}</h3>
                <button onClick={startEdit} className="opacity-0 group-hover/name:opacity-100 text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-opacity flex-shrink-0">
                  <Edit2 className="w-3 h-3" />
                </button>
              </div>
            )}
          />
          <div className="w-28 shrink-0">
            <label className="block mb-1 text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">
              {t('visualDevelopment:propCard.category')}
            </label>
            <input
              type="text"
              value={prop.category || ''}
              onChange={(e) => onUpdateInfo({ category: e.target.value })}
              placeholder={t('visualDevelopment:propCard.categoryPlaceholder')}
              className="w-full px-2 py-1 bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)] rounded border border-[var(--border-primary)] hover:bg-[var(--bg-hover)] transition-colors focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <InlineEditableText
          value={prop.description || ''}
          onSave={(next) => onUpdateInfo({ description: next })}
          required={false}
          multiline={true}
          rows={2}
          inputClassName="text-[11px] text-[var(--text-secondary)] w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-2 py-1 mb-3 focus:outline-none focus:border-[var(--accent)] resize-none"
          renderDisplay={(value, startEdit) => (
            <p onClick={startEdit} className="text-[11px] text-[var(--text-tertiary)] line-clamp-2 mb-3 cursor-pointer hover:text-[var(--text-secondary)] transition-colors min-h-[28px]">
              {value || t('visualDevelopment:propCard.descriptionPlaceholder')}
            </p>
          )}
        />

        <div className="mb-3 flex justify-end">
          <button
            onClick={onAiAssist}
            disabled={isAiExtracting}
            className="px-2.5 py-1.5 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-[11px] font-bold tracking-wider inline-flex items-center gap-1.5 transition-colors disabled:opacity-40"
          >
            {isAiExtracting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
            {isAiExtracting ? t('visualDevelopment:propCard.aiExtracting') : t('visualDevelopment:propCard.aiExtract')}
          </button>
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)]">
          <PromptEditor
            prompt={prop.visualPrompt || ''}
            onSave={onPromptSave}
            label={t('visualDevelopment:propCard.promptLabel')}
            placeholder={t('visualDevelopment:propCard.promptPlaceholder')}
            maxHeight="min-h-[160px] max-h-[160px]"
          />
        </div>

        {prop.referenceImage && (
          <div className="mt-3 pt-3 border-t border-[var(--border-primary)]">
            <ImageUploadButton
              variant="separate"
              hasImage={true}
              onUpload={onUpload}
              onGenerate={onGenerate}
              isGenerating={isGenerating}
              uploadLabel={t('common:actions.upload')}
            />
          </div>
        )}

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider">{t('visualDevelopment:propCard.shapeReference')}</span>
            {shapeReferenceImage && (
              <button
                onClick={onClearShapeReference}
                disabled={isGenerating}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-30"
                title={t('visualDevelopment:propCard.clearShapeReference')}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label className="px-2 py-1 bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer flex items-center gap-1">
              <Upload className="w-3 h-3" />
              {t('visualDevelopment:propCard.uploadShapeReference')}
              <input type="file" accept="image/*" className="hidden" onChange={handleShapeReferenceChange} />
            </label>
            <span className="text-[11px] text-[var(--text-muted)]">{t('visualDevelopment:propCard.shapeReferenceHint')}</span>
          </div>
          {shapeReferenceImage && (
            <button onClick={() => onImageClick(shapeReferenceImage)} className="mt-2 w-full flex items-center gap-2 p-2 rounded border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors text-left">
              <LazyImage src={shapeReferenceImage} alt={t('visualDevelopment:propCard.shapeReference')} className="w-10 h-10 rounded object-cover" />
              <span className="text-[11px] text-[var(--text-secondary)]">{t('visualDevelopment:propCard.shapeReferenceReady')}</span>
            </button>
          )}
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)] min-h-[114px] flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider">{t('visualDevelopment:propCard.history')}</span>
            <span className="text-[11px] text-[var(--text-muted)]">{t('visualDevelopment:propCard.historyCount', { count: history.length })}</span>
          </div>
          {history.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {history.map((img, index) => (
                <div key={`${index}-${img.slice(0, 12)}`} className="w-20 shrink-0">
                  <button onClick={() => onImageClick(img)} className="w-full h-12 rounded overflow-hidden border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors" title={t('visualDevelopment:propCard.viewLarge')}>
                    <LazyImage src={img} alt={t('visualDevelopment:propCard.historyAlt', { index: index + 1 })} className="w-full h-full object-cover" />
                  </button>
                  <button
                    onClick={() => onUseHistory(img)}
                    disabled={isGenerating}
                    className="mt-1 w-full py-1 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded border border-[var(--border-secondary)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    {t('common:actions.use')}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex-1 rounded-lg border border-dashed border-[var(--border-primary)] bg-[var(--bg-base)]/40 flex items-center justify-center text-[11px] text-[var(--text-muted)]">
              {t('visualDevelopment:propCard.noHistory')}
            </div>
          )}
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)]">
          <button
            onClick={onAddToLibrary}
            disabled={isGenerating}
            className="w-full py-2 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <FolderPlus className="w-3 h-3" />
            {t('visualDevelopment:propCard.addToLibrary')}
          </button>
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)]">
          <button
            onClick={onDelete}
            disabled={isGenerating}
            className="w-full py-2 bg-transparent hover:bg-[var(--error-bg)] text-[var(--error-text)] hover:text-[var(--error-text)] border border-[var(--error-border)] hover:border-[var(--error-border)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3 h-3" />
            {t('visualDevelopment:propCard.delete')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PropCard;
