const CREATOR_SERVICE_AGREEMENT_STORAGE_KEY = 'bigbanana_creator_service_agreement_accepted_v1';

const canUseStorage = (): boolean =>
  typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

export const hasAcceptedCreatorServiceAgreement = (): boolean => {
  if (!canUseStorage()) return false;
  return window.localStorage.getItem(CREATOR_SERVICE_AGREEMENT_STORAGE_KEY) === 'true';
};

export const markCreatorServiceAgreementAccepted = (): void => {
  if (!canUseStorage()) return;
  window.localStorage.setItem(CREATOR_SERVICE_AGREEMENT_STORAGE_KEY, 'true');
};

export const resetCreatorServiceAgreement = (): void => {
  if (!canUseStorage()) return;
  window.localStorage.removeItem(CREATOR_SERVICE_AGREEMENT_STORAGE_KEY);
};
