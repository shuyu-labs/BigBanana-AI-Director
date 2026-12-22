import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Images, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ImageCandidatePickerRequest,
  registerImageCandidatePicker,
} from '../services/imageCandidateSelectionService';

interface PendingPickerRequest extends ImageCandidatePickerRequest {
  id: number;
  resolve: (image: string) => void;
}

const summarizePrompt = (prompt: string): string => {
  const normalized = String(prompt || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  return normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized;
};

const ImageCandidatePickerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation('common');
  const [queue, setQueue] = useState<PendingPickerRequest[]>([]);
  const queueRef = useRef<PendingPickerRequest[]>([]);
  const nextIdRef = useRef(1);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    const unregister = registerImageCandidatePicker(
      (request) =>
        new Promise<string>((resolve) => {
          setQueue((prev) => [
            ...prev,
            {
              ...request,
              id: nextIdRef.current++,
              resolve,
            },
          ]);
        })
    );

    return () => {
      unregister();
      queueRef.current.forEach((request) => request.resolve(request.images[0]));
      queueRef.current = [];
    };
  }, []);

  const activeRequest = queue[0] || null;
  const promptSummary = summarizePrompt(activeRequest?.prompt || '');

  const resolveRequest = (image: string) => {
    if (!activeRequest) return;
    activeRequest.resolve(image);
    setQueue((prev) => prev.filter((request) => request.id !== activeRequest.id));
  };

  const overlay = activeRequest ? (
    <div className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-[var(--bg-base)]/78 p-6 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-candidate-picker-title"
        className="flex max-h-[calc(100vh-3rem)] w-full max-w-6xl flex-col overflow-hidden rounded-[28px] border border-[var(--border-secondary)] bg-[var(--bg-elevated)] shadow-2xl"
      >
        <div className="shrink-0 border-b border-[var(--border-secondary)] bg-[var(--bg-hover)]/60 px-5 py-4 md:px-6 md:py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-[var(--accent-text-hover)]">
                  <Images className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="image-candidate-picker-title"
                    className="text-xl font-semibold text-[var(--text-primary)]"
                  >
                    {t('imageCandidatePicker.title')}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {t('imageCandidatePicker.description', { count: activeRequest.images.length })}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-tertiary)]">
                {activeRequest.modelName && (
                  <span className="rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-3 py-1">
                    {activeRequest.modelName}
                  </span>
                )}
                {activeRequest.aspectRatio && (
                  <span className="rounded-full border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-3 py-1">
                    {t('imageCandidatePicker.aspectRatio', { value: activeRequest.aspectRatio })}
                  </span>
                )}
                {queue.length > 1 && (
                  <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-bg)] px-3 py-1 text-[var(--accent-text)]">
                    {t('imageCandidatePicker.queued', { count: queue.length - 1 })}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => resolveRequest(activeRequest.images[0])}
              className="rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--text-primary)]"
            >
              {t('imageCandidatePicker.useFirst')}
            </button>
          </div>

          {promptSummary && (
            <div className="mt-4 rounded-2xl border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-4 py-3">
              <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
                <Sparkles className="h-3.5 w-3.5" />
                {t('imageCandidatePicker.promptPreview')}
              </div>
              <p className="text-sm leading-6 text-[var(--text-secondary)]">{promptSummary}</p>
            </div>
          )}
        </div>

        <div className="overflow-y-auto p-5 md:p-6">
          <div className="grid gap-4 md:grid-cols-2">
            {activeRequest.images.map((image, index) => (
              <button
                key={`${activeRequest.id}-${index}`}
                type="button"
                onClick={() => resolveRequest(image)}
                className="group overflow-hidden rounded-[24px] border border-[var(--border-secondary)] bg-[var(--bg-primary)] text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent-border)] hover:shadow-xl"
              >
                <div className="relative aspect-[16/10] overflow-hidden bg-[var(--bg-hover)]">
                  <img
                    src={image}
                    alt={t('imageCandidatePicker.candidateAlt', { index: index + 1 })}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <div className="absolute left-4 top-4 rounded-full bg-[var(--bg-base)]/85 px-3 py-1 text-xs font-semibold text-[var(--text-primary)] shadow-sm backdrop-blur">
                    {t('imageCandidatePicker.candidateLabel', { index: index + 1 })}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {t('imageCandidatePicker.useImageTitle')}
                    </p>
                    <p className="text-xs text-[var(--text-tertiary)]">
                      {t('imageCandidatePicker.continueHint')}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-medium text-[var(--accent-text)] transition-colors group-hover:bg-[var(--btn-primary-bg)] group-hover:text-[var(--btn-primary-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('imageCandidatePicker.choose')}
                  </span>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-secondary)] bg-[var(--bg-hover)]/55 px-4 py-3">
            <p className="text-sm text-[var(--text-secondary)]">
              {t('imageCandidatePicker.footerText')}
            </p>
            <div className="text-xs text-[var(--text-tertiary)]">
              {t('imageCandidatePicker.scopeNote')}
            </div>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      {children}
      {overlay && typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay}
    </>
  );
};

export default ImageCandidatePickerProvider;
