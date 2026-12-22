import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, Download, LayoutDashboard, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  BEGINNER_COURSE_URL,
  BUSINESS_CONTACT_EMAIL,
  CREATIVE_HOME_URL,
  INFINITE_CANVAS_URL,
  USER_MANUAL_URL,
} from '../constants/links';
import { useTheme } from '../contexts/ThemeContext';
import type { SeriesProject } from '../core/types';
import { applyDocumentSeo } from '../lib/seo';
import logoImg from '../logo.png';
import bigBananaSkillUrl from '../skill/bigbanana.zip?url';
import LanguageSwitcher from './LanguageSwitcher';
import CommercialLicensingModal from './CommercialLicensingModal';
import SamplePreview from './Onboarding/SamplePreview';

const ProjectResume = React.lazy(() => import('./Onboarding/ProjectResume'));

const gutters = 'px-5 sm:px-[5vw] xl:px-[6vw]';
const textLink = 'inline-flex min-h-10 items-center gap-1.5 text-sm text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-text)] hover:underline';

function RecentProjects() {
  const { t } = useTranslation('landing');
  const [projects, setProjects] = useState<SeriesProject[]>([]);
  useEffect(() => {
    let active = true;
    const load = () => import('../services/workspaceRepository').then(repo => repo.getAllSeriesProjects()).then((items) => {
      if (active) setProjects(items.slice(0, 3));
    }).catch(error => console.warn('Could not load recent projects', error));
    const marker = document.getElementById('recent-projects');
    if (!marker || !('IntersectionObserver' in window)) {
      void load();
      return () => { active = false; };
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries[0]?.isIntersecting) return;
      observer.disconnect();
      void load();
    });
    observer.observe(marker);
    return () => { active = false; observer.disconnect(); };
  }, []);

  if (!projects.length) return <div id="recent-projects" />;
  return (
    <section id="recent-projects" className={`${gutters} scroll-mt-20 border-t border-[var(--border-primary)] py-7`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 pb-2">
        <h2 className="text-xl font-semibold tracking-tight">{t('recentTitle')}</h2>
        <Link to="/workspace" className={textLink}>{t('viewAllProjects')} <ArrowRight className="h-4 w-4" /></Link>
      </div>
      <ul className="divide-y divide-[var(--border-primary)]">
        {projects.map((project) => (
          <li key={project.id} className="flex flex-col justify-between gap-x-5 py-3 sm:flex-row sm:items-center">
            <h3 className="min-w-0 truncate font-medium">{project.title}</h3>
            <React.Suspense fallback={null}><ProjectResume project={project} compact /></React.Suspense>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function MarketingLanding({ onWorkspaceIntent }: { onWorkspaceIntent?: () => void }) {
  const { t } = useTranslation(['landing', 'common']);
  useEffect(() => {
    applyDocumentSeo({
      title: t('studio:seo.homeTitle'),
      description: t('studio:seo.homeDescription'),
      robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      canonical: 'https://director.tree456.com/',
    });
  }, [t]);
  const { theme, toggleTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const [licensingOpen, setLicensingOpen] = useState(false);
  const steps = t('landing:workflowSteps', { returnObjects: true }) as Array<{ title: string; description: string }>;
  const themeLabel = theme === 'dark' ? t('common:theme.switchToLight') : t('common:theme.switchToDark');

  return (
    <div className="min-h-screen bg-[var(--bg-base)] font-sans text-[var(--text-primary)] selection:bg-[var(--selection-bg)]">
      <header className={`${gutters} sticky top-0 z-20 flex min-h-16 items-center justify-between gap-2 border-b border-[var(--border-primary)] bg-[var(--bg-base)] py-2 lg:min-h-20`}>
        <div className="flex items-center gap-2.5 tracking-tight">
          <img src={logoImg} alt="" width="40" height="40" className="h-9 w-9 rounded-lg sm:h-10 sm:w-10" />
          <span className="hidden text-lg font-semibold min-[360px]:inline">BigBanana <span className="hidden font-normal text-[var(--text-secondary)] sm:inline">AI Director</span></span>
          <span className="sr-only min-[360px]:hidden">{t('landing:brand')}</span>
        </div>
        <nav className="flex items-center gap-1 sm:gap-3 lg:gap-6" aria-label={t('landing:navigation')}>
          <a href={USER_MANUAL_URL} target="_blank" rel="noreferrer" className={`${textLink} max-md:hidden`}>{t('landing:manual')}</a>
          <a href="#agent-skill" className={`${textLink} max-lg:hidden`}>{t('landing:skillNav')}</a>
          <div className="flex items-center gap-1">
            <LanguageSwitcher compact />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={themeLabel}
              title={themeLabel}
              className="grid h-10 w-10 place-items-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
          </div>
          <Link
            to="/workspace"
            onPointerEnter={onWorkspaceIntent}
            onFocus={onWorkspaceIntent}
            aria-label={t('landing:enterWorkspace')}
            title={t('landing:enterWorkspace')}
            className="inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] text-sm font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] sm:px-4"
          >
            <LayoutDashboard className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">{t('landing:enterWorkspace')}</span>
          </Link>
        </nav>
      </header>

      <main>
        <section className={`${gutters} grid items-center gap-8 py-8 sm:py-12 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.28fr)] lg:gap-[4vw] lg:py-[clamp(2rem,8vh,6rem)]`}>
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: 'easeOut' }}
          >
            <h1 className="text-[clamp(2.35rem,9vw,3.25rem)] font-semibold leading-[1.13] tracking-[-0.045em] lg:text-[clamp(2.7rem,4.3vw,5rem)]">
              {t('landing:headline')}
              <span className="block text-[var(--accent-text)]">{t('landing:headlineResult')}</span>
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[var(--text-secondary)] sm:mt-5 lg:text-lg lg:leading-relaxed">
              {t('landing:description')}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-8">
              <Link
                to="/workspace?start=script"
                onPointerEnter={onWorkspaceIntent}
                onFocus={onWorkspaceIntent}
                className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-on)] transition-colors hover:bg-[var(--accent-hover)] sm:px-5"
              >
                {t('landing:startScript')}
                <ArrowRight className="h-4 w-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden />
              </Link>
              <Link
                to="/workspace?start=example"
                onPointerEnter={onWorkspaceIntent}
                onFocus={onWorkspaceIntent}
                className="inline-flex min-h-12 items-center justify-center rounded-lg border border-[var(--border-secondary)] px-4 text-sm font-medium transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-bg)] sm:px-5"
              >
                {t('landing:openExample')}
              </Link>
            </div>
            <p className="mt-3 text-xs leading-5 text-[var(--text-tertiary)]">{t('landing:localNote')}</p>
          </motion.div>
          <motion.div
            className="min-w-0"
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.07, duration: 0.42, ease: 'easeOut' }}
          >
            <SamplePreview />
          </motion.div>
        </section>

        <RecentProjects />

        <section className={`${gutters} border-y border-[var(--border-primary)] bg-[var(--bg-sunken)] py-10 sm:py-14`}>
          <div className="flex flex-wrap items-center justify-between gap-x-5">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('landing:workflowTitle')}</h2>
            <Link className={textLink} to="/workspace?start=create">{t('landing:createProject')} <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <ol className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3">
                <span className="mt-0.5 font-mono text-sm text-[var(--accent-text)]" aria-hidden>0{index + 1}</span>
                <div>
                  <h3 className="font-semibold">{step.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">{step.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className={`${gutters} grid gap-10 py-10 sm:py-14 lg:grid-cols-2 lg:gap-[6vw]`}>
          <section className="flex flex-col items-start">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('landing:beginnerCourseBadge')}</h2>
            <p className="mb-4 mt-3 max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">{t('landing:beginnerCourseDescription')}</p>
            <div className="mt-auto flex flex-wrap items-center gap-x-5">
              <a href={BEGINNER_COURSE_URL} target="_blank" rel="noreferrer" className={textLink}>
                {t('landing:beginnerCourseCta')} <ArrowUpRight className="h-4 w-4" />
              </a>
              <Link to="/workspace" className={textLink}>{t('landing:beginnerCourseSecondaryCta')}</Link>
            </div>
          </section>
          <section id="agent-skill" className="flex scroll-mt-24 flex-col items-start">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('landing:skillTitle')}</h2>
            <p className="mb-4 mt-3 max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">{t('landing:skillDescription')}</p>
            <a href={bigBananaSkillUrl} download="bigbanana.zip" className={`${textLink} mt-auto`}>
              <Download className="h-4 w-4" /> {t('landing:skillDownload')}
            </a>
          </section>
        </div>
      </main>

      <footer className={`${gutters} flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-[var(--border-primary)] py-5`}>
        <span className="text-xs text-[var(--text-tertiary)]">© {new Date().getFullYear()} {t('landing:brand')}</span>
        <div className="flex flex-wrap gap-x-5">
          <a href={USER_MANUAL_URL} target="_blank" rel="noreferrer" className={`${textLink} md:hidden`}>{t('landing:manual')}</a>
          <a href={CREATIVE_HOME_URL} target="_blank" rel="noreferrer" className={textLink}>{t('landing:creativeWorkspaceNav')}</a>
          <a href={INFINITE_CANVAS_URL} target="_blank" rel="noreferrer" className={textLink}>{t('landing:openInfiniteCanvas')}</a>
          <button type="button" onClick={() => setLicensingOpen(true)} className={textLink}>{t('landing:footerBusiness')}</button>
          <a href={`mailto:${BUSINESS_CONTACT_EMAIL}`} className={textLink}>{t('landing:footerContact')}</a>
        </div>
      </footer>
      <CommercialLicensingModal open={licensingOpen} onClose={() => setLicensingOpen(false)} />
    </div>
  );
}
