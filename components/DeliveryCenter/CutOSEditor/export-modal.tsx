"use client"

import { useState, useRef, useCallback, useEffect } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Download, Loader2, Check, AlertCircle, Film } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { useEditor, PIXELS_PER_SECOND, DEFAULT_CLIP_TRANSFORM, DEFAULT_CLIP_EFFECTS, type TimelineClip } from "./editor-context"
import type { ClipEffects } from "./types"
import { getClipMediaTimeAtTimelineSeconds, getClipPlaybackRate, getClipSourceEndSeconds } from "./clip-timing"
import { ChromakeyProcessor, type ChromakeyOptions } from "../../../lib/cutos/chromakey"
import { transcodeExportBlobToMp4 } from "../../../services/cutosExportService"
import { fetchMediaWithCorsFallback } from "../../../services/mediaFetchService"
import { isOpfsVideoRef, resolveVideoToBlob } from "../../../services/videoStorageService"
import { mediaExtension } from "../../../services/deliveryAssets"
import { requestDownload } from "../../../services/exportService"

interface ExportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type ExportFormat = "mp4" | "webm"
type ExportQuality = "low" | "medium" | "high"
type RecorderExtension = "mp4" | "webm"
type ExportModalTranslator = (key: string, defaultValue: string, options?: Record<string, unknown>) => string

interface RecorderOutputFormat {
  mimeType: string
  extension: RecorderExtension
  needsMp4Transcode: boolean
}

const QUALITY_BITRATES: Record<ExportQuality, number> = {
  low: 2_500_000,
  medium: 5_000_000,
  high: 10_000_000,
}

const getQualityOptions = (tt: ExportModalTranslator) => [
  { key: "low" as const, label: tt("quality.low", "低 (2.5 Mbps)") },
  { key: "medium" as const, label: tt("quality.medium", "中 (5 Mbps)") },
  { key: "high" as const, label: tt("quality.high", "高 (10 Mbps)") },
]

const WEBM_RECORDER_MIME_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
] as const

const MP4_RECORDER_MIME_TYPES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1.4d401f,mp4a.40.2",
  "video/mp4",
] as const

const pickSupportedRecorderMimeType = (candidates: readonly string[]): string | null => {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return null
  }

  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate
    }
  }

  return null
}

const resolveRecorderOutputFormat = (targetFormat: ExportFormat, tt: ExportModalTranslator): RecorderOutputFormat => {
  if (targetFormat === "mp4") {
    const nativeMp4MimeType = pickSupportedRecorderMimeType(MP4_RECORDER_MIME_TYPES)
    if (nativeMp4MimeType) {
      return {
        mimeType: nativeMp4MimeType,
        extension: "mp4",
        needsMp4Transcode: false,
      }
    }
  }

  const webmMimeType = pickSupportedRecorderMimeType(WEBM_RECORDER_MIME_TYPES)
  if (!webmMimeType) {
    throw new Error(
      targetFormat === "mp4"
        ? tt("errors.browserCannotExportMp4", "当前浏览器无法生成 MP4 导出，请检查录制能力。")
        : tt("errors.browserCannotRecord", "当前浏览器不支持视频导出录制。")
    )
  }

  return {
    mimeType: webmMimeType,
    extension: "webm",
    needsMp4Transcode: targetFormat === "mp4",
  }
}

// Build CSS filter string from effects
function buildFilterString(effects: ClipEffects): string {
  const filters: string[] = []

  switch (effects.preset) {
    case "grayscale":
      filters.push("grayscale(100%)")
      break
    case "sepia":
      filters.push("sepia(100%)")
      break
    case "invert":
      filters.push("invert(100%)")
      break
    case "cyberpunk":
      filters.push("saturate(180%)", "hue-rotate(280deg)", "contrast(130%)", "brightness(110%)")
      break
    case "noir":
      filters.push("grayscale(100%)", "contrast(150%)", "brightness(85%)")
      break
    case "vhs":
      filters.push("saturate(130%)", "contrast(115%)", "brightness(105%)", "sepia(20%)")
      break
    case "glitch":
      filters.push("contrast(130%)", "saturate(150%)")
      break
    case "ascii":
      // Dreamy/Bloom effect - soft glow look
      filters.push("brightness(115%)", "contrast(90%)", "saturate(120%)", "blur(0.5px)")
      break
  }

  if (effects.blur > 0) filters.push(`blur(${effects.blur}px)`)
  if (effects.brightness !== 100) filters.push(`brightness(${effects.brightness}%)`)
  if (effects.contrast !== 100) filters.push(`contrast(${effects.contrast}%)`)
  if (effects.saturate !== 100) filters.push(`saturate(${effects.saturate}%)`)
  if (effects.hueRotate > 0) filters.push(`hue-rotate(${effects.hueRotate}deg)`)

  return filters.join(" ")
}

const TRACK_PRIORITY = ["V2", "V1", "A2", "A1"]

export function ExportModal({ open, onOpenChange }: ExportModalProps) {
  const { t } = useTranslation("deliveryCenter")
  const tt = (key: string, defaultValue: string, options?: Record<string, unknown>) =>
    t(`cutosEditor.exportModal.${key}`, { defaultValue, ...options })
  const { timelineClips, mediaFiles, trackMuted, trackVisible } = useEditor()
  const qualityOptions = getQualityOptions(tt)

  const [format, setFormat] = useState<ExportFormat>("webm")
  const [quality, setQuality] = useState<ExportQuality>("medium")
  const [isExporting, setIsExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [statusText, setStatusText] = useState("")

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const abortRef = useRef(false)
  const transcodeAbortControllerRef = useRef<AbortController | null>(null)

  const clips = timelineClips
    .filter((clip) => trackVisible[clip.trackId] !== false && (clip.type === "video" || !trackMuted[clip.trackId]))
    .sort((a, b) => a.startTime - b.startTime)
  const videoClips = clips.filter((clip) => clip.type === "video")
  const audioClips = clips.filter((clip) => clip.type === "audio")
  const exportEndTime = clips.reduce((max, clip) =>
    Math.max(max, (clip.startTime + clip.duration) / PIXELS_PER_SECOND), 0)
  const hasClips = videoClips.length > 0 && exportEndTime > 0
  const mutedTracks = Object.keys(trackMuted).filter((track) => trackMuted[track])
  let recorderOutput: RecorderOutputFormat | undefined
  let preflightError = ""
  if (open && hasClips) {
    try {
      recorderOutput = resolveRecorderOutputFormat(format, tt)
      const missing = clips.find((clip) => {
        const media = mediaFiles.find((item) => item.id === clip.mediaId)
        return !(media?.objectUrl || media?.storageUrl) || !(clip.duration > 0)
      })
      if (missing) preflightError = tt("errors.missingClip", "片段「{{name}}」缺失或无法读取", { name: missing.label })
      else if (typeof HTMLCanvasElement === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
        preflightError = tt("errors.browserCannotRecord", "当前浏览器不支持视频导出录制。")
      } else if (typeof AudioContext === "undefined") preflightError = tt("errors.noAudio", "无法建立音轨")
    } catch (e) {
      preflightError = e instanceof Error ? e.message : tt("errors.initEncoderFailed", "无法初始化导出编码器")
    }
  }

  // Reset state when modal opens
  useEffect(() => {
    if (open) {
      setProgress(0)
      setError(null)
      setSuccess(false)
      setStatusText("")
      abortRef.current = false
      transcodeAbortControllerRef.current = null
    }
  }, [open])

  const handleExport = useCallback(async () => {
    if (!canvasRef.current || !hasClips || preflightError || !recorderOutput || isExporting) return

    setIsExporting(true)
    setProgress(0)
    setError(null)
    setSuccess(false)
    setStatusText(tt("status.loadingMedia", "正在加载素材..."))
    abortRef.current = false
    transcodeAbortControllerRef.current = null

    const canvas = canvasRef.current
    const ctx = canvas.getContext("2d", { alpha: false })
    if (!ctx) {
      setError(tt("errors.noCanvasContext", "无法获取画布上下文"))
      setIsExporting(false)
      return
    }

    // Set canvas size (1080p)
    canvas.width = 1920
    canvas.height = 1080

    // Create and preload media elements for each clip
    const videoElements: Map<string, HTMLVideoElement> = new Map()
    const audioElements: Map<string, HTMLAudioElement> = new Map()
    const mediaSourceRevokers: Array<() => void> = []
    const releaseMedia = () => {
      for (const element of [...videoElements.values(), ...audioElements.values()]) {
        element.pause()
        element.removeAttribute("src")
        element.load()
      }
      mediaSourceRevokers.forEach((revoke) => revoke())
    }

    const resolveExportMediaSrc = async (source: string): Promise<{ src: string; revoke?: () => void }> => {
      if (!source) {
        throw new Error(tt("errors.emptyMediaSource", "媒体地址为空"))
      }

      if (source.startsWith("blob:") || source.startsWith("data:")) {
        return { src: source }
      }

      if (isOpfsVideoRef(source)) {
        const blob = await resolveVideoToBlob(source)
        const objectUrl = URL.createObjectURL(blob)
        return {
          src: objectUrl,
          revoke: () => URL.revokeObjectURL(objectUrl),
        }
      }

      if (/^https?:\/\//i.test(source)) {
        const response = await fetchMediaWithCorsFallback(source)
        if (!response.ok) {
          throw new Error(tt("errors.remoteMediaFetchFailed", "获取远程媒体失败：HTTP {{status}}", { status: response.status }))
        }
        const blob = await response.blob()
        const objectUrl = URL.createObjectURL(blob)
        return {
          src: objectUrl,
          revoke: () => URL.revokeObjectURL(objectUrl),
        }
      }

      return { src: source }
    }

    const preloadMediaElement = async (
      element: HTMLVideoElement | HTMLAudioElement,
      mediaUrl: string
    ) => {
      await new Promise<void>((resolve, reject) => {
        const finish = (ok: boolean) => {
          clearTimeout(timeoutId)
          element.oncanplay = null
          element.onerror = null
          if (ok && element.duration > 0) resolve()
          else reject(new Error(tt("errors.loadMediaFailed", "加载导出媒体失败")))
        }
        const timeoutId = setTimeout(() => finish(false), 30000)
        element.oncanplay = () => finish(true)
        element.onerror = () => finish(false)
        element.src = mediaUrl
        element.load()
      })
    }

    let loadingClip = ""
    try {
      for (const clip of videoClips) {
        loadingClip = clip.label
        const media = mediaFiles.find(m => m.id === clip.mediaId)
        const resolvedVideo = await resolveExportMediaSrc(media?.objectUrl || media?.storageUrl || "")
        if (resolvedVideo.revoke) mediaSourceRevokers.push(resolvedVideo.revoke)

        const video = document.createElement("video")
        video.muted = true
        video.volume = 1
        video.playsInline = true
        video.preload = "auto"

        videoElements.set(clip.id, video)
        await preloadMediaElement(video, resolvedVideo.src)
        if (!video.videoWidth || video.duration + 0.1 < getClipSourceEndSeconds(clip)) throw new Error()

        const mediaOffset = clip.mediaOffset / PIXELS_PER_SECOND
        video.playbackRate = getClipPlaybackRate(clip)
        video.currentTime = mediaOffset

        await new Promise<void>(resolve => {
          video.onseeked = () => resolve()
          setTimeout(resolve, 500)
        })

      }

      for (const clip of audioClips) {
        loadingClip = clip.label
        const media = mediaFiles.find(m => m.id === clip.mediaId)
        const resolvedAudio = await resolveExportMediaSrc(media?.objectUrl || media?.storageUrl || "")
        if (resolvedAudio.revoke) mediaSourceRevokers.push(resolvedAudio.revoke)

        const audio = document.createElement("audio")
        audio.muted = true
        audio.volume = 1
        audio.preload = "auto"

        audioElements.set(clip.id, audio)
        await preloadMediaElement(audio, resolvedAudio.src)

        const mediaOffset = clip.mediaOffset / PIXELS_PER_SECOND
        if (mediaOffset >= audio.duration) throw new Error()
        audio.playbackRate = getClipPlaybackRate(clip)
        audio.currentTime = mediaOffset

        await new Promise<void>(resolve => {
          audio.onseeked = () => resolve()
          setTimeout(resolve, 500)
        })

      }
    } catch {
      releaseMedia()
      setError(tt("errors.missingClip", "片段「{{name}}」缺失或无法读取", { name: loadingClip }))
      setIsExporting(false)
      return
    }

    setStatusText(tt("status.renderingTimeline", "正在渲染时间线..."))

    let stream: MediaStream
    try {
      stream = canvas.captureStream(30)
      if (!stream.getVideoTracks().length) throw new Error()
    } catch {
      releaseMedia()
      setError(tt("errors.initEncoderFailed", "无法初始化导出编码器"))
      setIsExporting(false)
      return
    }

    // Setup audio capture using Web Audio API
    let audioContext: AudioContext | null = null
    let audioDestination: MediaStreamAudioDestinationNode | null = null
    const audioGains: Map<string, GainNode> = new Map()

    try {
      audioContext = new AudioContext()
      audioDestination = audioContext.createMediaStreamDestination()

      const registerAudioNode = (clipId: string, element: HTMLMediaElement) => {
        if (!audioContext || !audioDestination) return
        const source = audioContext.createMediaElementSource(element)
        const gain = audioContext.createGain()
        gain.gain.value = 0
        source.connect(gain)
        gain.connect(audioDestination)
        audioGains.set(clipId, gain)
        element.muted = false
        element.volume = 1
      }

      for (const [clipId, video] of videoElements) {
        registerAudioNode(clipId, video)
      }

      for (const [clipId, audio] of audioElements) {
        registerAudioNode(clipId, audio)
      }

      if (audioContext.state === "suspended") {
        await audioContext.resume()
      }

      const audioTracks = audioDestination.stream.getAudioTracks()
      if (!audioTracks.length || audioContext.state !== "running") throw new Error()
      stream.addTrack(audioTracks[0])
    } catch {
      releaseMedia()
      stream.getTracks().forEach((track) => track.stop())
      await audioContext?.close().catch(() => undefined)
      setError(tt("errors.noAudio", "无法建立音轨"))
      setIsExporting(false)
      return
    }

    const releaseRecording = async () => {
      releaseMedia()
      stream.getTracks().forEach((track) => track.stop())
      await audioContext?.close().catch(() => undefined)
    }
    let recorder: MediaRecorder
    const chunks: Blob[] = []
    try {
      recorder = new MediaRecorder(stream, {
        mimeType: recorderOutput.mimeType,
        videoBitsPerSecond: QUALITY_BITRATES[quality],
      })
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data)
      }
      recorder.start(100)
    } catch {
      await releaseRecording()
      setError(tt("errors.initEncoderFailed", "无法初始化导出编码器"))
      setIsExporting(false)
      return
    }

    let complete = false
    let rejectRender: () => void
    const exportPromise = new Promise<Blob>((resolve, reject) => {
      rejectRender = () => reject(new Error(tt("errors.recordFailed", "录制导出失败")))
      recorder.onerror = rejectRender
      recorder.onstop = () => {
        if (abortRef.current) {
          reject(new Error(tt("errors.exportCanceled", "已取消导出")))
          return
        }
        if (!complete || !chunks.length) rejectRender()
        else resolve(new Blob(chunks, { type: recorderOutput.mimeType }))
      }
    })
    // The recorder can stop while an effect is still being initialized.
    void exportPromise.catch(() => undefined)

    // Track export state
    let exportStartTime = performance.now()

    const drawnClips = new Set<string>()

    // Setup chromakey processor for clips that need it
    const chromakeyCanvas = document.createElement("canvas")
    chromakeyCanvas.width = canvas.width
    chromakeyCanvas.height = canvas.height
    let chromakeyProcessor: ChromakeyProcessor | null = null

    // Helper to find all clips at a given timeline time, sorted by track
    // Returns clips sorted for drawing order (bottom to top): A1, A2, V1, V2
    const findClipsAtTime = (timelineTime: number): TimelineClip[] => {
      const timePixels = timelineTime * PIXELS_PER_SECOND
      const clipsAtTime = clips.filter(c => {
        return timePixels >= c.startTime && timePixels < c.startTime + c.duration
      })
      // Sort by track for drawing order - bottom first (A1 < A2 < V1 < V2)
      const trackDrawOrder = ["A1", "A2", "V1", "V2"]
      return clipsAtTime.sort((a, b) => {
        const aIndex = trackDrawOrder.indexOf(a.trackId)
        const bIndex = trackDrawOrder.indexOf(b.trackId)
        return aIndex - bIndex
      })
    }

    // Helper to calculate draw dimensions and position for a video
    const getDrawParams = (video: HTMLVideoElement, clip: TimelineClip) => {
      const transform = clip.transform ?? DEFAULT_CLIP_TRANSFORM
      const videoAspect = video.videoWidth / video.videoHeight
      const canvasAspect = canvas.width / canvas.height

      let drawWidth: number, drawHeight: number
      if (videoAspect > canvasAspect) {
        drawWidth = canvas.width
        drawHeight = canvas.width / videoAspect
      } else {
        drawHeight = canvas.height
        drawWidth = canvas.height * videoAspect
      }

      // Apply scale
      const scale = transform.scale / 100
      drawWidth *= scale
      drawHeight *= scale

      const drawX = (canvas.width - drawWidth) / 2 + transform.positionX
      const drawY = (canvas.height - drawHeight) / 2 + transform.positionY

      return { drawX, drawY, drawWidth, drawHeight, transform }
    }

    // Helper to draw a single video layer (without chromakey)
    const drawVideoLayer = (video: HTMLVideoElement, clip: TimelineClip, clearCanvas: boolean = true) => {
      const effects = clip.effects ?? DEFAULT_CLIP_EFFECTS
      const { drawX, drawY, drawWidth, drawHeight, transform } = getDrawParams(video, clip)

      if (clearCanvas) {
        ctx.fillStyle = "#000000"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }

      ctx.save()
      const filterString = buildFilterString(effects)
      ctx.filter = filterString || "none"
      ctx.globalAlpha = transform.opacity / 100

      ctx.drawImage(video, drawX, drawY, drawWidth, drawHeight)
      ctx.restore()
    }

    // Calculate timeline time from elapsed export time
    const getTimelineTime = () => {
      return (performance.now() - exportStartTime) / 1000
    }

    const syncMediaElement = async (
      element: HTMLMediaElement,
      clip: TimelineClip,
      timelineTime: number,
      driftThreshold: number = 0.15
    ) => {
      const expectedTime = getClipMediaTimeAtTimelineSeconds(clip, timelineTime)
      const sourceEnd = getClipSourceEndSeconds(clip)
      const duration = Number.isFinite(element.duration) && element.duration > 0
        ? Math.min(element.duration, sourceEnd)
        : sourceEnd
      const clampedTime = Math.max(0, Math.min(expectedTime, duration || expectedTime))

      if (Math.abs(element.playbackRate - getClipPlaybackRate(clip)) > 0.001) {
        element.playbackRate = getClipPlaybackRate(clip)
      }

      if (Math.abs(element.currentTime - clampedTime) > driftThreshold) {
        element.currentTime = clampedTime
      }
    }

    const setGainValue = (clipId: string, value: number) => {
      const gain = audioGains.get(clipId)
      if (!gain) return
      if (gain.gain.value !== value) {
        gain.gain.value = value
      }
    }

    // Track which videos are currently active for audio management
    const activeVideoIds = new Set<string>()

    // Main render loop using requestAnimationFrame with explicit time sync
    const renderLoop = async () => {
      if (recorder.state === "inactive") return
      if (abortRef.current) {
        videoElements.forEach(video => video.pause())
        audioElements.forEach(audio => audio.pause())
        recorder.stop()
        return
      }

      const timelineTime = getTimelineTime()

      if (timelineTime >= exportEndTime) {
        videoElements.forEach(video => video.pause())
        audioElements.forEach(audio => audio.pause())
        complete = videoClips.every((clip) => drawnClips.has(clip.id))
        recorder.stop()
        return
      }

      setProgress(Math.min(98, Math.floor((timelineTime / exportEndTime) * 100)))

      const clipsAtTime = findClipsAtTime(timelineTime)
      const videoClipsAtTime = clipsAtTime.filter((clip) => clip.type === "video")
      const audioClipsAtTime = clipsAtTime.filter((clip) => clip.type === "audio")
      const activeVideoClip = [...videoClipsAtTime].sort((a, b) => TRACK_PRIORITY.indexOf(a.trackId) - TRACK_PRIORITY.indexOf(b.trackId))[0] ?? null
      const activeAudioClip = [...audioClipsAtTime].sort((a, b) => TRACK_PRIORITY.indexOf(a.trackId) - TRACK_PRIORITY.indexOf(b.trackId))[0] ?? null
      const shouldMuteDubbing = activeAudioClip?.trackId ? (trackMuted[activeAudioClip.trackId] ?? false) : true

      if (clipsAtTime.length > 0) {
        ctx.fillStyle = "#000000"
        ctx.fillRect(0, 0, canvas.width, canvas.height)

        const newActiveVideoIds = new Set<string>()

        for (const clip of videoClipsAtTime) {
          const video = videoElements.get(clip.id)
          if (!video || video.error) throw new Error()
          if (video.readyState < 2) continue

          newActiveVideoIds.add(clip.id)
          await syncMediaElement(video, clip, timelineTime, 0.1)

          if (video.paused) {
            await video.play()
          }

          const shouldMuteVideoAudio =
            (trackMuted[clip.trackId] ?? false) ||
            clip.id !== activeVideoClip?.id ||
            (!!activeAudioClip && !shouldMuteDubbing)
          setGainValue(clip.id, shouldMuteVideoAudio ? 0 : 1)

          const effects = clip.effects ?? DEFAULT_CLIP_EFFECTS
          if (effects.chromakey?.enabled && chromakeyProcessor) {
            if (chromakeyProcessor.isReady()) {
              const chromakeyOptions: ChromakeyOptions = {
                keyColor: effects.chromakey?.keyColor ?? "#00FF00",
                similarity: effects.chromakey?.similarity ?? 0.4,
                smoothness: effects.chromakey?.smoothness ?? 0.1,
                spill: effects.chromakey?.spill ?? 0.3,
              }

              chromakeyProcessor.processFrame(video, chromakeyOptions)

              const { drawX, drawY, drawWidth, drawHeight, transform } = getDrawParams(video, clip)
              ctx.save()
              const filterString = buildFilterString(effects)
              ctx.filter = filterString || "none"
              ctx.globalAlpha = transform.opacity / 100
              ctx.drawImage(chromakeyCanvas, drawX, drawY, drawWidth, drawHeight)
              ctx.restore()
            } else throw new Error()
          } else {
            drawVideoLayer(video, clip, false)
          }

          drawnClips.add(clip.id)
        }

        for (const clipId of activeVideoIds) {
          if (!newActiveVideoIds.has(clipId)) {
            const video = videoElements.get(clipId)
            if (video && !video.paused) {
              video.pause()
            }
            setGainValue(clipId, 0)
          }
        }

        activeVideoIds.clear()
        newActiveVideoIds.forEach(id => activeVideoIds.add(id))
      } else {
        ctx.fillStyle = "#000000"
        ctx.fillRect(0, 0, canvas.width, canvas.height)

        videoElements.forEach((video, clipId) => {
          if (!video.paused) video.pause()
          setGainValue(clipId, 0)
        })
        activeVideoIds.clear()
      }

      for (const [clipId, audio] of audioElements) {
        const clip = audioClips.find((item) => item.id === clipId)
        const isActiveAudio = clipId === activeAudioClip?.id && clip && !shouldMuteDubbing

        if (!clip || !isActiveAudio) {
          if (!audio.paused) audio.pause()
          setGainValue(clipId, 0)
          continue
        }

        if (audio.error) throw new Error()
        if (getClipMediaTimeAtTimelineSeconds(clip, timelineTime) >= audio.duration) {
          setGainValue(clipId, 0)
          continue
        }
        await syncMediaElement(audio, clip, timelineTime)
        if (audio.paused) await audio.play()
        setGainValue(clipId, 1)
      }

      requestAnimationFrame(() => void renderLoop().catch(rejectRender))
    }

    try {
      if (clips.some(c => c.effects?.chromakey?.enabled)) {
        chromakeyProcessor = new ChromakeyProcessor(chromakeyCanvas)
        if (!chromakeyProcessor.isReady()) throw new Error(tt("errors.recordFailed", "录制导出失败"))
      }
      exportStartTime = performance.now()
      void renderLoop().catch(rejectRender)
      const recordedBlob = await exportPromise
      let finalBlob = recordedBlob
      if (await mediaExtension(recordedBlob, "video") !== recorderOutput.extension) {
        throw new Error(tt("errors.invalidFormat", "输出文件格式不符"))
      }

      if (format === "mp4" && recorderOutput.needsMp4Transcode) {
        setStatusText(tt("status.transcodingMp4", "正在转码为 MP4..."))
        setProgress((current) => Math.max(current, 99))
        const abortController = new AbortController()
        transcodeAbortControllerRef.current = abortController
        try {
          finalBlob = await transcodeExportBlobToMp4(recordedBlob, {
            signal: abortController.signal,
          })
        } catch {
          throw new Error(tt("errors.transcode", "MP4 转码失败"))
        } finally {
          transcodeAbortControllerRef.current = null
        }
      }

      setStatusText(tt("status.preparingDownload", "正在准备下载..."))

      if (await mediaExtension(finalBlob, "video") !== format) {
        throw new Error(tt("errors.invalidFormat", "输出文件格式不符"))
      }
      if (abortRef.current) return
      requestDownload(finalBlob, `export-${Date.now()}.${format}`)

      setProgress(100)
      setStatusText("")
      setSuccess(true)
    } catch (e) {
      if (!abortRef.current) {
        const details = [tt("errors.transcode", "MP4 转码失败"), tt("errors.invalidFormat", "输出文件格式不符"),
          tt("errors.recordFailed", "录制导出失败")]
        setError(e instanceof Error && details.includes(e.message) ? e.message : tt("errors.exportFailed", "导出失败"))
      }
    } finally {
      setIsExporting(false)
      setStatusText("")
      transcodeAbortControllerRef.current = null
      if (recorder.state !== "inactive") recorder.stop()
      await releaseRecording()
      if (chromakeyProcessor) {
        chromakeyProcessor.dispose()
      }
    }

  }, [audioClips, clips, exportEndTime, format, hasClips, isExporting, mediaFiles, preflightError,
    quality, recorderOutput, trackMuted, tt, videoClips])

  const handleCancel = () => {
    if (isExporting) {
      abortRef.current = true
      transcodeAbortControllerRef.current?.abort()
    } else {
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => isExporting ? handleCancel() : onOpenChange(next)}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="h-5 w-5" />
            {tt("title", "导出视频")}
          </DialogTitle>
          <DialogDescription>
            {tt("description", "将当前项目渲染为视频文件")}
          </DialogDescription>
        </DialogHeader>

        {!hasClips ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <Film className="h-12 w-12 text-[var(--text-muted)] mb-3" />
            <p className="text-sm text-[var(--text-muted)]">
              {tt("emptyMessage", "请先将片段添加到时间线后再导出")}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Format Selection */}
            <div>
              <label className="text-sm font-medium mb-2 block">{tt("formatLabel", "格式")}</label>
              <div className="grid grid-cols-2 gap-2">
                {(["webm", "mp4"] as ExportFormat[]).map((f) => (
                  <motion.button
                    key={f}
                    onClick={() => { setFormat(f); setError(null); setSuccess(false) }}
                    disabled={isExporting}
                    className={`px-4 py-2 rounded-md text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      format === f
                        ? "bg-[var(--accent)] text-[var(--accent-on)]"
                        : "bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]/80"
                    }`}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ type: "spring", stiffness: 400, damping: 17 }}
                  >
                    {f.toUpperCase()}
                    {f === "mp4" && (
                      <span className="block text-[11px] opacity-70">
                        {tt("mp4Hint", "原生不支持时会自动转码为真 MP4")}
                      </span>
                    )}
                  </motion.button>
                ))}
              </div>
            </div>

            <div className="space-y-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              <p>{tt("scope", "{{format}} · {{seconds}} 秒", {
                format: format.toUpperCase(), seconds: Number(exportEndTime.toFixed(2)),
                video: videoClips.length, audio: audioClips.length,
              })}</p>
              <p>{tt("sound", "静音轨道：{{tracks}}", { tracks: mutedTracks.join(", ") || tt("none", "无") })}</p>
              {recorderOutput?.needsMp4Transcode && <p>{tt("transcode", "需要本机服务转为 MP4")}</p>}
              {preflightError && <p role="alert" className="text-[var(--error-text)]">{preflightError}</p>}
            </div>

            {/* Quality Selection */}
            <div>
              <label className="text-sm font-medium mb-2 block">{tt("qualityLabel", "画质")}</label>
              <div className="space-y-1">
                {qualityOptions.map(({ key, label }) => (
                  <motion.button
                    key={key}
                    onClick={() => setQuality(key)}
                    disabled={isExporting}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-sm transition-colors cursor-pointer disabled:opacity-50 ${
                      quality === key
                        ? "bg-[var(--accent-bg)] text-[var(--accent)] border border-[var(--accent)]/30"
                        : "bg-[var(--bg-secondary)]/50 text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
                    }`}
                    whileHover={{ x: 2 }}
                    whileTap={{ scale: 0.99 }}
                    transition={{ type: "spring", stiffness: 400, damping: 17 }}
                  >
                    <span>{label.split(" (")[0]}</span>
                    <span className="text-xs text-[var(--text-muted)]">{label.split("(")[1]?.replace(")", "")}</span>
                  </motion.button>
                ))}
              </div>
            </div>

            {/* Progress */}
            <AnimatePresence>
              {isExporting && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="space-y-2"
                >
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[var(--text-muted)]">{statusText || tt("exporting", "导出中...")}</span>
                    <span className="font-mono">{progress}%</span>
                  </div>
                  <div className="h-2 bg-[var(--bg-secondary)] rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-[var(--accent)]"
                      initial={{ width: 0 }}
                      animate={{ width: `${progress}%` }}
                      transition={{ type: "spring", stiffness: 100, damping: 20 }}
                    />
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {tt("realtimeRender", "导出将按 1x 实时速度运行")}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Error */}
            <AnimatePresence>
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="flex items-center gap-2 text-sm text-[var(--error-text)] bg-[var(--error-bg)] px-3 py-2 rounded-md"
                >
                  <AlertCircle className="h-4 w-4" />
                  {error}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Success */}
            <AnimatePresence>
              {success && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="flex items-center gap-2 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-sm text-[var(--success-text)]"
                >
                  <Check className="h-4 w-4" />
                  {tt("success", "导出完成！下载将自动开始。")}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Hidden canvas for rendering */}
            <canvas ref={canvasRef} className="hidden" />
          </div>
        )}

        {/* Footer */}
        <div className="flex justify-end gap-2 mt-4">
          <motion.button
            onClick={handleCancel}
            className="px-4 py-2 rounded-md text-sm font-medium bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]/80 transition-colors cursor-pointer"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            transition={{ type: "spring", stiffness: 400, damping: 17 }}
          >
            {isExporting ? tt("cancel", "取消") : tt("close", "关闭")}
          </motion.button>
          {hasClips && !success && (
            <motion.button
              onClick={handleExport}
              disabled={isExporting || Boolean(preflightError)}
              className="px-4 py-2 rounded-md text-sm font-medium bg-[var(--accent)] text-[var(--accent-on)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2"
              whileHover={!isExporting ? { scale: 1.02 } : {}}
              whileTap={!isExporting ? { scale: 0.98 } : {}}
              transition={{ type: "spring", stiffness: 400, damping: 17 }}
            >
              {isExporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {statusText || tt("exporting", "导出中...")}
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  {tt("export", "导出")}
                </>
              )}
            </motion.button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
