import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { SeriesProject } from '../../core/types';
import { isDefaultEpisodeTitle } from '../../services/projectNaming';
import { getShotDisplayKey } from '../../services/storyboardIdUtils';
import { readProjectPosition, readShotPosition } from '../../services/workspacePosition';
import { getEpisodesByProject, getSeriesByProject } from '../../services/workspaceRepository';

async function resolveResume(projectId: string) {
  const [episodes, seasons] = await Promise.all([getEpisodesByProject(projectId), getSeriesByProject(projectId)]);
  const position = readProjectPosition(projectId);
  const episode = position
    ? episodes.find((item) => item.id === position.episodeId)
    : episodes.sort((a, b) => b.lastModified - a.lastModified)[0];
  if (!episode) return { notice: position ? 'episodeGone' : 'noEpisodes' } as const;

  const remembered = readShotPosition(episode.id);
  const index = remembered ? episode.shots.findIndex((shot) => shot.id === remembered.shotId) : -1;
  const shotIndex = index >= 0 ? index : Math.min(remembered?.index ?? 0, episode.shots.length - 1);
  const showShot = shotIndex >= 0 && (!!remembered || episode.stage === 'director');
  return {
    episodePath: `/project/${projectId}/episode/${episode.id}`,
    episodeTitle: episode.title,
    episodeNumber: episode.episodeNumber,
    season: seasons.find((item) => item.id === episode.seriesId)?.title,
    shot: showShot ? getShotDisplayKey(episode.shots[shotIndex].id, shotIndex) : null,
    videoFailed: showShot && episode.shots[shotIndex].interval?.status === 'failed',
    notice: remembered && index < 0 ? (showShot ? 'shotMoved' : 'shotGone') : null,
  } as const;
}

type Destination = Awaited<ReturnType<typeof resolveResume>> | { notice: 'unavailable' };

export default function ProjectResume({ project, compact = false }: { project: SeriesProject; compact?: boolean }) {
  const { t } = useTranslation('projectHub');
  const [destination, setDestination] = useState<Destination | null>(null);

  useEffect(() => {
    let active = true;
    setDestination(null);
    resolveResume(project.id).then(
      (result) => { if (active) setDestination(result); },
      () => { if (active) setDestination({ notice: 'unavailable' }); },
    );
    return () => { active = false; };
  }, [project]);

  const target = destination && 'episodePath' in destination ? destination : null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      {target && (
        <Link
          to={target.episodePath}
          className={`group inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg font-medium ${compact
            ? 'text-[var(--accent-text)] hover:underline'
            : 'bg-[var(--accent)] px-4 py-2 text-[var(--accent-on)] hover:bg-[var(--accent-hover)]'}`}
        >
          <span className="min-w-0 break-words">
            {[
              t('buttons.continueEditing'),
              target.season,
              t('defaults.episodeNumber', { count: target.episodeNumber }),
              !isDefaultEpisodeTitle(target.episodeTitle) && target.episodeTitle,
              target.shot && t('resume.shot', { number: target.shot }),
              target.videoFailed && t('resume.videoFailed'),
            ].filter(Boolean).join(' · ')}
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />
        </Link>
      )}
      <Link to={`/project/${project.id}`} className="inline-flex min-h-11 items-center text-[var(--text-secondary)] hover:underline">
        {t('buttons.overview')}
      </Link>
      {destination?.notice && (
        <p className="w-full text-sm text-[var(--text-tertiary)]">{t(`resume.${destination.notice}`)}</p>
      )}
    </div>
  );
}
