import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'bigbanana-content-preflight-test-'));
const outputFile = path.join(temporaryDirectory, 'contentPreflightService.mjs');
const agentOutputFile = path.join(temporaryDirectory, 'dramaAgentSessionService.mjs');

try {
  await Promise.all([
    build({
      entryPoints: [path.resolve('services/contentPreflightService.ts')],
      outfile: outputFile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
    }),
    build({
      entryPoints: [path.resolve('services/dramaAgentSessionService.ts')],
      outfile: agentOutputFile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
    }),
  ]);

  const {
    getContentBriefDecisionPayload,
    getContentBriefPromptContext,
    runStoryPreflight,
  } = await import(`${pathToFileURL(outputFile).href}?test=${Date.now()}`);
  const {
    countUnfilledBriefFields,
    createEmptyDramaAgentMemory,
    getNextUnfilledBriefField,
    getSuggestedBriefFieldsForIntent,
    getDramaAgentWorkflowTemplates,
  } = await import(`${pathToFileURL(agentOutputFile).href}?test=${Date.now()}`);

  const script = '第 1 场，日外。杰森发现森林被黑雾笼罩，却没有后退。他保护同伴冲出包围，并在结尾发现真正的敌人仍藏在金光之后。';
  const brief = {
    audience: '18-35 岁奇幻短剧观众',
    audiencePainPoint: '期待快速冲突和明确反转',
    topicPositioning: '奇幻冒险短剧',
    platform: '抖音',
    platformGoal: '提高完播率',
    targetDuration: '60s',
    aspectRatio: '9:16',
    styleReference: '真人影视质感',
    characterCountGoal: '3 个主要角色',
    dubbingLanguage: '中文普通话',
    rhythmGoal: '前 3 秒冲突，每 8 秒推进一次',
    hookStrategy: '开场危机，结尾身份反转',
    emotionGoal: '紧张到释放',
    budgetTier: 'medium',
    complianceLevel: 'standard',
  };

  const initialReport = runStoryPreflight(script, brief);
  assert.equal(initialReport.passed, true);
  assert.equal(initialReport.requiresManualApproval, false);
  assert.equal(
    initialReport.issues.some((issue) => issue.code === 'potential-celebrity-likeness'),
    false,
    '“真人影视”风格不应被误判为真人肖像风险',
  );

  const approvedBrief = {
    ...brief,
    approvalStatus: 'approved',
    approvedAt: Date.now(),
    approvedBy: 'user',
    approvedSourceFingerprint: initialReport.sourceFingerprint,
    approvedBriefFingerprint: initialReport.briefFingerprint,
  };
  const approvedReport = runStoryPreflight(script, approvedBrief);
  assert.equal(approvedReport.passed, true);
  assert.equal(approvedReport.requiresManualApproval, false);

  const changedScript = `${script}\n杰森决定独自追击。`;
  const changedScriptReport = runStoryPreflight(changedScript, approvedBrief);
  assert.equal(changedScriptReport.requiresManualApproval, false);

  const changedBrief = { ...approvedBrief, platformGoal: '提高评论互动率' };
  const changedBriefReport = runStoryPreflight(script, changedBrief);
  assert.equal(changedBriefReport.requiresManualApproval, false);

  for (const optionalBrief of [undefined, {}, { audience: '短剧观众' }, { approvalStatus: 'pending' }]) {
    const optionalReport = runStoryPreflight(script, optionalBrief);
    assert.equal(optionalReport.passed, true, 'absent or partial Brief must not block generation');
    assert.equal(optionalReport.requiresManualApproval, false);
    assert.deepEqual(optionalReport.issues, []);
  }
  assert.equal(getContentBriefPromptContext(undefined), '');
  assert.equal(getContentBriefPromptContext({ audience: '  ', approvalStatus: 'pending', updatedAt: 123 }), '');
  const supplement = getContentBriefPromptContext({ audience: '  短剧观众  ', platform: '', approvalStatus: 'pending' });
  assert.match(supplement, /短剧观众/);
  assert.doesNotMatch(supplement, /approvalStatus|platform|pending/);

  const invalidFormatReport = runStoryPreflight(script, {
    ...brief,
    targetDuration: '很久',
    aspectRatio: '4:3',
  });
  assert.equal(invalidFormatReport.passed, true);
  assert.equal(invalidFormatReport.issues.some((issue) => issue.code === 'invalid-target-duration'), true);
  assert.equal(invalidFormatReport.issues.some((issue) => issue.code === 'invalid-aspect-ratio'), true);

  const whitespaceAudience = runStoryPreflight(script, { ...brief, audience: '   ' });
  assert.equal(whitespaceAudience.passed, true);
  assert.deepEqual(whitespaceAudience.issues, []);

  const invalidBudgetTier = runStoryPreflight(script, { ...brief, budgetTier: 'unlimited' });
  assert.equal(invalidBudgetTier.passed, true);
  assert.equal(invalidBudgetTier.issues.some((issue) => issue.code === 'invalid-budget-tier'), true);

  const invalidComplianceLevel = runStoryPreflight(script, { ...brief, complianceLevel: 'none' });
  assert.equal(invalidComplianceLevel.passed, true);
  assert.equal(invalidComplianceLevel.issues.some((issue) => issue.code === 'invalid-compliance-level'), true);

  const celebrityRiskReport = runStoryPreflight(`${script}\n要求模仿某某演员肖像。`, brief);
  assert.equal(celebrityRiskReport.passed, true);
  assert.equal(celebrityRiskReport.issues.some((issue) => issue.code === 'potential-celebrity-likeness'), true);

  const reviewedRiskReport = runStoryPreflight(`${script}\n要求模仿某某演员肖像。`, {
    ...brief,
    complianceLevel: 'manual-review',
    complianceNotes: '已取得演员肖像授权，并限制在本项目范围内使用。',
  });
  assert.equal(reviewedRiskReport.passed, true);
  assert.equal(
    reviewedRiskReport.issues.find((issue) => issue.code === 'potential-celebrity-likeness')?.severity,
    'warning',
  );

  assert.deepEqual(Object.keys(getContentBriefDecisionPayload(brief)).sort(), [
    'aspectRatio',
    'audience',
    'audiencePainPoint',
    'budgetTier',
    'characterCountGoal',
    'complianceLevel',
    'complianceNotes',
    'dubbingLanguage',
    'emotionGoal',
    'hookStrategy',
    'platform',
    'platformGoal',
    'rhythmGoal',
    'styleReference',
    'targetDuration',
    'topicPositioning',
  ]);

  const storyboardSuggestedFields = getSuggestedBriefFieldsForIntent('生成分镜');
  for (const template of getDramaAgentWorkflowTemplates()) {
    assert.equal(template.requiresBrief, false, 'workflow presets must not force Brief collection');
    assert.doesNotMatch(template.prompt, /先(?:补齐|确认)\s*brief/i);
  }
  assert.equal(storyboardSuggestedFields.includes('platform'), true);
  assert.equal(storyboardSuggestedFields.includes('hookStrategy'), true);
  assert.equal(storyboardSuggestedFields.includes('topicPositioning'), true);

  const agentMemory = createEmptyDramaAgentMemory();
  agentMemory.brief = {
    targetDuration: '60s',
    aspectRatio: '9:16',
    audience: '18-35 岁短剧观众',
    audiencePainPoint: '期待快速冲突',
    platform: '抖音',
    styleReference: '电影感 3D 动画',
    rhythmGoal: '快节奏',
    hookStrategy: '开场危机，结尾反转',
    characterCountGoal: '3 个主要角色',
    budgetTier: 'medium',
  };
  assert.equal(getNextUnfilledBriefField(agentMemory, '生成分镜'), null);
  assert.equal(countUnfilledBriefFields(agentMemory, '生成分镜'), 0);

  console.log('Optional Content Brief advisory and prompt regression tests passed.');
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
