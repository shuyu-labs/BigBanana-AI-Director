export interface ScriptEditorSelectionSnapshot {
  episodeId: string;
  start: number;
  end: number;
  selectedText: string;
  scriptLength: number;
  updatedAt: number;
}

const STORAGE_PREFIX = "bigbanana:script-editor-selection:v1:";
const MAX_SELECTION_AGE_MS = 1000 * 60 * 60 * 12;

const canUseStorage = (): boolean =>
  typeof window !== "undefined" && typeof window.localStorage !== "undefined";

const getStorageKey = (episodeId: string): string =>
  `${STORAGE_PREFIX}${String(episodeId || "").trim()}`;

export const saveScriptEditorSelection = (
  episodeId: string,
  snapshot: Omit<ScriptEditorSelectionSnapshot, "episodeId" | "updatedAt">,
): void => {
  if (!canUseStorage()) return;
  const normalizedEpisodeId = String(episodeId || "").trim();
  const selectedText = String(snapshot.selectedText || "");
  if (!normalizedEpisodeId || !selectedText.trim()) return;

  const payload: ScriptEditorSelectionSnapshot = {
    episodeId: normalizedEpisodeId,
    start: Math.max(0, Number(snapshot.start) || 0),
    end: Math.max(0, Number(snapshot.end) || 0),
    selectedText,
    scriptLength: Math.max(0, Number(snapshot.scriptLength) || 0),
    updatedAt: Date.now(),
  };

  window.localStorage.setItem(
    getStorageKey(normalizedEpisodeId),
    JSON.stringify(payload),
  );
};

export const loadScriptEditorSelection = (
  episodeId: string,
): ScriptEditorSelectionSnapshot | null => {
  if (!canUseStorage()) return null;
  const normalizedEpisodeId = String(episodeId || "").trim();
  if (!normalizedEpisodeId) return null;

  const raw = window.localStorage.getItem(getStorageKey(normalizedEpisodeId));
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<ScriptEditorSelectionSnapshot>;
    if (
      parsed.episodeId !== normalizedEpisodeId ||
      typeof parsed.selectedText !== "string" ||
      !parsed.selectedText.trim()
    ) {
      clearScriptEditorSelection(normalizedEpisodeId);
      return null;
    }

    if (
      typeof parsed.updatedAt !== "number" ||
      Date.now() - parsed.updatedAt > MAX_SELECTION_AGE_MS
    ) {
      clearScriptEditorSelection(normalizedEpisodeId);
      return null;
    }

    return {
      episodeId: normalizedEpisodeId,
      start: Math.max(0, Number(parsed.start) || 0),
      end: Math.max(0, Number(parsed.end) || 0),
      selectedText: parsed.selectedText,
      scriptLength: Math.max(0, Number(parsed.scriptLength) || 0),
      updatedAt: parsed.updatedAt,
    };
  } catch {
    clearScriptEditorSelection(normalizedEpisodeId);
    return null;
  }
};

export const clearScriptEditorSelection = (episodeId: string): void => {
  if (!canUseStorage()) return;
  const normalizedEpisodeId = String(episodeId || "").trim();
  if (!normalizedEpisodeId) return;
  window.localStorage.removeItem(getStorageKey(normalizedEpisodeId));
};
