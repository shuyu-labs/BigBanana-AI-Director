import '@fontsource/inter/latin-300.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import './tailwind.entry.css';
import './locales';
import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import MarketingLanding from './components/MarketingLanding';
import { AlertProvider } from './components/GlobalAlert';
import ImageCandidatePickerProvider from './components/ImageCandidatePickerProvider';
import LightTipProvider from './components/LightTipProvider';
import { AppSettingsProvider } from './contexts/AppSettingsContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { OFFICIAL_WEBSITE_URL, CREATIVE_HOME_URL, APP_VERSION, COMPANY_NAME } from './constants/links';
import { registerPwaServiceWorker } from './services/pwaRegistrationService';
import { lazyView } from './lib/lazyView';

const loadStudio = () => import('./StudioRoot');
const LazyStudioRoot = lazyView(loadStudio);

function Entry() {
  const { t } = useTranslation('studio');
  const { pathname, search } = useLocation();
  const [preloaded, setPreloaded] = React.useState<typeof import('./StudioRoot').default>();
  if (pathname === '/' && !new URLSearchParams(search).has('key')) {
    return <MarketingLanding onWorkspaceIntent={() => {
      if (preloaded) return;
      void loadStudio()
        .then(module => setPreloaded(() => module.default))
        .catch(error => console.warn('Workspace preload failed', error));
    }} />;
  }
  const StudioRoot = preloaded ?? LazyStudioRoot;
  return (
    <Suspense fallback={<div role="status" className="h-dvh grid place-items-center text-[var(--text-secondary)]">{t('status.loading')}</div>}>
      <StudioRoot />
    </Suspense>
  );
}

console.log(
  `%c BigBanana AI Director v${APP_VERSION} %c\n` +
  `%c━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━%c\n` +
  `  🎬 AI 漫剧生成平台\n` +
  `  🏠 官网: ${OFFICIAL_WEBSITE_URL}\n` +
  `  🎨 创作主页: ${CREATIVE_HOME_URL}\n` +
  `  © ${new Date().getFullYear()} ${COMPANY_NAME}\n` +
  `%c━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━%c`,
  'background: #818cf8; color: #fff; font-size: 14px; font-weight: bold; padding: 4px 12px; border-radius: 4px;',
  '',
  'color: #818cf8;', '',
  'color: #818cf8;', ''
);

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

registerPwaServiceWorker();

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <BrowserRouter>
      <AppSettingsProvider>
        <ThemeProvider>
          <AlertProvider>
            <LightTipProvider>
              <ImageCandidatePickerProvider>
                <Entry />
              </ImageCandidatePickerProvider>
            </LightTipProvider>
          </AlertProvider>
        </ThemeProvider>
      </AppSettingsProvider>
    </BrowserRouter>
  </React.StrictMode>
);
