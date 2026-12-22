import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Info, CheckCircle, Key, Save, Layers } from 'lucide-react';
import { ModelType, ModelDefinition } from '../../types/model';
import {
  getModels,
  updateModel,
  removeModel,
  getActiveModelsConfig,
  setActiveModel,
  getProviderById,
  updateProvider,
} from '../../services/modelRegistry';
import { getExpensiveVideoModelNotice } from '../../services/videoModelCapabilities';
import { useAlert } from '../GlobalAlert';
import ModelCard from './ModelCard';

interface ModelListProps {
  type: ModelType;
  onRefresh: () => void;
}

const VIDEO_THIRD_PARTY_PROVIDER_IDS = new Set(['volcengine', 'vidu']);
const VIDEO_THIRD_PARTY_PROVIDER_ORDER = ['volcengine', 'vidu'] as const;

const typeDescriptionKeys: Record<ModelType, string> = {
  chat: 'list.typeDescriptions.chat',
  image: 'list.typeDescriptions.image',
  video: 'list.typeDescriptions.video',
  audio: 'list.typeDescriptions.audio',
};

const ModelList: React.FC<ModelListProps> = ({ type, onRefresh }) => {
  const { t } = useTranslation('modelConfig');
  const [models, setModels] = useState<ModelDefinition[]>([]);
  const [expandedModelId, setExpandedModelId] = useState<string | null>(null);
  const [activeModelId, setActiveModelId] = useState<string>('');
  const [providerKeyDrafts, setProviderKeyDrafts] = useState<Record<string, string>>({});
  const { showAlert } = useAlert();

  useEffect(() => {
    loadModels();
  }, [type]);

  const loadModels = () => {
    const allModels = getModels(type);
    setModels(allModels);

    const activeConfig = getActiveModelsConfig();
    setActiveModelId(activeConfig[type]);

    if (type === 'video') {
      const nextDrafts: Record<string, string> = {};
      VIDEO_THIRD_PARTY_PROVIDER_ORDER.forEach((providerId) => {
        nextDrafts[providerId] = getProviderById(providerId)?.apiKey || '';
      });
      setProviderKeyDrafts(nextDrafts);
    } else {
      setProviderKeyDrafts({});
    }
  };

  const handleSetActiveModel = (modelId: string) => {
    const activateModel = () => {
      if (setActiveModel(type, modelId)) {
        setActiveModelId(modelId);
        const model = models.find((item) => item.id === modelId);
        const provider = model ? getProviderById(model.providerId) : null;
        showAlert(t('list.alerts.switched', {
          model: model?.name || modelId,
          providerSuffix: provider ? t('list.alerts.providerSuffix', { provider: provider.name }) : '',
        }), { type: 'success' });
        onRefresh();
      } else {
        showAlert(t('list.alerts.setActiveFailed'), { type: 'error' });
      }
    };

    const targetModel = models.find((item) => item.id === modelId);
    const expensiveVideoModelNotice =
      type === 'video' ? getExpensiveVideoModelNotice(targetModel || modelId) : undefined;

    if (expensiveVideoModelNotice) {
      showAlert(
        t('notices.expensiveVideo.selectedModelMessage', {
          model: targetModel?.name || modelId,
          message: expensiveVideoModelNotice.message,
        }),
        {
          title: expensiveVideoModelNotice.title,
          type: 'warning',
          showCancel: true,
          confirmText: expensiveVideoModelNotice.confirmText,
          cancelText: expensiveVideoModelNotice.cancelText,
          onConfirm: activateModel,
        }
      );
      return;
    }

    activateModel();
  };

  const handleUpdateModel = (modelId: string, updates: Partial<ModelDefinition>) => {
    if (updateModel(modelId, updates)) {
      loadModels();
    }
  };

  const handleDeleteModel = (modelId: string) => {
    showAlert(t('list.alerts.confirmDelete'), {
      type: 'warning',
      showCancel: true,
      onConfirm: () => {
        if (removeModel(modelId)) {
          loadModels();
          onRefresh();
          showAlert(t('list.alerts.deleted'), { type: 'success' });
        }
      },
    });
  };

  const handleCustomModelClick = () => {
    showAlert(t('list.alerts.customModelCommercialOnly'), { type: 'warning' });
  };

  const handleToggleExpand = (modelId: string) => {
    setExpandedModelId(expandedModelId === modelId ? null : modelId);
  };

  const handleProviderKeyChange = (providerId: string, value: string) => {
    setProviderKeyDrafts((current) => ({ ...current, [providerId]: value }));
  };

  const handleSaveProviderKey = (providerId: string) => {
    const provider = getProviderById(providerId);
    if (!provider) {
      showAlert(t('list.alerts.providerNotFound'), { type: 'error' });
      return;
    }

    const nextApiKey = providerKeyDrafts[providerId]?.trim() || undefined;
    if (updateProvider(providerId, { apiKey: nextApiKey })) {
      loadModels();
      onRefresh();
      showAlert(t('list.alerts.providerKeySaved', { provider: provider.name }), { type: 'success' });
      return;
    }

    showAlert(t('list.alerts.providerKeySaveFailed', { provider: provider.name }), { type: 'error' });
  };

  const isThirdPartyVideoModel = (model: ModelDefinition) =>
    type === 'video' && VIDEO_THIRD_PARTY_PROVIDER_IDS.has(model.providerId);

  const primaryModels = models.filter((model) => !isThirdPartyVideoModel(model));
  const thirdPartyModels = models.filter(isThirdPartyVideoModel);

  const renderModelCard = (model: ModelDefinition) => (
    <ModelCard
      key={model.id}
      model={model}
      isExpanded={expandedModelId === model.id}
      isActive={activeModelId === model.id}
      hideApiKeyEditor={type === 'video' && VIDEO_THIRD_PARTY_PROVIDER_IDS.has(model.providerId)}
      onToggleExpand={() => handleToggleExpand(model.id)}
      onUpdate={(updates) => handleUpdateModel(model.id, updates)}
      onDelete={() => handleDeleteModel(model.id)}
      onSetActive={() => handleSetActiveModel(model.id)}
    />
  );

  const renderThirdPartyProviderGroup = (providerId: string) => {
    const provider = getProviderById(providerId);
    const providerModels = thirdPartyModels.filter((model) => model.providerId === providerId);
    if (!provider || providerModels.length === 0) return null;

    const hasProviderKey = Boolean(provider.apiKey?.trim());
    const draftValue = providerKeyDrafts[providerId] ?? provider.apiKey ?? '';

    return (
      <div key={providerId} className="space-y-3">
        <div className="rounded-xl border border-[var(--border-primary)] bg-[var(--bg-hover)]/45 overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-secondary)]/80 bg-[var(--bg-elevated)]/55">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[var(--accent-text)]" />
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">{provider.name}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      hasProviderKey
                        ? 'bg-[var(--accent-bg)] text-[var(--accent-text-hover)]'
                        : 'bg-[var(--warning-bg)] text-[var(--warning-text)]'
                    }`}
                  >
                    {hasProviderKey ? t('list.thirdParty.configuredKey') : t('list.thirdParty.missingKey')}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-tertiary)] mt-1">
                  {t('list.thirdParty.groupHint', { count: providerModels.length })}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] font-mono mt-1">{provider.baseUrl}</p>
              </div>
            </div>
          </div>

          <div className="px-4 py-3 space-y-3">
            <div>
              <label className="text-[11px] text-[var(--text-tertiary)] block mb-1.5">{t('list.thirdParty.sharedKeyLabel')}</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Key className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="password"
                    value={draftValue}
                    onChange={(e) => handleProviderKeyChange(providerId, e.target.value)}
                    placeholder={t('list.thirdParty.sharedKeyPlaceholder', { provider: provider.name })}
                    className="w-full bg-[var(--bg-primary)] border border-[var(--border-secondary)] rounded-lg pl-9 pr-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono"
                  />
                </div>
                <button
                  onClick={() => handleSaveProviderKey(providerId)}
                  className="px-3 py-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-on)] text-xs font-semibold hover:bg-[var(--accent-hover)] transition-colors inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {t('list.thirdParty.saveKey')}
                </button>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1.5 leading-relaxed">
                {t('list.thirdParty.sharedKeyHint', { provider: provider.name })}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2">{providerModels.map(renderModelCard)}</div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="mb-4">
        <p className="text-xs text-[var(--text-tertiary)]">{t(typeDescriptionKeys[type])}</p>
      </div>

      <div className="bg-[var(--accent-bg)] border border-[var(--accent-border)] rounded-lg p-3">
        <div className="flex items-center gap-2 mb-1">
          <CheckCircle className="w-4 h-4 text-[var(--accent-text)]" />
          <span className="text-xs font-bold text-[var(--accent-text-hover)]">{t('list.current.title')}</span>
        </div>
        {(() => {
          const activeModel = models.find((item) => item.id === activeModelId);
          const provider = activeModel ? getProviderById(activeModel.providerId) : null;
          return (
            <p className="text-[11px] text-[var(--text-secondary)]">
              <span className="font-medium">{activeModel?.name || t('list.current.none')}</span>
              {provider && (
                <span className="text-[var(--text-tertiary)] ml-2">
                  → {provider.name} ({provider.baseUrl})
                </span>
              )}
            </p>
          );
        })()}
      </div>

      <div className="bg-[var(--bg-hover)]/50 border border-[var(--border-secondary)] rounded-lg p-3 flex items-start gap-2">
        <Info className="w-4 h-4 text-[var(--text-tertiary)] flex-shrink-0 mt-0.5" />
        <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed">
          {t('list.info')}
        </p>
      </div>

      <div className="space-y-2">{primaryModels.map(renderModelCard)}</div>

      {type === 'video' && thirdPartyModels.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-3 px-1">
            <div className="h-px flex-1 bg-[var(--border-secondary)]/80" />
            <span className="text-[11px] font-semibold tracking-[0.16em] text-[var(--text-secondary)] uppercase">
              {t('list.thirdParty.title')}
            </span>
            <div className="h-px flex-1 bg-[var(--border-secondary)]/80" />
          </div>

          <div className="rounded-lg border border-dashed border-[var(--border-secondary)] bg-[var(--bg-hover)]/45 p-3 flex items-start gap-2">
            <Info className="w-4 h-4 text-[var(--text-tertiary)] flex-shrink-0 mt-0.5" />
            <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed">
              {t('list.thirdParty.description')}
            </p>
          </div>

          <div className="space-y-5">
            {VIDEO_THIRD_PARTY_PROVIDER_ORDER.map(renderThirdPartyProviderGroup)}
          </div>
        </div>
      )}

      <button
        onClick={handleCustomModelClick}
        className="w-full py-3 border border-dashed border-[var(--border-secondary)] rounded-lg text-xs text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:border-[var(--border-secondary)] transition-colors flex items-center justify-center gap-2"
      >
        <Plus className="w-4 h-4" />
        {t('list.addCustomModel')}
      </button>
    </div>
  );
};

export default ModelList;
