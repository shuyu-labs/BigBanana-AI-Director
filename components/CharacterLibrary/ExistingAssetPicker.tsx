import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import LazyImage from '../LazyImage';
import { getAssetIcon, getAssetTitle, matchesAsset, type LibraryAsset, type LibraryAssetType } from './AssetLibraryEditorCard';

interface Props {
  type: LibraryAssetType;
  options: { key: string; asset: LibraryAsset; source: string }[];
  selected: Set<string>;
  onChange: (keys: Set<string>) => void;
  emptyText: string;
}

export default function ExistingAssetPicker({ type, options, selected, onChange, emptyText }: Props) {
  const { t } = useTranslation('characterLibrary');
  const [search, setSearch] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A card can preselect an item below the first screen of results.
    list.current?.querySelector('input:checked')?.scrollIntoView({ block: 'nearest' });
  }, []);
  const query = search.trim().toLowerCase();
  const visible = options.filter(item => matchesAsset(type, item.asset, query, item.source));
  const allSelected = visible.length > 0 && visible.every(item => selected.has(item.key));
  const Icon = getAssetIcon(type);
  const select = (keys: string[], checked: boolean) => {
    const next = new Set(selected);
    for (const key of keys) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    onChange(next);
  };

  if (!options.length) return <p className="py-6 text-center text-sm text-[var(--text-tertiary)]">{emptyText}</p>;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-sm">
        <div className="relative flex-1">
          <Search aria-hidden className="absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
          <input
            type="search" autoFocus value={search} onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
            aria-label={t('existing.search')} placeholder={t('existing.search')}
            className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] py-2 pl-9 pr-2 text-[var(--text-primary)]"
          />
        </div>
        <button type="button" disabled={!visible.length} className="text-[var(--accent-text)] disabled:opacity-50"
          onClick={() => select(visible.map(item => item.key), !allSelected)}>
          {t(allSelected ? 'existing.unselect' : 'existing.selectAll')}
        </button>
      </div>
      <div ref={list} className="max-h-[40vh] divide-y divide-[var(--border-subtle)] overflow-y-auto overscroll-contain rounded-lg border border-[var(--border-primary)]">
        {!visible.length && <p className="p-6 text-center text-sm text-[var(--text-tertiary)]">{t('existing.noResults')}</p>}
        {visible.map(({ key, asset, source }) => (
          <label key={key} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-[var(--bg-hover)] has-[:checked]:bg-[var(--accent-bg)]">
            <input type="checkbox" checked={selected.has(key)} onChange={e => select([key], e.target.checked)}
              className="h-4 w-4 shrink-0 accent-[var(--accent)]" />
            {asset.referenceImage
              ? <LazyImage src={asset.referenceImage} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
              : <Icon aria-hidden className="h-11 w-11 shrink-0 rounded-md bg-[var(--bg-elevated)] p-3 text-[var(--text-muted)]" />}
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-[var(--text-primary)]">{getAssetTitle(type, asset)}</span>
              <span className="block truncate text-xs text-[var(--text-tertiary)]" title={source}>{source}</span>
            </span>
          </label>
        ))}
      </div>
      <p aria-live="polite" className="text-xs text-[var(--text-tertiary)]">{t('existing.selected', { count: selected.size })}</p>
    </div>
  );
}
