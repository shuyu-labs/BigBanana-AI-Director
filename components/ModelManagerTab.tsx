import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  Server, 
  MessageSquare, 
  Image, 
  Video, 
  Plus, 
  Trash2, 
  Edit2, 
  Check, 
  X, 
  ExternalLink,
  Sparkles,
  Gift
} from 'lucide-react';
import { useAlert } from './GlobalAlert';
import { 
  ModelProvider, 
  ModelConfig, 
  AspectRatio, 
  VideoDuration 
} from '../core/types';
import {
  getModelManagerState,
  getProviders,
  getCurrentConfig,
  addProvider,
  updateProvider,
  deleteProvider,
  updateChatModelConfig,
  updateImageModelConfig,
  updateVideoModelConfig,
  setDefaultAspectRatio,
  setDefaultVideoDuration,
  AVAILABLE_CHAT_MODELS,
  AVAILABLE_IMAGE_MODELS,
  AVAILABLE_VIDEO_MODELS
} from '../services/modelConfigService';
import { USER_MANUAL_URL } from '../constants/links';
import {
  getSortedUniqueVideoDurations,
  isContinuousVideoDurationRange,
} from '../lib/videoDurationUtils';

interface ModelManagerTabProps {
  onConfigChange?: () => void;
}

const ModelManagerTab: React.FC<ModelManagerTabProps> = ({ onConfigChange }) => {
  const { t } = useTranslation(['modelConfig', 'common']);
  const tm = (key: string, options?: Record<string, unknown>) =>
    t(`modelConfig:${key}`, { defaultValue: key, ...options });
  const { showAlert } = useAlert();
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [config, setConfig] = useState<ModelConfig | null>(null);
  const [defaultAspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [defaultVideoDuration, setDuration] = useState<VideoDuration>(8);
  const selectedLegacyVideoModel = config
    ? AVAILABLE_VIDEO_MODELS.find((m) => m.value === config.videoModel.modelName)
    : undefined;
  const legacySupportedDurations = getSortedUniqueVideoDurations(
    selectedLegacyVideoModel?.supportedDurations || [4, 5, 6, 7, 8, 9, 10, 11, 12]
  ) as VideoDuration[];
  const isLegacyDurationRange = isContinuousVideoDurationRange(legacySupportedDurations);
  const displayedLegacyDuration = legacySupportedDurations.includes(defaultVideoDuration)
    ? defaultVideoDuration
    : (legacySupportedDurations.includes(8) ? 8 : legacySupportedDurations[0]);
  
  // 编辑状态
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: '', baseUrl: '', apiKey: '' });
  const [isAddingProvider, setIsAddingProvider] = useState(false);
  const [newProviderForm, setNewProviderForm] = useState({ name: '', baseUrl: '', apiKey: '' });

  // 加载配置
  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = () => {
    const state = getModelManagerState();
    setProviders(state.providers);
    setConfig(state.currentConfig);
    setAspectRatio(state.defaultAspectRatio);
    setDuration(state.defaultVideoDuration);
  };

  // 添加提供商
  const handleAddProvider = () => {
    if (!newProviderForm.name.trim() || !newProviderForm.baseUrl.trim()) return;
    
    addProvider({
      name: newProviderForm.name.trim(),
      baseUrl: newProviderForm.baseUrl.trim(),
      apiKey: newProviderForm.apiKey.trim() || undefined,
      isDefault: false
    });
    
    setNewProviderForm({ name: '', baseUrl: '', apiKey: '' });
    setIsAddingProvider(false);
    loadConfig();
    onConfigChange?.();
  };

  // 开始编辑提供商
  const handleStartEdit = (provider: ModelProvider) => {
    setEditingProviderId(provider.id);
    setEditForm({
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey || ''
    });
  };

  // 保存编辑
  const handleSaveEdit = (id: string) => {
    updateProvider(id, {
      name: editForm.name.trim(),
      baseUrl: editForm.baseUrl.trim(),
      apiKey: editForm.apiKey.trim() || undefined
    });
    setEditingProviderId(null);
    loadConfig();
    onConfigChange?.();
  };

  // 删除提供商
  const handleDeleteProvider = (id: string) => {
    showAlert(tm('legacyTab.providerDeleteConfirm'), {
      type: 'warning',
      showCancel: true,
      onConfirm: () => {
        deleteProvider(id);
        loadConfig();
        onConfigChange?.();
        showAlert(tm('legacyTab.providerDeleted'), { type: 'success' });
      }
    });
  };

  // 更新模型配置
  const handleChatModelChange = (modelName: string) => {
    updateChatModelConfig({ modelName });
    loadConfig();
    onConfigChange?.();
  };

  const handleVideoModelChange = (value: string, type: 'sora' | 'veo') => {
    const nextModel = AVAILABLE_VIDEO_MODELS.find((model) => model.value === value);
    const nextDurations = nextModel?.supportedDurations || legacySupportedDurations;
    const nextDuration = nextDurations.includes(defaultVideoDuration)
      ? defaultVideoDuration
      : (nextDurations.includes(8) ? 8 : nextDurations[0]);

    updateVideoModelConfig({ modelName: value, type });
    setDefaultVideoDuration(nextDuration);
    loadConfig();
    onConfigChange?.();
  };

  const handleAspectRatioChange = (ratio: AspectRatio) => {
    setDefaultAspectRatio(ratio);
    setAspectRatio(ratio);
    onConfigChange?.();
  };

  const handleDurationChange = (duration: VideoDuration) => {
    setDefaultVideoDuration(duration);
    setDuration(duration);
    onConfigChange?.();
  };

  if (!config) return null;

  return (
    <div className="space-y-6">
      {/* 折扣广告卡片 */}
      <div className="bg-[var(--accent-bg)] border border-[var(--accent-border)] rounded-xl p-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-[var(--accent)] flex items-center justify-center flex-shrink-0">
            <Gift className="w-6 h-6 text-[var(--text-primary)]" />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-bold text-[var(--text-primary)] mb-1 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--warning-text)]" />
              {tm('global.promo.title')}
            </h3>
            <p className="text-xs text-[var(--text-tertiary)] mb-3 leading-relaxed">
              {tm('global.promo.description')}
            </p>
            <div className="flex items-center gap-3">
              <a 
                href="https://api.antsk.cn" 
                target="_blank" 
                rel="noreferrer"
                className="px-4 py-2 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] text-xs font-bold rounded-lg hover:bg-[var(--btn-primary-hover)] transition-colors inline-flex items-center gap-1.5"
              >
                {tm('global.promo.buy')}
                <ExternalLink className="w-3 h-3" />
              </a>
              <a 
                href={USER_MANUAL_URL}
                target="_blank" 
                rel="noreferrer"
                className="px-4 py-2 bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-bold rounded-lg hover:bg-[var(--border-secondary)] transition-colors inline-flex items-center gap-1.5"
              >
                {tm('global.promo.tutorial')}
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* 提供商列表 */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest flex items-center gap-2">
            <Server className="w-3.5 h-3.5" />
            {tm('form.provider.label')}
          </label>
          {!isAddingProvider && (
            <button
              onClick={() => setIsAddingProvider(true)}
              className="text-[11px] text-[var(--accent-text)] hover:text-[var(--accent-text-hover)] flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              {tm('form.provider.addNew')}
            </button>
          )}
        </div>

        <div className="space-y-2">
          {/* 添加新提供商表单 */}
          {isAddingProvider && (
            <div className="bg-[var(--bg-elevated)]/50 border border-[var(--border-secondary)] rounded-lg p-3 space-y-2">
              <input
                type="text"
                placeholder={tm('legacyTab.providerNamePlaceholder')}
                value={newProviderForm.name}
                onChange={(e) => setNewProviderForm({ ...newProviderForm, name: e.target.value })}
                className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-primary)] px-3 py-2 text-xs rounded focus:border-[var(--accent)] focus:outline-none"
              />
              <input
                type="text"
                placeholder={tm('legacyTab.providerBaseUrlPlaceholder')}
                value={newProviderForm.baseUrl}
                onChange={(e) => setNewProviderForm({ ...newProviderForm, baseUrl: e.target.value })}
                className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-primary)] px-3 py-2 text-xs rounded focus:border-[var(--accent)] focus:outline-none font-mono"
              />
              <input
                type="password"
                placeholder={tm('legacyTab.providerApiKeyPlaceholder')}
                value={newProviderForm.apiKey}
                onChange={(e) => setNewProviderForm({ ...newProviderForm, apiKey: e.target.value })}
                className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-primary)] px-3 py-2 text-xs rounded focus:border-[var(--accent)] focus:outline-none font-mono"
              />
              <div className="flex gap-2">
                <button
                  onClick={handleAddProvider}
                  disabled={!newProviderForm.name.trim() || !newProviderForm.baseUrl.trim()}
                  className="flex-1 py-2 bg-[var(--accent)] text-[var(--accent-on)] text-xs rounded hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1"
                >
                  <Check className="w-3 h-3" />
                  {tm('legacyTab.addProviderConfirm')}
                </button>
                <button
                  onClick={() => {
                    setIsAddingProvider(false);
                    setNewProviderForm({ name: '', baseUrl: '', apiKey: '' });
                  }}
                  className="px-4 py-2 bg-[var(--bg-hover)] text-[var(--text-tertiary)] text-xs rounded hover:bg-[var(--border-secondary)]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {/* 提供商列表 */}
          {providers.map((provider) => (
            <div 
              key={provider.id}
              className={`bg-[var(--bg-elevated)]/50 border rounded-lg p-3 ${
                provider.isDefault ? 'border-[var(--accent-border)]' : 'border-[var(--border-primary)]'
              }`}
            >
              {editingProviderId === provider.id ? (
                // 编辑模式
                <div className="space-y-2">
                  <input
                    type="text"
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-primary)] px-3 py-2 text-xs rounded focus:border-[var(--accent)] focus:outline-none"
                    disabled={provider.isBuiltIn}
                  />
                  <input
                    type="text"
                    value={editForm.baseUrl}
                    onChange={(e) => setEditForm({ ...editForm, baseUrl: e.target.value })}
                    className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-primary)] px-3 py-2 text-xs rounded focus:border-[var(--accent)] focus:outline-none font-mono"
                    disabled={provider.isBuiltIn}
                  />
                  <input
                    type="password"
                    placeholder={tm('legacyTab.editProviderApiKeyPlaceholder')}
                    value={editForm.apiKey}
                    onChange={(e) => setEditForm({ ...editForm, apiKey: e.target.value })}
                    className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-primary)] px-3 py-2 text-xs rounded focus:border-[var(--accent)] focus:outline-none font-mono"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleSaveEdit(provider.id)}
                      className="flex-1 py-2 bg-[var(--accent)] text-[var(--accent-on)] text-xs rounded hover:bg-[var(--accent-hover)] flex items-center justify-center gap-1"
                    >
                      <Check className="w-3 h-3" />
                      {t('common:actions.save')}
                    </button>
                    <button
                      onClick={() => setEditingProviderId(null)}
                      className="px-4 py-2 bg-[var(--bg-hover)] text-[var(--text-tertiary)] text-xs rounded hover:bg-[var(--border-secondary)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ) : (
                // 显示模式
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)]">{provider.name}</span>
                      {provider.isDefault && (
                        <span className="px-1.5 py-0.5 bg-[var(--accent-bg)] text-[var(--accent-text)] text-[11px] rounded">{tm('legacyTab.defaultBadge')}</span>
                      )}
                      {provider.isBuiltIn && (
                        <span className="px-1.5 py-0.5 bg-[var(--border-secondary)] text-[var(--text-tertiary)] text-[11px] rounded">{tm('card.badges.builtIn')}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-tertiary)] font-mono mt-0.5">{provider.baseUrl}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleStartEdit(provider)}
                      className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {!provider.isBuiltIn && (
                      <button
                        onClick={() => handleDeleteProvider(provider.id)}
                        className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--error-text)] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 模型选择 */}
      <div className="grid grid-cols-1 gap-4">
        {/* 对话模型 */}
        <div>
          <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest mb-2 flex items-center gap-2">
            <MessageSquare className="w-3.5 h-3.5" />
            {tm('tabs.chat')}
          </label>
          <select
            value={config.chatModel.modelName}
            onChange={(e) => handleChatModelChange(e.target.value)}
            className="w-full bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] px-3 py-2.5 text-xs rounded-lg focus:border-[var(--accent)] focus:outline-none"
          >
            {AVAILABLE_CHAT_MODELS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.name} - {m.description}
              </option>
            ))}
          </select>
        </div>

        {/* 视频模型 */}
        <div>
          <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest mb-2 flex items-center gap-2">
            <Video className="w-3.5 h-3.5" />
            {tm('tabs.video')}
          </label>
          <select
            value={`${config.videoModel.type}:${config.videoModel.modelName}`}
            onChange={(e) => {
              const [type, value] = e.target.value.split(':');
              handleVideoModelChange(value, type as 'sora' | 'veo');
            }}
            className="w-full bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-primary)] px-3 py-2.5 text-xs rounded-lg focus:border-[var(--accent)] focus:outline-none"
          >
            {AVAILABLE_VIDEO_MODELS.map((m) => (
              <option key={m.value} value={`${m.type}:${m.value}`}>
                {m.name} - {m.description}{m.priceHint ? ` | ${t('common:modelSelector.priceLabel')}: ${m.priceHint}` : ''}
              </option>
            ))}
          </select>
          {selectedLegacyVideoModel?.priceHint && (
            <p className="mt-2 text-[11px] text-[var(--warning-text)]">
              {t('common:modelSelector.priceHint')}: {selectedLegacyVideoModel.priceHint}
            </p>
          )}
        </div>
      </div>

      {/* 默认设置 */}
      <div className="pt-4 border-t border-[var(--border-subtle)]">
        <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest mb-3 block">
          {tm('legacyTab.defaultGenerationSettings')}
        </label>
        
        <div className="grid grid-cols-2 gap-4">
          {/* 默认横竖屏 */}
          <div>
            <label className="text-[11px] text-[var(--text-muted)] mb-1.5 block">{tm('card.fields.defaultAspectRatio')}</label>
            <div className="flex gap-1">
              {(['16:9', '9:16'] as AspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  onClick={() => handleAspectRatioChange(ratio)}
                  className={`flex-1 py-2 text-xs rounded transition-colors ${
                    defaultAspectRatio === ratio
                      ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                      : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
                  }`}
                >
                  {ratio === '16:9' ? t('common:aspectRatio.horizontal') : t('common:aspectRatio.vertical')}
                </button>
              ))}
            </div>
          </div>

          {/* 默认时长 */}
          <div>
            <label className="text-[11px] text-[var(--text-muted)] mb-1.5 block">{tm('card.fields.defaultDuration')}</label>
            {isLegacyDurationRange ? (
              <div className="flex items-center gap-2">
                <span className="w-4 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
                  {legacySupportedDurations[0]}
                </span>
                <input
                  type="range"
                  min={legacySupportedDurations[0]}
                  max={legacySupportedDurations[legacySupportedDurations.length - 1]}
                  step={1}
                  value={displayedLegacyDuration}
                  onChange={(event) => handleDurationChange(Number(event.target.value) as VideoDuration)}
                  className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
                  aria-label={tm('card.fields.defaultDuration')}
                />
                <span className="min-w-[42px] shrink-0 whitespace-nowrap rounded border border-[var(--accent-border)] bg-[var(--accent-bg)] px-1.5 py-0.5 text-center text-[11px] font-semibold leading-none tabular-nums text-[var(--text-primary)]">
                  {displayedLegacyDuration}{t('common:duration.secondsSuffix')}
                </span>
                <span className="w-4 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {legacySupportedDurations[legacySupportedDurations.length - 1]}
                </span>
              </div>
            ) : (
              <div className="flex gap-1">
                {legacySupportedDurations.map((duration) => (
                  <button
                    key={duration}
                    onClick={() => handleDurationChange(duration)}
                    className={`flex-1 py-2 text-xs rounded transition-colors ${
                      displayedLegacyDuration === duration
                        ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                        : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
                    }`}
                  >
                    {duration}{t('common:duration.secondsSuffix')}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModelManagerTab;
