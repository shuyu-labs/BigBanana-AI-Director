import React, { useState } from 'react';
import { X, Users, MapPin, Package, Check, ArrowRight, Link2, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AssetMatchResult, AssetMatchItem } from '../../services/assetMatchService';
import { Character, Scene, Prop } from '../../core/types';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface Props {
  matches: AssetMatchResult;
  onConfirm: (finalMatches: AssetMatchResult) => void;
  onCancel: () => void;
}

const MatchRow: React.FC<{
  item: AssetMatchItem<any>;
  getAiLabel: (asset: any) => string;
  getLibLabel: (asset: any) => string;
  getLibImage: (asset: any) => string | undefined;
  onToggle: () => void;
}> = ({ item, getAiLabel, getLibLabel, getLibImage, onToggle }) => {
  const { t } = useTranslation('storyPlanning');
  const hasMatch = !!item.libraryAsset;
  const hasImage = hasMatch && !!getLibImage(item.libraryAsset!);

  return (
    <div
      className={`flex items-center gap-3 px-4 py-3 rounded-lg border transition-all ${
        hasMatch && item.reuse
          ? 'bg-[var(--accent-bg)] border-[var(--accent-border)]'
          : 'bg-[var(--bg-surface)] border-[var(--border-primary)]'
      }`}
    >
      <div className="flex-1 min-w-0">
        <div className="text-xs font-bold text-[var(--text-primary)] truncate">{getAiLabel(item.aiAsset)}</div>
        <div className="text-[11px] text-[var(--text-muted)] font-mono mt-0.5">{t('assetMatchDialog.aiParsedResult')}</div>
      </div>

      {hasMatch ? (
        <>
          <ArrowRight className="w-3 h-3 text-[var(--text-muted)] flex-shrink-0" />
          <div className="flex items-center gap-2 flex-shrink-0">
            {hasImage && (
              <div className="w-8 h-8 rounded overflow-hidden bg-[var(--bg-elevated)] flex-shrink-0">
                <img src={getLibImage(item.libraryAsset!)} alt="" className="w-full h-full object-cover" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)] truncate">{getLibLabel(item.libraryAsset!)}</div>
              <div className="text-[11px] text-[var(--text-muted)] font-mono">
                {hasImage ? t('assetMatchDialog.hasReferenceImage') : t('assetMatchDialog.noReferenceImage')}
              </div>
            </div>
          </div>
          <button
            onClick={onToggle}
            className={`flex-shrink-0 px-3 py-1.5 rounded text-[11px] font-bold uppercase tracking-widest transition-all border ${
              item.reuse
                ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent-border)] hover:bg-[var(--accent-bg-hover)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-primary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)]'
            }`}
          >
            {item.reuse ? (
              <span className="flex items-center gap-1">
                <Link2 className="w-3 h-3" />
                {t('assetMatchDialog.reuse')}
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <Plus className="w-3 h-3" />
                {t('assetMatchDialog.createNew')}
              </span>
            )}
          </button>
        </>
      ) : (
        <span className="text-[11px] text-[var(--text-muted)] font-mono uppercase tracking-widest flex items-center gap-1 flex-shrink-0">
          <Plus className="w-3 h-3" />
          {t('assetMatchDialog.createNew')}
        </span>
      )}
    </div>
  );
};

const AssetMatchDialog: React.FC<Props> = ({ matches, onConfirm, onCancel }) => {
  const { t } = useTranslation('storyPlanning');
  const [local, setLocal] = useState<AssetMatchResult>(() => ({
    ...matches,
    characters: matches.characters.map((match) => ({ ...match })),
    scenes: matches.scenes.map((match) => ({ ...match })),
    props: matches.props.map((match) => ({ ...match })),
  }));

  const dialogRef = useDialogFocus<HTMLDivElement>(true, { onEscape: onCancel });

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onCancel();
  };

  const toggleChar = (idx: number) => {
    setLocal((prev) => {
      const next = { ...prev, characters: [...prev.characters] };
      next.characters[idx] = { ...next.characters[idx], reuse: !next.characters[idx].reuse };
      return next;
    });
  };

  const toggleScene = (idx: number) => {
    setLocal((prev) => {
      const next = { ...prev, scenes: [...prev.scenes] };
      next.scenes[idx] = { ...next.scenes[idx], reuse: !next.scenes[idx].reuse };
      return next;
    });
  };

  const toggleProp = (idx: number) => {
    setLocal((prev) => {
      const next = { ...prev, props: [...prev.props] };
      next.props[idx] = { ...next.props[idx], reuse: !next.props[idx].reuse };
      return next;
    });
  };

  const reuseCount =
    local.characters.filter((match) => match.reuse && match.libraryAsset).length +
    local.scenes.filter((match) => match.reuse && match.libraryAsset).length +
    local.props.filter((match) => match.reuse && match.libraryAsset).length;

  const matchCount =
    local.characters.filter((match) => match.libraryAsset).length +
    local.scenes.filter((match) => match.libraryAsset).length +
    local.props.filter((match) => match.libraryAsset).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-base)]/70 p-6" onClick={handleBackdropClick}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('assetMatchDialog.title')}
        tabIndex={-1}
        className="w-full max-w-2xl bg-[var(--bg-primary)] border border-[var(--border-primary)] rounded-xl overflow-hidden max-h-[85vh] flex flex-col outline-none"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-widest flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[var(--accent-text)]" />
              {t('assetMatchDialog.title')}
            </h3>
            <p className="text-[11px] text-[var(--text-muted)] mt-1">
              {t('assetMatchDialog.summary', { matchCount, reuseCount })}
            </p>
          </div>
          <button aria-label={t('common:actions.close')} onClick={onCancel} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {local.characters.length > 0 && (
            <section>
              <h4 className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest mb-3 flex items-center gap-2">
                <Users className="w-3.5 h-3.5" />
                {t('assetMatchDialog.characters', { count: local.characters.length })}
              </h4>
              <div className="space-y-2">
                {local.characters.map((match, index) => (
                  <MatchRow
                    key={match.aiAsset.id}
                    item={match}
                    getAiLabel={(character: Character) => character.name}
                    getLibLabel={(character: Character) => `${character.name} (v${character.version || 1})`}
                    getLibImage={(character: Character) => character.referenceImage}
                    onToggle={() => toggleChar(index)}
                  />
                ))}
              </div>
            </section>
          )}

          {local.scenes.length > 0 && (
            <section>
              <h4 className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest mb-3 flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5" />
                {t('assetMatchDialog.scenes', { count: local.scenes.length })}
              </h4>
              <div className="space-y-2">
                {local.scenes.map((match, index) => (
                  <MatchRow
                    key={match.aiAsset.id}
                    item={match}
                    getAiLabel={(scene: Scene) => scene.location}
                    getLibLabel={(scene: Scene) => scene.location}
                    getLibImage={(scene: Scene) => scene.referenceImage}
                    onToggle={() => toggleScene(index)}
                  />
                ))}
              </div>
            </section>
          )}

          {local.props.length > 0 && (
            <section>
              <h4 className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest mb-3 flex items-center gap-2">
                <Package className="w-3.5 h-3.5" />
                {t('assetMatchDialog.props', { count: local.props.length })}
              </h4>
              <div className="space-y-2">
                {local.props.map((match, index) => (
                  <MatchRow
                    key={match.aiAsset.id}
                    item={match}
                    getAiLabel={(prop: Prop) => prop.name}
                    getLibLabel={(prop: Prop) => prop.name}
                    getLibImage={(prop: Prop) => prop.referenceImage}
                    onToggle={() => toggleProp(index)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--border-subtle)]">
          <button
            onClick={onCancel}
            className="px-4 py-2 bg-[var(--bg-surface)] text-[var(--text-tertiary)] border border-[var(--border-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-primary)] rounded-lg text-xs font-bold uppercase tracking-wide transition-all"
          >
            {t('assetMatchDialog.createAllNew')}
          </button>
          <button
            onClick={() => onConfirm(local)}
            className="px-4 py-2 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] rounded-lg text-xs font-bold uppercase tracking-wide transition-all flex items-center gap-2 shadow-lg shadow-[var(--btn-primary-shadow)]"
          >
            <Check className="w-3.5 h-3.5" />
            {t('assetMatchDialog.confirm', { count: reuseCount })}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AssetMatchDialog;
