"use client"

import type { ChangeEvent } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useAlert } from "@/components/GlobalAlert"
import {
  useEditor,
  PIXELS_PER_SECOND,
  DEFAULT_CLIP_EFFECTS,
  type TimelineClip,
  type MediaFile,
} from "../editor-context"
import type { TimelineState } from "./system-prompt"
import type { AgentAction } from "./tools"
import {
  getActiveAudioModel,
  getActiveChatModel,
  getApiBaseUrlForModel,
  getApiKeyForModel,
  getProviderById,
} from "@/services/modelRegistry"
import { generateDubbingAudio } from "@/services/aiService"
import { consumeAgentHandoff, peekAgentHandoff } from "@/services/agentWorkspaceService"
import {
  createKodeSessionId,
  getKodeSessionStats as fetchKodeSessionStats,
  getBigBananaClientScope,
  normalizeKodeAgentId,
  resetKodeSessions as resetKodeSessionsRequest,
  streamCutOSAgentTurn,
  type KodeEventRecord,
  type KodeModelConfig,
  type KodeSessionInfo,
  type KodeSessionStats,
  type KodeToolCallResult,
} from "@/services/kodeAgentService"
import { blobToDataUrl, resolveVideoToBlob } from "@/services/videoStorageService"
import { clampPlaybackRate, formatPlaybackRate, getClipPlaybackRate, MIN_TIMELINE_DURATION_PIXELS } from "../clip-timing"

export type ToolCallInfo = {
  id: string
  name: string
  description: string
  status: "running" | "success" | "error"
}

export type KodeEventInfo = {
  id: string
  type: "text" | "tool:start" | "tool:end" | "tool:error" | "done"
  status: "info" | "success" | "error"
  label: string
  detail?: string
  inputSummary?: string
  outputSummary?: string
  error?: string
  durationMs?: number
  step?: number
}

export type DisplayMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  toolCalls?: ToolCallInfo[]
  kodeEvents?: KodeEventInfo[]
  steps?: number
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English", es: "Spanish", fr: "French", de: "German", pt: "Portuguese",
  zh: "Chinese", ja: "Japanese", ar: "Arabic", ru: "Russian", hi: "Hindi",
  ko: "Korean", id: "Indonesian", it: "Italian", nl: "Dutch", tr: "Turkish",
  pl: "Polish", sv: "Swedish", fil: "Filipino", ms: "Malay", ro: "Romanian",
  uk: "Ukrainian", el: "Greek", cs: "Czech", da: "Danish", fi: "Finnish",
  bg: "Bulgarian", hr: "Croatian", sk: "Slovak", ta: "Tamil"
}

const LANGUAGE_ALIASES: Record<string, string> = {
  english: "en",
  chinese: "zh",
  mandarin: "zh",
  simplifiedchinese: "zh",
  traditionalchinese: "zh",
  中文: "zh",
  汉语: "zh",
  普通话: "zh",
  英文: "en",
  英语: "en",
  japanese: "ja",
  日本语: "ja",
  日语: "ja",
  spanish: "es",
  español: "es",
  西班牙语: "es",
  french: "fr",
  français: "fr",
  法语: "fr",
  german: "de",
  deutsch: "de",
  德语: "de",
  portuguese: "pt",
  português: "pt",
  葡萄牙语: "pt",
  arabic: "ar",
  العربية: "ar",
  阿拉伯语: "ar",
  russian: "ru",
  русский: "ru",
  俄语: "ru",
  hindi: "hi",
  हिन्दी: "hi",
  印地语: "hi",
  korean: "ko",
  한국어: "ko",
  韩语: "ko",
  indonesian: "id",
  bahasaindonesia: "id",
  印尼语: "id",
  italian: "it",
  italiano: "it",
  意大利语: "it",
  dutch: "nl",
  nederlands: "nl",
  荷兰语: "nl",
  turkish: "tr",
  türkçe: "tr",
  土耳其语: "tr",
  polish: "pl",
  polski: "pl",
  波兰语: "pl",
  swedish: "sv",
  svenska: "sv",
  瑞典语: "sv",
  filipino: "fil",
  tagalog: "fil",
  菲律宾语: "fil",
  malay: "ms",
  bahasa: "ms",
  马来语: "ms",
  romanian: "ro",
  română: "ro",
  罗马尼亚语: "ro",
  ukrainian: "uk",
  українська: "uk",
  乌克兰语: "uk",
  greek: "el",
  ελληνικά: "el",
  希腊语: "el",
  czech: "cs",
  čeština: "cs",
  捷克语: "cs",
  danish: "da",
  dansk: "da",
  丹麦语: "da",
  finnish: "fi",
  suomi: "fi",
  芬兰语: "fi",
  bulgarian: "bg",
  български: "bg",
  保加利亚语: "bg",
  croatian: "hr",
  hrvatski: "hr",
  克罗地亚语: "hr",
  slovak: "sk",
  slovenčina: "sk",
  斯洛伐克语: "sk",
  tamil: "ta",
  தமிழ்: "ta",
  泰米尔语: "ta",
}

const AGENT_AUDIO_TRACK_ID = "A2"

const createMessageId = () =>
  `cutos_agent_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`

const createSessionId = (scope?: string) => createKodeSessionId("cutos-session", scope)

function getToolDescription(toolName: string, input: Record<string, unknown>): string {
  switch (toolName) {
    case "splitClip": return `Split clip at ${input.splitTimeSeconds}s`
    case "splitAtTime": return `Split at ${input.timeSeconds}s${input.trackId ? ` on track ${input.trackId}` : ""}`
    case "trimClip": {
      const parts = []
      if (input.trimStartSeconds) parts.push(`${input.trimStartSeconds}s from start`)
      if (input.trimEndSeconds) parts.push(`${input.trimEndSeconds}s from end`)
      return `Trim ${parts.join(" and ")}`
    }
    case "setClipSpeed": return `Set clip speed to ${formatPlaybackRate(Number(input.playbackRate || 1))}`
    case "deleteClip": return "Delete clip"
    case "deleteAtTime": return `Delete clip at ${input.timeSeconds}s${input.trackId ? ` on track ${input.trackId}` : ""}`
    case "deleteAllClips": return input.trackId ? `Clear track ${input.trackId}` : "Clear all clips"
    case "moveClip": {
      const parts = []
      if (input.newStartTimeSeconds !== undefined) parts.push(`to ${input.newStartTimeSeconds}s`)
      if (input.newTrackId) parts.push(`to track ${input.newTrackId}`)
      return `Move clip ${parts.join(" ")}`
    }
    case "applyEffect": return `Apply ${input.effect} effect`
    case "applyChromakey": return "Update chromakey settings"
    case "addMediaToTimeline": return `Add media to track ${input.trackId}${input.startTimeSeconds !== undefined ? ` at ${input.startTimeSeconds}s` : ""}`
    case "dubClip": {
      const langName = LANGUAGE_NAMES[input.targetLanguage as string] || input.targetLanguage
      return `Dubbing to ${langName}...`
    }
    case "createMorphTransition": return `Create ${input.durationSeconds}s morph transition`
    case "isolateVoice": return "Isolating voice from clip..."
    default: return toolName
  }
}

function summarizeValue(value: unknown, emptyLabel = "No data"): string {
  if (value == null) return emptyLabel
  if (
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length === 0
  ) {
    return emptyLabel
  }

  try {
    const serialized = JSON.stringify(value)
    return serialized.length > 160 ? `${serialized.slice(0, 157)}...` : serialized
  } catch {
    return String(value)
  }
}

function summarizeParams(params?: Record<string, unknown>): string {
  return summarizeValue(params, "No parameters")
}

function normalizeLanguageInput(targetLanguage: string): { code: string; label: string } {
  const raw = String(targetLanguage || "").trim()
  if (!raw) {
    return { code: "en", label: LANGUAGE_NAMES.en }
  }

  const compact = raw.toLowerCase().replace(/[\s_-]+/g, "")
  const aliasCode = LANGUAGE_ALIASES[compact]
  if (aliasCode) {
    return { code: aliasCode, label: LANGUAGE_NAMES[aliasCode] || raw }
  }

  if (LANGUAGE_NAMES[raw.toLowerCase()]) {
    const code = raw.toLowerCase()
    return { code, label: LANGUAGE_NAMES[code] || raw }
  }

  const matchedEntry = Object.entries(LANGUAGE_NAMES).find(
    ([, label]) => label.toLowerCase() === raw.toLowerCase()
  )
  if (matchedEntry) {
    return { code: matchedEntry[0], label: matchedEntry[1] }
  }

  return { code: raw, label: raw }
}

function parseDataUrlMimeType(value?: string): string | undefined {
  const match = String(value || "").match(/^data:([^;,]+)[;,]/i)
  return match?.[1]
}

function formatDuration(seconds: number): string {
  const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const mins = Math.floor(safeSeconds / 60)
  const secs = Math.floor(safeSeconds % 60)
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
}

function measureMediaDuration(src: string, mediaKind: "audio" | "video"): Promise<number> {
  return new Promise((resolve) => {
    const element = document.createElement(mediaKind)
    const timeoutId = window.setTimeout(() => resolve(0), 10000)

    element.preload = "metadata"
    element.onloadedmetadata = () => {
      window.clearTimeout(timeoutId)
      resolve(Number.isFinite(element.duration) ? element.duration : 0)
      element.removeAttribute("src")
      element.load()
    }
    element.onerror = () => {
      window.clearTimeout(timeoutId)
      resolve(0)
      element.removeAttribute("src")
      element.load()
    }
    element.src = src
  })
}

function getAgentAudioMediaId(sourceClipId: string): string {
  return `cutos-agent-audio-media-${sourceClipId}`
}

function getAgentAudioClipId(sourceClipId: string): string {
  return `cutos-agent-audio-clip-${sourceClipId}`
}

function buildKodeEventHistory(events: KodeEventRecord[]): KodeEventInfo[] {
  return events
    .map((event): KodeEventInfo | null => {
      if (event.type === "text") {
        const text = String(event.text || "").trim()
        if (!text) return null
        return {
          id: event.id,
          type: "text",
          status: "info",
          label: "Assistant Response Drafted",
          outputSummary: text,
          step: event.step,
        } satisfies KodeEventInfo
      }

      if (event.type === "tool:start") {
        return {
          id: event.id,
          type: "tool:start",
          status: "info",
          label: `Planning: ${getToolDescription(event.toolName || "tool", event.input || {})}`,
          detail: event.state ? `State: ${event.state}` : "BigBanana started tool planning.",
          inputSummary: summarizeParams(event.input || {}),
          step: event.step,
        } satisfies KodeEventInfo
      }

      if (event.type === "tool:end") {
        return {
          id: event.id,
          type: "tool:end",
          status: "success",
          label: `Planned: ${getToolDescription(event.toolName || "tool", event.input || {})}`,
          detail: event.state ? `State: ${event.state}` : "BigBanana completed tool planning.",
          inputSummary: summarizeParams(event.input || {}),
          outputSummary:
            String(event.outputSummary || "").trim() ||
            (event.result != null ? summarizeValue(event.result, "No result") : undefined),
          durationMs: event.durationMs,
          step: event.step,
        } satisfies KodeEventInfo
      }

      if (event.type === "tool:error") {
        return {
          id: event.id,
          type: "tool:error",
          status: "error",
          label: `Planning failed: ${getToolDescription(event.toolName || "tool", event.input || {})}`,
          detail: event.state ? `State: ${event.state}` : "BigBanana reported a tool planning error.",
          inputSummary: summarizeParams(event.input || {}),
          outputSummary: String(event.outputSummary || "").trim() || undefined,
          error: String(event.error || "").trim() || "Unknown tool error",
          durationMs: event.durationMs,
          step: event.step,
        } satisfies KodeEventInfo
      }

      if (event.type === "done") {
        return {
          id: event.id,
          type: "done",
          status: "info",
          label:
            event.reason === "interrupted"
              ? "BigBanana Planning Interrupted"
              : "BigBanana Planning Complete",
          detail:
            event.reason === "interrupted"
              ? "The planning stream ended early."
              : "The planning stream finished normally.",
          step: event.step,
        } satisfies KodeEventInfo
      }

      return null
    })
    .filter((event): event is KodeEventInfo => !!event)
}

type AgentStatus = "idle" | "submitted" | "streaming"
type SessionCleanupOptions = {
  skipConfirm?: boolean
  clearUi?: boolean
}

export function useVideoAgent() {
  const editor = useEditor()
  const { showAlert } = useAlert()
  const timelineStateRef = useRef<TimelineState | null>(null)
  const autoRoutedHandoffIdRef = useRef<string | null>(null)
  const clientScopeRef = useRef<string>(getBigBananaClientScope())
  const sessionIdRef = useRef<string>(createSessionId(clientScopeRef.current))
  const [messages, setMessages] = useState<DisplayMessage[]>([])
  const [input, setInput] = useState("")
  const [status, setStatus] = useState<AgentStatus>("idle")
  const [error, setError] = useState<Error | null>(null)
  const [sessionIdLabel, setSessionIdLabel] = useState(sessionIdRef.current)
  const [kodeSessionStats, setKodeSessionStats] = useState<KodeSessionStats | null>(null)
  const [isLoadingKodeSessionStats, setIsLoadingKodeSessionStats] = useState(false)

  useEffect(() => {
    const safeSessionId = normalizeKodeAgentId(sessionIdRef.current, "cutos-session")
    if (safeSessionId !== sessionIdRef.current) {
      sessionIdRef.current = safeSessionId
      setSessionIdLabel(safeSessionId)
    }
  }, [])
  const [isResettingKodeSessions, setIsResettingKodeSessions] = useState(false)

  const getTimelineContext = useCallback((): TimelineState => {
    return {
      clips: editor.timelineClips.map((clip) => ({
        id: clip.id,
        mediaId: clip.mediaId,
        label: clip.label,
        trackId: clip.trackId,
        startTimeSeconds: clip.startTime / PIXELS_PER_SECOND,
        durationSeconds: clip.duration / PIXELS_PER_SECOND,
        playbackRate: clip.playbackRate,
        type: clip.type,
        effects: clip.effects,
      })),
      media: editor.mediaFiles.map((m) => ({
        id: m.id,
        name: m.name,
        durationSeconds: m.durationSeconds,
      })),
      currentTimeSeconds: editor.currentTime,
      selectedClipId: editor.selectedClipId,
    }
  }, [editor.timelineClips, editor.mediaFiles, editor.currentTime, editor.selectedClipId])

  useEffect(() => {
    timelineStateRef.current = getTimelineContext()
  }, [getTimelineContext])

  const refreshKodeSessionStats = useCallback(async () => {
    setIsLoadingKodeSessionStats(true)
    try {
      const stats = await fetchKodeSessionStats({ prefix: clientScopeRef.current })
      setKodeSessionStats(stats)
    } catch (statsError) {
      console.error("[CutOS Agent] Failed to load KODE session stats:", statsError)
    } finally {
      setIsLoadingKodeSessionStats(false)
    }
  }, [])

  const buildModelConfig = useCallback((): KodeModelConfig | null => {
    const activeModel = getActiveChatModel()
    if (!activeModel) return null
    const apiKey = getApiKeyForModel(activeModel.id)
    if (!apiKey) return null
    return {
      apiBase: getApiBaseUrlForModel(activeModel.id),
      apiKey,
      endpoint: activeModel.endpoint || "/v1/chat/completions",
      model: activeModel.apiModel || activeModel.id,
    }
  }, [])

  const resolveServerMediaInput = useCallback(
    async (media: MediaFile): Promise<{ sourceUrl?: string; sourceDataUrl?: string }> => {
      const preferredSource = media.storageUrl || media.objectUrl || ""
      if (!preferredSource && media.file) {
        return {
          sourceDataUrl: await blobToDataUrl(media.file),
        }
      }

      if (preferredSource.startsWith("http://") || preferredSource.startsWith("https://")) {
        return { sourceUrl: preferredSource }
      }

      if (preferredSource.startsWith("data:")) {
        return { sourceDataUrl: preferredSource }
      }

      if (media.file) {
        return {
          sourceDataUrl: await blobToDataUrl(media.file),
        }
      }

      if (!preferredSource) {
        throw new Error(`Media "${media.name}" does not have a usable source`)
      }

      const blob = await resolveVideoToBlob(preferredSource)
      return {
        sourceDataUrl: await blobToDataUrl(blob),
      }
    },
    []
  )

  const upsertAgentReplacementAudio = useCallback(
    async ({
      sourceClip,
      sourceMedia,
      audioDataUrl,
      label,
      transcript,
    }: {
      sourceClip: TimelineClip
      sourceMedia: MediaFile
      audioDataUrl: string
      label: string
      transcript?: string
    }) => {
      const mediaId = getAgentAudioMediaId(sourceClip.id)
      const clipId = getAgentAudioClipId(sourceClip.id)
      const existingClip = editor.timelineClips.find((clip) => clip.id === clipId)
      const actualAudioDuration = await measureMediaDuration(audioDataUrl, "audio")
      const clipDurationSeconds = sourceClip.duration / PIXELS_PER_SECOND
      const mediaDurationSeconds = actualAudioDuration > 0 ? actualAudioDuration : clipDurationSeconds
      const transcriptText = String(transcript || "").trim()
      const mimeType = parseDataUrlMimeType(audioDataUrl) || "audio/wav"

      editor.addMediaFiles([
        {
          id: mediaId,
          name: label,
          duration: formatDuration(mediaDurationSeconds),
          durationSeconds: mediaDurationSeconds,
          thumbnail: sourceMedia.thumbnail,
          type: mimeType,
          objectUrl: audioDataUrl,
          storageUrl: audioDataUrl,
          captions: transcriptText
            ? [
                {
                  word: transcriptText,
                  start: 0,
                  end: Math.max(mediaDurationSeconds, clipDurationSeconds, 1),
                },
              ]
            : [],
        },
      ])

      if (existingClip) {
        editor.updateClip(existingClip.id, {
          mediaId,
          label,
          trackId: existingClip.trackId || AGENT_AUDIO_TRACK_ID,
          startTime: sourceClip.startTime,
          duration: sourceClip.duration,
          sourceDuration: sourceClip.sourceDuration,
          playbackRate: sourceClip.playbackRate,
          mediaOffset: 0,
          type: "audio",
        })
        return
      }

      editor.addClipToTimeline({
        id: clipId,
        mediaId,
        label,
        type: "audio",
        trackId: AGENT_AUDIO_TRACK_ID,
        startTime: sourceClip.startTime,
        duration: sourceClip.duration,
        sourceDuration: sourceClip.sourceDuration,
        playbackRate: sourceClip.playbackRate,
        mediaOffset: 0,
        transform: undefined,
        effects: undefined,
      })
    },
    [editor]
  )

  const getTrackClipType = useCallback((trackId: string): TimelineClip["type"] => {
    return trackId.startsWith("V") ? "video" : "audio"
  }, [])

  const getMediaClipType = useCallback((mediaType: string | undefined): TimelineClip["type"] => {
    return mediaType?.startsWith("audio/") ? "audio" : "video"
  }, [])

  const assertTrackTypeCompatible = useCallback((trackId: string, clipType: TimelineClip["type"], label: string) => {
    const targetType = getTrackClipType(trackId)
    if (targetType !== clipType) {
      const clipTypeLabel = clipType === "audio" ? "Audio" : "Video"
      const trackTypeLabel = targetType === "audio" ? "audio track" : "video track"
      throw new Error(`Cannot place ${clipTypeLabel.toLowerCase()} "${label}" on ${trackId} (${trackTypeLabel})`)
    }
  }, [getTrackClipType])

  const handleAction = useCallback(
    (action: AgentAction) => {
      switch (action.action) {
        case "SPLIT_CLIP":
          editor.splitClip(action.payload.clipId, action.payload.splitTimeSeconds)
          break
        case "SPLIT_AT_TIME": {
          const { timeSeconds, trackId } = action.payload
          const timePixels = timeSeconds * PIXELS_PER_SECOND
          const clipsAtTime = editor.timelineClips.filter((clip) => {
            const matchesTrack = !trackId || clip.trackId === trackId
            const withinClip = timePixels >= clip.startTime && timePixels < clip.startTime + clip.duration
            return matchesTrack && withinClip
          })
          for (const clip of clipsAtTime) editor.splitClip(clip.id, timeSeconds)
          break
        }
        case "TRIM_CLIP": {
          const clip = editor.timelineClips.find((item) => item.id === action.payload.clipId)
          if (!clip) break
          const updates: Partial<TimelineClip> = {}
          const trimStart = action.payload.trimStartSeconds ?? 0
          const trimEnd = action.payload.trimEndSeconds ?? 0
          const playbackRate = getClipPlaybackRate(clip)
          if (trimStart > 0) {
            const trimStartPixels = trimStart * PIXELS_PER_SECOND
            updates.startTime = clip.startTime + trimStartPixels
            updates.duration = clip.duration - trimStartPixels
            updates.sourceDuration = clip.sourceDuration - trimStartPixels * playbackRate
            updates.mediaOffset = clip.mediaOffset + trimStartPixels * playbackRate
          }
          if (trimEnd > 0) {
            const trimEndPixels = trimEnd * PIXELS_PER_SECOND
            updates.duration = Math.max(MIN_TIMELINE_DURATION_PIXELS, (updates.duration ?? clip.duration) - trimEndPixels)
            updates.sourceDuration = Math.max(
              MIN_TIMELINE_DURATION_PIXELS,
              (updates.sourceDuration ?? clip.sourceDuration) - trimEndPixels * playbackRate
            )
          }
          if (Object.keys(updates).length > 0) editor.updateClip(action.payload.clipId, updates)
          break
        }
        case "SET_CLIP_SPEED": {
          const clip = editor.timelineClips.find((item) => item.id === action.payload.clipId)
          if (!clip) break
          editor.updateClip(action.payload.clipId, {
            playbackRate: clampPlaybackRate(action.payload.playbackRate),
          })
          break
        }
        case "DELETE_CLIP":
          editor.removeClip(action.payload.clipId)
          break
        case "DELETE_AT_TIME": {
          const { timeSeconds, trackId } = action.payload
          const timePixels = timeSeconds * PIXELS_PER_SECOND
          const clipsAtTime = editor.timelineClips.filter((clip) => {
            const matchesTrack = !trackId || clip.trackId === trackId
            const withinClip = timePixels >= clip.startTime && timePixels < clip.startTime + clip.duration
            return matchesTrack && withinClip
          })
          for (const clip of clipsAtTime) editor.removeClip(clip.id)
          break
        }
        case "DELETE_ALL_CLIPS": {
          const clipsToDelete = action.payload.trackId
            ? editor.timelineClips.filter((clip) => clip.trackId === action.payload.trackId)
            : [...editor.timelineClips]
          for (const clip of clipsToDelete) editor.removeClip(clip.id)
          break
        }
        case "MOVE_CLIP": {
          const clip = editor.timelineClips.find((item) => item.id === action.payload.clipId)
          if (!clip) break
          const updates: Partial<TimelineClip> = {}
          if (action.payload.newStartTimeSeconds !== undefined) {
            updates.startTime = action.payload.newStartTimeSeconds * PIXELS_PER_SECOND
          }
          if (action.payload.newTrackId) {
            assertTrackTypeCompatible(action.payload.newTrackId, clip.type, clip.label)
            updates.trackId = action.payload.newTrackId
          }
          if (Object.keys(updates).length > 0) editor.updateClip(action.payload.clipId, updates)
          break
        }
        case "APPLY_EFFECT": {
          const targetClip = editor.timelineClips.find((item) => item.id === action.payload.clipId)
          if (targetClip) {
            const currentEffects = targetClip.effects ?? DEFAULT_CLIP_EFFECTS
            editor.updateClip(action.payload.clipId, {
              effects: { ...currentEffects, preset: action.payload.effect as typeof currentEffects.preset },
            })
          }
          break
        }
        case "APPLY_CHROMAKEY": {
          const targetClip = editor.timelineClips.find((item) => item.id === action.payload.clipId)
          if (targetClip) {
            const currentEffects = targetClip.effects ?? DEFAULT_CLIP_EFFECTS
            const currentChromakey = currentEffects.chromakey ?? {
              enabled: false,
              keyColor: "#00FF00",
              similarity: 0.4,
              smoothness: 0.1,
              spill: 0.3,
            }
            editor.updateClip(action.payload.clipId, {
              effects: {
                ...currentEffects,
                chromakey: {
                  enabled: action.payload.enabled,
                  keyColor: action.payload.keyColor ?? currentChromakey.keyColor,
                  similarity: action.payload.similarity ?? currentChromakey.similarity,
                  smoothness: action.payload.smoothness ?? currentChromakey.smoothness,
                  spill: action.payload.spill ?? currentChromakey.spill,
                },
              },
            })
          }
          break
        }
        case "ADD_MEDIA_TO_TIMELINE": {
          const media = editor.mediaFiles.find((item) => item.id === action.payload.mediaId)
          if (!media) break
          const clipType = getMediaClipType(media.type)
          assertTrackTypeCompatible(action.payload.trackId, clipType, media.name)
          editor.addClipToTimeline({
            id: `clip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
            mediaId: media.id,
            label: media.name,
            type: clipType,
            trackId: action.payload.trackId,
            startTime: (action.payload.startTimeSeconds ?? editor.currentTime) * PIXELS_PER_SECOND,
            duration: media.durationSeconds * PIXELS_PER_SECOND,
            sourceDuration: media.durationSeconds * PIXELS_PER_SECOND,
            playbackRate: 1,
            mediaOffset: 0,
            transform: undefined,
            effects: undefined,
          })
          break
        }
        case "CREATE_MORPH_TRANSITION":
        case "DUB_CLIP":
        case "ISOLATE_VOICE":
          break
      }
    },
    [assertTrackTypeCompatible, editor, getMediaClipType]
  )

  const handleIsolateVoice = useCallback(
    async (clipId: string, replaceOriginal = true): Promise<{ success: boolean; error?: string }> => {
      if (!replaceOriginal) {
        return { success: false, error: "The timeline editor currently only supports replace-original voice isolation." }
      }

      const sourceClip = editor.timelineClips.find((clip) => clip.id === clipId)
      if (!sourceClip) {
        return { success: false, error: `Could not find clip ${clipId}` }
      }

      const sourceMedia = editor.mediaFiles.find((media) => media.id === sourceClip.mediaId)
      if (!sourceMedia) {
        return { success: false, error: `Could not find media for clip ${clipId}` }
      }

      try {
        const sourceInput = await resolveServerMediaInput(sourceMedia)
        const response = await fetch("/api/cutos/isolate-voice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sourceInput),
        })

        const payload = await response.json().catch(() => ({}))
        if (!response.ok) {
          return { success: false, error: String(payload.error || "Voice isolation failed") }
        }

        const audioDataUrl = String(payload.audioDataUrl || "").trim()
        if (!audioDataUrl) {
          return { success: false, error: "Voice isolation did not return audio output" }
        }

        await upsertAgentReplacementAudio({
          sourceClip,
          sourceMedia,
          audioDataUrl,
          label: `Isolated Voice - ${sourceClip.label}`,
        })

        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Voice isolation failed",
        }
      }
    },
    [editor.mediaFiles, editor.timelineClips, resolveServerMediaInput, upsertAgentReplacementAudio]
  )

  const handleDubClip = useCallback(
    async (
      clipId: string,
      targetLanguage: string,
      replaceOriginal = true
    ): Promise<{ success: boolean; error?: string }> => {
      if (!replaceOriginal) {
        return { success: false, error: "The timeline editor currently only supports replace-original dubbing." }
      }

      const sourceClip = editor.timelineClips.find((clip) => clip.id === clipId)
      if (!sourceClip) {
        return { success: false, error: `Could not find clip ${clipId}` }
      }

      const sourceMedia = editor.mediaFiles.find((media) => media.id === sourceClip.mediaId)
      if (!sourceMedia) {
        return { success: false, error: `Could not find media for clip ${clipId}` }
      }

      const activeAudioModel = getActiveAudioModel()
      if (!activeAudioModel) {
        return { success: false, error: "Please enable an audio model before dubbing." }
      }

      const audioApiKey = getApiKeyForModel(activeAudioModel.id)
      if (!audioApiKey) {
        return { success: false, error: "Please configure the active audio model API key before dubbing." }
      }

      const normalizedLanguage = normalizeLanguageInput(targetLanguage)
      const dashScopeKey = getProviderById("qwen")?.apiKey

      try {
        const sourceInput = await resolveServerMediaInput(sourceMedia)
        const dubResponse = await fetch("/api/cutos/dub", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...sourceInput,
            apiKey: dashScopeKey,
            targetLanguage: normalizedLanguage.code,
          }),
        })

        const dubPayload = await dubResponse.json().catch(() => ({}))
        if (!dubResponse.ok) {
          return { success: false, error: String(dubPayload.error || "Dubbing translation failed") }
        }

        const translatedText = String(dubPayload.text || "").trim()
        if (!translatedText) {
          return { success: false, error: "No spoken content detected for dubbing" }
        }

        const dubbingAudio = await generateDubbingAudio({
          text: translatedText,
          mode: "dialogue",
          model: activeAudioModel.id,
          language: normalizedLanguage.label,
        })

        await upsertAgentReplacementAudio({
          sourceClip,
          sourceMedia,
          audioDataUrl: dubbingAudio.audioDataUrl,
          label: `Dubbed ${normalizedLanguage.label} - ${sourceClip.label}`,
          transcript: dubbingAudio.transcript || translatedText,
        })

        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Dubbing failed",
        }
      }
    },
    [editor.mediaFiles, editor.timelineClips, resolveServerMediaInput, upsertAgentReplacementAudio]
  )

  const updateMessage = useCallback(
    (messageId: string, transform: (message: DisplayMessage) => DisplayMessage) => {
      setMessages((prev) =>
        prev.map((message) => (message.id === messageId ? transform(message) : message))
      )
    },
    []
  )

  const updateMessageToolCall = useCallback(
    (messageId: string, toolCallId: string, update: Partial<ToolCallInfo>) => {
      updateMessage(messageId, (message) => ({
        ...message,
        toolCalls: message.toolCalls?.map((toolCall) =>
          toolCall.id === toolCallId ? { ...toolCall, ...update } : toolCall
        ),
      }))
    },
    [updateMessage]
  )

  const clearVisibleConversation = useCallback(() => {
    setMessages([])
    setError(null)
    setStatus("idle")
  }, [])

  const resetCurrentKodeSession = useCallback(async (options: SessionCleanupOptions = {}) => {
    if (status !== "idle" || isResettingKodeSessions) return false
    if (!options.skipConfirm) {
      const confirmed = window.confirm(
        "重置当前时间线编辑会话？这会清空当前编辑会话对应的服务端历史。"
      )
      if (!confirmed) return false
    }

    setIsResettingKodeSessions(true)
    try {
      const result = await resetKodeSessionsRequest({ agentId: sessionIdRef.current })
      if (options.clearUi) {
        clearVisibleConversation()
      }
      await refreshKodeSessionStats()
      showAlert(`已重置当前时间线编辑会话，清理 ${result.deletedCount} 条 BigBanana 会话记录。`, {
        type: "success",
        title: "会话已重置",
      })
      return true
    } catch (resetError) {
      const message = resetError instanceof Error ? resetError.message : "Reset failed"
      showAlert(message, { type: "error", title: "重置失败" })
      return false
    } finally {
      setIsResettingKodeSessions(false)
    }
  }, [clearVisibleConversation, isResettingKodeSessions, refreshKodeSessionStats, showAlert, status])

  const clearAllKodeSessions = useCallback(async (options: SessionCleanupOptions = {}) => {
    if (status !== "idle" || isResettingKodeSessions) return false
    if (!options.skipConfirm) {
      const confirmed = window.confirm(
        "清空当前浏览器实例里的本地 BigBanana 会话缓存？这会影响当前设备上的 DramaAgent 和时间线编辑调试历史。"
      )
      if (!confirmed) return false
    }

    setIsResettingKodeSessions(true)
    try {
      const result = await resetKodeSessionsRequest({ prefix: clientScopeRef.current })
      if (options.clearUi) {
        clearVisibleConversation()
      }
      await refreshKodeSessionStats()
      showAlert(
        `已清空 ${result.deletedCount} 条本地 BigBanana 会话，剩余 ${result.remainingCount} 条。`,
        { type: "success", title: "本地会话已清理" }
      )
      return true
    } catch (resetError) {
      const message = resetError instanceof Error ? resetError.message : "Cleanup failed"
      showAlert(message, { type: "error", title: "清理失败" })
      return false
    } finally {
      setIsResettingKodeSessions(false)
    }
  }, [clearVisibleConversation, isResettingKodeSessions, refreshKodeSessionStats, showAlert, status])

  const executeToolCall = useCallback(
    async (messageId: string, toolCall: KodeToolCallResult) => {
      const inputPayload = (toolCall.input || {}) as Record<string, unknown>

      if (toolCall.status === "error") {
        const message = toolCall.error || "Tool planning failed"
        updateMessageToolCall(messageId, toolCall.id, {
          status: "error",
          description: message,
        })
        showAlert(message, { type: "warning" })
        return
      }

      try {
        switch (toolCall.name) {
          case "dubClip": {
            const result = await handleDubClip(
              String(inputPayload.clipId || ""),
              String(inputPayload.targetLanguage || ""),
              inputPayload.replaceOriginal !== false
            )
            const normalizedLanguage = normalizeLanguageInput(String(inputPayload.targetLanguage || ""))
            updateMessageToolCall(messageId, toolCall.id, {
              status: result.success ? "success" : "error",
              description: result.success
                ? `Dubbed to ${normalizedLanguage.label}`
                : (result.error || "Dubbing failed"),
            })
            return
          }
          case "isolateVoice": {
            const result = await handleIsolateVoice(
              String(inputPayload.clipId || ""),
              inputPayload.replaceOriginal !== false
            )
            updateMessageToolCall(messageId, toolCall.id, {
              status: result.success ? "success" : "error",
              description: result.success ? "Voice isolated" : (result.error || "Voice isolation failed"),
            })
            return
          }
          case "createMorphTransition": {
            const fromClip = editor.timelineClips.find((clip) => clip.id === String(inputPayload.fromClipId || ""))
            const toClip = editor.timelineClips.find((clip) => clip.id === String(inputPayload.toClipId || ""))
            const durationSeconds = Number(inputPayload.durationSeconds || 5)

            if (!fromClip || !toClip) {
              updateMessageToolCall(messageId, toolCall.id, {
                status: "error",
                description: "Could not find clips for morph transition",
              })
              return
            }

            const { createMorphTransition } = await import("@/lib/cutos/morph-transition")
            const result = await createMorphTransition(fromClip, toClip, editor.mediaFiles, editor.projectId || "", durationSeconds)
            editor.addMediaFiles([result.media])
            editor.addClipToTimeline(result.clip)
            editor.updateClip(result.toClipUpdate.clipId, { startTime: result.toClipUpdate.newStartTime })
            updateMessageToolCall(messageId, toolCall.id, {
              status: "success",
              description: "Morph transition added",
            })
            return
          }
          default: {
            const nextAction = toolCall.result?.action as AgentAction | undefined
            if (!nextAction) {
              updateMessageToolCall(messageId, toolCall.id, {
                status: "error",
                description: "Tool result did not contain an executable action",
              })
              return
            }

            handleAction(nextAction)
            updateMessageToolCall(messageId, toolCall.id, {
              status: "success",
              description:
                String(toolCall.result?.summary || "").trim() || getToolDescription(toolCall.name, inputPayload),
            })
          }
        }
      } catch (executionError) {
        const message = executionError instanceof Error ? executionError.message : "Execution failed"
        updateMessageToolCall(messageId, toolCall.id, {
          status: "error",
          description: message,
        })
        showAlert(message, { type: "warning" })
      }
    },
    [editor, handleAction, handleDubClip, handleIsolateVoice, showAlert, updateMessageToolCall]
  )

  const sendMessage = useCallback(
    async ({ text }: { text: string }) => {
      const message = String(text || "").trim()
      const modelConfig = buildModelConfig()

      if (!message) return
      if (!modelConfig) {
        showAlert("Please configure a chat model and API key first.", { type: "warning" })
        return
      }

      setError(null)
      setStatus("submitted")
      const assistantMessageId = createMessageId()
      setMessages((prev) => [
        ...prev,
        { id: createMessageId(), role: "user", content: message },
        { id: assistantMessageId, role: "assistant", content: "" },
      ])

      try {
        const response = await streamCutOSAgentTurn(
          {
            agentId: sessionIdRef.current,
            input: message,
            timelineState: getTimelineContext(),
            modelConfig,
          },
          {
            onTextDelta: ({ text }) => {
              setStatus("streaming")
              updateMessage(assistantMessageId, (current) => ({
                ...current,
                content: text,
              }))
            },
            onEvent: (event) => {
              setStatus("streaming")
              const nextEvent = buildKodeEventHistory([event])[0]
              if (!nextEvent) return

              updateMessage(assistantMessageId, (current) => ({
                ...current,
                kodeEvents: [
                  ...(current.kodeEvents || []).filter((existing) => existing.id !== nextEvent.id),
                  nextEvent,
                ],
              }))
            },
          }
        )

        const kodeEvents = buildKodeEventHistory(response.events || [])
        const initialToolCalls: ToolCallInfo[] = response.toolCalls.map((toolCall) => ({
          id: toolCall.id,
          name: toolCall.name,
          description: getToolDescription(toolCall.name, toolCall.input || {}),
          status: "running",
        }))

        updateMessage(assistantMessageId, (current) => ({
          ...current,
          content:
            response.text ||
            (initialToolCalls.length > 0
              ? "I planned the requested edits and am applying them now."
              : kodeEvents.length > 0
              ? "BigBanana finished this planning pass."
              : current.content),
          kodeEvents: kodeEvents.length > 0 ? kodeEvents : current.kodeEvents,
          toolCalls: initialToolCalls.length > 0 ? initialToolCalls : undefined,
          steps: initialToolCalls.length > 0 ? initialToolCalls.length : undefined,
        }))

        if (response.toolCalls.length > 0) {
          setStatus("streaming")
          for (const toolCall of response.toolCalls) {
            // eslint-disable-next-line no-await-in-loop
            await executeToolCall(assistantMessageId, toolCall)
          }
        }
      } catch (requestError) {
        const nextError =
          requestError instanceof Error ? requestError : new Error("Agent request failed")
        setError(nextError)
        updateMessage(assistantMessageId, (current) => ({
          ...current,
          content: current.content
            ? `${current.content}\n\nAgent request failed: ${nextError.message}`
            : `Agent request failed: ${nextError.message}`,
        }))
        showAlert(nextError.message, { type: "error" })
      } finally {
        setStatus("idle")
        void refreshKodeSessionStats()
      }
    },
    [buildModelConfig, executeToolCall, getTimelineContext, refreshKodeSessionStats, showAlert, updateMessage]
  )

  const isLoading = status === "streaming" || status === "submitted"

  useEffect(() => {
    const pendingHandoff = peekAgentHandoff("cutos-editor")
    if (!pendingHandoff?.autoRun) return
    if (!buildModelConfig()) return
    if (status !== "idle") return
    if (autoRoutedHandoffIdRef.current === pendingHandoff.id) return

    autoRoutedHandoffIdRef.current = pendingHandoff.id
    consumeAgentHandoff("cutos-editor")
    void sendMessage({ text: pendingHandoff.message })
  }, [buildModelConfig, sendMessage, status])

  useEffect(() => {
    void refreshKodeSessionStats()
  }, [refreshKodeSessionStats])

  const clearChat = useCallback(() => {
    sessionIdRef.current = createSessionId(clientScopeRef.current)
    setSessionIdLabel(sessionIdRef.current)
    setMessages([])
    setError(null)
    setStatus("idle")
    void refreshKodeSessionStats()
  }, [refreshKodeSessionStats])

  const currentKodeSessionSummary =
    kodeSessionStats?.sessions.find((session) => session.agentId === sessionIdLabel) || null

  const recentKodeSessions: KodeSessionInfo[] = (kodeSessionStats?.sessions || []).slice(0, 4)

  const handleSubmit = useCallback(
    async (event?: { preventDefault?: () => void }) => {
      event?.preventDefault?.()
      if (isLoading) return
      const message = input
      setInput("")
      await sendMessage({ text: message })
    },
    [input, isLoading, sendMessage]
  )

  const sendQuickAction = useCallback(
    async (message: string) => {
      if (isLoading) return
      await sendMessage({ text: message })
    },
    [isLoading, sendMessage]
  )

  return {
    messages,
    status,
    input,
    setInput,
    handleInputChange: useCallback((e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setInput(e.target.value), []),
    isLoading,
    isLoadingHistory: false,
    handleSubmit,
    sendQuickAction,
    sendCurrentMessage: useCallback(
      async () => {
        if (isLoading) return
        const message = input
        setInput("")
        await sendMessage({ text: message })
      },
      [input, isLoading, sendMessage]
    ),
    sendSuggestion: useCallback(async (message: string) => {
      if (isLoading) return
      await sendMessage({ text: message })
    }, [isLoading, sendMessage]),
    sendMessage,
    clearChat,
    currentSessionId: sessionIdLabel,
    kodeSessionStats,
    currentKodeSessionSummary,
    recentKodeSessions,
    isLoadingKodeSessionStats,
    isResettingKodeSessions,
    refreshKodeSessionStats,
    resetCurrentKodeSession,
    clearAllKodeSessions,
    error,
  }
}
