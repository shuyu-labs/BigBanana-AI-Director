import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronUp,
  Trash2,
  ToggleLeft,
  ToggleRight,
  CheckCircle,
  Circle,
} from 'lucide-react';
import {
  ModelDefinition,
  ChatModelParams,
  ImageModelParams,
  VideoModelParams,
  AudioModelParams,
  AspectRatio,
  VideoDuration,
} from '../../types/model';
import {
  getProviderById,
  requiresDedicatedApiKeyForModel,
  usesGlobalApiKeyOnlyForModel,
} from '../../services/modelRegistry';
import {
  getSortedUniqueVideoDurations,
  isContinuousVideoDurationRange,
} from '../../lib/videoDurationUtils';
import { shouldOmitChatTemperature } from '../../services/modelIdUtils';

interface ModelCardProps {
  model: ModelDefinition;
  isExpanded: boolean;
  isActive: boolean;
  hideApiKeyEditor?: boolean;
  onToggleExpand: () => void;
  onUpdate: (updates: Partial<ModelDefinition>) => void;
  onDelete: () => void;
  onSetActive: () => void;
}

const ModelCard: React.FC<ModelCardProps> = ({
  model,
  isExpanded,
  isActive,
  hideApiKeyEditor = false,
  onToggleExpand,
  onUpdate,
  onDelete,
  onSetActive,
}) => {
  const { t } = useTranslation(['modelConfig', 'common']);
  const [editParams, setEditParams] = useState<any>(model.params);
  const [editApiKey, setEditApiKey] = useState<string>(model.apiKey || '');
  const provider = getProviderById(model.providerId);
  const requiresDedicatedApiKey = requiresDedicatedApiKeyForModel(model);
  const usesGlobalApiKeyOnly = usesGlobalApiKeyOnlyForModel(model);
  const modelHasApiKey = Boolean(model.apiKey?.trim());
  const providerHasApiKey = Boolean(provider?.apiKey?.trim());
  const isMissingDedicatedKey = requiresDedicatedApiKey && !modelHasApiKey && !providerHasApiKey;
  const providerBadgeLabel = provider?.name || t('card.badges.builtIn');
  const localizedDescription = model.description
    ? t(`common:models.descriptions.${model.id}`, { defaultValue: model.description })
    : '';
  const localizedPriceHint = model.priceHint
    ? t(`common:models.priceHints.${model.id}`, { defaultValue: model.priceHint })
    : '';

  const handleParamChange = (key: string, value: any) => {
    const newParams = { ...editParams, [key]: value };
    setEditParams(newParams);
    onUpdate({ params: newParams } as any);
  };

  const handleToggleEnabled = () => {
    onUpdate({ isEnabled: !model.isEnabled });
  };

  const handleApiKeyChange = (value: string) => {
    setEditApiKey(value);
    onUpdate({ apiKey: value.trim() || undefined });
  };

  const getAspectRatioLabel = (ratio: AspectRatio): string => t(`card.aspectRatios.${ratio}`);

  const getVideoModeLabel = (): string => {
    if (editParams.mode === 'sync') {
      return t('card.modeValues.sync');
    }
    if ((model.endpoint || '').includes('/ent/v2/')) {
      return t('card.modeValues.asyncVidu');
    }
    if ((model.endpoint || '').includes('/contents/generations/tasks')) {
      return t('card.modeValues.asyncVolcengine');
    }
    return t('card.modeValues.asyncSora');
  };

  const renderChatParams = (params: ChatModelParams) => (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('card.fields.temperature')}</label>
        <input
          type="number"
          min="0"
          max="2"
          step="0.1"
          value={shouldOmitChatTemperature(model.apiModel || model.id) ? 1 : editParams.temperature}
          disabled={shouldOmitChatTemperature(model.apiModel || model.id)}
          onChange={(e) => handleParamChange('temperature', parseFloat(e.target.value))}
          className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] disabled:opacity-60"
        />
        {shouldOmitChatTemperature(model.apiModel || model.id) && (
          <p className="text-[11px] text-[var(--text-muted)] mt-1">{t('card.fields.gpt6TemperatureHint')}</p>
        )}
      </div>
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('card.fields.maxTokens')}</label>
        <input
          type="number"
          min="1"
          max="128000"
          value={editParams.maxTokens ?? ''}
          onChange={(e) => {
            const value = e.target.value;
            handleParamChange('maxTokens', value === '' ? undefined : parseInt(value, 10));
          }}
          placeholder={t('card.fields.maxTokensPlaceholder')}
          className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)]"
        />
        <p className="text-[11px] text-[var(--text-muted)] mt-1">{t('card.fields.maxTokensHint')}</p>
      </div>
    </div>
  );

  const renderImageParams = (params: ImageModelParams) => (
    <div className="space-y-3">
      <div className="text-[11px] text-[var(--text-muted)]">
        {t('card.fields.protocol')}: {params.apiFormat === 'openai' ? 'OpenAI Images' : 'Gemini GenerateContent'}
      </div>
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('card.fields.defaultAspectRatio')}</label>
        <div className="flex gap-2">
          {(params.supportedAspectRatios || ['16:9', '9:16']).map((ratio) => (
            <button
              key={ratio}
              onClick={() => handleParamChange('defaultAspectRatio', ratio)}
              className={`px-3 py-1.5 text-xs rounded transition-colors ${
                editParams.defaultAspectRatio === ratio
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              {getAspectRatioLabel(ratio)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const renderVideoParams = (_params: VideoModelParams) => (
    <div className="space-y-4">
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('card.fields.defaultAspectRatio')}</label>
        <div className="flex gap-2">
          {editParams.supportedAspectRatios.map((ratio: AspectRatio) => (
            <button
              key={ratio}
              onClick={() => handleParamChange('defaultAspectRatio', ratio)}
              className={`px-3 py-1.5 text-xs rounded transition-colors ${
                editParams.defaultAspectRatio === ratio
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              {getAspectRatioLabel(ratio)}
            </button>
          ))}
        </div>
      </div>
      {editParams.supportedDurations.length > 1 && (
        <div>
          <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('card.fields.defaultDuration')}</label>
          {(() => {
            const durations = getSortedUniqueVideoDurations(
              editParams.supportedDurations as VideoDuration[]
            );
            const usesSlider = isContinuousVideoDurationRange(durations);

            return usesSlider ? (
              <div className="flex items-center gap-2">
                <span className="w-4 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
                  {durations[0]}
                </span>
                <input
                  type="range"
                  min={durations[0]}
                  max={durations[durations.length - 1]}
                  step={1}
                  value={editParams.defaultDuration}
                  onChange={(event) =>
                    handleParamChange('defaultDuration', Number(event.target.value) as VideoDuration)
                  }
                  className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
                  aria-label={t('card.fields.defaultDuration')}
                />
                <span className="min-w-[42px] shrink-0 whitespace-nowrap rounded border border-[var(--accent-border)] bg-[var(--accent-bg)] px-1.5 py-0.5 text-center text-[11px] font-semibold leading-none tabular-nums text-[var(--text-primary)]">
                  {t('card.durationSeconds', { value: editParams.defaultDuration })}
                </span>
                <span className="w-4 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {durations[durations.length - 1]}
                </span>
              </div>
            ) : (
              <div className="flex gap-2">
                {durations.map((duration) => (
                  <button
                    key={duration}
                    onClick={() => handleParamChange('defaultDuration', duration)}
                    className={`px-3 py-1.5 text-xs rounded transition-colors ${
                      editParams.defaultDuration === duration
                        ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                        : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
                    }`}
                  >
                    {t('card.durationSeconds', { value: duration })}
                  </button>
                ))}
              </div>
            );
          })()}
        </div>
      )}
      <div className="text-[11px] text-[var(--text-muted)]">
        {t('card.fields.mode')}:
        {getVideoModeLabel()}
      </div>
    </div>
  );

  const renderAudioParams = (params: AudioModelParams) => (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('card.fields.defaultVoice')}</label>
        <input
          type="text"
          value={editParams.defaultVoice || params.defaultVoice}
          onChange={(e) => handleParamChange('defaultVoice', e.target.value)}
          className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)]"
          placeholder="alloy"
        />
      </div>
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('card.fields.outputFormat')}</label>
        <select
          value={editParams.outputFormat || params.outputFormat}
          onChange={(e) => handleParamChange('outputFormat', e.target.value)}
          className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)]"
        >
          <option value="wav">wav</option>
          <option value="mp3">mp3</option>
        </select>
      </div>
    </div>
  );

  const apiModelLabel = model.apiModel || model.id;

  return (
    <div
      className={`bg-[var(--bg-elevated)]/50 border rounded-lg overflow-hidden transition-all ${
        isActive ? 'border-[var(--accent-border)] bg-[var(--accent-bg)]' : 'border-[var(--border-primary)]'
      } ${!model.isEnabled ? 'opacity-60' : ''}`}
    >
      <div className="p-4 flex items-center justify-between">
        <div className="flex items-center gap-3 flex-1">
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-[var(--text-primary)]">{model.name}</span>
              {model.isBuiltIn && (
                <span
                  className={`px-1.5 py-0.5 text-[11px] rounded ${
                    requiresDedicatedApiKey
                      ? 'bg-[var(--warning-bg)] text-[var(--warning-text)]'
                      : 'bg-[var(--border-secondary)] text-[var(--text-tertiary)]'
                  }`}
                >
                  {requiresDedicatedApiKey ? providerBadgeLabel : t('card.badges.builtIn')}
                </span>
              )}
            </div>
            <div className="mt-0.5 space-y-0.5">
              <p className="text-[11px] text-[var(--text-tertiary)]">
                {t('card.fields.apiModel')}: {apiModelLabel}
                {model.id !== apiModelLabel && ` · ${t('card.fields.internalId')}: ${model.id}`}
                {model.endpoint && ` · ${model.endpoint}`}
                {localizedDescription && ` · ${localizedDescription}`}
              </p>
              {localizedPriceHint && (
                <p className="text-[11px] text-[var(--warning-text)]">
                  {t('card.fields.priceHint')}: {localizedPriceHint}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {model.isEnabled && !isActive && (
            <button
              onClick={onSetActive}
              className="px-2.5 py-1 bg-[var(--accent)] text-[var(--accent-on)] text-[11px] font-bold rounded hover:bg-[var(--accent-hover)] transition-colors flex items-center gap-1"
              title={t('card.actions.useThisModel')}
            >
              <Circle className="w-3 h-3" />
              {t('card.actions.use')}
            </button>
          )}

          {isActive && (
            <span className="px-2.5 py-1 bg-[var(--accent-bg)] text-[var(--accent-text-hover)] text-[11px] font-bold rounded flex items-center gap-1">
              <CheckCircle className="w-3 h-3" />
              {t('card.actions.current')}
            </span>
          )}

          <button
            onClick={handleToggleEnabled}
            className="text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors"
            title={model.isEnabled ? t('card.actions.disable') : t('card.actions.enable')}
          >
            {model.isEnabled ? (
              <ToggleRight className="w-5 h-5 text-[var(--accent-text)]" />
            ) : (
              <ToggleLeft className="w-5 h-5" />
            )}
          </button>

          {!model.isBuiltIn && (
            <button
              onClick={onDelete}
              className="text-[var(--text-tertiary)] hover:text-[var(--error-text)] transition-colors"
              title={t('card.actions.delete')}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <button aria-label={isExpanded ? t('collapse', { defaultValue: '收起' }) : t('expand', { defaultValue: '展开' })}
            onClick={onToggleExpand}
            className="text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors"
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="px-4 pb-4 pt-0 border-t border-[var(--border-primary)]">
          <div className="pt-4 space-y-4">
            {!usesGlobalApiKeyOnly && (
              !hideApiKeyEditor ? (
                <div>
                  <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">
                    {requiresDedicatedApiKey ? t('card.apiKey.dedicatedLabel') : t('card.apiKey.globalLabel')}
                  </label>
                  {requiresDedicatedApiKey && (
                    <p className="text-[11px] text-[var(--warning-text)] mb-1">
                      {t('card.apiKey.dedicatedWarning', { provider: providerBadgeLabel })}
                    </p>
                  )}
                  <input
                    type="password"
                    value={editApiKey}
                    onChange={(e) => handleApiKeyChange(e.target.value)}
                    placeholder={requiresDedicatedApiKey ? t('card.apiKey.dedicatedPlaceholder') : t('card.apiKey.globalPlaceholder')}
                    className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono"
                  />
                  {isMissingDedicatedKey && (
                    <p className="text-[11px] text-[var(--error-text)] mt-1">
                      {t('card.apiKey.missingDedicatedKey', { provider: providerBadgeLabel })}
                    </p>
                  )}
                  {model.apiKey && (
                    <p className="text-[11px] text-[var(--success)] mt-1">{t('card.apiKey.configuredModelKey')}</p>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-hover)]/55 px-3 py-2.5">
                  <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                    {t('card.apiKey.sharedTitle', { provider: providerBadgeLabel })}
                  </p>
                  <p className="text-[11px] text-[var(--text-tertiary)] mt-1 leading-relaxed">
                    {t('card.apiKey.sharedHint')}
                  </p>
                  {isMissingDedicatedKey && (
                    <p className="text-[11px] text-[var(--error-text)] mt-1.5">
                      {t('card.apiKey.sharedMissing', { provider: providerBadgeLabel })}
                    </p>
                  )}
                  {providerHasApiKey && (
                    <p className="text-[11px] text-[var(--success)] mt-1.5">{t('card.apiKey.sharedConfigured')}</p>
                  )}
                </div>
              )
            )}

            {model.type === 'chat' && renderChatParams(model.params)}
            {model.type === 'image' && renderImageParams(model.params)}
            {model.type === 'video' && renderVideoParams(model.params)}
            {model.type === 'audio' && renderAudioParams(model.params)}
          </div>
        </div>
      )}
    </div>
  );
};

export default ModelCard;
