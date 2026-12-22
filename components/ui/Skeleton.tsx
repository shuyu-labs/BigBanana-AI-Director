import React from 'react';

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

/** 基础骨架块：带 prefers-reduced-motion 保护的脉冲占位 */
export const Skeleton: React.FC<SkeletonProps> = ({ className = '', ...rest }) => (
  <div
    aria-hidden="true"
    className={`animate-pulse rounded-lg bg-[var(--bg-elevated)] motion-reduce:animate-none ${className}`}
    {...rest}
  />
);

/** 卡片骨架：用于项目/资产列表加载态 */
export const SkeletonCard: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-5 motion-reduce:animate-none ${className}`}
  >
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 flex-1 space-y-2.5">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
      <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
    </div>
    <div className="mt-5 grid grid-cols-3 gap-2">
      <Skeleton className="h-14" />
      <Skeleton className="h-14" />
      <Skeleton className="h-14" />
    </div>
  </div>
);

export default Skeleton;
