import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import enAgreement from './en/agreement.json';
import enCharacterLibrary from './en/characterLibrary.json';
import enCommon from './en/common.json';
import enDeliveryCenter from './en/deliveryCenter.json';
import enDramaAgent from './en/dramaAgent.json';
import enLanding from './en/landing.json';
import enModelConfig from './en/modelConfig.json';
import enOnboarding from './en/onboarding.json';
import enShotExecution from './en/shotExecution.json';
import enAccountCenter from './en/accountCenter.json';
import enProjectHub from './en/projectHub.json';
import enProjectOverview from './en/projectOverview.json';
import enStagePrompts from './en/stagePrompts.json';
import enStoryPlanning from './en/storyPlanning.json';
import enStudio from './en/studio.json';
import enVisualDevelopment from './en/visualDevelopment.json';
import enWorldview from './en/worldview.json';
import enWorkflow from './en/workflow.json';

import zhAgreement from './zh/agreement.json';
import zhCharacterLibrary from './zh/characterLibrary.json';
import zhCommon from './zh/common.json';
import zhDeliveryCenter from './zh/deliveryCenter.json';
import zhDramaAgent from './zh/dramaAgent.json';
import zhLanding from './zh/landing.json';
import zhModelConfig from './zh/modelConfig.json';
import zhOnboarding from './zh/onboarding.json';
import zhShotExecution from './zh/shotExecution.json';
import zhAccountCenter from './zh/accountCenter.json';
import zhProjectHub from './zh/projectHub.json';
import zhProjectOverview from './zh/projectOverview.json';
import zhStagePrompts from './zh/stagePrompts.json';
import zhStoryPlanning from './zh/storyPlanning.json';
import zhStudio from './zh/studio.json';
import zhVisualDevelopment from './zh/visualDevelopment.json';
import zhWorldview from './zh/worldview.json';
import zhWorkflow from './zh/workflow.json';

void i18n.use(initReactI18next).init({
  resources: {
    en: {
      accountCenter: enAccountCenter,
      agreement: enAgreement,
      characterLibrary: enCharacterLibrary,
      common: enCommon,
      deliveryCenter: enDeliveryCenter,
      dramaAgent: enDramaAgent,
      landing: enLanding,
      modelConfig: enModelConfig,
      onboarding: enOnboarding,
      shotExecution: enShotExecution,
      projectHub: enProjectHub,
      projectOverview: enProjectOverview,
      stagePrompts: enStagePrompts,
      storyPlanning: enStoryPlanning,
      studio: enStudio,
      visualDevelopment: enVisualDevelopment,
      worldview: enWorldview,
      workflow: enWorkflow,
    },
    zh: {
      accountCenter: zhAccountCenter,
      agreement: zhAgreement,
      characterLibrary: zhCharacterLibrary,
      common: zhCommon,
      deliveryCenter: zhDeliveryCenter,
      dramaAgent: zhDramaAgent,
      landing: zhLanding,
      modelConfig: zhModelConfig,
      onboarding: zhOnboarding,
      shotExecution: zhShotExecution,
      projectHub: zhProjectHub,
      projectOverview: zhProjectOverview,
      stagePrompts: zhStagePrompts,
      storyPlanning: zhStoryPlanning,
      studio: zhStudio,
      visualDevelopment: zhVisualDevelopment,
      worldview: zhWorldview,
      workflow: zhWorkflow,
    },
  },
  lng: 'zh',
  fallbackLng: 'zh',
  defaultNS: 'common',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
