import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle } from 'lucide-react';
import { WorkspaceEpisode } from '../../core/types';
import type { DeliveryPlan } from '../../services/deliveryPlan';
import { Button } from '../ui';
import { formatTimestamp } from './utils';

interface Props {
  project: WorkspaceEpisode;
  progress: number;
  script: DeliveryPlan;
  rough: DeliveryPlan;
  cut: DeliveryPlan;
  currentReceipt: boolean;
  onConfirm: () => void;
}

const formatTargetDuration = (targetDuration: string | undefined, language: string): string => {
  if (!targetDuration) return '--';

  const normalized = targetDuration.trim();
  const secondsMatch = normalized.match(/^(\d+(?:\.\d+)?)\s*s$/i);
  if (secondsMatch) {
    return language.startsWith('zh') ? `${secondsMatch[1]}秒` : `${secondsMatch[1]}s`;
  }

  return normalized;
};

const StatusPanel: React.FC<Props> = ({ project, progress, script, rough, cut, currentReceipt, onConfirm }) => {
  const { t, i18n } = useTranslation('deliveryCenter');
  const receipt = project.deliveryReceipt;
  const seconds = (ms: number) => t('statusPanel.exactSeconds', { value: Number((ms / 1000).toFixed(2)) });
  const stats = [
    [t('statusPanel.targetDuration'), formatTargetDuration(project.targetDuration, i18n.language)],
    [t('statusPanel.scriptDuration'), seconds(script.durationMs)],
    [t('statusPanel.roughDuration'), seconds(rough.durationMs)],
    ...(cut.source !== 'rendered' ? [[t('statusPanel.cutDuration'), seconds(cut.durationMs)]] : []),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="break-words text-xl font-bold tracking-tight text-[var(--text-primary)]">
            {project.scriptData?.title || project.title || t('statusPanel.untitledProject')}
          </h3>
          <p className="mt-1 text-xs tabular-nums text-[var(--text-secondary)]">
            {t('statusPanel.availability', { completed: rough.segments.length, total: project.shots.length, progress })}
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-2">
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-[var(--text-tertiary)]">{label}</dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {receipt && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
          currentReceipt ? 'border-[var(--border-secondary)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            : 'border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)]'
        }`}>
          <p className="min-w-0 break-all">
            <strong>{t(`page.${!currentReceipt ? 'stale' : receipt.confirmedAt ? 'confirmed' : 'generated'}`)}</strong>
            {' · '}{receipt.fileName} · {formatTimestamp(receipt.createdAt)}
            {currentReceipt && (receipt.confirmedAt
              ? ` · ${t('statusPanel.confirmedAt', { time: formatTimestamp(receipt.confirmedAt) })}`
              : ` · ${t('statusPanel.verify')}`)}
          </p>
          {currentReceipt && !receipt.confirmedAt && (
            <Button size="sm" variant="secondary" leftIcon={<CheckCircle className="h-4 w-4" />} onClick={onConfirm}>
              {t('statusPanel.confirm')}
            </Button>
          )}
        </div>
      )}
    </section>
  );
};

export default StatusPanel;
