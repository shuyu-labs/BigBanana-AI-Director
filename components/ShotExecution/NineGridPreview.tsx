import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Loader2, RefreshCw, Check, Grid3x3, AlertCircle, Image as ImageIcon, Crop, Edit2, Save, ArrowRight, Wand2, ImagePlus, Languages } from 'lucide-react';
import { NineGridData, NineGridPanel, AspectRatio } from '../../core/types';
import { resolveStoredStoryboardGridLayout } from './constants';
import { useAlert } from '../GlobalAlert';
import LazyImage from '../LazyImage';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface NineGridPreviewProps {
  isOpen: boolean;
  nineGrid?: NineGridData;
  onClose: () => void;
  onSelectPanel: (panel: NineGridPanel) => void;
  onUseWholeImage: () => void;
  onRegenerate: () => void;
  onRegenerateImage: () => void;
  onUseHistory?: (imageUrl: string) => void;
  onConfirmPanels: (panels: NineGridPanel[]) => void;
  onUpdatePanel: (index: number, panel: Partial<NineGridPanel>) => void;
  onTranslatePanels?: () => Promise<void> | void;
  onRevisePanels?: (instruction: string) => Promise<void> | void;
  isTranslatingPanels?: boolean;
  isRevisingPanels?: boolean;
  aspectRatio?: AspectRatio;
}

const countEnglishWords = (text: string): number => {
  const matches = String(text || '').trim().match(/[A-Za-z0-9'-]+/g);
  return matches ? matches.length : 0;
};

const validateNineGridPanels = (
  panels: NineGridPanel[],
  expectedCount: number,
  translate: (key: string, options?: Record<string, unknown>) => string
): string | null => {
  if (panels.length !== expectedCount) {
    return translate('nineGrid.validation.countMismatch', { current: panels.length, expected: expectedCount });
  }

  const seenCombos = new Set<string>();
  for (let idx = 0; idx < panels.length; idx += 1) {
    const panel = panels[idx];
    const panelNo = idx + 1;
    const shotSize = String(panel.shotSize || '').trim();
    const cameraAngle = String(panel.cameraAngle || '').trim();
    const description = String(panel.description || '').trim();
    if (!shotSize || !cameraAngle || !description) {
      return translate('nineGrid.validation.emptyFields', { panelNo });
    }
    if (panel.index !== idx) {
      return translate('nineGrid.validation.indexMismatch', { panelNo, current: panel.index, expected: idx });
    }

    const wordCount = countEnglishWords(description);
    if (wordCount < 10 || wordCount > 30) {
      return translate('nineGrid.validation.wordCount', { panelNo, count: wordCount });
    }

    const combo = `${shotSize}__${cameraAngle}`;
    if (seenCombos.has(combo)) {
      return translate('nineGrid.validation.duplicateCombo', { shotSize, cameraAngle });
    }
    seenCombos.add(combo);
  }

  const uniqueShotSizes = new Set(
    panels.map((panel) => String(panel.shotSize || '').trim()).filter(Boolean)
  ).size;
  const minShotSizes = expectedCount >= 6 ? 3 : 2;
  if (uniqueShotSizes < minShotSizes) {
    return translate('nineGrid.validation.shotSizeVariety', { current: uniqueShotSizes, minimum: minShotSizes });
  }

  return null;
};

const NineGridPreview: React.FC<NineGridPreviewProps> = ({
  isOpen,
  nineGrid,
  onClose,
  onSelectPanel,
  onUseWholeImage,
  onRegenerate,
  onUseHistory,
  onRegenerateImage,
  onConfirmPanels,
  onUpdatePanel,
  onTranslatePanels,
  onRevisePanels,
  isTranslatingPanels = false,
  isRevisingPanels = false,
  aspectRatio = '16:9'
}) => {
  const { t } = useTranslation('shotExecution');
  const { showAlert } = useAlert();
  const [hoveredPanel, setHoveredPanel] = useState<number | null>(null);
  const [selectedPanel, setSelectedPanel] = useState<number | null>(null);
  const [editingPanel, setEditingPanel] = useState<number | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showChineseDescriptions, setShowChineseDescriptions] = useState(false);
  const [reviseInstruction, setReviseInstruction] = useState('');
  const [editForm, setEditForm] = useState<{ shotSize: string; cameraAngle: string; description: string }>({
    shotSize: '', cameraAngle: '', description: ''
  });

  // 当编辑面板时，初始化编辑表单
  useEffect(() => {
    if (editingPanel !== null && nineGrid?.panels?.[editingPanel]) {
      const panel = nineGrid.panels[editingPanel];
      setEditForm({
        shotSize: panel.shotSize,
        cameraAngle: panel.cameraAngle,
        description: panel.description
      });
    }
  }, [editingPanel, nineGrid?.panels]);

  useEffect(() => {
    setValidationError(null);
  }, [isOpen, nineGrid?.status]);

  useEffect(() => {
    if (!isOpen) {
      setShowChineseDescriptions(false);
      setReviseInstruction('');
    }
  }, [isOpen]);

  const gridLayout = resolveStoredStoryboardGridLayout(
    nineGrid?.layout,
    nineGrid?.panels?.length,
    aspectRatio
  );
  const gridName = t(`nineGrid.layout.${gridLayout.panelCount}`);
  const panelCount = gridLayout.panelCount;
  const activePanels = nineGrid?.panels?.slice(0, panelCount) || [];
  const imageHistory = (nineGrid?.imageUrlHistory || []).filter(Boolean);
  const hasChineseDescriptions = activePanels.some((panel) => !!String(panel.descriptionZh || '').trim());

  useEffect(() => {
    setSelectedPanel(null);
    setHoveredPanel(null);
    setEditingPanel(null);
    setValidationError(null);
  }, [isOpen, nineGrid?.imageUrl, gridLayout.panelCount, gridLayout.rows, gridLayout.cols]);

  const dialogRef = useDialogFocus<HTMLDivElement>(isOpen, { onEscape: onClose });

  if (!isOpen) return null;

  const isGeneratingPanels = nineGrid?.status === 'generating_panels';
  const isPanelsReady = nineGrid?.status === 'panels_ready';
  const isGeneratingImage = nineGrid?.status === 'generating_image' || (nineGrid?.status as string) === 'generating';
  const hasFailed = nineGrid?.status === 'failed';
  const isCompleted = nineGrid?.status === 'completed' && nineGrid?.imageUrl;

  const handlePanelClick = (index: number) => {
    setValidationError(null);
    if (isPanelsReady) {
      // 在 panels_ready 模式下，点击进入编辑
      setEditingPanel(editingPanel === index ? null : index);
    } else {
      setSelectedPanel(selectedPanel === index ? null : index);
    }
  };

  const handleConfirmSelect = () => {
    if (selectedPanel === null || !activePanels[selectedPanel]) return;

    showAlert(
      t('nineGrid.alerts.selectPanelAsStartFrame.message'),
      {
        type: 'warning',
        showCancel: true,
        confirmText: t('nineGrid.alerts.selectPanelAsStartFrame.confirm'),
        cancelText: t('nineGrid.common.cancel'),
        onConfirm: () => {
          onSelectPanel(activePanels[selectedPanel]);
          setSelectedPanel(null);
        }
      }
    );
  };

  const handleSaveEdit = () => {
    if (editingPanel === null) return;

    const normalizedPanel = {
      shotSize: String(editForm.shotSize || '').trim(),
      cameraAngle: String(editForm.cameraAngle || '').trim(),
      description: String(editForm.description || '').trim(),
    };
    if (!normalizedPanel.shotSize || !normalizedPanel.cameraAngle || !normalizedPanel.description) {
      setValidationError(t('nineGrid.validation.saveEmptyFields', { panelNo: editingPanel + 1 }));
      return;
    }
    const wordCount = countEnglishWords(normalizedPanel.description);
    if (wordCount < 10 || wordCount > 30) {
      setValidationError(t('nineGrid.validation.wordCount', { panelNo: editingPanel + 1, count: wordCount }));
      return;
    }

    setValidationError(null);
    onUpdatePanel(editingPanel, normalizedPanel);
    setEditingPanel(null);
  };

  const handleConfirmAndGenerate = () => {
    if (editingPanel !== null) {
      setValidationError(t('nineGrid.validation.finishEditingFirst'));
      return;
    }
    const validationMessage = validateNineGridPanels(activePanels, panelCount, t);
    if (validationMessage) {
      setValidationError(validationMessage);
      return;
    }
    setValidationError(null);
    onConfirmPanels(activePanels);
  };

  const handleTranslatePanels = async () => {
    if (!onTranslatePanels) return;
    setValidationError(null);
    try {
      await Promise.resolve(onTranslatePanels());
      setShowChineseDescriptions(true);
    } catch {
      // 错误提示由父层统一展示
    }
  };

  const handleRevisePanels = async () => {
    if (!onRevisePanels) return;
    if (editingPanel !== null) {
      setValidationError(t('nineGrid.validation.finishEditingFirst'));
      return;
    }
    const normalizedInstruction = reviseInstruction.trim();
    if (!normalizedInstruction) {
      setValidationError(t('nineGrid.validation.reviseInstructionRequired'));
      return;
    }
    setValidationError(null);
    try {
      await Promise.resolve(onRevisePanels(normalizedInstruction));
      setReviseInstruction('');
      setShowChineseDescriptions(false);
    } catch {
      // 错误提示由父层统一展示
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 bg-[var(--overlay-heavy)] backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('nineGrid.title', { defaultValue: '九宫格分镜预览' })}
        tabIndex={-1}
        className="bg-[var(--bg-elevated)] border border-[var(--border-secondary)] rounded-xl max-w-5xl w-full max-h-[90vh] overflow-hidden shadow-2xl flex flex-col outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-14 px-6 border-b border-[var(--border-primary)] flex items-center justify-between bg-[var(--bg-surface)] shrink-0">
          <div className="flex items-center gap-3">
            <Grid3x3 className="w-4 h-4 text-[var(--accent-text)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t('nineGrid.header.title', { gridName })}
            </h3>
            {isPanelsReady && (
              <span className="text-[11px] text-[var(--warning-text)] font-bold uppercase tracking-wider bg-[var(--warning-bg)] px-2 py-0.5 rounded border border-[var(--warning-border)]">
                {t('nineGrid.badges.pending')}
              </span>
            )}
            {isCompleted && (
              <span className="text-[11px] text-[var(--text-muted)] font-mono uppercase tracking-wider bg-[var(--bg-base)]/30 px-2 py-0.5 rounded">
                {t('nineGrid.badges.advanced')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isCompleted && (
              <button
                onClick={onRegenerateImage}
                className="px-3 py-1.5 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5"
                title={t('nineGrid.header.regenerateImageTitle', { gridName })}
              >
                <ImagePlus className="w-3 h-3" />
                {t('nineGrid.header.regenerateImage')}
              </button>
            )}
            {(isCompleted || isPanelsReady) && (
              <button
                onClick={onRegenerate}
                className="px-3 py-1.5 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5"
                title={t('nineGrid.header.regenerateAllTitle')}
              >
                <RefreshCw className="w-3 h-3" />
                {t('nineGrid.header.regenerateDescriptions')}
              </button>
            )}
            <button aria-label={t('common:actions.close')}
              onClick={onClose}
              className="p-2 hover:bg-[var(--error-hover-bg)] rounded text-[var(--text-tertiary)] hover:text-[var(--error-text)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {/* Loading Panels State */}
          {isGeneratingPanels && (
            <div className="flex flex-col items-center justify-center py-20">
              <Loader2 className="w-12 h-12 text-[var(--accent)] animate-spin mb-6" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">
                {t('nineGrid.loading.panels.title')}
              </h4>
              <p className="text-sm text-[var(--text-tertiary)]">
                {t('nineGrid.loading.panels.description', { panelCount })}
              </p>
            </div>
          )}

          {/* Loading Image State */}
          {isGeneratingImage && (
            <div className="flex flex-col items-center justify-center py-20">
              <Loader2 className="w-12 h-12 text-[var(--accent)] animate-spin mb-6" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">
                {t('nineGrid.loading.image.title', { gridName })}
              </h4>
              <p className="text-sm text-[var(--text-tertiary)]">
                {t('nineGrid.loading.image.description')}
              </p>
              {/* 显示已确认的面板列表 */}
              {activePanels.length > 0 && (
                <div className="mt-6 w-full max-w-lg space-y-1.5 px-6">
                  {activePanels.map((panel, idx) => (
                    <div key={idx} className="flex items-center gap-2 p-2 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-primary)]">
                      <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-[var(--accent-on)] flex items-center justify-center text-[11px] font-bold shrink-0">
                        {idx + 1}
                      </span>
                      <span className="text-[11px] font-bold text-[var(--text-secondary)]">
                        {panel.shotSize} / {panel.cameraAngle}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] truncate flex-1">
                        {panel.description.substring(0, 50)}...
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Failed State */}
          {hasFailed && (
            <div className="flex flex-col items-center justify-center py-20">
              <AlertCircle className="w-12 h-12 text-[var(--error-text)] mb-6" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">
                {t('nineGrid.failed.title')}
              </h4>
              <p className="text-sm text-[var(--text-tertiary)] mb-6">
                {activePanels.length > 0
                  ? t('nineGrid.failed.imageDescription', { gridName })
                  : t('nineGrid.failed.panelDescription')
                }
              </p>
              {validationError && (
                <div className="mb-4 max-w-2xl px-4 py-3 bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-lg text-xs text-[var(--warning-text)]">
                  {validationError}
                </div>
              )}
              <p className="mb-3 text-xs text-[var(--warning-text)]">{t('status.mayCharge')}</p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={onRegenerate}
                  className="px-4 py-2 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2"
                >
                  <RefreshCw className="w-3 h-3" />
                  {t('nineGrid.header.regenerateDescriptions')}
                </button>
                {/* 如果面板描述已有，允许直接重试图片生成 */}
                {activePanels.length === panelCount && (
                  <button
                    onClick={handleConfirmAndGenerate}
                    className="px-4 py-2 bg-[var(--accent-bg)] hover:bg-[var(--accent-hover-bg)] text-[var(--accent-text)] border border-[var(--accent-border)] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2"
                  >
                    <ArrowRight className="w-3 h-3" />
                    {t('nineGrid.failed.retryImage')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Panels Ready State - 用户审核和编辑面板描述 */}
          {isPanelsReady && activePanels.length > 0 && (
            <div className="p-6 space-y-4">
              {/* 提示信息 */}
              <div className="flex items-start gap-3 p-4 bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-lg">
                <Wand2 className="w-5 h-5 text-[var(--warning-text)] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-[var(--warning-text)] mb-1">
                    {t('nineGrid.review.title', { panelCount })}
                  </p>
                  <p className="text-xs text-[var(--text-tertiary)]">
                    {t('nineGrid.review.description')}
                  </p>
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTranslatePanels}
                    disabled={!onTranslatePanels || isTranslatingPanels || isRevisingPanels}
                    className="px-3 py-1.5 rounded-md border border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-text)] text-[11px] font-bold uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                    title={t('nineGrid.review.translateTitle')}
                  >
                    {isTranslatingPanels ? <Loader2 className="w-3 h-3 animate-spin" /> : <Languages className="w-3 h-3" />}
                    {isTranslatingPanels ? t('nineGrid.review.translating') : t('nineGrid.review.translate')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChineseDescriptions((prev) => !prev)}
                    disabled={!hasChineseDescriptions}
                    className="px-3 py-1.5 rounded-md border border-[var(--border-primary)] text-[var(--text-secondary)] text-[11px] font-bold uppercase tracking-wider hover:border-[var(--border-secondary)] disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {showChineseDescriptions ? t('nineGrid.review.showEnglish') : t('nineGrid.review.showChinese')}
                  </button>
                  {!hasChineseDescriptions && (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {t('nineGrid.review.noChinese')}
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {t('nineGrid.review.reviseLabel')}
                  </label>
                  <textarea
                    value={reviseInstruction}
                    onChange={(e) => setReviseInstruction(e.target.value)}
                    placeholder={t('nineGrid.review.revisePlaceholder')}
                    className="w-full min-h-[84px] bg-[var(--bg-base)] text-[var(--text-primary)] border border-[var(--border-secondary)] rounded-md p-2 text-xs leading-relaxed focus:border-[var(--accent)] outline-none resize-y"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleRevisePanels}
                      disabled={!onRevisePanels || isRevisingPanels || isTranslatingPanels}
                      className="px-3.5 py-1.5 rounded-md bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] text-[11px] font-bold uppercase tracking-wider hover:bg-[var(--btn-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                    >
                      {isRevisingPanels ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                      {isRevisingPanels ? t('nineGrid.review.revising') : t('nineGrid.review.revise')}
                    </button>
                  </div>
                </div>
              </div>
              {validationError && (
                <div className="px-4 py-3 bg-[var(--error-bg)] border border-[var(--error-border)] rounded-lg text-xs text-[var(--error-text)]">
                  {validationError}
                </div>
              )}

              {/* 面板列表 - 可编辑 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {activePanels.map((panel, idx) => (
                  <div
                    key={idx}
                    className={`relative p-3 rounded-lg border-2 transition-all duration-200 ${
                      editingPanel === idx
                        ? 'border-[var(--accent)] bg-[var(--accent-bg)] shadow-lg'
                        : 'border-[var(--border-primary)] bg-[var(--bg-surface)] hover:border-[var(--border-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer'
                    }`}
                    onClick={() => editingPanel !== idx && handlePanelClick(idx)}
                  >
                    {/* 面板头部 */}
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
                          editingPanel === idx
                            ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                            : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)]'
                        }`}>
                          {idx + 1}
                        </span>
                        {editingPanel !== idx && (
                          <span className="text-[11px] font-bold text-[var(--text-secondary)]">
                            {panel.shotSize} / {panel.cameraAngle}
                          </span>
                        )}
                      </div>
                      {editingPanel !== idx && (
                        <button
                          onClick={(e) => { e.stopPropagation(); handlePanelClick(idx); }}
                          className="p-1 hover:bg-[var(--bg-hover)] rounded text-[var(--text-muted)] hover:text-[var(--accent-text)] transition-colors"
                          title={t('nineGrid.review.edit')}
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {/* 编辑模式 */}
                    {editingPanel === idx ? (
                      <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex gap-2">
                          <div className="flex-1">
                            <label className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-0.5 block">{t('nineGrid.edit.shotSize')}</label>
                            <input
                              type="text"
                              aria-label={t('nineGrid.edit.shotSize')}
                              value={editForm.shotSize}
                              onChange={(e) => setEditForm(prev => ({ ...prev, shotSize: e.target.value }))}
                              placeholder={t('nineGrid.edit.shotSizePlaceholder')}
                              className="w-full text-[11px] p-1.5 bg-[var(--bg-base)] border border-[var(--border-secondary)] rounded text-[var(--text-primary)] focus:border-[var(--accent)] outline-none"
                            />
                          </div>
                          <div className="flex-1">
                            <label className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-0.5 block">{t('nineGrid.edit.cameraAngle')}</label>
                            <input
                              type="text"
                              aria-label={t('nineGrid.edit.cameraAngle')}
                              value={editForm.cameraAngle}
                              onChange={(e) => setEditForm(prev => ({ ...prev, cameraAngle: e.target.value }))}
                              placeholder={t('nineGrid.edit.cameraAnglePlaceholder')}
                              className="w-full text-[11px] p-1.5 bg-[var(--bg-base)] border border-[var(--border-secondary)] rounded text-[var(--text-primary)] focus:border-[var(--accent)] outline-none"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-0.5 block">{t('nineGrid.edit.description')}</label>
                          <textarea
                            aria-label={t('nineGrid.edit.description')}
                            value={editForm.description}
                            onChange={(e) => setEditForm(prev => ({ ...prev, description: e.target.value }))}
                            className="w-full text-[11px] p-2 bg-[var(--bg-base)] border border-[var(--border-secondary)] rounded text-[var(--text-primary)] focus:border-[var(--accent)] outline-none resize-none font-mono leading-relaxed"
                            rows={4}
                          />
                        </div>
                        <div className="flex items-center gap-2 justify-end">
                          <button
                            onClick={() => setEditingPanel(null)}
                            className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors"
                          >
                            {t('nineGrid.common.cancel')}
                          </button>
                          <button
                            onClick={handleSaveEdit}
                            className="px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] rounded text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1"
                          >
                            <Save className="w-3 h-3" />
                            {t('nineGrid.common.save')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* 预览模式 */
                      <div className="space-y-1">
                        <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed line-clamp-3">
                          {panel.description}
                        </p>
                        {showChineseDescriptions && panel.descriptionZh && (
                          <p className="text-[11px] text-[var(--accent-text)] leading-relaxed line-clamp-3 border-t border-[var(--border-primary)] pt-1">
                            {panel.descriptionZh}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* 确认生成按钮 */}
              <div className="flex items-center justify-between pt-4 border-t border-[var(--border-primary)]">
                <p className="text-[11px] text-[var(--text-muted)] max-w-[400px]">
                  {t('nineGrid.review.confirmHint', {
                    panelCount,
                    cols: gridLayout.cols,
                    rows: gridLayout.rows,
                    gridName,
                  })}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={onClose}
                    className="px-3 py-2 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors"
                  >
                    {t('nineGrid.review.later')}
                  </button>
                  <button
                    onClick={handleConfirmAndGenerate}
                    className="px-4 py-2.5 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-2 shadow-lg shadow-[var(--btn-primary-shadow)]"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    {t('nineGrid.review.confirmAndGenerate')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Completed State - Main Content (与之前相同) */}
          {isCompleted && nineGrid && (
            <div className="p-6 space-y-4">
              <div className={`flex gap-6 ${aspectRatio === '9:16' ? 'items-start' : ''}`}>
                {/* Left: Nine Grid Image with overlay grid */}
                <div className={aspectRatio === '9:16' ? 'w-[320px] shrink-0' : 'flex-1 min-w-0'}>
                  <div className="relative bg-[var(--bg-base)] rounded-lg border border-[var(--border-primary)] overflow-hidden">
                    {/* Base Image - 自适应实际图片比例 */}
                    <LazyImage
                      src={nineGrid.imageUrl}
                      className="w-full h-auto block"
                      alt={t('nineGrid.header.title', { gridName })}
                      eager
                    />
                    
                    {/* Overlay Grid - dynamic clickable areas, 完全覆盖图片 */}
                    <div
                      className="absolute inset-0 grid"
                      style={{
                        gridTemplateColumns: `repeat(${gridLayout.cols}, minmax(0, 1fr))`,
                        gridTemplateRows: `repeat(${gridLayout.rows}, minmax(0, 1fr))`,
                      }}
                    >
                      {Array.from({ length: panelCount }).map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          aria-pressed={selectedPanel === idx}
                          aria-label={`${gridName} ${idx + 1} · ${activePanels[idx]?.description || ''}`}
                          className={`relative border transition-all duration-200 cursor-pointer group/cell ${
                            selectedPanel === idx
                              ? 'border-[var(--accent)] border-2 bg-[var(--accent)]/10 shadow-[inset_0_0_20px_rgba(var(--accent-rgb),0.15)]'
                              : hoveredPanel === idx
                                ? 'border-white/40 bg-white/5'
                                : 'border-transparent hover:border-white/20'
                          }`}
                          onMouseEnter={() => setHoveredPanel(idx)}
                          onMouseLeave={() => setHoveredPanel(null)}
                          onFocus={() => setHoveredPanel(idx)}
                          onBlur={() => setHoveredPanel(null)}
                          onClick={() => handlePanelClick(idx)}
                        >
                          {/* Panel index badge */}
                          <div className={`absolute top-1 left-1 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold transition-opacity ${
                            hoveredPanel === idx || selectedPanel === idx
                              ? 'opacity-100'
                              : 'opacity-0 group-hover/cell:opacity-60'
                          } ${
                            selectedPanel === idx
                              ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                              : 'bg-black/60 text-white'
                          }`}>
                            {idx + 1}
                          </div>

                          {/* Selected checkmark */}
                          {selectedPanel === idx && (
                            <div className="absolute top-1 right-1 w-5 h-5 bg-[var(--accent)] rounded-full flex items-center justify-center">
                              <Check className="w-3 h-3 text-[var(--accent-on)]" />
                            </div>
                          )}

                          {/* Hover tooltip */}
                          {hoveredPanel === idx && activePanels[idx] && (
                            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-2 pt-6">
                              <p className="text-white text-[11px] font-bold">
                                {activePanels[idx].shotSize} / {activePanels[idx].cameraAngle}
                              </p>
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right: Panel descriptions list */}
                <div className={`${aspectRatio === '9:16' ? 'flex-1 min-w-0' : 'w-64 shrink-0'} space-y-2`}>
                  <h4 className="text-xs font-bold text-[var(--text-tertiary)] uppercase tracking-widest pb-1 border-b border-[var(--border-primary)]">
                    {t('nineGrid.completed.panelList', { panelCount })}
                  </h4>
                  <div className="space-y-1.5 max-h-[500px] overflow-y-auto custom-scrollbar pr-1">
                    {activePanels.map((panel, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-pressed={selectedPanel === idx}
                        className={`w-full text-left p-2.5 rounded-lg border cursor-pointer transition-all duration-150 ${
                          selectedPanel === idx
                            ? 'bg-[var(--accent-bg)] border-[var(--accent-border)] ring-1 ring-[var(--accent)]'
                            : hoveredPanel === idx
                              ? 'bg-[var(--bg-hover)] border-[var(--border-secondary)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                        onMouseEnter={() => setHoveredPanel(idx)}
                        onMouseLeave={() => setHoveredPanel(null)}
                        onClick={() => handlePanelClick(idx)}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                            selectedPanel === idx
                              ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                              : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)]'
                          }`}>
                            {idx + 1}
                          </span>
                          <span className="text-[11px] font-bold text-[var(--text-secondary)] truncate">
                            {panel.shotSize} / {panel.cameraAngle}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed line-clamp-2 ml-7">
                          {panel.description}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border border-[var(--border-primary)] rounded-lg p-3 bg-[var(--bg-elevated)]/40 min-h-[96px] flex flex-col">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-mono text-[var(--text-tertiary)] uppercase tracking-wider">{t('nineGrid.completed.historyTitle')}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">{t('nineGrid.completed.historyVersions', { count: imageHistory.length })}</span>
                </div>
                {imageHistory.length > 0 ? (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {imageHistory.map((url, index) => (
                      <div key={`${index}-${url.slice(0, 12)}`} className="w-28 shrink-0">
                        <div className="w-full h-16 rounded overflow-hidden border border-[var(--border-primary)] bg-[var(--bg-base)] flex items-center justify-center">
                          <LazyImage src={url} alt={t('nineGrid.completed.historyAlt', { index: index + 1 })} className="w-full h-full object-cover" />
                        </div>
                        <button
                          type="button"
                          onClick={() => onUseHistory?.(url)}
                          disabled={!onUseHistory}
                          className="mt-1 w-full py-1 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded border border-[var(--border-secondary)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          {t('nineGrid.common.use')}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex-1 rounded-lg border border-dashed border-[var(--border-primary)] bg-[var(--bg-base)]/40 flex items-center justify-center text-[11px] text-[var(--text-muted)]">
                    {t('nineGrid.completed.noHistory')}
                  </div>
                )}
              </div>

              {/* Action Bar */}
              <div className="flex items-center justify-between pt-3 border-t border-[var(--border-primary)]">
                <p className="text-[11px] text-[var(--text-muted)] max-w-[280px]">
                  {selectedPanel !== null 
                    ? t('nineGrid.completed.selectedMessage', {
                        index: selectedPanel + 1,
                        shotSize: activePanels[selectedPanel]?.shotSize,
                        cameraAngle: activePanels[selectedPanel]?.cameraAngle,
                      })
                    : t('nineGrid.completed.noSelectionMessage', { gridName })
                  }
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={onClose}
                    className="px-3 py-2 bg-[var(--bg-hover)] hover:bg-[var(--border-secondary)] text-[var(--text-secondary)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors"
                  >
                    {t('nineGrid.common.cancel')}
                  </button>
                  <button
                    onClick={handleConfirmSelect}
                    disabled={selectedPanel === null}
                    className="px-3 py-2 bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-secondary)] hover:border-[var(--border-primary)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Crop className="w-3 h-3" />
                    {t('nineGrid.completed.cropSelected')}
                  </button>
                  <button
                    onClick={onUseWholeImage}
                    className="px-3 py-2 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 shadow-lg shadow-[var(--btn-primary-shadow)]"
                  >
                    <ImageIcon className="w-3 h-3" />
                    {t('nineGrid.completed.useWholeImage')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Pending State (initial, before first generation) */}
          {!nineGrid && (
            <div className="flex flex-col items-center justify-center py-20">
              <Grid3x3 className="w-12 h-12 text-[var(--text-muted)] mb-6 opacity-40" />
              <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">
                {t('nineGrid.pending.title')}
              </h4>
              <p className="text-sm text-[var(--text-tertiary)] mb-6 text-center max-w-md">
                {t('nineGrid.pending.descriptionLine1')}<br/>
                {t('nineGrid.pending.descriptionLine2')}
              </p>
              <button
                onClick={onRegenerate}
                className="px-4 py-2 bg-[var(--btn-primary-bg)] hover:bg-[var(--btn-primary-hover)] text-[var(--btn-primary-text)] rounded-lg text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2 shadow-lg shadow-[var(--btn-primary-shadow)]"
              >
                <Grid3x3 className="w-3.5 h-3.5" />
                {t('nineGrid.pending.start')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default NineGridPreview;
