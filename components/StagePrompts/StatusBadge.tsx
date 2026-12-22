import React from 'react';
import { useTranslation } from 'react-i18next';
import { STATUS_STYLES } from './constants';

type Status = 'pending' | 'completed' | 'generating' | 'failed' | 'idle';

interface Props {
  status: Status;
  className?: string;
}

const StatusBadge: React.FC<Props> = ({ status, className = '' }) => {
  const { t } = useTranslation('stagePrompts');
  const statusClass = STATUS_STYLES[status];
  const label = t(`status.${status}`);

  return (
    <span className={`text-xs px-2 py-0.5 rounded ${statusClass} ${className}`}>
      {label}
    </span>
  );
};

export default StatusBadge;
