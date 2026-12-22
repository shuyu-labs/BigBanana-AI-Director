/**
 * 模型选择器组件
 * 用于在各功能模块中选择要使用的模型
 */

import React from 'react';
import { Cpu, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { 
  ModelType, 
  ModelDefinition,
  ChatModelDefinition,
  ImageModelDefinition,
  VideoModelDefinition,
  AudioModelDefinition,
} from '../types/model';
import {
  getChatModels,
  getImageModels,
  getSelectableVideoModels,
  getAudioModels,
} from '../services/modelRegistry';

interface ModelSelectorProps {
  type: ModelType;
  value: string;
  onChange: (modelId: string) => void;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
}

const ModelSelector: React.FC<ModelSelectorProps> = ({
  type,
  value,
  onChange,
  disabled = false,
  compact = false,
  label,
}) => {
  const { t } = useTranslation('common');

  const getModelDescription = (model?: ModelDefinition): string => {
    if (!model?.description) {
      return '';
    }

    if (!model.isBuiltIn) {
      return model.description;
    }

    return t(`models.descriptions.${model.id}`, { defaultValue: model.description });
  };

  const getPriceHint = (model?: ModelDefinition): string => {
    if (!model?.priceHint) {
      return '';
    }

    if (!model.isBuiltIn) {
      return model.priceHint;
    }

    return t(`models.priceHints.${model.id}`, { defaultValue: model.priceHint });
  };

  // 获取对应类型的模型列表（仅启用的模型）
  const getModels = (): ModelDefinition[] => {
    let models: ModelDefinition[] = [];
    switch (type) {
      case 'chat':
        models = getChatModels();
        break;
      case 'image':
        models = getImageModels();
        break;
      case 'video':
        models = getSelectableVideoModels();
        break;
      case 'audio':
        models = getAudioModels();
        break;
    }
    return models.filter(m => m.isEnabled);
  };

  const models = getModels();
  const selectedModel = models.find(m => m.id === value);

  if (compact) {
    return (
      <div className="relative">
        <select
          aria-label={label || t('modelSelector.label', { defaultValue: '选择模型' })}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="appearance-none bg-[var(--bg-hover)] border border-[var(--border-secondary)] text-[var(--text-primary)] text-xs rounded px-3 py-1.5 pr-7 focus:border-[var(--accent)] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </select>
        <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-[var(--text-tertiary)] pointer-events-none" />
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {label && (
        <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest flex items-center gap-1">
          <Cpu className="w-3 h-3" />
          {label}
        </label>
      )}
      <div className="relative">
        <select
          aria-label={label || t('modelSelector.label', { defaultValue: '选择模型' })}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full appearance-none bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs rounded-lg px-3 py-2.5 pr-8 focus:border-[var(--accent)] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
              {getModelDescription(model) ? ` - ${getModelDescription(model)}` : ''}
              {getPriceHint(model) ? ` | ${t('modelSelector.priceLabel')}: ${getPriceHint(model)}` : ''}
            </option>
          ))}
        </select>
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)] pointer-events-none" />
      </div>
      {selectedModel && !compact && (
        <div className="space-y-0.5">
          <p className="text-[11px] text-[var(--text-muted)]">
            ID: {selectedModel.id}
          </p>
          {getPriceHint(selectedModel) && (
            <p className="text-[11px] text-[var(--warning-text)]">
              {t('modelSelector.priceHint')}: {getPriceHint(selectedModel)}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default ModelSelector;

/**
 * 视频模型选择器（带 Sora/Veo 模式显示）
 */
export const VideoModelSelector: React.FC<{
  value: string;
  onChange: (modelId: string) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const { t } = useTranslation('common');
  const models = getSelectableVideoModels();
  const selectedModel = models.find(m => m.id === value) as VideoModelDefinition | undefined;

  const getPriceHint = (model?: VideoModelDefinition): string => {
    if (!model?.priceHint) {
      return '';
    }

    if (!model.isBuiltIn) {
      return model.priceHint;
    }

    return t(`models.priceHints.${model.id}`, { defaultValue: model.priceHint });
  };
  
  return (
    <div className="space-y-1">
      <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
        {t('modelSelector.videoModel')}
      </label>
      <div className="relative">
        <select
          aria-label={t('modelSelector.videoModel')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full appearance-none bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs rounded-lg px-3 py-2.5 pr-8 focus:border-[var(--accent)] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {models.map((model) => {
            const videoModel = model as VideoModelDefinition;
            const modeLabel = videoModel.params.mode === 'async' ? t('modelSelector.async') : t('modelSelector.sync');
            return (
              <option key={model.id} value={model.id}>
                {model.name} ({modeLabel})
              </option>
            );
          })}
        </select>
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)] pointer-events-none" />
      </div>
      {selectedModel && (
        <div className="space-y-0.5">
          <p className="text-[11px] text-[var(--text-muted)]">
            {t('modelSelector.mode')}: {selectedModel.params.mode === 'async' ? t('modelSelector.asyncDescription') : t('modelSelector.syncDescription')}
            {selectedModel.params.supportedDurations.length > 1 && 
              ` · ${t('modelSelector.supportedDurations')}: ${selectedModel.params.supportedDurations.join('/')}s`
            }
          </p>
          {getPriceHint(selectedModel) && (
            <p className="text-[11px] text-[var(--warning-text)]">
              {t('modelSelector.priceHint')}: {getPriceHint(selectedModel)}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * 配音模型选择器
 */
export const AudioModelSelector: React.FC<{
  value: string;
  onChange: (modelId: string) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const { t } = useTranslation('common');
  const models = getAudioModels().filter(m => m.isEnabled);
  const selectedModel = models.find(m => m.id === value) as AudioModelDefinition | undefined;

  return (
    <div className="space-y-1">
      <label className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest">
        {t('modelSelector.audioModel')}
      </label>
      <div className="relative">
        <select
          aria-label={t('modelSelector.audioModel')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full appearance-none bg-[var(--bg-surface)] border border-[var(--border-primary)] text-[var(--text-primary)] text-xs rounded-lg px-3 py-2.5 pr-8 focus:border-[var(--accent)] focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </select>
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)] pointer-events-none" />
      </div>
      {selectedModel && (
        <p className="text-[11px] text-[var(--text-muted)]">
          {t('modelSelector.defaultVoice')}: {selectedModel.params.defaultVoice} · {t('modelSelector.outputFormat')}: {selectedModel.params.outputFormat}
        </p>
      )}
    </div>
  );
};
