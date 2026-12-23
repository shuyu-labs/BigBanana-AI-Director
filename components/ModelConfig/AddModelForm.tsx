/**
 * 添加模型表单组件
 * 支持自定义提供商和 endpoint
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, X } from 'lucide-react';
import {
  ModelType, 
  ModelDefinition,
  ImageApiFormat,
  AudioOutputFormat,
  ChatModelParams,
  ImageModelParams,
  VideoModelParams,
  AudioModelParams,
  DEFAULT_CHAT_PARAMS,
  DEFAULT_IMAGE_PARAMS,
  DEFAULT_IMAGE_PARAMS_OPENAI,
  DEFAULT_VIDEO_PARAMS_SORA,
  DEFAULT_VIDEO_PARAMS_BACH,
  DEFAULT_VIDEO_PARAMS_VEO,
  DEFAULT_VIDEO_PARAMS_MUSE_2,
  DEFAULT_VIDEO_PARAMS_KLING_4_5,
  DEFAULT_VIDEO_PARAMS_GEMINI_OMNI,
  DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE,
  DEFAULT_VIDEO_PARAMS_VIDU_Q2_PRO,
  DEFAULT_VIDEO_PARAMS_VIDU_Q3_THIRD_PARTY,
  DEFAULT_VIDEO_PARAMS_VIDU_Q4,
  DEFAULT_AUDIO_PARAMS,
} from '../../types/model';
import { getProviders, addProvider } from '../../services/modelRegistry';
import { useAlert } from '../GlobalAlert';
import {
  isGeminiOmniVideoModelId,
  isBachReferenceVideoModelId,
  isKling45VideoModelId,
  isMuseVideoModelId,
  isViduQ2VideoModelId,
  isViduQ4VideoModelId,
  isViduVideoModelId,
} from '../../services/videoModelCapabilities';

interface AddModelFormProps {
  type: ModelType;
  onSave: (model: Omit<ModelDefinition, 'id' | 'isBuiltIn'>) => void;
  onCancel: () => void;
}

const AddModelForm: React.FC<AddModelFormProps> = ({ type, onSave, onCancel }) => {
  const { t } = useTranslation('modelConfig');
  const existingProviders = getProviders();
  const { showAlert } = useAlert();
  
  const [name, setName] = useState('');
  const [apiModel, setApiModel] = useState('');
  const [description, setDescription] = useState('');
  const [priceHint, setPriceHint] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [imageApiFormat, setImageApiFormat] = useState<ImageApiFormat>('gemini');
  const [videoMode, setVideoMode] = useState<'sync' | 'async' | 'task' | 'vidu-openai'>('sync');
  const [audioVoice, setAudioVoice] = useState<string>(DEFAULT_AUDIO_PARAMS.defaultVoice);
  const [audioOutputFormat, setAudioOutputFormat] = useState<AudioOutputFormat>(DEFAULT_AUDIO_PARAMS.outputFormat);
  
  // 提供商配置
  const [providerMode, setProviderMode] = useState<'existing' | 'custom'>('existing');
  const [selectedProviderId, setSelectedProviderId] = useState(existingProviders[0]?.id || 'antsk');
  const [customProviderName, setCustomProviderName] = useState('');
  const [customProviderBaseUrl, setCustomProviderBaseUrl] = useState('');
  const [customProviderApiKey, setCustomProviderApiKey] = useState('');
  
  useEffect(() => {
    if (type !== 'video' || providerMode !== 'existing' || videoMode !== 'task') return;
    const volcengineProvider = existingProviders.find(
      p => p.id === 'volcengine' || p.baseUrl.toLowerCase().includes('volces.com')
    );
    if (volcengineProvider) {
      setSelectedProviderId(volcengineProvider.id);
    }
  }, [type, videoMode, providerMode]);

  const handleSave = () => {
    if (!name.trim() || !apiModel.trim()) {
      showAlert(t('form.alerts.fillRequired'), { type: 'warning' });
      return;
    }

    // 处理提供商
    let providerId = selectedProviderId;
    
    if (providerMode === 'custom') {
      if (!customProviderName.trim() || !customProviderBaseUrl.trim()) {
        showAlert(t('form.alerts.fillCustomProvider'), { type: 'warning' });
        return;
      }
      const sanitizedBaseUrl = customProviderBaseUrl.trim().replace(/\/+$/, '');
      // 创建新提供商（包含 API Key）
      const newProvider = addProvider({
        name: customProviderName.trim(),
        baseUrl: sanitizedBaseUrl,
        apiKey: customProviderApiKey.trim() || undefined,
        isDefault: false,
      });
      providerId = newProvider.id;
    }

    // 根据模型类型设置默认参数
    let params: ChatModelParams | ImageModelParams | VideoModelParams | AudioModelParams;
    let resolvedEndpoint = endpoint.trim() || undefined;
    
    if (type === 'chat') {
      params = { ...DEFAULT_CHAT_PARAMS };
      if (!resolvedEndpoint) resolvedEndpoint = '/v1/chat/completions';
    } else if (type === 'image') {
      params =
        imageApiFormat === 'openai'
          ? { ...DEFAULT_IMAGE_PARAMS_OPENAI }
          : { ...DEFAULT_IMAGE_PARAMS };
      if (!resolvedEndpoint) {
        resolvedEndpoint =
          imageApiFormat === 'openai'
            ? '/v1/images/generations'
            : '/v1beta/models/{model}:generateContent';
      }
    } else if (type === 'video') {
      const normalizedApiModel = apiModel.trim().toLowerCase();
      const useViduOpenAiProfile =
        videoMode === 'vidu-openai' ||
        (videoMode === 'async' && isViduVideoModelId(normalizedApiModel));

      params =
        isBachReferenceVideoModelId(normalizedApiModel)
          ? { ...DEFAULT_VIDEO_PARAMS_BACH }
          : isMuseVideoModelId(normalizedApiModel)
          ? { ...DEFAULT_VIDEO_PARAMS_MUSE_2 }
          : isKling45VideoModelId(normalizedApiModel)
            ? { ...DEFAULT_VIDEO_PARAMS_KLING_4_5 }
          : isGeminiOmniVideoModelId(normalizedApiModel)
            ? { ...DEFAULT_VIDEO_PARAMS_GEMINI_OMNI }
          : videoMode === 'sync'
            ? { ...DEFAULT_VIDEO_PARAMS_VEO }
            : videoMode === 'task'
              ? { ...DEFAULT_VIDEO_PARAMS_DOUBAO_SEEDANCE }
              : useViduOpenAiProfile
                ? (isViduQ2VideoModelId(normalizedApiModel)
                    ? { ...DEFAULT_VIDEO_PARAMS_VIDU_Q2_PRO }
                    : isViduQ4VideoModelId(normalizedApiModel)
                      ? { ...DEFAULT_VIDEO_PARAMS_VIDU_Q4 }
                      : { ...DEFAULT_VIDEO_PARAMS_VIDU_Q3_THIRD_PARTY })
                : { ...DEFAULT_VIDEO_PARAMS_SORA };

      if (!resolvedEndpoint) {
        resolvedEndpoint =
          isBachReferenceVideoModelId(normalizedApiModel) ||
          isMuseVideoModelId(normalizedApiModel) ||
          isKling45VideoModelId(normalizedApiModel) ||
          isGeminiOmniVideoModelId(normalizedApiModel)
            ? '/v1/videos'
            : videoMode === 'sync'
            ? '/v1/chat/completions'
            : videoMode === 'task'
              ? '/api/v3/contents/generations/tasks'
              : '/v1/videos';
      }
    } else {
      params = {
        ...DEFAULT_AUDIO_PARAMS,
        defaultVoice: audioVoice.trim() || DEFAULT_AUDIO_PARAMS.defaultVoice,
        outputFormat: audioOutputFormat,
      };
      if (!resolvedEndpoint) {
        resolvedEndpoint = '/v1/chat/completions';
      }
    }

    const model: Omit<ModelDefinition, 'id' | 'isBuiltIn'> = {
      name: name.trim(),
      apiModel: apiModel.trim(),
      type,
      providerId,
      endpoint: resolvedEndpoint,
      description: description.trim() || undefined,
      priceHint: priceHint.trim() || undefined,
      apiKey: providerMode === 'existing' ? (apiKey.trim() || undefined) : undefined,
      isEnabled: true,
      params,
    } as any;

    onSave(model);
  };

  return (
    <div className="bg-[var(--bg-elevated)]/50 border border-[var(--border-secondary)] rounded-lg p-4 space-y-4">
      <h4 className="text-sm font-bold text-[var(--text-primary)]">{t('form.title')}</h4>
      
      {/* 基础信息 */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.name')}</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('form.fields.namePlaceholder')}
            className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </div>
        <div>
          <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.apiModel')}</label>
          <input
            type="text"
            value={apiModel}
            onChange={(e) => setApiModel(e.target.value)}
            placeholder={t('form.fields.apiModelPlaceholder')}
            className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono"
          />
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            {t('form.fields.apiModelHint')}
          </p>
        </div>
      </div>

      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.description')}</label>
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('form.fields.descriptionPlaceholder')}
          className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
        />
      </div>

      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.priceHint')}</label>
        <input
          type="text"
          value={priceHint}
          onChange={(e) => setPriceHint(e.target.value)}
          placeholder={t('form.fields.priceHintPlaceholder')}
          className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
        />
      </div>

      {/* 图片模型特有选项 */}
      {type === 'image' && (
        <div>
          <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.imageApiFormat')}</label>
          <div className="grid grid-cols-1 gap-2">
            <button
              onClick={() => setImageApiFormat('gemini')}
              className={`flex-1 py-2 text-xs rounded transition-colors ${
                imageApiFormat === 'gemini'
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              Gemini GenerateContent
            </button>
            <button
              onClick={() => setImageApiFormat('openai')}
              className={`flex-1 py-2 text-xs rounded transition-colors ${
                imageApiFormat === 'openai'
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              {t('form.fields.imageApiFormatOpenAI')}
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            {t('form.fields.imageApiFormatHint')}
          </p>
        </div>
      )}

      {/* 配音模型特有选项 */}
      {type === 'audio' && (
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.defaultVoice')}</label>
            <input
              type="text"
              value={audioVoice}
              onChange={(e) => setAudioVoice(e.target.value)}
              placeholder={t('form.fields.defaultVoicePlaceholder')}
              className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>
          <div>
            <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.outputFormat')}</label>
            <select
              value={audioOutputFormat}
              onChange={(e) => setAudioOutputFormat(e.target.value as AudioOutputFormat)}
              className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="wav">wav</option>
              <option value="mp3">mp3</option>
            </select>
          </div>
        </div>
      )}

      {/* API 端点 */}
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.endpoint')}</label>
        <input
          type="text"
          value={endpoint}
          onChange={(e) => setEndpoint(e.target.value)}
          placeholder={
            type === 'chat'
              ? '/v1/chat/completions'
              : type === 'image'
                ? imageApiFormat === 'openai'
                  ? '/v1/images/generations'
                  : '/v1beta/models/{model}:generateContent'
                : type === 'video'
                  ? videoMode === 'sync'
                    ? '/v1/chat/completions'
                    : videoMode === 'task'
                      ? '/api/v3/contents/generations/tasks'
                      : '/v1/videos'
                  : '/v1/chat/completions'
          }
          className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono"
        />
        <p className="text-[11px] text-[var(--text-muted)] mt-1">
          {t('form.fields.endpointHint')}
        </p>
      </div>

      {/* 模型专属 API Key（仅在使用已有提供商时显示） */}
      {providerMode === 'existing' && (
        <div>
          <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.fields.apiKeyOptional')}</label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={t('form.fields.apiKeyOptionalPlaceholder')}
            className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono"
          />
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            {t('form.fields.apiKeyOptionalHint')}
          </p>
        </div>
      )}

      {/* 提供商选择 */}
      <div>
        <label className="text-[11px] text-[var(--text-tertiary)] block mb-2">{t('form.provider.label')}</label>
        <div className="flex gap-2 mb-3">
          <button
            onClick={() => setProviderMode('existing')}
            className={`flex-1 py-2 text-xs rounded transition-colors ${
              providerMode === 'existing'
                ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
            }`}
          >
            {t('form.provider.useExisting')}
          </button>
          <button
            onClick={() => setProviderMode('custom')}
            className={`flex-1 py-2 text-xs rounded transition-colors ${
              providerMode === 'custom'
                ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
            }`}
          >
            {t('form.provider.addNew')}
          </button>
        </div>
        
        {providerMode === 'existing' ? (
          <select
            value={selectedProviderId}
            onChange={(e) => setSelectedProviderId(e.target.value)}
            className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            {existingProviders.map((p) => (
              <option key={p.id} value={p.id}>{p.name} ({p.baseUrl})</option>
            ))}
          </select>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.provider.name')}</label>
              <input
                type="text"
                value={customProviderName}
                onChange={(e) => setCustomProviderName(e.target.value)}
                placeholder={t('form.provider.namePlaceholder')}
                className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.provider.baseUrl')}</label>
              <input
                type="text"
                value={customProviderBaseUrl}
                onChange={(e) => setCustomProviderBaseUrl(e.target.value)}
                placeholder={t('form.provider.baseUrlPlaceholder')}
                className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.provider.apiKey')}</label>
              <input
                type="password"
                value={customProviderApiKey}
                onChange={(e) => setCustomProviderApiKey(e.target.value)}
                placeholder={t('form.provider.apiKeyPlaceholder')}
                className="w-full bg-[var(--bg-hover)] border border-[var(--border-secondary)] rounded px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-mono"
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                {t('form.provider.apiKeyHint')}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 视频模型特有选项 */}
      {type === 'video' && (
        <div>
          <label className="text-[11px] text-[var(--text-tertiary)] block mb-1">{t('form.videoModes.label')}</label>
          <div className="grid grid-cols-1 gap-2">
            <button
              onClick={() => setVideoMode('sync')}
              className={`flex-1 py-2 text-xs rounded transition-colors ${
                videoMode === 'sync'
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              {t('form.videoModes.sync')}
            </button>
            <button
              onClick={() => setVideoMode('async')}
              className={`flex-1 py-2 text-xs rounded transition-colors ${
                videoMode === 'async'
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              {t('form.videoModes.async')}
            </button>
            <button
              onClick={() => setVideoMode('vidu-openai')}
              className={`flex-1 py-2 text-xs rounded transition-colors ${
                videoMode === 'vidu-openai'
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              {t('form.videoModes.viduCompat')}
            </button>
            <button
              onClick={() => setVideoMode('task')}
              className={`flex-1 py-2 text-xs rounded transition-colors ${
                videoMode === 'task'
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:bg-[var(--border-secondary)]'
              }`}
            >
              {t('form.videoModes.task')}
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            {t('form.videoModes.hintEndpoints')}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            {t('form.videoModes.hintVidu')}
          </p>
        </div>
      )}

      {/* 操作按钮 */}
      <div className="flex gap-3 pt-2">
        <button
          onClick={handleSave}
          className="flex-1 py-2.5 bg-[var(--accent)] text-[var(--accent-on)] text-xs font-bold rounded hover:bg-[var(--accent-hover)] transition-colors flex items-center justify-center gap-1"
        >
          <Check className="w-3 h-3" />
          {t('form.actions.addModel')}
        </button>
        <button
          onClick={onCancel}
          title={t('form.actions.cancel')}
          aria-label={t('form.actions.cancel')}
          className="px-4 py-2.5 bg-[var(--bg-hover)] text-[var(--text-tertiary)] text-xs rounded hover:bg-[var(--border-secondary)] transition-colors"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

export default AddModelForm;
