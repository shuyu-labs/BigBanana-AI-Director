"use client"

import { Play, Pause, SkipBack, SkipForward, Film, Maximize, Minimize } from "lucide-react"
import { useRef, useEffect, useState, useCallback } from "react"
import { useTranslation } from "react-i18next"
import { useEditor, PIXELS_PER_SECOND, DEFAULT_CLIP_TRANSFORM, DEFAULT_CLIP_EFFECTS } from "./editor-context"
import type { ClipEffects } from "./types"
import { getClipMediaTimeAtTimelineSeconds, getClipPlaybackRate, getClipTimeOffsetSeconds } from "./clip-timing"
import { ChromakeyProcessor, type ChromakeyOptions } from "../../../lib/cutos/chromakey"

// Build CSS filter string from effects
function buildFilterString(effects: ClipEffects): string {
  const filters: string[] = []

  // Add preset filters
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

  // Add adjustment filters
  if (effects.blur > 0) filters.push(`blur(${effects.blur}px)`)
  if (effects.brightness !== 100) filters.push(`brightness(${effects.brightness}%)`)
  if (effects.contrast !== 100) filters.push(`contrast(${effects.contrast}%)`)
  if (effects.saturate !== 100) filters.push(`saturate(${effects.saturate}%)`)
  if (effects.hueRotate > 0) filters.push(`hue-rotate(${effects.hueRotate}deg)`)

  return filters.join(" ")
}

function getPlayableMediaSrc(
  media?: { objectUrl?: string; storageUrl?: string } | null
): string {
  return media?.objectUrl || media?.storageUrl || ""
}

const TRACK_PRIORITY = ["V2", "V1", "A2", "A1"]

export function VideoPreview() {
  const { t } = useTranslation("deliveryCenter")
  const tt = (key: string, defaultValue: string) => t(`cutosEditor.videoPreview.${key}`, { defaultValue })
  const {
    previewMedia,
    isPlaying,
    setIsPlaying,
    currentTime,
    setCurrentTime,
    seekTo,
    registerSeekHandler,
    setPlaybackTimeRef,
    activeClip,
    backgroundClip,
    clipTimeOffset,
    backgroundClipTimeOffset,
    timelineEndTime,
    sortedVideoClips,
    setProjectThumbnail,
    isEyedropperActive,
    onColorSampled,
    showCaptions,
    mediaFiles,
    captionStyle,
    getMediaForClip,
    projectResolution,
    timelineClips,
    trackMuted,
    trackVisible,
  } = useEditor()

  // 必须在所有 useRef/useEffect 之前声明，避免 "Cannot access 'useNextVideo' before initialization"
  const [useNextVideo, setUseNextVideo] = useState(false) // Toggle between video elements

  const videoRef = useRef<HTMLVideoElement>(null)
  const nextVideoRef = useRef<HTMLVideoElement>(null) // Buffer for next clip
  const backgroundVideoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const scrubberRef = useRef<HTMLDivElement>(null)
  const animationRef = useRef<number | null>(null)
  const lastActiveClipIdRef = useRef<string | null>(null)
  const lastBackgroundClipIdRef = useRef<string | null>(null)
  const lastAudioClipIdRef = useRef<string | null>(null)


  const isPreloadedRef = useRef(false) // Track if next clip is preloaded and ready
  const nextClipIdRef = useRef<string | null>(null) // Track which clip is preloaded
  const seamlessCanvasRef = useRef<HTMLCanvasElement>(null) // Canvas for guaranteed seamless playback
  const renderLoopRef = useRef<number | null>(null) // Animation frame for canvas rendering
  const chromakeyCanvasRef = useRef<HTMLCanvasElement>(null)
  const chromakeyProcessorRef = useRef<ChromakeyProcessor | null>(null)
  const chromakeyAnimationRef = useRef<number | null>(null)
  const previewContainerRef = useRef<HTMLDivElement>(null)

  const [displayTime, setDisplayTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)
  const [thumbnailCaptured, setThumbnailCaptured] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [showFullscreenControls, setShowFullscreenControls] = useState(true)

  // Track playback start time and position for smooth animation
  const playbackStartRef = useRef<{ startTime: number; startPosition: number } | null>(null)
  const playbackTimeRef = useRef(0) // 每帧更新的实际播放时间，供内部逻辑使用
  const lastSyncRef = useRef(0) // 上次同步到 context 的时间戳，用于节流
  const SYNC_INTERVAL_MS = 50 // 50ms ≈ 20fps，减少 setState 频率
  const hideControlsTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  const playheadPixels = (isPlaying ? playbackTimeRef.current : currentTime) * PIXELS_PER_SECOND
  const sortedAudioClips = timelineClips
    .filter((clip) => clip.type === "audio")
    .sort((a, b) => a.startTime - b.startTime)
  const activeAudioClip = [...sortedAudioClips]
    .filter((clip) => playheadPixels >= clip.startTime && playheadPixels < clip.startTime + clip.duration)
    .filter((clip) => trackVisible[clip.trackId] !== false)
    .sort((a, b) => TRACK_PRIORITY.indexOf(a.trackId) - TRACK_PRIORITY.indexOf(b.trackId))[0] ?? null
  const audioClipTimeOffset = activeAudioClip
    ? getClipTimeOffsetSeconds(activeAudioClip, playheadPixels)
    : 0
  const activeAudioMedia = activeAudioClip ? getMediaForClip(activeAudioClip.id) ?? null : null
  const shouldMuteDubbing = activeAudioClip?.trackId ? (trackMuted[activeAudioClip.trackId] ?? false) : true
  const shouldMuteVideoAudio = activeClip?.trackId
    ? (trackMuted[activeClip.trackId] ?? false) || (!!activeAudioClip && !shouldMuteDubbing)
    : !!activeAudioClip && !shouldMuteDubbing

  const applyElementPlaybackRate = useCallback(
    (element: HTMLMediaElement | null, clip?: { playbackRate?: number } | null) => {
      if (!element || !clip) return
      const nextRate = getClipPlaybackRate(clip)
      if (Math.abs(element.playbackRate - nextRate) > 0.001) {
        element.playbackRate = nextRate
      }
    },
    []
  )

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = useNextVideo || shouldMuteVideoAudio
    }
    if (nextVideoRef.current) {
      nextVideoRef.current.muted = !useNextVideo || shouldMuteVideoAudio
    }
  }, [shouldMuteVideoAudio, useNextVideo])

  // 注册 seek 回调：播放中点击时间线跳转时，更新 playbackStartRef 使 RAF 从新位置继续
  useEffect(() => {
    registerSeekHandler((time: number) => {
      if (playbackStartRef.current) {
        playbackStartRef.current = { startTime: performance.now(), startPosition: time }
      }
    })
    return () => registerSeekHandler(null)
  }, [registerSeekHandler])


  const activeClipTransform = activeClip?.transform ?? DEFAULT_CLIP_TRANSFORM
  const activeClipEffects = activeClip?.effects ?? DEFAULT_CLIP_EFFECTS
  const chromakeyEnabled = activeClipEffects.chromakey?.enabled ?? false
  
  // Get background clip media and transform
  const backgroundMedia = backgroundClip ? getMediaForClip(backgroundClip.id) ?? null : null
  const backgroundClipTransform = backgroundClip?.transform ?? DEFAULT_CLIP_TRANSFORM
  const backgroundClipEffects = backgroundClip?.effects ?? DEFAULT_CLIP_EFFECTS
  const backgroundFilterString = buildFilterString(backgroundClipEffects)
  const previewMediaSrc = getPlayableMediaSrc(previewMedia)
  const backgroundMediaSrc = getPlayableMediaSrc(backgroundMedia)

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = shouldMuteDubbing
    }
  }, [shouldMuteDubbing])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    if (!activeAudioClip || !activeAudioMedia) {
      audio.pause()
      lastAudioClipIdRef.current = null
      if (audio.getAttribute("src")) {
        audio.removeAttribute("src")
        audio.load()
      }
      return
    }

    const nextAudioSrc = activeAudioMedia.objectUrl || activeAudioMedia.storageUrl
    if (!nextAudioSrc) return

    const clipChanged =
      lastAudioClipIdRef.current !== activeAudioClip.id ||
      audio.getAttribute("src") !== nextAudioSrc

    if (!clipChanged) return

    lastAudioClipIdRef.current = activeAudioClip.id

    if (audio.getAttribute("src") !== nextAudioSrc) {
      audio.src = nextAudioSrc
      audio.load()
    }

    applyElementPlaybackRate(audio, activeAudioClip)

    const syncAudioTime = () => {
      const maxDuration = Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : activeAudioMedia.durationSeconds
      const nextTime = Math.max(0, Math.min(audioClipTimeOffset, maxDuration || audioClipTimeOffset))
      if (Math.abs(audio.currentTime - nextTime) > 0.2) {
        try {
          audio.currentTime = nextTime
        } catch {}
      }
    }

    if (audio.readyState >= 1) {
      syncAudioTime()
      return
    }

    const handleLoadedMetadata = () => syncAudioTime()
    audio.addEventListener("loadedmetadata", handleLoadedMetadata, { once: true })
    return () => audio.removeEventListener("loadedmetadata", handleLoadedMetadata)
  }, [activeAudioClip, activeAudioClip?.id, activeAudioMedia?.id, activeAudioMedia?.objectUrl, activeAudioMedia?.storageUrl, activeAudioMedia?.durationSeconds, audioClipTimeOffset, applyElementPlaybackRate])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    if (!activeAudioClip || !activeAudioMedia || shouldMuteDubbing) {
      audio.pause()
      return
    }

    applyElementPlaybackRate(audio, activeAudioClip)

    if (isPlaying) {
      audio.play().catch(() => {})
    } else {
      audio.pause()
    }
  }, [activeAudioClip, activeAudioClip?.id, activeAudioMedia?.id, isPlaying, shouldMuteDubbing, applyElementPlaybackRate])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !activeAudioClip || !activeAudioMedia) return

    const maxDuration = Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : activeAudioMedia.durationSeconds
    const nextTime = Math.max(0, Math.min(audioClipTimeOffset, maxDuration || audioClipTimeOffset))
    const driftThreshold = isPlaying ? 0.25 : 0.05

    if (Math.abs(audio.currentTime - nextTime) > driftThreshold) {
      try {
        audio.currentTime = nextTime
      } catch {}
    }
  }, [activeAudioClip?.id, activeAudioMedia?.id, activeAudioMedia?.durationSeconds, audioClipTimeOffset, isPlaying])
  
  // Build the filter string from effects
  const filterString = buildFilterString(activeClipEffects)

  // This applies the transformations and effects to the video
  const videoStyle: React.CSSProperties = {
    transform: `translate(${activeClipTransform.positionX}px, ${activeClipTransform.positionY}px) scale(${activeClipTransform.scale / 100})`,
    opacity: activeClipTransform.opacity / 100,
    filter: filterString || undefined,
  }
  // Animate timeline playback using requestAnimationFrame for smoothness
  useEffect(() => {
    if (!isPlaying) {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current)
        animationRef.current = null
      }
      playbackStartRef.current = null
      return
    }

    // Record when playback started and from what position
    playbackStartRef.current = {
      startTime: performance.now(),
      startPosition: currentTime,
    }
    playbackTimeRef.current = currentTime
    setPlaybackTimeRef(currentTime) // 初始化，供 context 计算 activeClip
    lastSyncRef.current = 0 // 确保首帧立即同步

    const animate = (now: number) => {
      if (!playbackStartRef.current) return

      // Calculate elapsed time since playback started
      const elapsed = (now - playbackStartRef.current.startTime) / 1000
      const newTime = playbackStartRef.current.startPosition + elapsed

      // Stop at end of timeline
      if (newTime >= timelineEndTime) {
        setIsPlaying(false)
        setCurrentTime(timelineEndTime)
        setDisplayTime(timelineEndTime)
        return
      }

      playbackTimeRef.current = newTime
      setPlaybackTimeRef(newTime) // 每帧更新，供 context 用准确时间计算 activeClip
      // 节流：按 CutOS timeline 模式，减少 setState 频率，避免每帧触发 context 重渲染
      if (now - lastSyncRef.current >= SYNC_INTERVAL_MS) {
        lastSyncRef.current = now
        setCurrentTime(newTime)
        setDisplayTime(newTime)
      }
      animationRef.current = requestAnimationFrame(animate)
    }

    animationRef.current = requestAnimationFrame(animate)

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current)
        animationRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, timelineEndTime, setCurrentTime, setIsPlaying, setPlaybackTimeRef])

  // Preload and prepare next clip for seamless transitions
  useEffect(() => {
    if (!sortedVideoClips.length || !isPlaying) {
      isPreloadedRef.current = false
      nextClipIdRef.current = null
      return
    }

    // Find current clip index
    const currentClipIndex = sortedVideoClips.findIndex((c) => c.id === activeClip?.id)
    if (currentClipIndex === -1 || currentClipIndex >= sortedVideoClips.length - 1) {
      isPreloadedRef.current = false
      nextClipIdRef.current = null
      return
    }

    // Get next clip
    const nextClip = sortedVideoClips[currentClipIndex + 1]
    const nextMedia = mediaFiles.find((m) => m.id === nextClip.mediaId)
    const nextMediaSrc = getPlayableMediaSrc(nextMedia)
    if (!nextMedia || !nextMediaSrc) return

    // Calculate how far we are from the end of current clip（播放时用 playbackTimeRef 更精确）
    const currentClipEndTime = (activeClip!.startTime + activeClip!.duration) / PIXELS_PER_SECOND
    const t = isPlaying ? playbackTimeRef.current : currentTime
    const timeUntilNextClip = currentClipEndTime - t

    const targetVideoRef = useNextVideo ? videoRef : nextVideoRef

    // Start preloading when we're within 1.5 seconds of the next clip
    if (timeUntilNextClip <= 1.5 && timeUntilNextClip > 0 && nextClipIdRef.current !== nextClip.id) {
      if (targetVideoRef.current) {
        console.log("🔄 Preloading next clip:", nextClip.label, `(${timeUntilNextClip.toFixed(2)}s until transition)`)

        applyElementPlaybackRate(targetVideoRef.current, nextClip)
        targetVideoRef.current.src = nextMediaSrc
        targetVideoRef.current.load()
        nextClipIdRef.current = nextClip.id

        // Seek to the start position of the next clip
        targetVideoRef.current.onloadedmetadata = () => {
          if (!targetVideoRef.current) return
          const nextClipOffset = nextClip.mediaOffset / PIXELS_PER_SECOND
          targetVideoRef.current.currentTime = nextClipOffset
          console.log("✅ Next clip metadata loaded, seeked to", nextClipOffset)

          // Preload by seeking forward then back
          targetVideoRef.current.currentTime = nextClipOffset + 0.5
          setTimeout(() => {
            if (targetVideoRef.current) {
              targetVideoRef.current.currentTime = nextClipOffset
            }
          }, 100)
        }

        // Mark as ready when it can play
        targetVideoRef.current.oncanplay = () => {
          isPreloadedRef.current = true
          console.log("✅ Next clip ready to play")
        }
      }
    }

    // Start playing the preloaded video 0.05 seconds before transition
    if (timeUntilNextClip <= 0.05 && timeUntilNextClip > 0 && isPreloadedRef.current) {
      if (targetVideoRef.current && targetVideoRef.current.paused) {
        console.log("▶️ Starting next clip playback early")
        targetVideoRef.current.play().catch((err) => {
          console.warn("Failed to start next clip:", err)
        })
      }
    }
  }, [currentTime, activeClip, sortedVideoClips, mediaFiles, isPlaying, useNextVideo, applyElementPlaybackRate])

  // Continuous canvas rendering for zero-gap playback
  useEffect(() => {
    if (!seamlessCanvasRef.current || !isPlaying) {
      if (renderLoopRef.current) {
        cancelAnimationFrame(renderLoopRef.current)
        renderLoopRef.current = null
      }
      return
    }

    const canvas = seamlessCanvasRef.current
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return

    const render = () => {
      const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
      const video = currentVideoRef.current

      if (video && video.readyState >= 2) {
        // Set canvas size to match video
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
        }

        // Draw current frame
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      }

      renderLoopRef.current = requestAnimationFrame(render)
    }

    render()

    return () => {
      if (renderLoopRef.current) {
        cancelAnimationFrame(renderLoopRef.current)
        renderLoopRef.current = null
      }
    }
  }, [isPlaying, useNextVideo])

  // Sync video element with active clip and offset
  useEffect(() => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    if (!currentVideoRef.current || !activeClip || !previewMedia) return

    // If we switched to a different clip, swap video elements for seamless transition
    if (lastActiveClipIdRef.current !== activeClip.id) {
      const previousClipId = lastActiveClipIdRef.current
      lastActiveClipIdRef.current = activeClip.id

      // If this is a sequential clip change during playback, use the preloaded video
      if (previousClipId && isPlaying) {
        const prevIndex = sortedVideoClips.findIndex((c) => c.id === previousClipId)
        const currIndex = sortedVideoClips.findIndex((c) => c.id === activeClip.id)

        // If moving to the next clip in sequence and it's preloaded, swap video elements
        if (currIndex === prevIndex + 1 && nextClipIdRef.current === activeClip.id && isPreloadedRef.current) {
          console.log("✅ Seamless swap to preloaded clip")

          // Swap to the preloaded video
          setUseNextVideo(!useNextVideo)

          // Reset states
          isPreloadedRef.current = false
          nextClipIdRef.current = null

          // The preloaded video should already be playing, but ensure it is
          const newCurrentRef = useNextVideo ? videoRef : nextVideoRef
          if (newCurrentRef.current && newCurrentRef.current.paused) {
            newCurrentRef.current.play().catch(() => {})
          }

          // Pause the old video to save resources
          const oldVideoRef = useNextVideo ? nextVideoRef : videoRef
          if (oldVideoRef.current && !oldVideoRef.current.paused) {
            oldVideoRef.current.pause()
          }

          return
        }
      }

      // Reset preload state for non-sequential changes
      isPreloadedRef.current = false
      nextClipIdRef.current = null

      // Pause the inactive video to prevent audio overlap
      const inactiveVideoRef = useNextVideo ? videoRef : nextVideoRef
      if (inactiveVideoRef.current && !inactiveVideoRef.current.paused) {
        inactiveVideoRef.current.pause()
      }

      // For non-sequential changes, update the current video normally
      applyElementPlaybackRate(currentVideoRef.current, activeClip)
      if (currentVideoRef.current.getAttribute("src") !== previewMediaSrc) {
        currentVideoRef.current.src = previewMediaSrc
      }

      // Clamp clipTimeOffset to valid video duration range
      const videoDuration = currentVideoRef.current.duration
      if (!isNaN(videoDuration) && videoDuration > 0) {
        const clampedTime = Math.max(0, Math.min(clipTimeOffset, videoDuration))
        currentVideoRef.current.currentTime = clampedTime
      }

      if (isPlaying) {
        currentVideoRef.current.play().catch(() => { })
      } else {
        // When not playing, draw frame to canvas after video loads
        const drawFrame = () => {
          const video = currentVideoRef.current
          const canvas = seamlessCanvasRef.current
          if (!video || !canvas || video.readyState < 2) return

          const ctx = canvas.getContext('2d', { alpha: false })
          if (!ctx) return

          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        }
        // Wait for video to be ready, then draw
        let drawTimer: number | undefined
        if (currentVideoRef.current.readyState >= 2) {
          drawTimer = window.setTimeout(drawFrame, 50)
        } else {
          // 记录目标元素，cleanup 时移除；否则依赖变化会重复叠加监听（拖动进度条时累积）
          const videoEl = currentVideoRef.current
          videoEl.addEventListener('canplay', drawFrame, { once: true })
          return () => {
            videoEl.removeEventListener('canplay', drawFrame)
            if (drawTimer !== undefined) window.clearTimeout(drawTimer)
          }
        }
        return () => {
          if (drawTimer !== undefined) window.clearTimeout(drawTimer)
        }
      }
    }
  }, [activeClip, activeClip?.id, clipTimeOffset, isPlaying, previewMedia, previewMediaSrc, sortedVideoClips, useNextVideo, applyElementPlaybackRate])

  // Sync background video when chromakey is enabled (only on clip change)
  useEffect(() => {
    if (!backgroundVideoRef.current || !backgroundClip || !backgroundMedia) return

    // If we switched to a different background clip, update the video source and seek
    if (lastBackgroundClipIdRef.current !== backgroundClip.id) {
      lastBackgroundClipIdRef.current = backgroundClip.id
      applyElementPlaybackRate(backgroundVideoRef.current, backgroundClip)
      
      // Wait for video metadata to load before seeking
      const handleLoadedMetadata = () => {
        if (!backgroundVideoRef.current) return
        const videoDuration = backgroundVideoRef.current.duration
        if (!isNaN(videoDuration) && videoDuration > 0) {
          const clampedTime = Math.max(0, Math.min(backgroundClipTimeOffset, videoDuration))
          backgroundVideoRef.current.currentTime = clampedTime
        }
      }
      
      let cleanupListener: (() => void) | undefined
      if (backgroundVideoRef.current.readyState >= 1) {
        // Metadata already loaded
        handleLoadedMetadata()
      } else {
        // Wait for metadata
        const bgEl = backgroundVideoRef.current
        bgEl.addEventListener('loadedmetadata', handleLoadedMetadata, { once: true })
        cleanupListener = () => bgEl.removeEventListener('loadedmetadata', handleLoadedMetadata)
      }
      
      if (isPlaying) {
        backgroundVideoRef.current.play().catch(() => {})
      }
      return () => {
        cleanupListener?.()
      }
    }
  }, [backgroundClip, backgroundClip?.id, backgroundMedia?.id, isPlaying, applyElementPlaybackRate])

  // Seek background video when scrubbing (not playing) - debounced to prevent lag
  useEffect(() => {
    if (!backgroundVideoRef.current || !backgroundClip || !backgroundMedia || isPlaying) return
    
    // Debounce seeks to avoid lag when dragging the playhead
    const timeoutId = setTimeout(() => {
      if (!backgroundVideoRef.current || !backgroundClip || isPlaying) return
      
      // Only seek if backgroundClipTimeOffset is within valid video duration range
      const videoDuration = backgroundVideoRef.current.duration
      if (isNaN(videoDuration) || videoDuration === 0) return // Wait for video to load
      
      // Only seek if within bounds
      if (backgroundClipTimeOffset >= 0 && backgroundClipTimeOffset <= videoDuration) {
        backgroundVideoRef.current.currentTime = backgroundClipTimeOffset
      }
    }, 100) // Debounce to batch rapid seeks during scrubbing
    
    return () => clearTimeout(timeoutId)
  }, [backgroundClipTimeOffset, backgroundClip, backgroundMedia, isPlaying])

  // Keep background video in sync during playback (throttled to prevent lag)
  useEffect(() => {
    if (!backgroundVideoRef.current || !backgroundClip || !isPlaying || isSeeking) return
    
    // Use a throttled interval to check sync instead of running on every frame
    const syncInterval = setInterval(() => {
      if (!backgroundVideoRef.current || !backgroundClip || !isPlaying) return
      
      // Calculate expected time from current timeline position
      // Use base PIXELS_PER_SECOND since clip positions are stored in base pixels
      const expectedTime = backgroundClipTimeOffset
      const actualTime = backgroundVideoRef.current.currentTime
      const drift = Math.abs(expectedTime - actualTime)
      
      // Only sync if drift is significant (more than 0.5 seconds) to avoid micro-seeks
      if (drift > 0.5 && backgroundVideoRef.current.duration > 0) {
        const clampedTime = Math.max(0, Math.min(expectedTime, backgroundVideoRef.current.duration))
        backgroundVideoRef.current.currentTime = clampedTime
      }
    }, 2000) // Check every 2 seconds instead of every frame
    
    return () => clearInterval(syncInterval)
  }, [backgroundClip, isPlaying, isSeeking, backgroundClipTimeOffset])

  // Seek video when scrubbing (not playing) and draw frame to canvas
  useEffect(() => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    if (!currentVideoRef.current || !activeClip || !previewMedia || isPlaying) return

    // Only seek if clipTimeOffset is within valid video duration range
    // If dragging past the video, don't try to seek (will show last frame)
    const videoDuration = currentVideoRef.current.duration
    if (isNaN(videoDuration) || videoDuration === 0) return // Wait for video to load

    // Only seek if within bounds, otherwise let it stay at the last frame
    if (clipTimeOffset >= 0 && clipTimeOffset <= videoDuration) {
      currentVideoRef.current.currentTime = clipTimeOffset
    }

    // Draw current frame to canvas when paused (since render loop only runs during playback)
    const drawFrameToCanvas = () => {
      const video = currentVideoRef.current
      const canvas = seamlessCanvasRef.current
      if (!video || !canvas || video.readyState < 2) return

      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) return

      // Set canvas size to match video
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
      }

      // Draw current frame
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    }

    // Draw after a small delay to ensure video has seeked
    const timeoutId = setTimeout(drawFrameToCanvas, 50)
    return () => clearTimeout(timeoutId)
  }, [clipTimeOffset, activeClip, previewMedia, isPlaying, useNextVideo])

  // Keep video in sync during playback
  useEffect(() => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    if (!currentVideoRef.current || !activeClip || !isPlaying || isSeeking) return

    // Only sync if the video drifts too far from where it should be
    const expectedTime = clipTimeOffset
    const actualTime = currentVideoRef.current.currentTime
    const drift = Math.abs(expectedTime - actualTime)

    if (drift > 0.5) {
      currentVideoRef.current.currentTime = expectedTime
    }
  }, [clipTimeOffset, activeClip, isPlaying, isSeeking, useNextVideo])

  // Handle play/pause state changes
  useEffect(() => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    const inactiveVideoRef = useNextVideo ? videoRef : nextVideoRef
    if (!currentVideoRef.current || !previewMedia) return

    if (isPlaying) {
      applyElementPlaybackRate(currentVideoRef.current, activeClip)
      // Pause inactive video to prevent audio overlap
      if (inactiveVideoRef.current && !inactiveVideoRef.current.paused) {
        inactiveVideoRef.current.pause()
      }

      // If video is ready, play immediately
      // Otherwise, wait for it to be ready (handles clip transitions where source just changed)
      const video = currentVideoRef.current
      const tryPlay = () => {
        video.play().catch((err) => {
          // Only pause if it's a user interaction error, not a loading error
          // AbortError happens when play is interrupted by pause or source change - ignore it
          if (err.name !== 'AbortError' && err.name !== 'NotSupportedError') {
            console.warn("Play failed:", err.name, err.message)
            setIsPlaying(false)
          }
        })
      }

      if (video.readyState >= 3) {
        // Video has enough data to play
        tryPlay()
      } else {
        // Wait for video to be ready, then play
        const handleCanPlay = () => {
          if (isPlaying) tryPlay()
        }
        video.addEventListener('canplay', handleCanPlay, { once: true })
        // Cleanup if effect re-runs before canplay fires
        return () => video.removeEventListener('canplay', handleCanPlay)
      }
    } else {
      currentVideoRef.current.pause()
    }
  }, [isPlaying, previewMedia, setIsPlaying, useNextVideo, activeClip, applyElementPlaybackRate])

  // Handle play/pause for background video
  useEffect(() => {
    if (!backgroundVideoRef.current || !backgroundMedia || !chromakeyEnabled) return

    applyElementPlaybackRate(backgroundVideoRef.current, backgroundClip)

    if (isPlaying) {
      backgroundVideoRef.current.play().catch(() => {
        // Silently fail - background video play errors shouldn't stop playback
      })
    } else {
      backgroundVideoRef.current.pause()
    }
  }, [isPlaying, backgroundMedia, chromakeyEnabled, backgroundClip, applyElementPlaybackRate])

  // Update duration when video metadata loads and draw initial frame
  const handleLoadedMetadata = useCallback(() => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    if (currentVideoRef.current) {
      setDuration(currentVideoRef.current.duration)
    }
  }, [useNextVideo])

  // Draw frame to canvas (ensures preview shows immediately when video is ready)
  // This is called when video can play, and also during playback to ensure first frame is drawn
  const drawFrameToCanvas = useCallback(() => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    const video = currentVideoRef.current
    const canvas = seamlessCanvasRef.current
    if (!video || !canvas || video.readyState < 2) return

    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return

    // Set canvas size to match video
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
    }

    // Draw current frame
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  }, [useNextVideo])

  // Capture thumbnail from canvas
  const captureThumbnail = useCallback(() => {
    if (!seamlessCanvasRef.current || thumbnailCaptured) return

    const sourceCanvas = seamlessCanvasRef.current
    if (sourceCanvas.width === 0 || sourceCanvas.height === 0) return

    try {
      const canvas = document.createElement("canvas")
      canvas.width = 320 // Thumbnail width
      canvas.height = (320 / sourceCanvas.width) * sourceCanvas.height

      const ctx = canvas.getContext("2d")
      if (!ctx) return

      ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height)
      const thumbnail = canvas.toDataURL("image/jpeg", 0.7)
      setProjectThumbnail(thumbnail)
      setThumbnailCaptured(true)
    } catch (error) {
      console.warn("Could not capture thumbnail:", error)
      setThumbnailCaptured(true) // Don't retry
    }
  }, [setProjectThumbnail, thumbnailCaptured])

  // Capture thumbnail and draw frame when video can play
  const handleCanPlay = useCallback(() => {
    // Draw frame to canvas so preview shows immediately (even during playback)
    drawFrameToCanvas()

    if (!thumbnailCaptured) {
      // Small delay to ensure canvas has rendered a frame
      setTimeout(() => captureThumbnail(), 200)
    }
  }, [captureThumbnail, thumbnailCaptured, drawFrameToCanvas])

  // Initialize chromakey processor when canvas is available
  useEffect(() => {
    if (!chromakeyCanvasRef.current) return

    // Dispose existing processor if it exists
    if (chromakeyProcessorRef.current) {
      chromakeyProcessorRef.current.dispose()
      chromakeyProcessorRef.current = null
    }

    // Create new processor
    const processor = new ChromakeyProcessor(chromakeyCanvasRef.current)
    if (processor.isReady()) {
      chromakeyProcessorRef.current = processor
    } else {
      console.warn("Chromakey processor failed to initialize")
    }

    return () => {
      if (chromakeyProcessorRef.current) {
        chromakeyProcessorRef.current.dispose()
        chromakeyProcessorRef.current = null
      }
    }
  }, [chromakeyEnabled, activeClip?.id]) // Re-initialize when chromakey is toggled or clip changes

  // Process chromakey frames when enabled
  useEffect(() => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    if (!chromakeyEnabled || !chromakeyProcessorRef.current || !currentVideoRef.current || !chromakeyCanvasRef.current) {
      if (chromakeyAnimationRef.current) {
        cancelAnimationFrame(chromakeyAnimationRef.current)
        chromakeyAnimationRef.current = null
      }
      return
    }

    const processor = chromakeyProcessorRef.current
    const video = currentVideoRef.current
    const backgroundVideo = backgroundVideoRef.current
    const canvas = chromakeyCanvasRef.current
    const chromakeyOptions: ChromakeyOptions = {
      keyColor: activeClipEffects.chromakey?.keyColor ?? "#00FF00",
      similarity: activeClipEffects.chromakey?.similarity ?? 0.4,
      smoothness: activeClipEffects.chromakey?.smoothness ?? 0.1,
      spill: activeClipEffects.chromakey?.spill ?? 0.3,
    }

    const processFrame = () => {
      // Check if video has loaded and is ready
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        // Process chromakey - transparency will show background video through
        const success = processor.processFrame(video, chromakeyOptions)
        if (!success) {
          console.warn("Failed to process chromakey frame")
        }
      }
      chromakeyAnimationRef.current = requestAnimationFrame(processFrame)
    }

    // Wait a bit for video to be ready, then start processing
    const timeoutId = setTimeout(() => {
      processFrame()
    }, 100)

    return () => {
      clearTimeout(timeoutId)
      if (chromakeyAnimationRef.current) {
        cancelAnimationFrame(chromakeyAnimationRef.current)
        chromakeyAnimationRef.current = null
      }
    }
  }, [chromakeyEnabled, activeClipEffects.chromakey, activeClip?.id, previewMedia?.id, backgroundClip?.id, backgroundMedia?.id, useNextVideo])

  // 非播放时同步 displayTime 与 playbackTimeRef；播放时由主 RAF 循环节流更新
  useEffect(() => {
    if (!isPlaying) {
      playbackTimeRef.current = currentTime
      setDisplayTime(currentTime)
    }
  }, [currentTime, isPlaying])

  const handlePlayPause = () => {
    if (!sortedVideoClips.length) return

    // If at end, restart from beginning
    if (currentTime >= timelineEndTime) {
      setCurrentTime(0)
    }

    setIsPlaying(!isPlaying)
  }

  // Handle color sampling from canvas
  const handleVideoClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isEyedropperActive && onColorSampled) {
      e.stopPropagation()

      const canvas = e.currentTarget
      const rect = canvas.getBoundingClientRect()

      // Calculate the click position in source coordinates
      const scaleX = canvas.width / rect.width
      const scaleY = canvas.height / rect.height
      const x = Math.floor((e.clientX - rect.left) * scaleX)
      const y = Math.floor((e.clientY - rect.top) * scaleY)

      const ctx = canvas.getContext("2d")
      if (ctx) {
        try {
          const imageData = ctx.getImageData(
            Math.max(0, Math.min(x, canvas.width - 1)),
            Math.max(0, Math.min(y, canvas.height - 1)),
            1,
            1
          )
          const [r, g, b] = imageData.data

          // Ensure we have valid color values
          if (typeof r === 'number' && typeof g === 'number' && typeof b === 'number' &&
            !isNaN(r) && !isNaN(g) && !isNaN(b) &&
            r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255) {
            onColorSampled(r, g, b)
          }
        } catch (error) {
          console.warn("Failed to sample color:", error)
        }
      }
    } else {
      handlePlayPause()
    }
  }

  const handleSkipBack = () => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    const newTime = Math.max(0, currentTime - 5)
    setCurrentTime(newTime)
    if (currentVideoRef.current && activeClip) {
      const clipStartTime = activeClip.startTime / PIXELS_PER_SECOND
      if (newTime >= clipStartTime) {
        currentVideoRef.current.currentTime = getClipMediaTimeAtTimelineSeconds(activeClip, newTime)
      }
    }
  }

  const handleSkipForward = () => {
    const currentVideoRef = useNextVideo ? nextVideoRef : videoRef
    const newTime = Math.min(timelineEndTime, currentTime + 5)
    setCurrentTime(newTime)
    if (currentVideoRef.current && activeClip) {
      const clipStartTime = activeClip.startTime / PIXELS_PER_SECOND
      if (newTime >= clipStartTime) {
        currentVideoRef.current.currentTime = getClipMediaTimeAtTimelineSeconds(activeClip, newTime)
      }
    }
  }

  // Scrubber interaction - 进度条 0-100% 直接映射到 0-timelineEndTime，使用 seekTo 支持播放中跳转
  const handleScrubberClick = useCallback((e: React.MouseEvent) => {
    if (!scrubberRef.current) return

    const rect = scrubberRef.current.getBoundingClientRect()
    const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const maxTime = Math.max(timelineEndTime, 0.1)
    const newTime = percent * maxTime

    seekTo(newTime)
    setDisplayTime(newTime)
  }, [timelineEndTime, seekTo])

  const handleScrubberDrag = useCallback((e: React.MouseEvent) => {
    if (!scrubberRef.current) return

    setIsSeeking(true)
    const wasPlaying = isPlaying
    if (wasPlaying) {
      setIsPlaying(false)
    }

    const maxTime = Math.max(timelineEndTime, 0.1)

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!scrubberRef.current) return

      const rect = scrubberRef.current.getBoundingClientRect()
      const percent = Math.max(0, Math.min(1, (moveEvent.clientX - rect.left) / rect.width))
      const newTime = percent * maxTime

      setCurrentTime(newTime)
      setDisplayTime(newTime)
    }

    const handleMouseUp = () => {
      setIsSeeking(false)
      if (wasPlaying) {
        setIsPlaying(true)
      }
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
    }

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)
  }, [timelineEndTime, isPlaying, setCurrentTime, setIsPlaying])

  const handleFullscreenScrub = useCallback((e: React.MouseEvent) => {
    e.preventDefault()

    const progressBar = e.currentTarget as HTMLDivElement
    const rect = progressBar.getBoundingClientRect()
    const maxTime = Math.max(timelineEndTime, 0.1)

    setIsSeeking(true)
    const wasPlaying = isPlaying
    if (wasPlaying) {
      setIsPlaying(false)
    }

    const updateTime = (clientX: number) => {
      const percent = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      const newTime = percent * maxTime
      setCurrentTime(newTime)
      setDisplayTime(newTime)
    }

    updateTime(e.clientX)

    const handleMouseMove = (moveEvent: MouseEvent) => {
      moveEvent.preventDefault()
      updateTime(moveEvent.clientX)
    }

    const handleMouseUp = () => {
      setIsSeeking(false)
      if (wasPlaying) {
        setIsPlaying(true)
      }
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
    }

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)
  }, [timelineEndTime, isPlaying, setCurrentTime, setIsPlaying])

  const formatTime = (seconds: number): string => {
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    const s = Math.floor(seconds % 60)
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
  }

  // Fullscreen toggle
  const toggleFullscreen = useCallback(async () => {
    if (!previewContainerRef.current) return

    try {
      if (!document.fullscreenElement) {
        await previewContainerRef.current.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch (error) {
      console.error("Fullscreen error:", error)
    }
  }, [])

  // Listen for fullscreen changes
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement)
    }

    document.addEventListener("fullscreenchange", handleFullscreenChange)
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange)
    }
  }, [])

  // Keyboard shortcut for fullscreen (F key)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only trigger if not typing in an input/textarea
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return
      }

      if (e.key === "f" || e.key === "F") {
        e.preventDefault()
        toggleFullscreen()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [toggleFullscreen])

  // Auto-hide controls in fullscreen
  useEffect(() => {
    if (!isFullscreen) {
      setShowFullscreenControls(true)
      return
    }

    const showControls = () => {
      setShowFullscreenControls(true)

      // Clear existing timeout
      if (hideControlsTimeoutRef.current) {
        clearTimeout(hideControlsTimeoutRef.current)
      }

      // Hide after 3 seconds of inactivity (only if playing)
      if (isPlaying) {
        hideControlsTimeoutRef.current = setTimeout(() => {
          setShowFullscreenControls(false)
        }, 3000)
      }
    }

    // Show controls on mouse move
    const handleMouseMove = () => {
      showControls()
    }

    // Show controls initially
    showControls()

    window.addEventListener("mousemove", handleMouseMove)
    return () => {
      window.removeEventListener("mousemove", handleMouseMove)
      if (hideControlsTimeoutRef.current) {
        clearTimeout(hideControlsTimeoutRef.current)
      }
    }
  }, [isFullscreen, isPlaying])

  // Calculate progress percent, allowing for times past timelineEndTime
  // Use a maximum time that's at least the current displayTime or timelineEndTime
  const maxTime = Math.max(timelineEndTime, displayTime, 1) // At least 1 second to avoid division by zero
  const progressPercent = Math.min(100, (displayTime / maxTime) * 100) // Cap at 100% for display
  const hasClips = sortedVideoClips.length > 0

  // Get current caption based on style
  const getCurrentCaption = useCallback((): { type: "classic"; phrase: string } | { type: "tiktok"; words: string[]; key: string } | null => {
    if (!showCaptions || !activeClip || !previewMedia) return null

    const media = mediaFiles.find((m) => m.id === activeClip.mediaId)
    if (!media?.captions || media.captions.length === 0) return null

    // Find the current word index
    const currentWordIdx = media.captions.findIndex((caption) =>
      clipTimeOffset >= caption.start && clipTimeOffset < caption.end
    )

    if (currentWordIdx === -1) return null

    if (captionStyle === "classic") {
      // Classic style: show a phrase/sentence
      const PHRASE_WINDOW = 2.5
      const GAP_THRESHOLD = 0.8

      let startIdx = currentWordIdx
      let endIdx = currentWordIdx

      // Expand backward
      for (let i = currentWordIdx - 1; i >= 0; i--) {
        const gap = media.captions[i + 1].start - media.captions[i].end
        const timeDiff = clipTimeOffset - media.captions[i].start
        if (timeDiff > PHRASE_WINDOW || gap > GAP_THRESHOLD) break
        if (media.captions[i].word.match(/[.!?]$/)) break
        startIdx = i
      }

      // Expand forward
      for (let i = currentWordIdx + 1; i < media.captions.length; i++) {
        const gap = media.captions[i].start - media.captions[i - 1].end
        const timeDiff = media.captions[i].end - clipTimeOffset
        if (timeDiff > PHRASE_WINDOW || gap > GAP_THRESHOLD) break
        endIdx = i
        if (media.captions[i].word.match(/[.!?,;:]$/)) break
      }

      const phraseWords = media.captions.slice(startIdx, endIdx + 1).map(c => c.word)
      return { type: "classic", phrase: phraseWords.join(" ") }
    }

    // TikTok style: show 1-3 words at a time
    const words: string[] = []
    const currentWord = media.captions[currentWordIdx]
    words.push(currentWord.word.toUpperCase())

    if (currentWordIdx > 0) {
      const prevWord = media.captions[currentWordIdx - 1]
      if (currentWord.start - prevWord.end < 0.25) {
        words.unshift(prevWord.word.toUpperCase())
      }
    }

    if (currentWordIdx < media.captions.length - 1) {
      const nextWord = media.captions[currentWordIdx + 1]
      if (nextWord.start - currentWord.end < 0.15 && words.length < 3) {
        words.push(nextWord.word.toUpperCase())
      }
    }

    return { type: "tiktok", words, key: `${currentWordIdx}` }
  }, [showCaptions, activeClip, previewMedia, mediaFiles, clipTimeOffset, captionStyle])

  const captionData = getCurrentCaption()

  // Calculate aspect ratio from project resolution (e.g., "1920x1080" -> 16:9)
  const aspectRatio = (() => {
    if (!projectResolution) return 16 / 9 // Default to 16:9
    
    const match = projectResolution.match(/(\d+)x(\d+)/)
    if (!match) return 16 / 9
    
    const width = parseInt(match[1], 10)
    const height = parseInt(match[2], 10)
    if (width > 0 && height > 0) {
      return width / height
    }
    return 16 / 9
  })()

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Video Preview Area */}
      <div className="flex flex-1 min-h-0 items-center justify-center bg-black/40 p-4">
        <div
          ref={previewContainerRef}
          className={`relative overflow-hidden bg-black ${isFullscreen
            ? "w-full h-full max-w-none"
            : "rounded-lg border border-[var(--border-primary)]"
            }`}
          style={!isFullscreen ? {
            aspectRatio: `${aspectRatio}`,
            width: '100%',
            maxWidth: '100%',
            maxHeight: '100%',
            objectFit: 'contain',
          } : undefined}
        >
          <audio
            ref={audioRef}
            crossOrigin="anonymous"
            preload="auto"
            style={{ display: "none" }}
          />
          {previewMedia && activeClip && previewMediaSrc ? (
            <>
              {/* Background video - shown when chromakey is enabled and background clip exists */}
              {chromakeyEnabled && backgroundMedia && backgroundClip && backgroundMediaSrc && (
                <video
                  ref={backgroundVideoRef}
                  key={`bg-${backgroundMedia.id}-${backgroundClip.id}`}
                  src={backgroundMediaSrc}
                  crossOrigin="anonymous"
                  preload="auto"
                  className="absolute inset-0 h-full w-full object-contain pointer-events-none"
                  style={{
                    transform: `translate(${backgroundClipTransform.positionX}px, ${backgroundClipTransform.positionY}px) scale(${backgroundClipTransform.scale / 100})`,
                    opacity: backgroundClipTransform.opacity / 100,
                    filter: backgroundFilterString || undefined,
                    zIndex: 0,
                  }}
                  muted={true}
                  playsInline
                />
              )}
              {/* Hidden video elements - used as source for canvas rendering */}
              {/* Only the active video plays audio, the other is muted for preloading */}
              <video
                ref={videoRef}
                key={`primary-${previewMedia.id}`}
                src={previewMediaSrc}
                crossOrigin="anonymous"
                preload="auto"
                style={{ display: 'none' }}
                onLoadedMetadata={handleLoadedMetadata}
                onCanPlay={handleCanPlay}
                muted={useNextVideo || shouldMuteVideoAudio}
                playsInline
              />
              <video
                ref={nextVideoRef}
                key={`secondary-${previewMedia.id}`}
                src={previewMediaSrc}
                crossOrigin="anonymous"
                preload="auto"
                style={{ display: 'none' }}
                muted={!useNextVideo || shouldMuteVideoAudio}
                playsInline
              />
              {/* Canvas for seamless playback - draws from active video */}
              <canvas
                ref={seamlessCanvasRef}
                className={chromakeyEnabled ? "absolute inset-0 h-full w-full object-contain pointer-events-none -z-10" : `h-full w-full object-contain ${isEyedropperActive ? "cursor-crosshair" : "cursor-pointer"}`}
                style={chromakeyEnabled ? { ...videoStyle, visibility: "hidden" } : videoStyle}
                onClick={chromakeyEnabled ? undefined : handleVideoClick}
              />
              {/* Chromakey canvas - shown when chromakey is enabled, composited on top of background */}
              {chromakeyEnabled && (
                <canvas
                  ref={chromakeyCanvasRef}
                  className={`absolute inset-0 h-full w-full ${isEyedropperActive ? "cursor-crosshair" : "cursor-pointer"}`}
                  style={{ ...videoStyle, zIndex: 1 }}
                  onClick={handleVideoClick}
                />
              )}
              {/* Debug indicator when eyedropper is active */}
              {isEyedropperActive && (
                <div className="absolute top-2 left-2 z-20 rounded bg-[var(--accent)]/90 px-2 py-1 text-xs text-[var(--accent-on)]">
                  {tt("clickToPickColor", "点击视频取样颜色")}
                </div>
              )}
              {/* VHS Scanlines Overlay */}
              {activeClipEffects.preset === "vhs" && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: "repeating-linear-gradient(0deg, rgba(0,0,0,0.15) 0px, rgba(0,0,0,0.15) 1px, transparent 1px, transparent 2px)",
                    mixBlendMode: "multiply",
                  }}
                />
              )}
              {/* Glitch Effect Overlays - RGB Split */}
              {activeClipEffects.preset === "glitch" && (
                <>
                  <div
                    className="pointer-events-none absolute inset-0 animate-pulse"
                    style={{
                      background: "linear-gradient(90deg, rgba(255,0,0,0.15) 0%, transparent 50%, rgba(0,255,255,0.15) 100%)",
                      mixBlendMode: "screen",
                    }}
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: "repeating-linear-gradient(0deg, transparent 0px, transparent 2px, rgba(0,0,0,0.1) 2px, rgba(0,0,0,0.1) 4px)",
                    }}
                  />
                </>
              )}
              {/* Caption Overlay */}
              {showCaptions && captionData && captionData.type === "classic" && (
                <div className="pointer-events-none absolute bottom-6 left-0 right-0 z-30 flex justify-center px-8">
                  <div
                    className="max-w-[90%] rounded-md px-5 py-2.5"
                    style={{
                      background: "linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.9) 100%)",
                      boxShadow: "0 4px 20px rgba(0,0,0,0.5)",
                    }}
                  >
                    <p
                      className="text-center text-xl font-semibold leading-relaxed tracking-wide"
                      style={{
                        color: "#FFFFFF",
                        textShadow: "0 0 4px rgba(0,0,0,0.8), 0 2px 4px rgba(0,0,0,0.9), 1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000",
                        fontFamily: "system-ui, -apple-system, sans-serif",
                        WebkitFontSmoothing: "antialiased",
                      }}
                    >
                      {captionData.phrase}
                    </p>
                  </div>
                </div>
              )}
              {showCaptions && captionData && captionData.type === "tiktok" && (
                <div
                  key={captionData.key}
                  className="pointer-events-none absolute bottom-8 left-0 right-0 z-30 flex justify-center px-4"
                >
                  <div
                    className="animate-in zoom-in-95 fade-in duration-150 flex items-baseline gap-2"
                  >
                    {captionData.words.map((word, idx) => (
                      <span
                        key={idx}
                        style={{
                          fontSize: "clamp(1.75rem, 6vw, 3rem)",
                          fontWeight: 900,
                          fontFamily: "'Inter', 'SF Pro Display', system-ui, sans-serif",
                          color: "#FFFFFF",
                          textTransform: "uppercase",
                          letterSpacing: "-0.02em",
                          lineHeight: 1.1,
                          textShadow: `
                            3px 3px 0 #000,
                            -3px -3px 0 #000,
                            3px -3px 0 #000,
                            -3px 3px 0 #000,
                            3px 0 0 #000,
                            -3px 0 0 #000,
                            0 3px 0 #000,
                            0 -3px 0 #000,
                            4px 4px 8px rgba(0,0,0,0.5)
                          `,
                          WebkitFontSmoothing: "antialiased",
                        }}
                      >
                        {word}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {/* Fullscreen Controls Overlay */}
              {isFullscreen && (
                <div
                  className={`absolute inset-x-0 bottom-0 z-40 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-6 pb-6 pt-12 transition-opacity duration-300 ${showFullscreenControls ? "opacity-100" : "opacity-0"
                    }`}
                >
                  <div className="flex flex-col gap-4">
                    {/* Scrubber */}
                    <div className="flex items-center gap-3">
                      <div className="w-16 font-mono text-xs font-medium text-[var(--overlay-foreground)]/90">
                        {formatTime(displayTime)}
                      </div>
                      <div
                        className="relative h-2 flex-1 cursor-pointer rounded-full bg-white/20 group hover:h-4 transition-all"
                        onMouseDown={handleFullscreenScrub}
                      >
                        {/* Progress bar - 使用 transition 使播放时移动更平滑 */}
                        <div
                          className="absolute left-0 top-0 h-full rounded-full bg-[var(--accent)] transition-[width] duration-75 ease-linear"
                          style={{ width: `${progressPercent}%` }}
                        />

                        {/* Playhead handle */}
                        <div
                          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white scale-0 group-hover:scale-100 transition-transform shadow-md"
                          style={{ left: `${progressPercent}%` }}
                        />
                      </div>
                      <div className="w-16 text-right font-mono text-xs font-medium text-[var(--overlay-foreground)]/90">
                        {formatTime(Math.max(timelineEndTime, displayTime, 1))}
                      </div>
                    </div>

                    {/* Controls */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <button aria-label={isPlaying ? t('common:actions.pause') : t('common:actions.play')}
                          onClick={handlePlayPause}
                          className="rounded-full bg-white p-2.5 text-black hover:bg-white/90 transition-colors"
                        >
                          {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current" />}
                        </button>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={handleSkipBack}
                            className="rounded-full p-2 text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                          >
                            <SkipBack className="h-5 w-5" />
                          </button>
                          <button
                            onClick={handleSkipForward}
                            className="rounded-full p-2 text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                          >
                            <SkipForward className="h-5 w-5" />
                          </button>
                        </div>
                      </div>

                      <button
                        onClick={toggleFullscreen}
                        className="rounded-full p-2 text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                      >
                        <Minimize className="h-5 w-5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full items-center justify-center">
              <div className="text-center">
                <Film className="mx-auto mb-2 h-16 w-16 text-[var(--text-muted)]" />
                <div className="text-sm text-[var(--text-muted)]">
                  {hasClips
                    ? tt("movePlayhead", "请将播放头移动到某个片段上")
                    : tt("dragMedia", "将媒体拖到时间线后即可预览")}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport Controls */}
      <div className="shrink-0 border-t border-[var(--border-primary)] bg-[var(--bg-elevated)] px-6 py-4">
        <div className="mx-auto max-w-5xl">
          {/* Playhead Scrubber */}
          <div className="mb-3 flex items-center gap-3">
            <div className="font-mono text-xs text-[var(--text-muted)] w-16">
              {formatTime(displayTime)}
            </div>
            <div
              ref={scrubberRef}
              className="relative h-1 flex-1 cursor-pointer rounded-full bg-[var(--bg-secondary)]/50"
              onClick={handleScrubberClick}
              onMouseDown={handleScrubberDrag}
            >
              {/* Progress bar - 使用 transition 使播放时移动更平滑 */}
              <div
                className="absolute left-0 top-0 h-full rounded-full bg-[var(--accent)] transition-[width] duration-75 ease-linear"
                style={{ width: `${progressPercent}%` }}
              />

              {/* Playhead handle */}
              <div
                className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg-primary)]"
                style={{ left: `${progressPercent}%` }}
              />
            </div>
            <div className="font-mono text-xs text-[var(--text-muted)] w-16 text-right">
              {formatTime(Math.max(timelineEndTime, displayTime, 1))}
            </div>
          </div>

          {/* Control Buttons */}
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={handleSkipBack}
              className="rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              disabled={!hasClips}
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button aria-label={isPlaying ? t('common:actions.pause') : t('common:actions.play')}
              onClick={handlePlayPause}
              className="rounded-md bg-[var(--accent)] p-3 text-[var(--accent-on)] hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              disabled={!hasClips}
            >
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
            <button
              onClick={handleSkipForward}
              className="rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              disabled={!hasClips}
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <div className="w-px h-6 bg-[var(--border-primary)] mx-1" />
            <button
              onClick={toggleFullscreen}
              className="rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              title={isFullscreen ? tt("exitFullscreen", "退出全屏（ESC）") : tt("enterFullscreen", "进入全屏（F）")}
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
