import {
  ContentBrief,
  ScriptData,
  StoryPreflightIssue,
  StoryPreflightReport,
} from '../core/types';
import { parseDurationToSeconds } from './durationParser';

const clamp = (value: number): number => Math.max(0, Math.min(100, Math.round(value)));

const hasAny = (text: string, patterns: RegExp[]): boolean => patterns.some((pattern) => pattern.test(text));

export const CONTENT_BRIEF_BUDGET_TIERS = ['free', 'low', 'medium', 'professional'] as const;
export const CONTENT_BRIEF_COMPLIANCE_LEVELS = ['standard', 'strict', 'manual-review'] as const;

const normalizeBriefValue = (value: unknown): string => String(value ?? '').trim();

const fingerprint = (value: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

export const getContentBriefDecisionPayload = (brief: ContentBrief | null | undefined) => ({
  audience: normalizeBriefValue(brief?.audience),
  audiencePainPoint: normalizeBriefValue(brief?.audiencePainPoint),
  topicPositioning: normalizeBriefValue(brief?.topicPositioning),
  platform: normalizeBriefValue(brief?.platform),
  platformGoal: normalizeBriefValue(brief?.platformGoal),
  targetDuration: normalizeBriefValue(brief?.targetDuration),
  aspectRatio: normalizeBriefValue(brief?.aspectRatio),
  styleReference: normalizeBriefValue(brief?.styleReference),
  characterCountGoal: normalizeBriefValue(brief?.characterCountGoal),
  dubbingLanguage: normalizeBriefValue(brief?.dubbingLanguage),
  rhythmGoal: normalizeBriefValue(brief?.rhythmGoal),
  hookStrategy: normalizeBriefValue(brief?.hookStrategy),
  emotionGoal: normalizeBriefValue(brief?.emotionGoal),
  budgetTier: normalizeBriefValue(brief?.budgetTier),
  complianceLevel: normalizeBriefValue(brief?.complianceLevel),
  complianceNotes: normalizeBriefValue(brief?.complianceNotes),
});

/** Include only supplied decisions; legacy approval metadata is not prompt input. */
export const getContentBriefPromptContext = (brief?: ContentBrief | null): string => {
  const decisions = Object.fromEntries(
    Object.entries(getContentBriefDecisionPayload(brief)).filter(([, value]) => value)
  );
  if (Object.keys(decisions).length === 0) return '';
  return `内容 Brief（可选提示词补充）：
${JSON.stringify(decisions)}
参考已填写的信息；未填写的项目无需补齐，以当前剧本、制作配置和用户指令为准。`;
};

const briefFingerprint = (brief: ContentBrief | null | undefined): string =>
  fingerprint(JSON.stringify(getContentBriefDecisionPayload(brief)));

/** Optional content advice. Reports never gate navigation or generation. */
export const runStoryPreflight = (
  rawText: string,
  brief?: ContentBrief | null,
): StoryPreflightReport => {
  const text = String(rawText || '').trim();
  const normalized = text.toLowerCase();
  const current = brief || {};
  const decisions = getContentBriefDecisionPayload(current);
  const issues: StoryPreflightIssue[] = [];

  if (!text) {
    issues.push({ code: 'empty-script', severity: 'error', message: '剧本文本为空，无法验证选题。' });
  }
  if (decisions.targetDuration && parseDurationToSeconds(decisions.targetDuration) === null) {
    issues.push({ code: 'invalid-target-duration', severity: 'warning', message: '目标时长格式无效，请填写如 60s、90 秒或 2 分钟。' });
  }
  if (decisions.aspectRatio && !['16:9', '9:16', '1:1'].includes(decisions.aspectRatio)) {
    issues.push({ code: 'invalid-aspect-ratio', severity: 'warning', message: '画幅比例无效，仅支持 16:9、9:16 或 1:1。' });
  }
  if (decisions.budgetTier && !CONTENT_BRIEF_BUDGET_TIERS.includes(decisions.budgetTier.toLowerCase() as typeof CONTENT_BRIEF_BUDGET_TIERS[number])) {
    issues.push({ code: 'invalid-budget-tier', severity: 'warning', message: '预算档位无效，仅支持 free、low、medium 或 professional。' });
  }
  if (decisions.complianceLevel && !CONTENT_BRIEF_COMPLIANCE_LEVELS.includes(decisions.complianceLevel.toLowerCase() as typeof CONTENT_BRIEF_COMPLIANCE_LEVELS[number])) {
    issues.push({ code: 'invalid-compliance-level', severity: 'warning', message: '合规等级无效，仅支持 standard、strict 或 manual-review。' });
  }

  const compliancePatterns = [
    { code: 'potential-celebrity-likeness', pattern: /明星|名人|网红|某某演员|模仿(?:真人)?肖像|真人(?:肖像|形象|面容|照片)/i, message: '文本或 Brief 可能涉及真人/名人形象，需要确认肖像与授权。' },
    { code: 'potential-copyright-reference', pattern: /原著|某某电影|某某电视剧|同人|照搬|模仿某作|版权/i, message: '文本包含可能受版权保护的参考或改编表述，需要确认授权链。' },
    { code: 'sensitive-content', pattern: /未成年人性|极端暴力|恐怖主义|赌博|毒品交易|自残/i, message: '发现需要平台与人工重点审核的敏感内容信号。' },
  ];
  const hasManualReviewRecord =
    decisions.complianceLevel.toLowerCase() === 'manual-review' && !!decisions.complianceNotes;
  compliancePatterns.forEach(({ code, pattern, message }) => {
    if (pattern.test(`${normalized} ${JSON.stringify(decisions)}`)) {
      issues.push({
        code,
        severity: 'warning',
        message: hasManualReviewRecord ? `${message} 已记录人工审查结论。` : message,
        suggestion: '将合规等级设为 manual-review，并记录授权依据和处理结论。',
      });
    }
  });

  const hasConflict = hasAny(text, [/冲突|争执|误会|追杀|秘密|真相|危机|反转|复仇|告白/i]);
  const hasHook = hasAny(text, [/悬念|钩子|突然|竟然|却|但是|没想到|下一集/i]) || !!current.hookStrategy;
  const sourceFingerprint = fingerprint(text);
  const currentBriefFingerprint = briefFingerprint(current);
  const resonanceScore = clamp((current.audience ? 35 : 0) + (current.audiencePainPoint ? 35 : 0) + (text.length > 80 ? 30 : 10));
  const completionDesireScore = clamp((hasConflict ? 45 : 15) + (hasHook ? 35 : 0) + (current.rhythmGoal ? 20 : 0));
  const discussionScore = clamp((current.topicPositioning ? 35 : 0) + (hasConflict ? 35 : 10) + (current.emotionGoal ? 30 : 0));
  const productionRiskScore = clamp(100 - ((text.length > 12000 ? 20 : 0) + (current.characterCountGoal ? 20 : 0) + (current.budgetTier ? 20 : 0) + (hasAny(text, [/群像|战争|大规模|复杂特效|大量群众/i]) ? 35 : 0)));
  const complianceIssueCount = issues.filter((issue) =>
    ['potential-celebrity-likeness', 'potential-copyright-reference', 'sensitive-content'].includes(issue.code)
  ).length;
  const decisionIssueCount = issues.filter((issue) =>
    issue.code.startsWith('missing-') || issue.code.startsWith('invalid-')
  ).length;
  const complianceRiskScore = clamp(complianceIssueCount * 35 + decisionIssueCount * 5);
  const hasErrors = issues.some((issue) => issue.severity === 'error');

  return {
    version: 1,
    passed: !hasErrors && !!text,
    requiresManualApproval: false,
    sourceFingerprint,
    briefFingerprint: currentBriefFingerprint,
    resonanceScore,
    completionDesireScore,
    discussionScore,
    productionRiskScore,
    complianceRiskScore,
    issues,
    generatedAt: Date.now(),
  };
};

/** Build a narrative report before the expensive visual stage. */
export const assessContentQuality = (scriptData: ScriptData): import('../core/types').ContentQualityReport => {
  const beats = scriptData.storyBeats || [];
  const hooks = beats.filter((beat) => beat.purpose === 'hook' || !!beat.hookType);
  const emotions = beats.filter((beat) => String(beat.emotionTarget || '').trim());
  const rhythmIssues: string[] = [];
  const targetSeconds = parseDurationToSeconds(scriptData.targetDuration) || 60;
  const checkpoints = beats.filter((beat) => beat.retentionCheckpoint === true);
  const timedBeats = beats.filter((beat) => beat.timeRange && Number.isFinite(beat.timeRange.start) && Number.isFinite(beat.timeRange.end));
  if (!hooks.some((beat) => beat.hookType === 'opening' || beat.order === 1)) rhythmIssues.push('缺少明确的开场钩子。');
  if (!hooks.some((beat) => beat.hookType === 'cliffhanger' || beat.purpose === 'hook')) rhythmIssues.push('缺少结尾追剧钩子。');
  if (beats.length > 1 && timedBeats.length < Math.ceil(beats.length * 0.6)) rhythmIssues.push('有效时间范围覆盖不足，无法稳定评估节奏。');
  if (timedBeats.some((beat) => beat.timeRange!.start < 0 || beat.timeRange!.end <= beat.timeRange!.start || beat.timeRange!.end > targetSeconds * 1.25)) rhythmIssues.push('存在无效或超出目标时长的节拍时间范围。');
  if (beats.length > 3 && checkpoints.length < Math.max(1, Math.floor(beats.length / 3))) rhythmIssues.push('节奏检查点过少，可能存在情绪平段。');

  const checks = [
    { key: 'topic-resonance', label: '选题共鸣', score: scriptData.contentBrief?.audiencePainPoint ? 85 : 45, weight: 25, passed: !!scriptData.contentBrief?.audiencePainPoint, details: '根据 Brief 是否明确用户痛点评分。' },
    { key: 'hook-strength', label: '钩子强度', score: clamp(hooks.length ? 60 + hooks.length * 10 : 25), weight: 25, passed: hooks.length > 0, details: '检查开场、过程和结尾是否存在钩子节拍。' },
    { key: 'emotion-coverage', label: '情绪目标', score: emotions.length ? 85 : 35, weight: 20, passed: emotions.length > 0, details: '检查节拍是否声明情绪目标。' },
    { key: 'rhythm', label: '节奏覆盖', score: rhythmIssues.length ? 55 : 85, weight: 20, passed: rhythmIssues.length === 0, details: rhythmIssues.join('；') || '节奏检查点覆盖正常。' },
    { key: 'platform-fit', label: '平台适配', score: scriptData.contentBrief?.platform ? 85 : 40, weight: 10, passed: !!scriptData.contentBrief?.platform, details: '检查是否存在发布平台约束。' },
  ];
  const score = Math.round(checks.reduce((sum, check) => sum + check.score * check.weight, 0) / 100);
  const grade = score >= 80 ? 'pass' : score >= 60 ? 'warning' : 'fail';
  return {
    version: 1,
    score,
    grade,
    checks,
    hookStrength: checks[1].score,
    emotionCoverage: checks[2].score,
    rhythmScore: checks[3].score,
    platformFitScore: checks[4].score,
    summary: rhythmIssues.length ? `内容质量需要修订：${rhythmIssues.join('；')}` : '内容质量检查通过，可进入技术制作评估。',
    actions: rhythmIssues.length ? rhythmIssues : ['继续按平台数据复盘下一集。'],
    generatedAt: Date.now(),
  };
};
