import React, { useState, useEffect } from 'react';
import { X, Loader2, RefreshCw, Grid3x3, AlertCircle, Edit2, Save, ArrowRight, Wand2, ImagePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Character, CharacterTurnaroundPanel } from '../../core/types';
import { CHARACTER_TURNAROUND_LAYOUT } from '../../services/aiService';
import LazyImage from '../LazyImage';

interface TurnaroundModalProps {
  character: Character;
  initialMode: 'turnaround' | 'threeView';
  onSelectMode: (charId: string, mode: 'turnaround' | 'threeView') => void;
  onClose: () => void;
  onGeneratePanels: (charId: string) => void;
  onConfirmPanels: (charId: string, panels: CharacterTurnaroundPanel[]) => void;
  onUpdatePanel: (charId: string, index: number, panel: Partial<CharacterTurnaroundPanel>) => void;
  onRegenerate: (charId: string) => void;
  onRegenerateImage: (charId: string) => void;
  onGenerateThreeView: (charId: string) => void;
  onRegenerateThreeView: (charId: string) => void;
  onImageClick: (imageUrl: string) => void;
}

const TurnaroundModal: React.FC<TurnaroundModalProps> = ({
  character,
  initialMode,
  onSelectMode,
  onClose,
  onGeneratePanels,
  onConfirmPanels,
  onUpdatePanel,
  onRegenerate,
  onRegenerateImage,
  onGenerateThreeView,
  onRegenerateThreeView,
  onImageClick,
}) => {
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const turnaround = character.turnaround;
  const threeView = character.threeView;
  const [editingPanel, setEditingPanel] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'turnaround' | 'threeView'>(initialMode);
  const [editForm, setEditForm] = useState<{ viewAngle: string; shotSize: string; description: string }>({
    viewAngle: '',
    shotSize: '',
    description: '',
  });

  useEffect(() => {
    setViewMode(initialMode);
    setEditingPanel(null);
  }, [character.id, initialMode]);

  useEffect(() => {
    if (editingPanel !== null && turnaround?.panels?.[editingPanel]) {
      const panel = turnaround.panels[editingPanel];
      setEditForm({
        viewAngle: panel.viewAngle,
        shotSize: panel.shotSize,
        description: panel.description,
      });
    }
  }, [editingPanel, turnaround?.panels]);

  const isGeneratingPanels = turnaround?.status === 'generating_panels';
  const isPanelsReady = turnaround?.status === 'panels_ready';
  const isGeneratingImage = turnaround?.status === 'generating_image';
  const hasFailed = turnaround?.status === 'failed';
  const isCompleted = turnaround?.status === 'completed' && turnaround?.imageUrl;
  const hasNoPanels = !turnaround || turnaround.status === 'pending';
  const isGeneratingThreeView = threeView?.status === 'generating';
  const isThreeViewCompleted = threeView?.status === 'completed' && threeView?.imageUrl;
  const hasThreeViewFailed = threeView?.status === 'failed';
  const hasNoThreeView = !threeView || threeView.status === 'pending';

  const handlePanelClick = (index: number) => {
    if (isPanelsReady) {
      setEditingPanel(editingPanel === index ? null : index);
    }
  };

  const handleSaveEdit = () => {
    if (editingPanel !== null) {
      onUpdatePanel(character.id, editingPanel, editForm);
      setEditingPanel(null);
    }
  };

  const handleConfirmAndGenerate = () => {
    if (turnaround?.panels && turnaround.panels.length === 9) {
      onConfirmPanels(character.id, turnaround.panels);
    }
  };

  const handleSelectMode = (mode: 'turnaround' | 'threeView') => {
    setViewMode(mode);
    onSelectMode(character.id, mode);
  };

  const renderThreeViewContent = (compact = false) => {
    if (hasNoThreeView) {
      return (
        <div className={compact ? 'rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-6 min-h-[420px] flex flex-col items-center justify-center text-center' : 'flex flex-col items-center justify-center py-20'}>
          <ImagePlus className="w-14 h-14 text-[var(--text-muted)] mb-5 opacity-30" />
          <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('visualDevelopment:threeView.emptyTitle')}</h4>
          <p className="text-sm text-[var(--text-tertiary)] mb-2 text-center max-w-md">{t('visualDevelopment:threeView.emptyDescription')}</p>
          <p className="text-xs text-[var(--text-muted)] mb-8 text-center max-w-sm">{t('visualDevelopment:threeView.emptyHint')}</p>
          <button
            onClick={() => onGenerateThreeView(character.id)}
            disabled={!character.referenceImage && !character.visualPrompt}
            className="px-6 py-3 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-sm font-bold uppercase tracking-wider transition-all flex items-center gap-2 shadow-lg shadow-[var(--btn-primary-shadow)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ImagePlus className="w-4 h-4" />
            {t('visualDevelopment:threeView.generate')}
          </button>
        </div>
      );
    }

    if (isGeneratingThreeView) {
      return (
        <div className={compact ? 'rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-6 min-h-[420px] flex flex-col items-center justify-center text-center' : 'flex flex-col items-center justify-center py-20'}>
          <Loader2 className="w-12 h-12 text-[var(--accent)] animate-spin mb-6" />
          <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('visualDevelopment:threeView.generating')}</h4>
          <p className="text-sm text-[var(--text-tertiary)] max-w-md">{t('visualDevelopment:threeView.generatingHint', { name: character.name })}</p>
        </div>
      );
    }

    if (hasThreeViewFailed) {
      return (
        <div className={compact ? 'rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-6 min-h-[420px] flex flex-col items-center justify-center text-center' : 'flex flex-col items-center justify-center py-20'}>
          <AlertCircle className="w-12 h-12 text-[var(--error)] mb-6 opacity-60" />
          <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('visualDevelopment:threeView.failedTitle')}</h4>
          <p className="text-sm text-[var(--text-tertiary)] mb-6 max-w-md">{t('visualDevelopment:threeView.failedHint')}</p>
          <button onClick={() => onRegenerateThreeView(character.id)} className="px-4 py-2 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2">
            <RefreshCw className="w-3 h-3" />
            {t('visualDevelopment:threeView.regenerate')}
          </button>
        </div>
      );
    }

    return (
      <div className={compact ? 'rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-4 space-y-4' : 'p-6 space-y-4'}>
        {compact && (
          <h4 className="text-xs font-bold text-[var(--text-tertiary)] uppercase tracking-widest flex items-center gap-2">
            <ImagePlus className="w-3.5 h-3.5" />
            {t('visualDevelopment:threeView.titleSuffix')}
          </h4>
        )}

        <button
          onClick={() => onImageClick(threeView!.imageUrl!)}
          className="block w-full rounded-xl overflow-hidden border border-[var(--border-primary)] hover:border-[var(--border-secondary)] transition-colors bg-[var(--bg-base)]"
        >
          <img
            src={threeView!.imageUrl}
            alt={`${character.name} Three View Sheet`}
            className="w-full rounded-xl object-contain"
          />
        </button>

        <div className={`flex gap-3 pt-2 ${compact ? 'justify-stretch' : 'justify-center'}`}>
          <button
            onClick={() => onRegenerateThreeView(character.id)}
            className={`${compact ? 'flex-1' : ''} px-4 py-2 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5`}
            title={t('visualDevelopment:threeView.regenerateTitle')}
          >
            <RefreshCw className="w-3 h-3" />
            {t('visualDevelopment:threeView.regenerate')}
          </button>
        </div>
      </div>
    );
  };

  const modeButtonClass = (mode: 'turnaround' | 'threeView') => (
    `px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 border ${
      viewMode === mode
        ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent-border)]'
        : 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:bg-[var(--border-secondary)]'
    }`
  );

  return (
    <div className="absolute inset-0 z-40 bg-[var(--bg-base)]/90 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={character.name}
        tabIndex={-1}
        className="bg-[var(--bg-elevated)] border border-[var(--border-secondary)] rounded-xl max-w-5xl w-full max-h-[90vh] overflow-hidden shadow-2xl flex flex-col outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-14 px-6 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-surface)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[var(--bg-hover)] overflow-hidden border border-[var(--border-secondary)]">
              {character.referenceImage && <LazyImage src={character.referenceImage} className="w-full h-full object-cover" alt={character.name} />}
            </div>
            <div className="flex items-center gap-2">
              {viewMode === 'turnaround' ? (
                <Grid3x3 className="w-4 h-4 text-[var(--accent-text)]" />
              ) : (
                <ImagePlus className="w-4 h-4 text-[var(--accent-text)]" />
              )}
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {character.name} - {t(viewMode === 'turnaround' ? 'visualDevelopment:turnaround.titleSuffix' : 'visualDevelopment:threeView.titleSuffix')}
              </h3>
            </div>
            {viewMode === 'turnaround' && isPanelsReady && (
              <span className="text-[11px] text-[var(--warning-text)] font-bold uppercase tracking-wider bg-[var(--warning-bg)] px-2 py-0.5 rounded border border-[var(--warning-border)]">
                {t('visualDevelopment:turnaround.pendingReview')}
              </span>
            )}
            {viewMode === 'turnaround' && isCompleted && (
              <span className="text-[11px] text-[var(--success-text)] font-bold uppercase tracking-wider bg-[var(--success-bg)] px-2 py-0.5 rounded border border-[var(--success-border)]">
                {t('visualDevelopment:turnaround.completed')}
              </span>
            )}
            {viewMode === 'threeView' && isThreeViewCompleted && (
              <span className="text-[11px] text-[var(--success-text)] font-bold uppercase tracking-wider bg-[var(--success-bg)] px-2 py-0.5 rounded border border-[var(--success-border)]">
                {t('visualDevelopment:threeView.completed')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 mr-2">
              <button onClick={() => handleSelectMode('turnaround')} className={modeButtonClass('turnaround')}>
                <Grid3x3 className="w-3 h-3" />
                {t('visualDevelopment:characterCard.turnaround')}
              </button>
              <button onClick={() => handleSelectMode('threeView')} className={modeButtonClass('threeView')}>
                <ImagePlus className="w-3 h-3" />
                {t('visualDevelopment:characterCard.threeView')}
              </button>
            </div>

            {viewMode === 'turnaround' && isCompleted && (
              <button
                onClick={() => onRegenerateImage(character.id)}
                className="px-3 py-1.5 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5"
                title={t('visualDevelopment:turnaround.regenerateImageTitle')}
              >
                <ImagePlus className="w-3 h-3" />
                {t('visualDevelopment:turnaround.regenerateImage')}
              </button>
            )}
            {viewMode === 'turnaround' && (isCompleted || isPanelsReady) && (
              <button
                onClick={() => onRegenerate(character.id)}
                className="px-3 py-1.5 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5"
                title={t('visualDevelopment:turnaround.regenerateTitle')}
              >
                <RefreshCw className="w-3 h-3" />
                {t('visualDevelopment:turnaround.regenerate')}
              </button>
            )}
            {viewMode === 'threeView' && (isThreeViewCompleted || hasThreeViewFailed) && (
              <button
                onClick={() => onRegenerateThreeView(character.id)}
                className="px-3 py-1.5 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5"
                title={t('visualDevelopment:threeView.regenerateTitle')}
              >
                <RefreshCw className="w-3 h-3" />
                {t('visualDevelopment:threeView.regenerate')}
              </button>
            )}
            <button aria-label={t('common:actions.close')} onClick={onClose} className="p-2 hover:bg-[var(--error-hover-bg)] rounded text-[var(--text-tertiary)] hover:text-[var(--error-text)] transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {viewMode === 'threeView' && renderThreeViewContent(false)}

          {viewMode === 'turnaround' && hasNoPanels && (
            <div className="flex flex-col items-center justify-center py-20">
              <Grid3x3 className="w-16 h-16 text-[var(--text-muted)] mb-6 opacity-30" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('visualDevelopment:turnaround.emptyTitle')}</h4>
              <p className="text-sm text-[var(--text-tertiary)] mb-2 text-center max-w-md">{t('visualDevelopment:turnaround.emptyDescription')}</p>
              <p className="text-xs text-[var(--text-muted)] mb-8 text-center max-w-sm">{t('visualDevelopment:turnaround.emptyHint')}</p>
              <button
                onClick={() => onGeneratePanels(character.id)}
                disabled={!character.referenceImage && !character.visualPrompt}
                className="px-6 py-3 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-sm font-bold uppercase tracking-wider transition-all flex items-center gap-2 shadow-lg shadow-[var(--btn-primary-shadow)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Wand2 className="w-4 h-4" />
                {t('visualDevelopment:turnaround.generate')}
              </button>
            </div>
          )}

          {viewMode === 'turnaround' && isGeneratingPanels && (
            <div className="flex flex-col items-center justify-center py-20">
              <Loader2 className="w-12 h-12 text-[var(--accent)] animate-spin mb-6" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('visualDevelopment:turnaround.generatingPanels')}</h4>
              <p className="text-sm text-[var(--text-tertiary)]">{t('visualDevelopment:turnaround.generatingPanelsHint', { name: character.name })}</p>
            </div>
          )}

          {viewMode === 'turnaround' && isGeneratingImage && (
            <div className="flex flex-col items-center justify-center py-20">
              <Loader2 className="w-12 h-12 text-[var(--accent)] animate-spin mb-6" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('visualDevelopment:turnaround.generatingImage')}</h4>
              <p className="text-sm text-[var(--text-tertiary)]">{t('visualDevelopment:turnaround.generatingImageHint', { name: character.name })}</p>
              {turnaround?.panels && turnaround.panels.length > 0 && (
                <div className="mt-6 w-full max-w-lg space-y-1.5 px-6">
                  {turnaround.panels.map((panel, idx) => (
                    <div key={idx} className="flex items-center gap-2 p-2 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-primary)]">
                      <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-[var(--accent-on)] flex items-center justify-center text-[11px] font-bold shrink-0">{idx + 1}</span>
                      <span className="text-[11px] font-bold text-[var(--text-secondary)]">{panel.viewAngle} / {panel.shotSize}</span>
                      <span className="text-[11px] text-[var(--text-muted)] truncate flex-1">{panel.description.substring(0, 50)}...</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {viewMode === 'turnaround' && hasFailed && (
            <div className="flex flex-col items-center justify-center py-20">
              <AlertCircle className="w-12 h-12 text-[var(--error)] mb-6 opacity-60" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('visualDevelopment:turnaround.failedTitle')}</h4>
              <p className="text-sm text-[var(--text-tertiary)] mb-6">
                {turnaround?.panels && turnaround.panels.length > 0
                  ? t('visualDevelopment:turnaround.failedImageHint')
                  : t('visualDevelopment:turnaround.failedPanelsHint')}
              </p>
              <div className="flex items-center gap-3">
                <button onClick={() => onRegenerate(character.id)} className="px-4 py-2 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2">
                  <RefreshCw className="w-3 h-3" />
                  {t('visualDevelopment:turnaround.regenerate')}
                </button>
                {turnaround?.panels && turnaround.panels.length === 9 && (
                  <button onClick={handleConfirmAndGenerate} className="px-4 py-2 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2">
                    <ArrowRight className="w-3 h-3" />
                    {t('visualDevelopment:turnaround.retryImage')}
                  </button>
                )}
              </div>
            </div>
          )}

          {viewMode === 'turnaround' && isPanelsReady && turnaround?.panels && (
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3 p-4 bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-lg">
                <Wand2 className="w-5 h-5 text-[var(--warning-text)] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-[var(--warning-text)] mb-1">{t('visualDevelopment:turnaround.reviewTitle')}</p>
                  <p className="text-xs text-[var(--text-tertiary)]">{t('visualDevelopment:turnaround.reviewHint')}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {turnaround.panels.map((panel, idx) => (
                  <div
                    key={idx}
                    className={`relative p-3 rounded-lg border-2 transition-all duration-200 ${
                      editingPanel === idx
                        ? 'border-[var(--accent)] bg-[var(--accent-bg)] shadow-lg'
                        : 'border-[var(--border-primary)] bg-[var(--bg-surface)] hover:border-[var(--border-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer'
                    }`}
                    onClick={() => editingPanel !== idx && handlePanelClick(idx)}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${editingPanel === idx ? 'bg-[var(--accent)] text-[var(--accent-on)]' : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)]'}`}>
                          {idx + 1}
                        </span>
                        {editingPanel !== idx && <span className="text-[11px] font-bold text-[var(--text-secondary)]">{panel.viewAngle} / {panel.shotSize}</span>}
                      </div>
                      {editingPanel !== idx && (
                        <button onClick={(e) => { e.stopPropagation(); handlePanelClick(idx); }} className="p-1 hover:bg-[var(--bg-hover)] rounded text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors" title={t('common:actions.edit')}>
                          <Edit2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {editingPanel === idx ? (
                      <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex gap-2">
                          <div className="flex-1">
                            <label className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-0.5 block">{t('visualDevelopment:turnaround.viewAngle')}</label>
                            <select value={editForm.viewAngle} onChange={(e) => setEditForm((prev) => ({ ...prev, viewAngle: e.target.value }))} className="w-full bg-[var(--bg-base)] border border-[var(--border-secondary)] rounded px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]">
                              {CHARACTER_TURNAROUND_LAYOUT.viewAngles.map((angle) => (
                                <option key={angle} value={angle}>{angle}</option>
                              ))}
                            </select>
                          </div>
                          <div className="flex-1">
                            <label className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-0.5 block">{t('visualDevelopment:turnaround.shotSize')}</label>
                            <select value={editForm.shotSize} onChange={(e) => setEditForm((prev) => ({ ...prev, shotSize: e.target.value }))} className="w-full bg-[var(--bg-base)] border border-[var(--border-secondary)] rounded px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]">
                              {CHARACTER_TURNAROUND_LAYOUT.shotSizes.map((size) => (
                                <option key={size} value={size}>{size}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div>
                          <label className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-0.5 block">{t('visualDevelopment:turnaround.description')}</label>
                          <textarea
                            value={editForm.description}
                            onChange={(e) => setEditForm((prev) => ({ ...prev, description: e.target.value }))}
                            rows={3}
                            className="w-full bg-[var(--bg-base)] border border-[var(--border-secondary)] rounded px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] resize-none"
                          />
                        </div>
                        <button onClick={handleSaveEdit} className="w-full py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-on)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1">
                          <Save className="w-3 h-3" />
                          {t('visualDevelopment:turnaround.saveChanges')}
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-[var(--text-muted)] leading-relaxed line-clamp-3">{panel.description}</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-center pt-4">
                <button onClick={handleConfirmAndGenerate} className="px-8 py-3 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-sm font-bold uppercase tracking-wider transition-all flex items-center gap-2 shadow-lg shadow-[var(--btn-primary-shadow)]">
                  <ArrowRight className="w-4 h-4" />
                  {t('visualDevelopment:turnaround.confirmAndGenerate')}
                </button>
              </div>
            </div>
          )}

          {viewMode === 'turnaround' && isCompleted && turnaround?.imageUrl && (
            <div className="p-6 space-y-4">
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] p-3">
                  <img
                    src={turnaround.imageUrl}
                    alt={`${character.name} Turnaround Sheet`}
                    className="w-full rounded-lg border border-[var(--border-primary)] cursor-pointer object-contain bg-[var(--bg-base)]"
                    onClick={() => onImageClick(turnaround.imageUrl!)}
                  />
                </div>

                <div>
                  <h4 className="text-xs font-bold text-[var(--text-tertiary)] uppercase tracking-widest mb-3 flex items-center gap-2">
                    <Grid3x3 className="w-3.5 h-3.5" />
                    {t('visualDevelopment:turnaround.details')}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {turnaround.panels.map((panel, idx) => (
                      <div key={idx} className="flex items-start gap-2 p-2 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-primary)]">
                        <span className="w-5 h-5 rounded-full bg-[var(--bg-hover)] text-[var(--text-tertiary)] flex items-center justify-center text-[11px] font-bold shrink-0">{idx + 1}</span>
                        <div className="min-w-0 flex-1">
                          <span className="text-[11px] font-bold text-[var(--text-secondary)] block">{panel.viewAngle} / {panel.shotSize}</span>
                          <span className="text-[11px] text-[var(--text-muted)] line-clamp-2">{panel.description}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-center gap-3 pt-2">
                <button onClick={() => onRegenerateImage(character.id)} className="px-4 py-2 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5" title={t('visualDevelopment:turnaround.regenerateImageTitle')}>
                  <ImagePlus className="w-3 h-3" />
                  {t('visualDevelopment:turnaround.regenerateImage')}
                </button>
                <button onClick={() => onRegenerate(character.id)} className="px-4 py-2 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 border border-[var(--border-primary)]" title={t('visualDevelopment:turnaround.regenerateTitle')}>
                  <RefreshCw className="w-3 h-3" />
                  {t('visualDevelopment:turnaround.regenerate')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TurnaroundModal;
