import React from 'react';
import { MapPin, Check, Loader2, Trash2, Edit2, AlertCircle, FolderPlus, Upload, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Scene } from '../../core/types';
import PromptEditor from './PromptEditor';
import ImageUploadButton from './ImageUploadButton';
import InlineEditableText from './InlineEditableText';
import LazyImage from '../LazyImage';

interface SceneCardProps {
  scene: Scene;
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
  onUpdateInfo: (updates: { location?: string; time?: string; atmosphere?: string }) => void;
  onAddToLibrary: () => void;
}

const SceneCard: React.FC<SceneCardProps> = ({
  scene,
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
}) => {
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const history = (scene.referenceImageHistory || []).filter(Boolean);

  const handleShapeReferenceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onUploadShapeReference(file);
    e.target.value = '';
  };

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-primary)] rounded-xl overflow-hidden flex flex-col group hover:border-[var(--border-secondary)] transition-all hover:shadow-lg">
      <div
        role={scene.referenceImage ? 'button' : undefined}
        tabIndex={scene.referenceImage ? 0 : undefined}
        aria-label={scene.referenceImage ? `${scene.location} · 查看参考图` : undefined}
        className="aspect-video bg-[var(--bg-elevated)] relative cursor-pointer focus-visible:outline-none"
        onClick={() => scene.referenceImage && onImageClick(scene.referenceImage)}
        onKeyDown={(event) => {
          if (!scene.referenceImage) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onImageClick(scene.referenceImage);
          }
        }}
      >
        {scene.referenceImage ? (
          <>
            <LazyImage src={scene.referenceImage} alt={scene.location} className="w-full h-full object-cover" />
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
            ) : scene.status === 'failed' ? (
              <>
                <AlertCircle className="w-10 h-10 mb-3 text-[var(--error)]" />
                <span className="text-[11px] text-[var(--error)] mb-2">{t('visualDevelopment:sceneCard.failed')}</span>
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
                <MapPin className="w-10 h-10 mb-3 opacity-10" />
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
        <div className="flex justify-between items-center mb-1 gap-2">
          <InlineEditableText
            value={scene.location}
            onSave={(next) => onUpdateInfo({ location: next })}
            inputClassName="font-bold text-[var(--text-secondary)] text-sm bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-2 py-1 flex-1 min-w-0 focus:outline-none focus:border-[var(--accent)]"
            renderDisplay={(value, startEdit) => (
              <div className="flex items-center gap-2 flex-1 min-w-0 group/location">
                <h3 className="font-bold text-[var(--text-secondary)] text-sm truncate" title={value}>{value}</h3>
                <button onClick={startEdit} className="opacity-0 group-hover/location:opacity-100 text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-opacity flex-shrink-0">
                  <Edit2 className="w-3 h-3" />
                </button>
              </div>
            )}
          />
          <InlineEditableText
            value={scene.time}
            onSave={(next) => onUpdateInfo({ time: next })}
            inputClassName="px-1.5 py-0.5 bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-secondary)] text-[11px] rounded uppercase font-mono focus:outline-none focus:border-[var(--accent)] w-24 shrink-0"
            renderDisplay={(value, startEdit) => (
              <span onClick={startEdit} className="px-1.5 py-0.5 bg-[var(--bg-elevated)] text-[var(--text-tertiary)] text-[11px] rounded border border-[var(--border-primary)] uppercase font-mono cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)] transition-colors shrink-0 whitespace-nowrap overflow-hidden max-w-[80px] text-center" title={value}>
                {value}
              </span>
            )}
          />
        </div>
        <InlineEditableText
          value={scene.atmosphere}
          onSave={(next) => onUpdateInfo({ atmosphere: next })}
          inputClassName="text-[11px] text-[var(--text-secondary)] w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-2 py-1 mb-3 focus:outline-none focus:border-[var(--accent)]"
          renderDisplay={(value, startEdit) => (
            <p onClick={startEdit} className="text-[11px] text-[var(--text-tertiary)] line-clamp-1 mb-3 cursor-pointer hover:text-[var(--text-secondary)] transition-colors">
              {value}
            </p>
          )}
        />

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)]">
          <PromptEditor
            prompt={scene.visualPrompt || ''}
            onSave={onPromptSave}
            label={t('visualDevelopment:sceneCard.promptLabel')}
            placeholder={t('visualDevelopment:sceneCard.promptPlaceholder')}
            maxHeight="min-h-[160px] max-h-[160px]"
          />
        </div>

        {scene.referenceImage && (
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
            <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider">{t('visualDevelopment:sceneCard.shapeReference')}</span>
            {shapeReferenceImage && (
              <button
                onClick={onClearShapeReference}
                disabled={isGenerating}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-30"
                title={t('visualDevelopment:sceneCard.clearShapeReference')}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label className="px-2 py-1 bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer flex items-center gap-1">
              <Upload className="w-3 h-3" />
              {t('visualDevelopment:sceneCard.uploadShapeReference')}
              <input type="file" accept="image/*" className="hidden" onChange={handleShapeReferenceChange} />
            </label>
            <span className="text-[11px] text-[var(--text-muted)]">{t('visualDevelopment:sceneCard.shapeReferenceHint')}</span>
          </div>
          {shapeReferenceImage && (
            <button onClick={() => onImageClick(shapeReferenceImage)} className="mt-2 w-full flex items-center gap-2 p-2 rounded border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors text-left">
              <LazyImage src={shapeReferenceImage} alt={t('visualDevelopment:sceneCard.shapeReference')} className="w-10 h-10 rounded object-cover" />
              <span className="text-[11px] text-[var(--text-secondary)]">{t('visualDevelopment:sceneCard.shapeReferenceReady')}</span>
            </button>
          )}
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)] min-h-[114px] flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider">{t('visualDevelopment:sceneCard.history')}</span>
            <span className="text-[11px] text-[var(--text-muted)]">{t('visualDevelopment:sceneCard.historyCount', { count: history.length })}</span>
          </div>
          {history.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {history.map((img, index) => (
                <div key={`${index}-${img.slice(0, 12)}`} className="w-20 shrink-0">
                  <button onClick={() => onImageClick(img)} className="w-full h-12 rounded overflow-hidden border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors" title={t('visualDevelopment:sceneCard.viewLarge')}>
                    <LazyImage src={img} alt={t('visualDevelopment:sceneCard.historyAlt', { index: index + 1 })} className="w-full h-full object-cover" />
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
              {t('visualDevelopment:sceneCard.noHistory')}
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
            {t('visualDevelopment:sceneCard.addToLibrary')}
          </button>
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--border-primary)]">
          <button
            onClick={onDelete}
            disabled={isGenerating}
            className="w-full py-2 bg-transparent hover:bg-[var(--error-bg)] text-[var(--error-text)] hover:text-[var(--error-text)] border border-[var(--error-border)] hover:border-[var(--error-border)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3 h-3" />
            {t('visualDevelopment:sceneCard.delete')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SceneCard;
