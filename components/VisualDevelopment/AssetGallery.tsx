import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageIcon, X } from 'lucide-react';
import type { Character, Prop, Scene } from '../../core/types';
import ProgressiveGrid from '../ProgressiveGrid';

type Asset = Character | Scene | Prop;
const filters = ['all', 'ready', 'pending', 'failed', 'generating', 'shared'] as const;
export type AssetFilter = typeof filters[number];
const assetStatus = (asset: Asset) =>
  asset.status === 'failed' || asset.status === 'generating' ? asset.status : asset.referenceImage ? 'ready' : 'pending';
const assetName = (asset: Asset) => 'location' in asset ? asset.location : asset.name;

export function AssetFilters({ value, onChange }: { value: AssetFilter; onChange: (value: AssetFilter) => void }) {
  const { t } = useTranslation('visualDevelopment');
  return <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('gallery.filter')}>
    {filters.map(item => <button key={item} type="button" aria-pressed={item === value} onClick={() => onChange(item)}
      className={`min-h-9 px-3 rounded-lg font-medium text-xs whitespace-nowrap ${
        item === value ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]' : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
      }`}>{t(`gallery.${item}`)}</button>)}
  </div>;
}

interface GalleryProps<T extends Asset> {
  items: T[];
  filter: AssetFilter;
  selectedId?: string;
  onSelect: (id?: string) => void;
  onRestore: (id: string, image: string) => void;
  renderItem: (asset: T) => React.ReactNode;
}

export default function AssetGallery<T extends Asset>({ items, filter, selectedId, onSelect, onRestore, renderItem }: GalleryProps<T>) {
  const { t } = useTranslation(['visualDevelopment', 'common']);
  const visible = items.filter(asset => filter === 'all' || (filter === 'shared' ? !!asset.libraryId : assetStatus(asset) === filter));
  const selected = items.find(asset => asset.id === selectedId);
  const [version, setVersion] = useState(0);
  const inspector = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setVersion(0);
    if (selectedId) inspector.current?.focus();
  }, [selectedId]);
  const close = () => {
    onSelect();
    trigger.current?.focus();
  };
  const history = selected?.referenceImageHistory?.filter(Boolean) || [];
  const chosen = history[version];
  return (
    <div className={selected ? 'grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(460px,42%)]' : ''}>
      <div className="min-w-0">
        {!visible.length && <p className="py-6 text-sm text-[var(--text-muted)]">{t('gallery.noResults')}</p>}
        <ProgressiveGrid items={visible} initialCount={12} batchSize={12}
          className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,164px),1fr))]"
          getKey={item => item.id}
          renderItem={item => (
            <button type="button" aria-pressed={selectedId === item.id} onClick={event => {
              trigger.current = event.currentTarget;
              onSelect(item.id);
            }}
              className={`group min-w-0 text-left rounded-lg border overflow-hidden bg-[var(--bg-surface)] ${
                selectedId === item.id ? 'ring-2 ring-[var(--accent-text)]' : 'border-[var(--border-primary)] hover:border-[var(--accent-text)]'
              }`}>
              <span className={`relative grid overflow-hidden place-items-center bg-[var(--bg-sunken)] ${'gender' in item ? 'aspect-[4/5]' : 'aspect-[4/3]'}`}>
                {item.referenceImage
                  ? <img loading="lazy" src={item.referenceImage} alt="" className="absolute inset-0 w-full h-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-[1.03]" />
                  : <ImageIcon aria-hidden className="w-8 h-8 text-[var(--text-muted)]" />}
                <span className="absolute left-2 top-2 px-2 py-1 rounded bg-black/75 text-white text-xs">{t(item.libraryId ? 'gallery.shared' : 'gallery.local')}</span>
              </span>
              <span className="block p-3">
                <span className="block truncate font-semibold text-sm text-[var(--text-primary)]" title={assetName(item)}>{assetName(item)}</span>
                <span className={`text-xs leading-6 ${item.status === 'failed' ? 'text-[var(--error-text)]' : 'text-[var(--text-secondary)]'}`}>
                  {t(`gallery.${assetStatus(item)}`)}
                  {item.status === 'failed' && item.referenceImage && ` · ${t('gallery.retained')}`}
                </span>
              </span>
            </button>
          )} />
      </div>
      {selected && <aside ref={inspector} tabIndex={-1} onKeyDown={event => { if (event.key === 'Escape') close(); }}
        className="min-w-0 max-xl:order-first rounded-lg scroll-mt-4 space-y-3 [&_button]:min-h-9 [&_button]:break-normal [&_button]:text-xs">
        <div className="flex gap-2 items-center justify-between text-xs leading-5 text-[var(--text-secondary)]">
          <p>{t(selected.libraryId ? 'gallery.sharedScope' : 'gallery.localScope')}</p>
          <button type="button" className="shrink-0 w-9 grid place-items-center rounded hover:bg-[var(--bg-hover)]" aria-label={t('common:actions.close')} onClick={close}><X size={16} /></button>
        </div>
        {chosen && <details className="rounded-lg p-3 bg-[var(--bg-surface)] border border-[var(--border-primary)]">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--accent-text)]">{t('gallery.compare', { count: history.length })}</summary>
          <div className="grid grid-cols-2 gap-2 mt-3 text-xs text-[var(--text-secondary)]">
            <div>{t('gallery.current')}{selected.referenceImage && <img className="w-full h-44 object-contain" src={selected.referenceImage} alt={t('gallery.current')} />}</div>
            <div>{t('gallery.older')} · {version + 1}<img className="w-full h-44 object-contain" src={chosen} alt={t('gallery.older')} /></div>
          </div>
          <div className="flex gap-2 items-center flex-wrap mt-2">
            {history.map((_, index) => <button type="button" key={index} className="min-w-9 rounded border border-[var(--border-primary)] aria-pressed:bg-[var(--accent-bg)]" aria-pressed={index === version} onClick={() => setVersion(index)}>{index + 1}</button>)}
            <button type="button" disabled={selected.status === 'generating'} onClick={() => { onRestore(selected.id, chosen); setVersion(0); }}
              className="ml-auto rounded px-3 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]">{t('gallery.restore')}</button>
          </div>
        </details>}
        {renderItem(selected)}
      </aside>}
    </div>
  );
}
