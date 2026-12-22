import React, { useEffect, useId, useRef, useState } from 'react';
import { Copy, Loader2, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { AspectRatio, Episode } from '../../core/types';
import { resolveProjectAspectRatio } from '../../services/projectAspectRatioService';
import { Button } from '../ui';
import FirstUseDialog from './FirstUseDialog';
import SamplePreview from './SamplePreview';
import { createFirstProject, type FirstProjectRequest } from './firstProject';
import type { QuickStartOption } from './constants';

interface Props {
  option: QuickStartOption;
  onClose: () => void;
}

export default function ProjectStartDialog({ option, onClose }: Props) {
  const { t } = useTranslation(['projectHub', 'common']);
  const navigate = useNavigate();
  const formId = useId();
  const [title, setTitle] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(() => resolveProjectAspectRatio(null));
  const [request, setRequest] = useState<FirstProjectRequest | null>(() => option === 'script' ? { option } : null);
  const [failed, setFailed] = useState(false);
  const pending = useRef<Promise<Episode> | null>(null);

  useEffect(() => {
    if (!request) return;
    let active = true;
    // Strict Mode replays the effect. Subscribe again, but never start a second write.
    pending.current ??= createFirstProject(request);
    pending.current.then((episode) => {
      if (!active) return;
      const projectPath = `/project/${episode.projectId}`;
      const episodePath = `${projectPath}/episode/${episode.id}`;
      const path = option === 'create' ? projectPath : option === 'script' ? `${episodePath}?focus=script` : episodePath;
      navigate(path, { replace: true });
    }, () => {
      if (!active) return;
      pending.current = null;
      setFailed(true);
      setRequest(null);
    });
    return () => { active = false; };
  }, [navigate, option, request]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (request || (option === 'create' && !title.trim())) return;
    setFailed(false);
    setRequest(option === 'create' ? { option, title, aspectRatio } : { option });
  };

  return (
    <FirstUseDialog
      title={t(`projectHub:start.${option}Title`)}
      onClose={onClose}
      busy={!!request}
      wide={option === 'example'}
      footer={(
        <>
          <button type="button" disabled={!!request} onClick={onClose} className="min-h-10 text-[var(--text-secondary)] hover:underline disabled:opacity-50">
            {t('common:actions.cancel')}
          </button>
          <Button
            type="submit"
            form={formId}
            size="lg"
            variant="accent"
            loading={!!request}
            disabled={option === 'create' && !title.trim()}
            leftIcon={option === 'example' ? <Copy className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            className="!h-auto min-h-11 max-w-full py-2 focus-visible:ring-2 focus-visible:ring-[var(--accent-text)]"
          >
            {request ? t('projectHub:start.saving') : t(`projectHub:start.${option}Action`)}
          </Button>
        </>
      )}
    >
      <form id={formId} onSubmit={submit}>
        {option === 'example' ? (
          <>
            <SamplePreview />
            <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">{t('projectHub:start.exampleHint')}</p>
          </>
        ) : option === 'create' ? (
          <>
            <label className="mt-2 block text-sm font-medium">
              {t('projectHub:start.title')}
              <input
                type="text"
                required
                maxLength={100}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t('projectHub:start.placeholder')}
                disabled={!!request}
                className="mt-2 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-primary)] px-3 py-3 text-base font-normal focus:border-[var(--accent-text)]"
              />
            </label>
            <fieldset disabled={!!request} className="mt-5">
              <legend className="text-sm font-medium">{t('projectHub:start.aspectRatio')}</legend>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(['16:9', '9:16', '1:1'] as const).map((ratio) => (
                  <label key={ratio} className="cursor-pointer">
                    <input
                      className="peer sr-only"
                      type="radio"
                      name="aspectRatio"
                      value={ratio}
                      checked={aspectRatio === ratio}
                      onChange={() => setAspectRatio(ratio)}
                    />
                    <span className="flex min-h-20 flex-col items-center justify-center gap-2 rounded-xl border border-[var(--border-secondary)] text-sm font-medium text-[var(--text-secondary)] peer-checked:border-[var(--accent)] peer-checked:bg-[var(--accent-bg)] peer-checked:text-[var(--accent-text)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--accent-text)]">
                      <span aria-hidden className="grid h-6 place-items-center">
                        <span className={`rounded-[3px] border-2 border-current ${ratio === '16:9' ? 'h-4 w-7' : ratio === '9:16' ? 'h-6 w-3.5' : 'h-5 w-5'}`} />
                      </span>
                      {ratio}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        ) : request && (
          <p role="status" className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
            {t('projectHub:start.saving')}
          </p>
        )}
        {failed && <p role="alert" className="mt-3 text-sm text-[var(--error-text)]">{t('projectHub:start.failed')}</p>}
      </form>
    </FirstUseDialog>
  );
}
