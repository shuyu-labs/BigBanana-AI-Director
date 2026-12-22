import React from 'react';
import { User, Check, Shirt, Trash2, Edit2, AlertCircle, FolderPlus, Grid3x3, ImagePlus, Link2, Upload, X, Mic } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Character } from '../../core/types';
import PromptEditor from './PromptEditor';
import ImageUploadButton from './ImageUploadButton';
import InlineEditableText from './InlineEditableText';
import LazyImage from '../LazyImage';

interface CharacterCardProps {
  character: Character;
  isGenerating: boolean;
  shapeReferenceImage?: string;
  onGenerate: () => void;
  onUpload: (file: File) => void;
  onUploadShapeReference: (file: File) => void;
  onClearShapeReference: () => void;
  onPromptSave: (newPrompt: string) => void;
  onOpenWardrobe: () => void;
  onOpenVoiceBinding: () => void;
  voiceLabel?: string;
  onOpenTurnaround: (mode: 'turnaround' | 'threeView') => void;
  onImageClick: (imageUrl: string) => void;
  onUseHistory: (imageUrl: string) => void;
  onDelete: () => void;
  onUpdateInfo: (updates: { name?: string; gender?: string; age?: string; personality?: string }) => void;
  onAddToLibrary: () => void;
  onReplaceFromLibrary: () => void;
}

const CharacterCard: React.FC<CharacterCardProps> = ({
  character,
  isGenerating,
  shapeReferenceImage,
  onGenerate,
  onUpload,
  onUploadShapeReference,
  onClearShapeReference,
  onPromptSave,
  onOpenWardrobe,
  onOpenVoiceBinding,
  voiceLabel,
  onOpenTurnaround,
  onImageClick,
  onUseHistory,
  onDelete,
  onUpdateInfo,
  onAddToLibrary,
  onReplaceFromLibrary,
}) => {
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const isLinked = !!character.libraryId;
  const history = (character.referenceImageHistory || []).filter(Boolean);
  const hasTurnaround = character.turnaround?.status === 'completed';
  const hasThreeView = character.threeView?.status === 'completed';
  const selectedReferenceSheetMode =
    hasTurnaround && character.turnaround?.imageUrl === character.referenceImage
      ? 'turnaround'
      : hasThreeView && character.threeView?.imageUrl === character.referenceImage
        ? 'threeView'
        : character.referenceSheetMode;

  const handleShapeReferenceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onUploadShapeReference(file);
    e.target.value = '';
  };

  return (
    <div className={`bg-[var(--bg-surface)] border rounded-xl overflow-hidden flex flex-col group transition-all hover:shadow-lg ${isLinked ? 'border-[var(--accent-border)] hover:border-[var(--accent)]' : 'border-[var(--border-primary)] hover:border-[var(--border-secondary)]'}`}>
      {isLinked && (
        <div className="px-4 py-1.5 bg-[var(--accent-bg)] border-b border-[var(--accent-border)] flex items-center gap-1.5">
          <Link2 className="w-3 h-3 text-[var(--accent-text)]" />
          <span className="text-[11px] font-mono text-[var(--accent-text)] uppercase tracking-widest">
            {t('visualDevelopment:characterCard.linkedBadge')}
          </span>
        </div>
      )}
      <div className="flex gap-4 p-4 pb-0">
        <div className="w-48 flex-shrink-0">
          <div
            role={character.referenceImage ? 'button' : undefined}
            tabIndex={character.referenceImage ? 0 : undefined}
            aria-label={character.referenceImage ? `${character.name} · 查看参考图` : undefined}
            className="aspect-video bg-[var(--bg-elevated)] relative rounded-lg overflow-hidden cursor-pointer focus-visible:outline-none"
            onClick={() => character.referenceImage && onImageClick(character.referenceImage)}
            onKeyDown={(event) => {
              if (!character.referenceImage) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onImageClick(character.referenceImage);
              }
            }}
          >
            {character.referenceImage ? (
              <>
                <LazyImage src={character.referenceImage} alt={character.name} className="w-full h-full object-cover" />
                <div className="absolute top-1.5 right-1.5 p-1 bg-[var(--accent)] text-[var(--accent-on)] rounded shadow-lg">
                  <Check className="w-3 h-3" />
                </div>
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-[var(--text-muted)] p-2 text-center">
                {character.status === 'failed' ? (
                  <>
                    <AlertCircle className="w-8 h-8 mb-2 text-[var(--error)]" />
                    <span className="text-[11px] text-[var(--error)] mb-2">{t('visualDevelopment:characterCard.failed')}</span>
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
                    <User className="w-8 h-8 mb-2 opacity-10" />
                    <ImageUploadButton
                      variant="inline"
                      size="small"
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
        </div>

        <div className="flex-1 flex flex-col min-w-0 justify-between">
          <div>
            <InlineEditableText
              value={character.name}
              onSave={(next) => onUpdateInfo({ name: next })}
              inputClassName="font-bold text-[var(--text-primary)] text-base mb-1 bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-2 py-1 w-full focus:outline-none focus:border-[var(--accent)]"
              renderDisplay={(value, startEdit) => (
                <div className="flex items-center gap-2 mb-1 group/name">
                  <h3 className="font-bold text-[var(--text-primary)] text-base">{value}</h3>
                  <button onClick={startEdit} className="opacity-0 group-hover/name:opacity-100 text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-opacity">
                    <Edit2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            />
            <div className="flex items-center gap-2">
              <InlineEditableText
                value={character.gender}
                onSave={(next) => onUpdateInfo({ gender: next })}
                inputClassName="text-[11px] text-[var(--text-primary)] font-mono uppercase bg-[var(--bg-hover)] border border-[var(--border-secondary)] px-2 py-0.5 rounded focus:outline-none focus:border-[var(--accent)] w-20"
                renderDisplay={(value, startEdit) => (
                  <span onClick={startEdit} className="text-[11px] text-[var(--text-tertiary)] font-mono uppercase bg-[var(--bg-elevated)] px-2 py-0.5 rounded cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)] transition-colors">
                    {value}
                  </span>
                )}
              />
              <InlineEditableText
                value={character.age}
                onSave={(next) => onUpdateInfo({ age: next })}
                inputClassName="text-[11px] text-[var(--text-primary)] bg-[var(--bg-hover)] border border-[var(--border-secondary)] px-2 py-0.5 rounded focus:outline-none focus:border-[var(--accent)] w-20"
                renderDisplay={(value, startEdit) => (
                  <span onClick={startEdit} className="text-[11px] text-[var(--text-tertiary)] cursor-pointer hover:text-[var(--text-secondary)] transition-colors">
                    {value}
                  </span>
                )}
              />
              {character.variations && character.variations.length > 0 && (
                <span className="text-[11px] text-[var(--text-tertiary)] font-mono flex items-center gap-1 bg-[var(--bg-elevated)] px-1.5 py-0.5 rounded">
                  <Shirt className="w-2.5 h-2.5" /> +{character.variations.length}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 mt-2">
            <button onClick={onOpenWardrobe} className="w-full py-1.5 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border border-[var(--border-primary)] transition-colors">
              <Shirt className="w-3 h-3" />
              {t('visualDevelopment:characterCard.wardrobe')}
            </button>

            <button
              onClick={onOpenVoiceBinding}
              title={voiceLabel || t('visualDevelopment:characterCard.voiceUnset')}
              className={`w-full py-1.5 rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border transition-colors px-2 ${
                voiceLabel
                  ? 'bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border-[var(--accent-border)]'
                  : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] border-[var(--border-primary)]'
              }`}
            >
              <Mic className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {t('visualDevelopment:characterCard.voice')}: {voiceLabel ? voiceLabel.split('·')[0].trim() || voiceLabel : t('visualDevelopment:characterCard.voiceUnset')}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => onOpenTurnaround('turnaround')}
                className={`w-full py-1.5 rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border transition-colors ${
                  selectedReferenceSheetMode === 'turnaround'
                    ? 'bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border-[var(--accent-border)]'
                    : hasTurnaround
                      ? 'bg-[var(--success-bg)] hover:bg-[var(--success-bg)]/80 text-[var(--success-text)] border-[var(--success-border)]'
                    : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] border-[var(--border-primary)]'
                }`}
              >
                <Grid3x3 className="w-3 h-3" />
                {t('visualDevelopment:characterCard.turnaround')}
                {selectedReferenceSheetMode === 'turnaround' && hasTurnaround && <Check className="w-2.5 h-2.5" />}
              </button>

              <button
                onClick={() => onOpenTurnaround('threeView')}
                className={`w-full py-1.5 rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border transition-colors ${
                  selectedReferenceSheetMode === 'threeView'
                    ? 'bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border-[var(--accent-border)]'
                    : hasThreeView
                      ? 'bg-[var(--success-bg)] hover:bg-[var(--success-bg)]/80 text-[var(--success-text)] border-[var(--success-border)]'
                    : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] border-[var(--border-primary)]'
                }`}
              >
                <ImagePlus className="w-3 h-3" />
                {t('visualDevelopment:characterCard.threeView')}
                {selectedReferenceSheetMode === 'threeView' && hasThreeView && <Check className="w-2.5 h-2.5" />}
              </button>
            </div>

            {character.referenceImage && (
              <div className="w-full">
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

            <button
              onClick={onReplaceFromLibrary}
              disabled={isGenerating}
              className="w-full py-1.5 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 border border-[var(--border-primary)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <FolderPlus className="w-3 h-3" />
              {t('visualDevelopment:characterCard.replaceFromLibrary')}
            </button>
          </div>
        </div>
      </div>

      <div className="p-4 flex-1 flex flex-col">
        <div className="flex-1 mb-3">
          <PromptEditor
            prompt={character.visualPrompt || ''}
            onSave={onPromptSave}
            label={t('visualDevelopment:characterCard.promptLabel')}
            placeholder={t('visualDevelopment:characterCard.promptPlaceholder')}
            maxHeight="min-h-[200px] max-h-[200px]"
          />
        </div>

        <div className="mb-3 border border-[var(--border-primary)] rounded-lg p-2.5 bg-[var(--bg-elevated)]/40">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider">
              {t('visualDevelopment:characterCard.shapeReference')}
            </span>
            {shapeReferenceImage && (
              <button
                onClick={onClearShapeReference}
                disabled={isGenerating}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-30"
                title={t('visualDevelopment:characterCard.clearShapeReference')}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label className="px-2 py-1 bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer flex items-center gap-1">
              <Upload className="w-3 h-3" />
              {t('visualDevelopment:characterCard.uploadShapeReference')}
              <input type="file" accept="image/*" className="hidden" onChange={handleShapeReferenceChange} />
            </label>
            <span className="text-[11px] text-[var(--text-muted)]">{t('visualDevelopment:characterCard.shapeReferenceHint')}</span>
          </div>
          {shapeReferenceImage && (
            <button
              onClick={() => onImageClick(shapeReferenceImage)}
              className="mt-2 w-full flex items-center gap-2 p-2 rounded border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors text-left"
            >
              <LazyImage src={shapeReferenceImage} alt={t('visualDevelopment:characterCard.shapeReference')} className="w-10 h-10 rounded object-cover" />
              <span className="text-[11px] text-[var(--text-secondary)]">{t('visualDevelopment:characterCard.shapeReferenceReady')}</span>
            </button>
          )}
        </div>

        <div className="mb-3 border border-[var(--border-primary)] rounded-lg p-2.5 bg-[var(--bg-elevated)]/40 min-h-[114px] flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider">
              {t('visualDevelopment:characterCard.history')}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {t('visualDevelopment:characterCard.historyCount', { count: history.length })}
            </span>
          </div>
          {history.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {history.map((img, index) => (
                <div key={`${index}-${img.slice(0, 12)}`} className="w-20 shrink-0">
                  <button
                    onClick={() => onImageClick(img)}
                    className="w-full h-12 rounded overflow-hidden border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors"
                    title={t('visualDevelopment:characterCard.viewLarge')}
                  >
                    <LazyImage
                      src={img}
                      alt={t('visualDevelopment:characterCard.historyAlt', { index: index + 1 })}
                      className="w-full h-full object-cover"
                    />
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
              {t('visualDevelopment:characterCard.noHistory')}
            </div>
          )}
        </div>

        <button
          onClick={onAddToLibrary}
          disabled={isGenerating}
          className="w-full py-2 mt-2 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-primary)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <FolderPlus className="w-3 h-3" />
          {t('visualDevelopment:characterCard.addToLibrary')}
        </button>

        <button
          onClick={onDelete}
          disabled={isGenerating}
          className="w-full py-2 mt-2 bg-transparent hover:bg-[var(--error-bg)] text-[var(--error-text)] hover:text-[var(--error-text)] border border-[var(--error-border)] hover:border-[var(--error-border)] rounded text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-3 h-3" />
          {t('visualDevelopment:characterCard.delete')}
        </button>
      </div>
    </div>
  );
};

export default CharacterCard;
