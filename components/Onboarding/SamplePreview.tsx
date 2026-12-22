import React, { useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SAMPLE_DURATION_SECONDS, SAMPLE_POSTER, SAMPLE_VIDEO } from './constants';

function SampleFilm() {
  const { t } = useTranslation('landing');
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState(false);

  const play = async () => {
    if (!video.current) return;
    setError(false);
    try {
      if (video.current.error) video.current.load();
      await video.current.play();
    } catch {
      setStarted(false);
      setError(true);
    }
  };

  return (
    <>
      <video
        ref={video}
        src={SAMPLE_VIDEO}
        poster={SAMPLE_POSTER}
        preload="none"
        playsInline
        controls={started}
        onPlay={() => setStarted(true)}
        onEnded={() => setStarted(false)}
        onError={() => { setStarted(false); setError(true); }}
        aria-label={t('sample.label')}
        className="h-full w-full object-contain"
      />
      {!started && (
        <button
          type="button"
          onClick={play}
          aria-label={error ? t('sample.retry') : t('sample.play')}
          className="group absolute inset-0 flex items-end bg-gradient-to-t from-black/50 via-transparent to-transparent p-4 text-white outline-offset-[-4px] sm:p-6"
        >
          <span className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-neutral-900 motion-safe:transition-transform motion-safe:group-hover:scale-110 sm:h-14 sm:w-14">
              <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden />
            </span>
            <span className="text-left text-sm font-semibold drop-shadow">
              {error ? t('sample.retry') : t('sample.play')}
              <span className="ml-3 font-mono text-xs font-normal">00:{Math.ceil(SAMPLE_DURATION_SECONDS)}</span>
            </span>
          </span>
        </button>
      )}
    </>
  );
}

export default function SamplePreview() {
  const { t } = useTranslation('landing');
  const [view, setView] = useState<'source' | 'board' | 'film'>('film');
  return (
    <figure className="min-w-0">
      <div className="relative aspect-video overflow-hidden rounded-xl bg-neutral-950 text-white">
        {view === 'film' ? <SampleFilm /> : (
          <>
            <img src={SAMPLE_POSTER} alt="" className="h-full w-full object-cover" />
            {view === 'source' ? (
              <blockquote className="absolute inset-0 grid place-items-center overflow-y-auto bg-black/60 p-5 text-center text-base font-medium leading-relaxed [text-wrap:balance] sm:px-12 sm:text-xl sm:leading-relaxed">
                {t('sample.sourceText')}
              </blockquote>
            ) : (
              <div className="absolute inset-0 flex flex-col justify-end gap-1 overflow-y-auto bg-gradient-to-t from-black/90 via-black/10 to-transparent p-4 text-left text-sm sm:p-6">
                <p className="font-semibold">001 · {t('sample.size')} · {t('sample.camera')}</p>
                <p>{t('sample.action')}</p>
              </div>
            )}
          </>
        )}
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-sm text-[var(--text-secondary)]">
        <span className="font-medium">{t('sample.label')}</span>
        <div role="group" aria-label={t('sample.views')} className="flex gap-1">
          {(['source', 'board', 'film'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setView(item)}
              aria-pressed={view === item}
              className={`min-h-10 border-b-2 px-2 text-sm transition-colors sm:px-3 ${view === item ? 'border-[var(--accent)] font-semibold text-[var(--accent-text)]' : 'border-transparent hover:text-[var(--text-primary)]'}`}
            >
              {t(`sample.${item}`)}
            </button>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}
