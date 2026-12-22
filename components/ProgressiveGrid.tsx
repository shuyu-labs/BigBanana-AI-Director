import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface ProgressiveGridProps<T> {
  items: T[];
  className: string;
  initialCount: number;
  batchSize: number;
  getKey: (item: T, index: number) => React.Key;
  renderItem: (item: T, index: number) => React.ReactNode;
  rootMargin?: string;
  statusLabel?: (visibleCount: number, totalCount: number) => string;
}

function ProgressiveGrid<T>({
  items,
  className,
  initialCount,
  batchSize,
  getKey,
  renderItem,
  rootMargin = '480px 0px',
  statusLabel,
}: ProgressiveGridProps<T>) {
  const { t } = useTranslation('common');
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const normalizedInitialCount = Math.max(1, initialCount);
  const normalizedBatchSize = Math.max(1, batchSize);
  const [visibleCount, setVisibleCount] = useState(() => Math.min(items.length, normalizedInitialCount));

  useEffect(() => {
    setVisibleCount((prev) => {
      if (items.length <= normalizedInitialCount) return items.length;
      return Math.min(items.length, Math.max(prev, normalizedInitialCount));
    });
  }, [items.length, normalizedInitialCount]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || visibleCount >= items.length) return;

    if (typeof IntersectionObserver !== 'function') {
      setVisibleCount(items.length);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisibleCount((prev) => Math.min(items.length, prev + normalizedBatchSize));
      },
      {
        root: null,
        rootMargin,
        threshold: 0.01,
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [items.length, normalizedBatchSize, rootMargin, visibleCount]);

  const visibleItems = useMemo(() => items.slice(0, visibleCount), [items, visibleCount]);

  return (
    <>
      <div className={className}>
        {visibleItems.map((item, index) => (
          <React.Fragment key={getKey(item, index)}>
            {renderItem(item, index)}
          </React.Fragment>
        ))}
      </div>
      {visibleCount < items.length && (
        <div className="pt-4">
          <div className="text-center text-[11px] text-[var(--text-muted)]">
            {statusLabel
              ? statusLabel(visibleCount, items.length)
              : t('progressiveGrid.loadedStatus', {
                  visible: visibleCount,
                  total: items.length,
                  defaultValue: '已加载 {{visible}} / {{total}}',
                })}
          </div>
          <div ref={sentinelRef} className="h-1" />
        </div>
      )}
    </>
  );
}

export default React.memo(ProgressiveGrid) as typeof ProgressiveGrid;
