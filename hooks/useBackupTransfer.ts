import React, { useEffect, useRef, useState } from 'react';
import i18n from '../locales';
import { importIndexedDBData, previewIndexedDBImport } from '../services/workspaceRepository';
import { serializeBackupArchive } from '../services/backupArchiveService';
import { inspectBackupArchive, type BackupMediaSummary } from '../services/backupImportArchive';
import type { BackupImportItem, BackupSummary } from '../services/backupWorkspace';
import { chooseBackupConflictMode } from './backupConflictDialog';

type AlertType = 'info' | 'success' | 'error' | 'warning';

type ShowAlert = (
  message: string,
  options?: {
    title?: string;
    type?: AlertType;
    onConfirm?: () => void;
    onCancel?: () => void;
    confirmText?: string;
    cancelText?: string;
    showCancel?: boolean;
  }
) => void;

export type ImportResult = Pick<BackupSummary, 'projects' | 'assets'> & Partial<BackupSummary> & {
  media?: BackupMediaSummary;
  mode?: 'copy' | 'merge';
};

export interface BackupTransferMessages {
  invalidFileType?: string;
  exportSuccess?: string;
  exportError?: (error: unknown) => string;
  /** Legacy count-only formatters remain accepted; previews and receipts share one scoped summary. */
  importConfirm?: (projectCount: number, assetCount: number) => string;
  importConfirmTitle?: string;
  importConfirmConfirmText?: string;
  importConfirmCancelText?: string;
  importSuccess?: (result: ImportResult) => string;
  importError?: (error: unknown) => string;
}

interface UseBackupTransferOptions<TPayload = unknown> {
  exporter: () => Promise<TPayload>;
  exportFileName: (timestamp: string, extension?: 'json' | 'zip') => string;
  showAlert: ShowAlert;
  onImportSuccess?: (result: ImportResult) => Promise<void> | void;
  messages?: BackupTransferMessages;
}

type ResolvedBackupTransferMessages = Required<BackupTransferMessages>;

const tb = (key: string, values?: Record<string, unknown>) => i18n.t(`projectOverview:backup.${key}`, values);
const getErrorMessage = (error: unknown) => (error instanceof Error ? error.message : i18n.t('projectOverview:未知错误'));

export function formatBackupSummary(summary: BackupSummary, media: BackupMediaSummary) {
  return [
    tb('summary', summary),
    tb('media', { ...media }),
    media.external || media.local ? tb('unverified') : '',
    tb('localOnly'),
  ].filter(Boolean).join('\n');
}

function formatBackupChanges(items: BackupImportItem[]) {
  const names = (item: BackupImportItem) => {
    const title = String(item.title || item.id).replace(/\s+/g, ' ');
    const previous = String(item.existing?.title || item.id).replace(/\s+/g, ' ');
    const label = item.existing ? `${previous} → ${title} [${item.id}]` : title;
    return `· ${tb(item.store)} · ${label}`;
  };
  const conflicts = items.filter(item => item.existing);
  const additions = items.filter(item => !item.existing);
  return [
    tb('conflicts', { count: conflicts.length }), ...conflicts.map(names),
    tb('additions', { count: additions.length }), ...additions.map(names),
  ].join('\n');
}

export const DEFAULT_BACKUP_TRANSFER_MESSAGES: ResolvedBackupTransferMessages = {
  get invalidFileType() { return tb('invalidType'); },
  get exportSuccess() { return tb('exported'); },
  exportError: error => tb('exportError', { message: getErrorMessage(error) }),
  importConfirm: (projects, assets) => tb('counts', { projects, assets }),
  get importConfirmTitle() { return tb('title'); },
  get importConfirmConfirmText() { return tb('restore'); },
  get importConfirmCancelText() { return tb('cancel'); },
  importSuccess: ({ projects, assets }) => tb('counts', { projects, assets }),
  importError: error => tb('importError', { message: getErrorMessage(error) }),
};

export const PROJECT_BACKUP_TRANSFER_MESSAGES: BackupTransferMessages = {
  get exportSuccess() { return tb('projectExported'); },
};

export const EPISODE_BACKUP_TRANSFER_MESSAGES: BackupTransferMessages = {
  get exportSuccess() { return tb('episodeExported'); },
};

export const globalBackupFileName = (timestamp: string, extension: 'json' | 'zip' = 'zip') =>
  `bigbanana_backup_${timestamp}.${extension}`;

export const projectBackupFileName = (projectId: string, timestamp: string, extension: 'json' | 'zip' = 'zip') =>
  `bigbanana_project_${projectId}_${timestamp}.${extension}`;

export const episodeBackupFileName = (episodeId: string, timestamp: string, extension: 'json' | 'zip' = 'zip') =>
  `bigbanana_episode_${episodeId}_${timestamp}.${extension}`;

const resolveMessages = (messages?: BackupTransferMessages): ResolvedBackupTransferMessages => ({
  ...DEFAULT_BACKUP_TRANSFER_MESSAGES,
  ...messages,
});

export function useBackupTransfer<TPayload = unknown>({
  exporter,
  exportFileName,
  showAlert,
  onImportSuccess,
  messages,
}: UseBackupTransferOptions<TPayload>) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const importRequest = useRef<AbortController | null>(null);
  const [isDataExporting, setIsDataExporting] = useState(false);
  const [isDataImporting, setIsDataImporting] = useState(false);
  const resolvedMessages = resolveMessages(messages);
  useEffect(() => () => importRequest.current?.abort(), []);

  const handleExportData = async () => {
    if (isDataExporting) return;

    setIsDataExporting(true);
    try {
      const payload = await exporter();
      const { blob, extension } = await serializeBackupArchive(payload);
      const url = URL.createObjectURL(blob);

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName(timestamp, extension);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showAlert(resolvedMessages.exportSuccess, { type: 'success' });
    } catch (error) {
      console.error('Export failed:', error);
      showAlert(resolvedMessages.exportError(error), { type: 'error' });
    } finally {
      setIsDataExporting(false);
    }
  };

  const handleImportData = () => {
    if (isDataImporting) return;
    importInputRef.current?.click();
  };

  const handleImportFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || importRequest.current) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.json') && !lowerName.endsWith('.zip')) {
      showAlert(resolvedMessages.invalidFileType, { type: 'warning' });
      return;
    }

    const request = new AbortController();
    let archive: Awaited<ReturnType<typeof inspectBackupArchive>> | undefined;
    importRequest.current = request;
    setIsDataImporting(true);
    const finish = () => {
      if (importRequest.current !== request) return;
      archive = undefined;
      importRequest.current = null;
      if (!request.signal.aborted) setIsDataImporting(false);
    };
    const fail = (error: unknown) => {
      finish();
      if (!request.signal.aborted) showAlert(resolvedMessages.importError(error), { type: 'error' });
    };
    request.signal.addEventListener('abort', () => {
      archive = undefined;
      if (importRequest.current === request) importRequest.current = null;
    }, { once: true });
    try {
      archive = await inspectBackupArchive(file);
      if (request.signal.aborted) return;
      const { summary, items } = await previewIndexedDBImport(archive.payload);
      if (request.signal.aborted) return;
      const details = formatBackupSummary(summary, archive.media);
      if (archive.media.missing) {
        finish();
        showAlert(`${details}\n\n${tb('missing')}`, { title: tb('title'), type: 'error' });
        return;
      }
      const hasConflicts = items.some(item => item.existing);
      const overview = [details, hasConflicts ? tb('copyHint') : tb('newHint'), formatBackupChanges(items)].join('\n\n');
      let committed = false;
      const restore = async (mode: 'merge' | 'copy') => {
        if (importRequest.current !== request || !archive || committed || request.signal.aborted) return;
        committed = true;
        const media = archive.media;
        try {
          const payload = await archive.materialize();
          request.signal.throwIfAborted();
          const result = await importIndexedDBData(payload, { mode, reviewedItems: items });
          const receipt = formatBackupSummary(result, media);
          try {
            await onImportSuccess?.({ ...result, mode, media });
          } catch {
            showAlert(`${receipt}\n\n${tb('refresh')}`, { type: 'warning', title: tb('restored') });
            return;
          }
          showAlert(receipt, { type: 'success', title: tb(mode === 'copy' ? 'copied' : 'restored') });
        } catch (error) {
          fail(error);
        } finally {
          finish();
        }
      };

      if (hasConflicts) {
        const choice = chooseBackupConflictMode({
          title: tb('conflictTitle'), message: overview, cancel: resolvedMessages.importConfirmCancelText,
          copy: tb('copy'), overwrite: tb('overwrite'), signal: request.signal,
        });
        if (choice) {
          const mode = await choice;
          if (mode) await restore(mode);
          else finish();
          return;
        }
      }
      // Older browsers without native dialogs offer only the non-destructive option on conflict.
      showAlert(overview, {
        title: tb('title'),
        type: 'warning',
        showCancel: true,
        confirmText: hasConflicts ? tb('copy') : resolvedMessages.importConfirmConfirmText,
        cancelText: resolvedMessages.importConfirmCancelText,
        onConfirm: () => restore(hasConflicts ? 'copy' : 'merge'),
        onCancel: finish,
      });
    } catch (error) {
      fail(error);
    }
  };

  return {
    importInputRef,
    isDataExporting,
    isDataImporting,
    handleExportData,
    handleImportData,
    handleImportFileChange,
  };
}
