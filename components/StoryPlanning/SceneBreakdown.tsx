import React from 'react';
import { Clock, List, ArrowLeft, TextQuote, Plus, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AutoProductionPlan, WorkspaceEpisode } from '../../core/types';
import { deduplicateScenes } from './utils';
import { filterBySceneIdCompat } from '../../services/storyboardIdUtils';
import CharacterList from './CharacterList';
import SceneList from './SceneList';
import ShotRow from './ShotRow';

interface Props {
  project: WorkspaceEpisode;
  autoProductionPlan?: AutoProductionPlan | null;
  isAutoProductionRunning?: boolean;
  onOpenAutoProduction?: () => void;
  editingCharacterId: string | null;
  editingCharacterPrompt: string;
  editingShotId: string | null;
  editingShotPrompt: string;
  editingShotCharactersId: string | null;
  editingShotActionId: string | null;
  editingShotActionText: string;
  editingShotDialogueText: string;
  onEditCharacter: (charId: string, prompt: string) => void;
  onSaveCharacter: (charId: string, prompt: string) => void;
  onCancelCharacterEdit: () => void;
  onEditShotPrompt: (shotId: string, prompt: string) => void;
  onSaveShotPrompt: () => void;
  onCancelShotPrompt: () => void;
  onEditShotCharacters: (shotId: string) => void;
  onAddCharacterToShot: (shotId: string, charId: string) => void;
  onRemoveCharacterFromShot: (shotId: string, charId: string) => void;
  onCloseShotCharactersEdit: () => void;
  onEditShotAction: (shotId: string, action: string, dialogue: string) => void;
  onSaveShotAction: () => void;
  onCancelShotAction: () => void;
  onAddShot: (sceneId: string) => void;
  onAddSubShot: (shotId: string) => void;
  onDeleteShot: (shotId: string) => void;
  onBackToStory: () => void;
}

const SceneBreakdown: React.FC<Props> = ({
  project,
  autoProductionPlan,
  isAutoProductionRunning = false,
  onOpenAutoProduction,
  editingCharacterId,
  editingCharacterPrompt,
  editingShotId,
  editingShotPrompt,
  editingShotCharactersId,
  editingShotActionId,
  editingShotActionText,
  editingShotDialogueText,
  onEditCharacter,
  onSaveCharacter,
  onCancelCharacterEdit,
  onEditShotPrompt,
  onSaveShotPrompt,
  onCancelShotPrompt,
  onEditShotCharacters,
  onAddCharacterToShot,
  onRemoveCharacterFromShot,
  onCloseShotCharactersEdit,
  onEditShotAction,
  onSaveShotAction,
  onCancelShotAction,
  onAddShot,
  onAddSubShot,
  onDeleteShot,
  onBackToStory,
}) => {
  const { t } = useTranslation('storyPlanning');
  const uniqueScenes = deduplicateScenes(project.scriptData?.scenes);
  const unassignedShots = filterBySceneIdCompat(project.shots, '');

  return (
    <div className="flex flex-col h-full bg-[var(--bg-base)] animate-in fade-in duration-500">
      <div className="h-16 px-6 border-b border-[var(--border-primary)] bg-[var(--bg-sunken)] flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-6">
          <h2 className="text-lg font-light text-[var(--text-primary)] tracking-tight flex items-center gap-3">
            <List className="w-5 h-5 text-[var(--text-tertiary)]" />
            {t('sceneBreakdown.title')}
            <span className="text-xs text-[var(--text-muted)] font-mono uppercase tracking-wider ml-1">
              {t('sceneBreakdown.subtitle')}
            </span>
          </h2>
          <div className="h-6 w-px bg-[var(--border-primary)]"></div>

          <div className="flex items-center gap-4">
            <div className="flex flex-col">
              <span className="text-[11px] text-[var(--text-muted)] uppercase tracking-widest">{t('sceneBreakdown.project')}</span>
              <span className="text-sm text-[var(--text-secondary)] font-medium">{project.scriptData?.title}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] text-[var(--text-muted)] uppercase tracking-widest">{t('sceneBreakdown.duration')}</span>
              <span className="text-sm font-mono text-[var(--text-tertiary)]">{project.targetDuration}</span>
            </div>
            {project.scriptData?.directorQualityReport && (
              <div className="flex flex-col">
                <span className="text-[11px] text-[var(--text-muted)] uppercase tracking-widest">{t('sceneBreakdown.directorQa', { defaultValue: '导演质检' })}</span>
                <span className={`text-sm font-mono ${project.scriptData.directorQualityReport.continuityRisks.length === 0 && project.scriptData.directorQualityReport.score >= 80 ? 'text-[var(--success-text)]' : 'text-[var(--warning-text)]'}`}>
                  {t('sceneBreakdown.qualityScore', { defaultValue: '{{score}} 分', score: project.scriptData.directorQualityReport.score })}
                  {project.scriptData.directorQualityReport.continuityRisks.length > 0 ? ` · ${t('sceneBreakdown.pendingCheck', { defaultValue: '待检查' })}` : ''}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {autoProductionPlan && onOpenAutoProduction && (
            <button
              type="button"
              onClick={onOpenAutoProduction}
              disabled={isAutoProductionRunning}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 py-2 text-xs font-bold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isAutoProductionRunning
                ? t('sceneBreakdown.autoProductionRunning')
                : t('sceneBreakdown.autoProductionMode')}
            </button>
          )}
          <button
            onClick={onBackToStory}
            className="text-xs font-bold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] flex items-center gap-2 px-4 py-2 hover:bg-[var(--bg-hover)] rounded-lg transition-all"
          >
            <ArrowLeft className="w-3 h-3" />
            {t('sceneBreakdown.backToEdit')}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden flex">
        <div className="w-72 border-r border-[var(--border-primary)] bg-[var(--bg-primary)] flex flex-col hidden lg:flex">
          <div className="p-6 border-b border-[var(--border-subtle)]">
            <h3 className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-4 flex items-center gap-2">
              <TextQuote className="w-3 h-3" /> {t('sceneBreakdown.storySummary')}
            </h3>
            <p className="text-xs text-[var(--text-tertiary)] italic leading-relaxed font-serif">"{project.scriptData?.logline}"</p>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-8">
            <CharacterList
              characters={project.scriptData?.characters || []}
              editingCharacterId={editingCharacterId}
              editingPrompt={editingCharacterPrompt}
              onEdit={onEditCharacter}
              onSave={onSaveCharacter}
              onCancel={onCancelCharacterEdit}
            />

            <SceneList scenes={uniqueScenes} />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-[var(--bg-base)] p-0">
          <div className="max-w-5xl mx-auto pb-20">
            {project.scriptData?.directorQualityReport && (
              <details className="m-4 rounded-lg border border-[var(--border-primary)] p-4 text-xs text-[var(--text-secondary)]">
                <summary className="cursor-pointer">{t('sceneBreakdown.qualityReportTitle', { defaultValue: '导演质量报告：{{summary}}', summary: project.scriptData.directorQualityReport.summary })}</summary>
                <p className="mt-3">
                  {t('sceneBreakdown.qualityMetrics', {
                    defaultValue: '对白覆盖 {{dialogue}}% · 角色绑定 {{binding}}% · 节拍覆盖 {{beat}}% · 重复镜头 {{duplicate}} · 修订 {{repair}} 轮',
                    dialogue: project.scriptData.directorQualityReport.dialogueCoverage,
                    binding: project.scriptData.directorQualityReport.characterBindingRate,
                    beat: project.scriptData.directorQualityReport.beatCoverage,
                    duplicate: project.scriptData.directorQualityReport.duplicateShotCount,
                    repair: project.scriptData.directorQualityReport.repairCount,
                  })}
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  {project.scriptData.directorQualityReport.continuityRisks.map((risk, index) => <li key={index}>{risk}</li>)}
                </ul>
                {!!project.scriptData.directorQualityReport.repairHistory?.length && <p className="mt-3 whitespace-pre-line">{project.scriptData.directorQualityReport.repairHistory.join('\n')}</p>}
              </details>
            )}
            {project.scriptData?.scenes.map((scene, index) => {
              const sceneShots = filterBySceneIdCompat(project.shots, scene.id);

              return (
                <div key={scene.id} className="border-b border-[var(--border-primary)]">
                  <div className="sticky top-0 z-10 bg-[var(--bg-sunken)]/95 backdrop-blur border-y border-[var(--border-primary)] px-8 py-5 flex items-center justify-between shadow-lg shadow-black/20">
                    <div className="flex items-baseline gap-4">
                      <span className="text-3xl font-bold text-[var(--text-primary)]/10 font-mono">{(index + 1).toString().padStart(2, '0')}</span>
                      <h3 className="text-lg font-bold text-[var(--text-primary)] uppercase tracking-wider">{scene.location}</h3>
                    </div>
                    <div className="flex items-center gap-4 text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3 h-3" /> {scene.time}
                      </span>
                      <span className="text-[var(--text-muted)]">|</span>
                      <span>{scene.atmosphere}</span>
                      <button
                        onClick={() => onAddShot(scene.id)}
                        className="ml-2 px-2.5 py-1 bg-[var(--bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--border-secondary)] rounded-md flex items-center gap-1.5 transition-colors"
                        title={t('sceneBreakdown.addShotTitle')}
                      >
                        <Plus className="w-3 h-3" />
                        {t('sceneBreakdown.addShot')}
                      </button>
                    </div>
                  </div>

                  {sceneShots.length === 0 ? (
                    <div className="px-8 py-10 text-sm text-[var(--text-muted)]">{t('sceneBreakdown.emptyShots')}</div>
                  ) : (
                    <div className="divide-y divide-zinc-800/50">
                      {sceneShots.map((shot) => (
                        <ShotRow
                          key={shot.id}
                          shot={shot}
                          shotNumber={project.shots.indexOf(shot) + 1}
                          scriptData={project.scriptData}
                          editingShotId={editingShotId}
                          editingShotPrompt={editingShotPrompt}
                          editingShotCharactersId={editingShotCharactersId}
                          editingShotActionId={editingShotActionId}
                          editingShotActionText={editingShotActionText}
                          editingShotDialogueText={editingShotDialogueText}
                          onEditPrompt={onEditShotPrompt}
                          onSavePrompt={onSaveShotPrompt}
                          onCancelPrompt={onCancelShotPrompt}
                          onEditCharacters={onEditShotCharacters}
                          onAddCharacter={onAddCharacterToShot}
                          onRemoveCharacter={onRemoveCharacterFromShot}
                          onCloseCharactersEdit={onCloseShotCharactersEdit}
                          onEditAction={onEditShotAction}
                          onSaveAction={onSaveShotAction}
                          onCancelAction={onCancelShotAction}
                          onAddSubShot={onAddSubShot}
                          onDeleteShot={onDeleteShot}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {unassignedShots.length > 0 && (
              <div className="border-b border-[var(--border-primary)]">
                <div className="sticky top-0 z-10 bg-[var(--bg-sunken)]/95 backdrop-blur border-y border-[var(--border-primary)] px-8 py-5 flex items-center justify-between shadow-lg shadow-black/20">
                  <div className="flex items-baseline gap-4">
                    <span className="text-3xl font-bold text-[var(--text-primary)]/10 font-mono">--</span>
                    <h3 className="text-lg font-bold text-[var(--text-primary)] uppercase tracking-wider">{t('sceneBreakdown.unassignedTitle')}</h3>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">
                    <span>{t('sceneBreakdown.unassignedCount', { count: unassignedShots.length })}</span>
                    <span className="text-[var(--text-muted)]">|</span>
                    <span>{t('sceneBreakdown.unassignedHint')}</span>
                  </div>
                </div>

                <div className="divide-y divide-zinc-800/50">
                  {unassignedShots.map((shot) => (
                    <ShotRow
                      key={shot.id}
                      shot={shot}
                      shotNumber={project.shots.indexOf(shot) + 1}
                      scriptData={project.scriptData}
                      editingShotId={editingShotId}
                      editingShotPrompt={editingShotPrompt}
                      editingShotCharactersId={editingShotCharactersId}
                      editingShotActionId={editingShotActionId}
                      editingShotActionText={editingShotActionText}
                      editingShotDialogueText={editingShotDialogueText}
                      onEditPrompt={onEditShotPrompt}
                      onSavePrompt={onSaveShotPrompt}
                      onCancelPrompt={onCancelShotPrompt}
                      onEditCharacters={onEditShotCharacters}
                      onAddCharacter={onAddCharacterToShot}
                      onRemoveCharacter={onRemoveCharacterFromShot}
                      onCloseCharactersEdit={onCloseShotCharactersEdit}
                      onEditAction={onEditShotAction}
                      onSaveAction={onSaveShotAction}
                      onCancelAction={onCancelShotAction}
                      onAddSubShot={onAddSubShot}
                      onDeleteShot={onDeleteShot}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SceneBreakdown;
