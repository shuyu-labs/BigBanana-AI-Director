import React from 'react';
import { useTranslation } from 'react-i18next';
import { Database, Clock } from 'lucide-react';
import { STYLES } from './constants';

interface Props {
  onShowLogs: () => void;
  onExportData: () => void;
  onImportData: () => void;
  isDataExporting: boolean;
  isDataImporting: boolean;
}

const SecondaryOptions: React.FC<Props> = ({
  onShowLogs,
  onExportData,
  onImportData,
  isDataExporting,
  isDataImporting
}) => {
  const { t } = useTranslation('deliveryCenter');

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Export / Import Data */}
      <div className={`${STYLES.card.base} !h-auto !cursor-default`}>
        <Database className="w-5 h-5 text-[var(--text-muted)] group-hover:text-[var(--accent-text)] mb-4 transition-colors" />
        <div>
          <h4 className="text-sm font-bold text-[var(--text-primary)] mb-1">{t('secondary.backup.title')}</h4>
          <p className="text-[11px] text-[var(--text-tertiary)]">{t('secondary.backup.description')}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onExportData();
              }}
              disabled={isDataExporting}
              className={
                isDataExporting
                  ? 'px-3 py-2 text-[11px] rounded-md bg-[var(--accent)]/70 text-[var(--text-primary)] cursor-wait'
                  : 'px-3 py-2 text-[11px] rounded-md bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:bg-[var(--border-secondary)]'
              }
            >
              {isDataExporting ? t('secondary.backup.exporting') : t('secondary.backup.export')}
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onImportData();
              }}
              disabled={isDataImporting}
              className={
                isDataImporting
                  ? 'px-3 py-2 text-[11px] rounded-md bg-[var(--accent)]/70 text-[var(--text-primary)] cursor-wait'
                  : 'px-3 py-2 text-[11px] rounded-md bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:bg-[var(--border-secondary)]'
              }
            >
              {isDataImporting ? t('secondary.backup.importing') : t('secondary.backup.import')}
            </button>
          </div>
        </div>
      </div>

      {/* Render Logs */}
      <button type="button"
        onClick={onShowLogs}
        className={`${STYLES.card.base} !h-auto text-left`}
      >
        <Clock className="w-5 h-5 text-[var(--text-muted)] group-hover:text-[var(--accent-text)] mb-4 transition-colors" />
        <span>
          <span className="mb-1 block text-sm font-bold text-[var(--text-primary)]">{t('secondary.logs.title')}</span>
          <span className="text-[11px] text-[var(--text-tertiary)]">{t('secondary.logs.description')}</span>
        </span>
      </button>
    </div>
  );
};

export default SecondaryOptions;
