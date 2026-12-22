import React from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, Edit2, Image as ImageIcon, MapPin, Package, X } from 'lucide-react';
import { Shot, Character, Scene, Prop } from '../../core/types';
import { ShotReferenceEntry } from './utils';
import LazyImage from '../LazyImage';

interface SceneContextProps {
  shot: Shot;
  scene?: Scene;
  scenes?: Scene[];
  characters: Character[];
  availableCharacters: Character[];
  props?: Prop[];
  availableProps?: Prop[];
  onAddCharacter: (charId: string) => void;
  onRemoveCharacter: (charId: string) => void;
  onVariationChange: (charId: string, varId: string) => void;
  onSceneChange?: (sceneId: string) => void;
  onAddProp?: (propId: string) => void;
  onRemoveProp?: (propId: string) => void;
  mergedReferenceEntries?: ShotReferenceEntry[];
  mergedReferenceNote?: string | null;
  isPreparingMergedReferences?: boolean;
  onImageClick?: (url: string, title: string) => void;
}

const SceneContext: React.FC<SceneContextProps> = ({
  shot,
  scene,
  scenes = [],
  characters,
  availableCharacters,
  props = [],
  availableProps = [],
  onAddCharacter,
  onRemoveCharacter,
  onVariationChange,
  onSceneChange,
  onAddProp,
  onRemoveProp,
  mergedReferenceEntries = [],
  mergedReferenceNote,
  isPreparingMergedReferences = false,
  onImageClick,
}) => {
  const { t } = useTranslation('shotExecution');
  const canChangeScene = !!onSceneChange && scenes.length > 0;
  const mergedReferenceTypeLabel: Record<'character' | 'prop' | 'turnaround', string> = {
    character: t('sceneContext.mergedTypes.character'),
    prop: t('sceneContext.mergedTypes.prop'),
    turnaround: t('sceneContext.mergedTypes.turnaround'),
  };

  return (
    <div className="bg-[var(--bg-surface)] p-5 rounded-xl border border-[var(--border-primary)] mb-6 space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <MapPin className="w-4 h-4 text-[var(--text-tertiary)]" />
        <h4 className="text-xs font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
            {t('sceneContext.sectionTitle')}
        </h4>
      </div>

      <div className="flex flex-wrap gap-4 min-w-0">
        <div className="w-28 h-20 bg-[var(--bg-elevated)] rounded-lg overflow-hidden flex-shrink-0 border border-[var(--border-secondary)] relative">
          {scene?.referenceImage ? (
            <LazyImage src={scene.referenceImage} className="w-full h-full object-cover" alt={scene.location} />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[var(--bg-hover)]">
              <MapPin className="w-6 h-6 text-[var(--text-muted)]" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-[1_1_14rem] flex flex-col gap-1.5 justify-center">
          <div className="relative group min-w-0">
            {canChangeScene ? (
              <div className="relative flex items-center">
                <select
                  aria-label={t('sceneContext.sectionTitle')}
                  value={scene?.id || ''}
                  onChange={(e) => onSceneChange(e.target.value)}
                  className="w-full appearance-none bg-transparent text-[var(--text-primary)] text-sm font-bold pr-6 outline-none hover:text-[var(--accent)] transition-colors cursor-pointer truncate"
                  title={scene?.location || t('sceneContext.unassignedScene')}
                >
                  <option value="">{t('sceneContext.unassignedScene')}</option>
                  {scenes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.location}
                    </option>
                  ))}
                </select>
                <div className="absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-tertiary)] group-hover:text-[var(--accent)]">
                  <Edit2 className="w-3 h-3" />
                </div>
              </div>
            ) : (
              <div className="text-[var(--text-primary)] text-sm font-bold truncate" title={scene?.location || t('sceneContext.unassignedScene')}>
                {scene?.location || t('sceneContext.unassignedScene')}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <Clock className="w-3 h-3 shrink-0" />
              <span className="truncate opacity-80" title={scene?.time}>
                {scene?.time || t('sceneContext.unsetTime')}
              </span>
            </div>

            {scene?.atmosphere && (
              <p className="text-xs text-[var(--text-tertiary)] line-clamp-2 break-all leading-relaxed" title={scene.atmosphere}>
                {scene.atmosphere}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-2">
            {characters.map((char) => {
              const hasVars = !!(char.variations && char.variations.length > 0);
              const selectedVarId = shot.characterVariations?.[char.id];

              return (
                <div
                  key={char.id}
                  className="flex items-center justify-between bg-[var(--bg-elevated)] rounded p-1.5 border border-[var(--border-primary)] group"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-[var(--border-secondary)] overflow-hidden flex-shrink-0">
                      {char.referenceImage && (
                        <LazyImage src={char.referenceImage} className="w-full h-full object-cover" alt={char.name} />
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--text-secondary)] font-medium">{char.name}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    {hasVars && (
                      <select
                        aria-label={`${char.name} · ${t('sceneContext.baseLook')}`}
                        value={selectedVarId || ''}
                        onChange={(e) => onVariationChange(char.id, e.target.value)}
                        className="text-[11px] bg-[var(--bg-hover)] text-[var(--text-tertiary)] border border-[var(--border-secondary)] rounded px-1.5 py-0.5 outline-none"
                      >
                          <option value="">{t('sceneContext.baseLook')}</option>
                        {char.variations!.map((variation) => (
                          <option key={variation.id} value={variation.id}>
                              {t('sceneContext.costume', { name: variation.name })}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      onClick={() => onRemoveCharacter(char.id)}
                      className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--error-text)] hover:bg-[var(--error-bg)] rounded transition-colors"
                      aria-label={`${t('sceneContext.removeCharacterTitle')} · ${char.name}`}
                      title={t('sceneContext.removeCharacterTitle')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}

            {availableCharacters.length > 0 && (
              <div className="flex items-center gap-2 pt-1">
                <select
                  aria-label={t('sceneContext.addCharacterOption')}
                  onChange={(e) => {
                    if (e.target.value) {
                      onAddCharacter(e.target.value);
                      e.target.value = '';
                    }
                  }}
                  className="flex-1 bg-[var(--bg-elevated)] text-[11px] text-[var(--text-tertiary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 outline-none focus:border-[var(--accent)] hover:border-[var(--border-secondary)] transition-colors"
                >
                  <option value="">{t('sceneContext.addCharacterOption')}</option>
                  {availableCharacters.map((char) => (
                    <option key={char.id} value={char.id}>
                      {char.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {(props.length > 0 || availableProps.length > 0) && (
            <div className="flex flex-col gap-2 pt-3 mt-1 border-t border-[var(--border-primary)]">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[var(--text-tertiary)] font-bold uppercase tracking-widest">{t('sceneContext.propsTitle')}</span>
              </div>

              {props.map((prop) => (
                <div
                  key={prop.id}
                  className="flex items-center justify-between bg-[var(--bg-elevated)] rounded p-1.5 border border-[var(--border-primary)] group"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded bg-[var(--border-secondary)] overflow-hidden flex-shrink-0">
                      {prop.referenceImage ? (
                        <LazyImage src={prop.referenceImage} className="w-full h-full object-cover" alt={prop.name} />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Package className="w-3 h-3 text-[var(--text-muted)]" />
                        </div>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--text-secondary)] font-medium">{prop.name}</span>
                    <span className="text-[11px] text-[var(--text-muted)] font-mono bg-[var(--bg-hover)] px-1 py-0.5 rounded">
                      {prop.category}
                    </span>
                  </div>

                  {onRemoveProp && (
                    <button
                      onClick={() => onRemoveProp(prop.id)}
                      className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--error-text)] hover:bg-[var(--error-bg)] rounded transition-colors"
                      aria-label={`${t('sceneContext.removePropTitle')} · ${prop.name}`}
                      title={t('sceneContext.removePropTitle')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}

              {onAddProp && availableProps.length > 0 && (
                <div className="flex items-center gap-2 pt-1">
                  <select
                    aria-label={t('sceneContext.addPropOption')}
                    onChange={(e) => {
                      if (e.target.value) {
                        onAddProp(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="flex-1 bg-[var(--bg-elevated)] text-[11px] text-[var(--text-tertiary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 outline-none focus:border-[var(--accent)] hover:border-[var(--border-secondary)] transition-colors"
                  >
                    <option value="">{t('sceneContext.addPropOption')}</option>
                    {availableProps.map((prop) => (
                      <option key={prop.id} value={prop.id}>
                        {prop.name} ({prop.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-3 mt-1 border-t border-[var(--border-primary)]">
            <div className="flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
              <span className="text-[11px] text-[var(--text-tertiary)] font-bold uppercase tracking-widest">
                {t('sceneContext.mergedReferencesTitle')}
              </span>
            </div>

            {mergedReferenceNote && (
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {mergedReferenceNote}
              </p>
            )}

            <p className="text-[11px] text-[var(--text-muted)]">
              {t('sceneContext.mergedReferenceLimitHint')}
            </p>

            {isPreparingMergedReferences ? (
              <div className="grid grid-cols-1 gap-2">
                {[0, 1].map((item) => (
                  <div
                    key={item}
                    className="h-24 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] animate-pulse"
                  />
                ))}
              </div>
            ) : mergedReferenceEntries.length > 0 ? (
              <div className="grid grid-cols-1 gap-2">
                {mergedReferenceEntries.map((entry, index) => {
                  const type = entry.type as 'character' | 'prop' | 'turnaround';
                  const title = mergedReferenceTypeLabel[type] || t('sceneContext.mergedDefaultTitle');
                  const includedLabel = (entry.includedLabels || []).filter(Boolean).join('、');

                  return (
                    <button
                      key={`${entry.type}-${index}-${entry.label}`}
                      type="button"
                      onClick={() => onImageClick?.(entry.image, `${title} - ${entry.label}`)}
                      className="w-full flex items-center gap-3 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-elevated)] hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)] p-2 text-left transition-colors"
                    >
                      <div className="w-24 h-16 rounded border border-[var(--border-secondary)] bg-[var(--bg-base)] flex-shrink-0 overflow-hidden flex items-center justify-center p-1">
                        <LazyImage
                          src={entry.image}
                          alt={title}
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[11px] font-bold text-[var(--accent-text)] bg-[var(--accent-bg)] border border-[var(--accent-border)] px-1.5 py-0.5 rounded">
                            {title}
                          </span>
                          <span className="text-[11px] text-[var(--text-tertiary)] truncate">
                            {entry.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                          {includedLabel || entry.detail || t('sceneContext.mergedClickHint')}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[var(--border-primary)] bg-[var(--bg-base)]/40 px-3 py-3 text-[11px] text-[var(--text-muted)]">
                {t('sceneContext.mergedNotNeeded')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SceneContext;
