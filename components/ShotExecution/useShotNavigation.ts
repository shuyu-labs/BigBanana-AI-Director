import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WorkspaceEpisode } from '../../core/types';
import { readShotPosition, saveShotPosition } from '../../services/workspacePosition';
import {
  getShotState, matchesShotFilter, resolveShotIndex, SHOT_TABS,
  type ShotFilter, type ShotTab,
} from './shotState';

const PAGE_SIZE = 8;

/** The owning component is keyed by episode so a previous episode can never overwrite a new position. */
export const useShotNavigation = (episode: WorkspaceEpisode, fallbackModel: string, queue: Set<string>) => {
  const { shots, id } = episode;
  const [saved] = useState(() => readShotPosition(id));
  const [selection, setSelection] = useState(() => ({
    shotId: saved?.shotId,
    index: saved?.index ?? 0,
    tab: SHOT_TABS.find((tab) => tab === saved?.tab),
  }));
  const [isOpen, setOpen] = useState(!!saved);
  const [filter, setFilter] = useState<ShotFilter>('all');
  const [moved, setMoved] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [listVisible, setListVisible] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const focusWorkbench = useRef(false);
  const focusCard = useRef<string | null>(null);
  const alignCard = useRef(!!saved);
  const restoreTop = useRef(saved?.scrollTop);
  const scrollTop = useRef(saved?.scrollTop ?? 0);

  const rows = useMemo(() => shots.map((shot, index) => ({
    shot,
    index,
    state: getShotState(shot, fallbackModel, queue.has(shot.id)),
  })), [shots, fallbackModel, queue]);
  const filtered = useMemo(() => rows.filter(({ state }) => matchesShotFilter(state, filter)), [rows, filter]);
  const index = resolveShotIndex(shots, selection.shotId, selection.index);
  const current = rows[index];
  const active = isOpen ? current : undefined;
  const tab = selection.tab || current?.state.tab || 'picture';
  const shotId = current?.shot.id;
  const changedIndex = !!selection.shotId && (selection.shotId !== shotId || selection.index !== index);
  const visibleCount = Math.max(limit, 1 + filtered.findIndex((row) => row.shot.id === focusCard.current),
    isOpen ? 1 + filtered.indexOf(current) : 0);
  const visible = filtered.slice(0, visibleCount);
  const previous = filtered.filter((row) => row.index < index).at(-1);
  const next = filtered.find((row) => row.index > index);

  const persist = () => {
    if (!shotId || !selection.shotId) return;
    saveShotPosition(id, { shotId, index, tab, scrollTop: Math.max(0, scrollTop.current) });
  };

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => setListVisible(list.clientHeight > 0));
    observer.observe(list);
    return () => observer.disconnect();
  }, [!!shots.length]);

  useLayoutEffect(() => {
    if (!current || !changedIndex) return;
    const replaced = selection.shotId !== shotId;
    if (replaced) setMoved(true);
    setSelection({ shotId, index, tab: replaced ? current.state.tab : tab });
    restoreTop.current = undefined;
    alignCard.current = true;
  }, [changedIndex, shotId, index]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !current) return;
    if (focusWorkbench.current && backRef.current) {
      backRef.current.focus({ preventScroll: true });
      focusWorkbench.current = false;
    }
    // Keep restored pages mounted after the inspector closes or its focus request is consumed.
    if (visibleCount > limit) setLimit(visibleCount);
    if (restoreTop.current !== undefined && list.clientHeight > 0) {
      // A scroll offset may be several unloaded pages below the selected shot.
      if (list.scrollHeight - list.clientHeight < restoreTop.current && visibleCount < filtered.length) {
        setLimit(Math.min(filtered.length, visibleCount * 2));
        return;
      }
      list.scrollTop = restoreTop.current;
      restoreTop.current = undefined;
      alignCard.current = false;
    }
    const target = focusCard.current || shotId;
    const card = target && cards.current.get(target);
    if (card && (alignCard.current || focusCard.current) && list.clientHeight > 0) {
      card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (focusCard.current) card.focus({ preventScroll: true });
      focusCard.current = null;
      alignCard.current = false;
    }
    if (filter === 'all' && list.clientHeight > 0) scrollTop.current = list.scrollTop;
    persist();
  }, [shotId, tab, index, isOpen, filter, visibleCount, filtered.length, selection, listVisible]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setLimit(visibleCount + PAGE_SIZE * 2);
    }, { root: listRef.current, rootMargin: '96px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [filtered.length, visibleCount, isOpen]);

  const select = useCallback((id: string, task?: ShotTab, focus = false) => {
    const row = rows.find((item) => item.shot.id === id);
    if (!row) return;
    if (!filtered.includes(row)) setFilter('all');
    setSelection({ shotId: id, index: row.index, tab: task || (id === shotId ? tab : row.state.tab) });
    setOpen(true);
    setMoved(false);
    restoreTop.current = undefined;
    alignCard.current = true;
    focusWorkbench.current = focus;
  }, [rows, filtered, shotId, tab]);

  const focusAfterDelete = useCallback((id?: string) => { focusCard.current = id || null; }, []);

  const showGrid = (target = shotId) => {
    if (target && !filtered.some((row) => row.shot.id === target)) setFilter('all');
    focusCard.current = target || null;
    if (target !== shotId) restoreTop.current = undefined;
    setOpen(false);
  };

  return {
    rows, active, visible, filtered, filter, tab, previous, next, moved, cards, listRef, loadMoreRef, backRef,
    select, showGrid, persist,
    focusAfterDelete,
    dismissMoved: () => setMoved(false),
    loadMore: () => setLimit(visibleCount + PAGE_SIZE),
    setTab: (tab: ShotTab) => setSelection({ shotId, index, tab }),
    applyFilter: (value: ShotFilter) => {
      setFilter(value);
      setOpen(false);
      setLimit(PAGE_SIZE);
      restoreTop.current = undefined;
      if (listRef.current) listRef.current.scrollTop = 0;
    },
    onScroll: () => {
      const list = listRef.current;
      if (!list?.clientHeight || restoreTop.current !== undefined || filter !== 'all') return;
      scrollTop.current = list.scrollTop;
      persist();
    },
  };
};
