import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContentBrief } from '../core/types';
import {
  CONTENT_BRIEF_BUDGET_TIERS,
  CONTENT_BRIEF_COMPLIANCE_LEVELS,
} from '../services/contentPreflightService';
import { Dialog, DialogContent, DialogTitle } from './DeliveryCenter/CutOSEditor/ui/dialog';
import { Button } from './ui';

interface ContentBriefEditorProps {
  open: boolean;
  brief?: ContentBrief | null;
  onOpenChange: (open: boolean) => void;
  onSave: (brief: ContentBrief) => void;
}

type BriefFieldKey =
  | 'audience'
  | 'audiencePainPoint'
  | 'topicPositioning'
  | 'platform'
  | 'platformGoal'
  | 'targetDuration'
  | 'aspectRatio'
  | 'styleReference'
  | 'rhythmGoal'
  | 'hookStrategy'
  | 'emotionGoal'
  | 'characterCountGoal'
  | 'dubbingLanguage'
  | 'budgetTier'
  | 'complianceLevel'
  | 'complianceNotes';

const FIELD_DEFINITIONS: Array<{
  key: BriefFieldKey;
  label: string;
  placeholder: string;
  multiline?: boolean;
  options?: readonly string[];
}> = [
  { key: 'audience', label: '目标受众', placeholder: '例如：18–35 岁女性、短视频用户' },
  { key: 'audiencePainPoint', label: '受众痛点', placeholder: '用户为什么愿意继续看？', multiline: true },
  { key: 'topicPositioning', label: '题材定位', placeholder: '例如：都市情感反转短剧' },
  { key: 'platform', label: '发布平台', placeholder: '例如：抖音、快手、YouTube Shorts' },
  { key: 'platformGoal', label: '平台目标', placeholder: '例如：完播率、涨粉、引流' },
  { key: 'targetDuration', label: '目标时长', placeholder: '例如：60s' },
  { key: 'aspectRatio', label: '画幅比例', placeholder: '选择画幅比例', options: ['16:9', '9:16', '1:1'] },
  { key: 'styleReference', label: '视觉风格', placeholder: '例如：电影感 3D 动画' },
  { key: 'rhythmGoal', label: '节奏目标', placeholder: '例如：前 3 秒冲突，每 8 秒一个信息点', multiline: true },
  { key: 'hookStrategy', label: '钩子策略', placeholder: '例如：开场悬念，结尾反转', multiline: true },
  { key: 'emotionGoal', label: '情绪目标', placeholder: '例如：紧张 → 释然 → 期待' },
  { key: 'characterCountGoal', label: '角色规模', placeholder: '例如：3 个主要角色' },
  { key: 'dubbingLanguage', label: '配音语言', placeholder: '例如：中文普通话' },
  { key: 'budgetTier', label: '预算档位', placeholder: '选择预算档位', options: CONTENT_BRIEF_BUDGET_TIERS },
  { key: 'complianceLevel', label: '合规等级', placeholder: '选择合规等级', options: CONTENT_BRIEF_COMPLIANCE_LEVELS },
  { key: 'complianceNotes', label: '合规审查结论', placeholder: '涉及版权、真人肖像或敏感内容时，记录授权依据和处理结论', multiline: true },
];

const ContentBriefEditor: React.FC<ContentBriefEditorProps> = ({
  open,
  brief,
  onOpenChange,
  onSave,
}) => {
  const { t } = useTranslation('common');
  const initialBrief = useMemo<ContentBrief>(() => ({ ...(brief || {}) }), [brief]);
  const [draft, setDraft] = useState<ContentBrief>(initialBrief);

  React.useEffect(() => {
    if (open) setDraft({ ...(brief || {}) });
  }, [open, brief]);

  const updateField = (key: BriefFieldKey, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const handleSave = () => {
    onSave({ ...draft, updatedAt: Date.now() });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton className="max-h-[86vh] w-[min(720px,calc(100vw-2rem))] overflow-y-auto">
        <DialogTitle className="text-lg font-semibold text-[var(--text-primary)]">
          {t('contentBrief.title', { defaultValue: '内容 Brief（可选）' })}
        </DialogTitle>
        <p className="mt-1 text-xs leading-5 text-[var(--text-tertiary)]">
          {t('contentBrief.hint', { defaultValue: '所有字段均为选填，可随时留空。已填写的信息会作为生成提示词的补充；保存后不影响已有素材，也不要求重新生成。' })}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {FIELD_DEFINITIONS.map((field) => (
            <label key={field.key} className={field.multiline ? 'sm:col-span-2' : ''}>
              <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {field.label}
              </span>
              {field.options ? (
                <select
                  value={String(draft[field.key] || '')}
                  onChange={(event) => updateField(field.key, event.target.value)}
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--border-secondary)]"
                >
                  <option value="">{field.placeholder}</option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              ) : field.multiline ? (
                <textarea
                  value={String(draft[field.key] || '')}
                  onChange={(event) => updateField(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  rows={2}
                  className="w-full resize-y rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--border-secondary)]"
                />
              ) : (
                <input
                  value={String(draft[field.key] || '')}
                  onChange={(event) => updateField(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--border-secondary)]"
                />
              )}
            </label>
          ))}
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-[var(--border-primary)] pt-4">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('actions.cancel')}
          </Button>
          <Button type="button" variant="primary" onClick={handleSave}>
            {t('contentBrief.save', { defaultValue: '保存 Brief' })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ContentBriefEditor;
