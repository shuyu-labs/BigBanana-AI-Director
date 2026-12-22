import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ONBOARDING_STORAGE_KEY, type QuickStartOption } from './constants';
import ActionPage from './ActionPage';
import ApiKeyPage from './ApiKeyPage';
import WorkflowPage from './WorkflowPage';

interface OnboardingProps {
  onComplete: () => void;
  onQuickStart?: (option: QuickStartOption) => void;
  currentApiKey?: string;
  onSaveApiKey?: (key: string) => void;
}

export default function Onboarding({ onComplete, onQuickStart, currentApiKey = '', onSaveApiKey }: OnboardingProps) {
  const navigate = useNavigate();
  const [page, setPage] = useState<'start' | 'guide' | 'setup'>('start');
  const completed = useRef(false);

  const complete = (next?: () => void) => {
    if (completed.current) return;
    completed.current = true;
    localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
    onComplete();
    next?.();
  };
  const start = (option: QuickStartOption) => complete(() => {
    if (onQuickStart) onQuickStart(option);
    else navigate(`/workspace?start=${option}`);
  });
  const close = () => complete();
  const back = () => setPage('start');

  if (page === 'setup') {
    return (
      <ApiKeyPage
        currentApiKey={currentApiKey}
        onSaveApiKey={onSaveApiKey}
        onClose={close}
        onBack={back}
        onExample={() => start('example')}
        onOpenAccountCenter={() => complete(() => navigate('/account?intent=setup-generation'))}
      />
    );
  }
  if (page === 'guide') {
    return <WorkflowPage onClose={close} onBack={back} />;
  }
  return (
    <ActionPage
      onClose={close}
      onQuickStart={start}
      onGuide={() => setPage('guide')}
      onSetup={() => setPage('setup')}
    />
  );
}

export const shouldShowOnboarding = (): boolean => localStorage.getItem(ONBOARDING_STORAGE_KEY) !== 'true';
export const resetOnboarding = (): void => localStorage.removeItem(ONBOARDING_STORAGE_KEY);
