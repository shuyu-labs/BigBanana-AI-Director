"use client"

import type React from "react"
import { useState, useRef, useEffect, useCallback } from "react"
import { Volume2, VolumeX, Lock, Unlock, Eye, EyeOff, Film, Trash2, Scissors, Undo2, Redo2, Copy, Clipboard, CopyPlus } from "lucide-react"
import { motion } from "framer-motion"
import { useTranslation } from "react-i18next"
import { Button } from "./ui/button"
import { useEditor, TimelineClip, PIXELS_PER_SECOND, DEFAULT_CLIP_TRANSFORM, DEFAULT_CLIP_EFFECTS } from "./editor-context"
import { formatPlaybackRate, getClipPlaybackRate, MIN_TIMELINE_DURATION_PIXELS } from "./clip-timing"

export function Timeline() {
  const { t } = useTranslation("deliveryCenter")
  const tt = (key: string, defaultValue: string) => t(`cutosEditor.timeline.${key}`, { defaultValue })
  const {
    mediaFiles,
    timelineClips,
    addClipToTimeline,
    updateClip,
    removeClip,
    selectedClipId,
    setSelectedClipId,
    currentTime,
    setCurrentTime,
    seekTo,
    isPlaying,
    setIsPlaying,
    timelineEndTime,
    isScrubbing,
    setIsScrubbing,
    activeClip,
    splitClip,
    undo,
    redo,
    canUndo,
    canRedo,
    copyClip,
    pasteClip,
    canPaste,
    zoomLevel,
    zoomIn,
    zoomOut,
    zoomToFit,
    pixelsPerSecond,
    trackMuted,
    trackLocked,
    trackVisible,
    setTrackMuted,
    setTrackLocked,
    setTrackVisible,
  } = useEditor()

  // Editing actions - 剪切：仅当播放头在片段上且（无选中或选中即当前片段）时可用
  const canCut = activeClip && (!selectedClipId || activeClip.id === selectedClipId)
  const handleCut = () => {
    if (canCut) {
      splitClip(activeClip!.id, currentTime)
    }
  }

  const handleDelete = () => {
    if (selectedClipId) {
      removeClip(selectedClipId)
    } else if (activeClip) {
      removeClip(activeClip.id)
    }
  }

  const handleCopy = () => {
    if (selectedClipId) {
      copyClip(selectedClipId)
    } else if (activeClip) {
      copyClip(activeClip.id)
    }
  }

  // Duplicate = Copy + Paste（与 CutOS 一致的常用操作）
  const handleDuplicate = () => {
    const clipId = selectedClipId || activeClip?.id
    if (clipId) {
      copyClip(clipId)
      pasteClip()
    }
  }

  // Local state for smooth playhead animation
  const [localPlayheadPosition, setLocalPlayheadPosition] = useState(currentTime * pixelsPerSecond)
  const animationRef = useRef<number | null>(null)
  const currentTimeRef = useRef(currentTime)

  // 保持 ref 与 context 同步，供动画回调读取最新值
  currentTimeRef.current = currentTime

  // Sync local position when not playing or when zoom changes
  useEffect(() => {
    if (!isPlaying) {
      setLocalPlayheadPosition(currentTime * pixelsPerSecond)
    }
  }, [currentTime, isPlaying, pixelsPerSecond])

  // 播放时用 requestAnimationFrame 平滑更新播放头，不依赖 currentTime 避免每帧重启 effect
  useEffect(() => {
    if (!isPlaying) {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current)
        animationRef.current = null
      }
      return
    }

    const animate = () => {
      const t = currentTimeRef.current
      setLocalPlayheadPosition(t * pixelsPerSecond)
      animationRef.current = requestAnimationFrame(animate)
    }

    animationRef.current = requestAnimationFrame(animate)

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current)
        animationRef.current = null
      }
    }
  }, [isPlaying, pixelsPerSecond])

  const playheadPosition = localPlayheadPosition

  // 播放时自动滚动时间轴，使播放头保持可见
  useEffect(() => {
    if (!isPlaying || !timelineRef.current) return
    const el = timelineRef.current
    const viewportWidth = el.clientWidth
    const scrollLeft = el.scrollLeft
    const scrollRight = scrollLeft + viewportWidth
    // 当播放头接近右边缘时向右滚动，接近左边缘时向左滚动
    if (playheadPosition > scrollRight - 100) {
      el.scrollLeft = playheadPosition - viewportWidth + 100
    } else if (playheadPosition < scrollLeft + 80) {
      el.scrollLeft = Math.max(0, playheadPosition - 80)
    }
  }, [isPlaying, playheadPosition])

  const [draggedClip, setDraggedClip] = useState<string | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const [liveTransform, setLiveTransform] = useState<{ clipId: string; x: number; trackId?: string } | null>(null)
  const draggedClipRef = useRef<string | null>(null)
  const lastUpdateTimeRef = useRef<number>(0)
  const rafRef = useRef<number | null>(null)
  const pendingUpdateRef = useRef<{ clipId: string; updates: Partial<TimelineClip> } | null>(null)
  const [trimState, setTrimState] = useState<{
    clipId: string
    edge: 'left' | 'right'
    initialX: number
    initialStartTime: number
    initialDuration: number
    initialSourceDuration: number
    initialMediaOffset: number
    playbackRate: number
  } | null>(null)
  const [liveTrim, setLiveTrim] = useState<{
    clipId: string
    edge: 'left' | 'right'
    deltaX: number
  } | null>(null)
  const [dropTargetTrack, setDropTargetTrack] = useState<string | null>(null)
  const [dragPreview, setDragPreview] = useState<{
    x: number
    trackId: string
    duration: number
    label: string
    isSnapped?: boolean
  } | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    clipId: string
  } | null>(null)
  const timelineRef = useRef<HTMLDivElement>(null)

  const tracks = ["V2", "V1", "A2", "A1"]

  const getMediaClipType = useCallback((mediaType: string | undefined): TimelineClip["type"] => {
    return mediaType?.startsWith("audio/") ? "audio" : "video"
  }, [])

  
  // Timeline layout constants
  const TRACK_HEIGHT = 48 // Track height in pixels (h-12)
  const RULER_HEIGHT = 24 // Ruler height in pixels (h-6)

  const handleTrimStart = useCallback((e: React.MouseEvent, clipId: string, edge: 'left' | 'right') => {
    e.stopPropagation()
    e.preventDefault()
    
    const clip = timelineClips.find(c => c.id === clipId)
    if (!clip || !timelineRef.current) return
    if (trackLocked[clip.trackId]) return
    
    const timelineRect = timelineRef.current.getBoundingClientRect()
    const mouseXInTimeline = e.clientX - timelineRect.left - 96
    
    setTrimState({
      clipId,
      edge,
      initialX: mouseXInTimeline,
      initialStartTime: clip.startTime,
      initialDuration: clip.duration,
      initialSourceDuration: clip.sourceDuration,
      initialMediaOffset: clip.mediaOffset,
      playbackRate: clip.playbackRate,
    })
    setSelectedClipId(clipId)
    seekTo(clip.startTime / PIXELS_PER_SECOND)
  }, [timelineClips, setSelectedClipId, seekTo, trackLocked])

  const handleClipContextMenu = useCallback((e: React.MouseEvent, clipId: string) => {
    e.preventDefault()
    e.stopPropagation()
    const clip = timelineClips.find(c => c.id === clipId)
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      clipId,
    })
    setSelectedClipId(clipId)
    if (clip) {
      seekTo(clip.startTime / PIXELS_PER_SECOND)
    }
  }, [timelineClips, setSelectedClipId, seekTo])

  const handleClipMouseDown = useCallback((e: React.MouseEvent, clipId: string) => {
    // Don't start dragging if we're on a trim handle
    if ((e.target as HTMLElement).getAttribute('data-trim-handle')) {
      return
    }
    
    const clip = timelineClips.find(c => c.id === clipId)
    if (!clip) return
    // Don't allow drag when track is locked
    if (trackLocked[clip.trackId]) return
    
    e.preventDefault() // Prevent text selection and default drag behavior
    e.stopPropagation()
    setContextMenu(null) // Close context menu on any click
    if (!timelineRef.current) return
    
    // Calculate offset relative to timeline, not the clip itself
    const timelineRect = timelineRef.current.getBoundingClientRect()
    
    // Calculate where the mouse is within the timeline (visual pixels)
    const mouseXInTimeline = e.clientX - timelineRect.left - 96 // Subtract track label width
    
    // Calculate where the clip starts (visual pixels)
    const clipVisualStart = (clip.startTime / PIXELS_PER_SECOND) * pixelsPerSecond
    
    // The drag offset is how far into the clip the user clicked (visual pixels)
    setDragOffset(mouseXInTimeline - clipVisualStart)
    setDraggedClip(clipId)
    setSelectedClipId(clipId)
    seekTo(clip.startTime / PIXELS_PER_SECOND)
  }, [timelineClips, pixelsPerSecond, setSelectedClipId, seekTo])

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
    // Handle trim operations with live visual feedback
    if (trimState && timelineRef.current) {
      const timelineRect = timelineRef.current.getBoundingClientRect()
      const mouseXInTimeline = e.clientX - timelineRect.left - 96
      const deltaVisual = mouseXInTimeline - trimState.initialX
      
      // Check bounds before showing visual feedback
      const deltaBase = (deltaVisual / pixelsPerSecond) * PIXELS_PER_SECOND
      const clip = timelineClips.find(c => c.id === trimState.clipId)
      const media = clip ? mediaFiles.find(m => m.id === clip.mediaId) : null
      if (!clip || !media) return
      
      const maxMediaDuration = media.durationSeconds * PIXELS_PER_SECOND
      let validDeltaVisual = deltaVisual
      
      if (trimState.edge === 'left') {
        const newStartTime = Math.max(0, trimState.initialStartTime + deltaBase)
        const actualDelta = newStartTime - trimState.initialStartTime
        const sourceDelta = actualDelta * trimState.playbackRate
        const newDuration = trimState.initialDuration - actualDelta
        const newSourceDuration = trimState.initialSourceDuration - sourceDelta
        const newMediaOffset = trimState.initialMediaOffset + sourceDelta
        
        // Clamp the delta to valid bounds
        if (newMediaOffset < 0) {
          // Can't trim before media start
          const maxDelta = -trimState.initialMediaOffset / trimState.playbackRate
          validDeltaVisual = (maxDelta / PIXELS_PER_SECOND) * pixelsPerSecond
        } else if (newMediaOffset >= maxMediaDuration) {
          // Can't trim past media end
          const maxDelta = (maxMediaDuration - trimState.initialMediaOffset) / trimState.playbackRate
          validDeltaVisual = (maxDelta / PIXELS_PER_SECOND) * pixelsPerSecond
        } else if (newDuration < MIN_TIMELINE_DURATION_PIXELS) {
          // Minimum duration
          const maxDelta = trimState.initialDuration - MIN_TIMELINE_DURATION_PIXELS
          validDeltaVisual = (maxDelta / PIXELS_PER_SECOND) * pixelsPerSecond
        }
        
        if (newMediaOffset >= 0 && newMediaOffset < maxMediaDuration && newDuration > MIN_TIMELINE_DURATION_PIXELS) {
          pendingUpdateRef.current = {
            clipId: trimState.clipId,
            updates: {
              startTime: newStartTime,
              duration: newDuration,
              sourceDuration: newSourceDuration,
              mediaOffset: newMediaOffset,
            }
          }
        }
      } else {
        const newDuration = Math.max(MIN_TIMELINE_DURATION_PIXELS, trimState.initialDuration + deltaBase)
        const newSourceDuration = trimState.initialSourceDuration + deltaBase * trimState.playbackRate
        const endInMedia = trimState.initialMediaOffset + newSourceDuration
        
        // Clamp the delta to valid bounds (与 CutOS 一致：右边缘为裁剪，非变速)
        if (endInMedia > maxMediaDuration) {
          const maxDuration = (maxMediaDuration - trimState.initialMediaOffset) / trimState.playbackRate
          const maxDelta = maxDuration - trimState.initialDuration
          validDeltaVisual = (maxDelta / PIXELS_PER_SECOND) * pixelsPerSecond
        } else if (newDuration < MIN_TIMELINE_DURATION_PIXELS) {
          const minDelta = MIN_TIMELINE_DURATION_PIXELS - trimState.initialDuration
          validDeltaVisual = (minDelta / PIXELS_PER_SECOND) * pixelsPerSecond
        }
        if (endInMedia <= maxMediaDuration && newDuration > MIN_TIMELINE_DURATION_PIXELS) {
          pendingUpdateRef.current = {
            clipId: trimState.clipId,
            updates: { duration: newDuration, sourceDuration: newSourceDuration }
          }
        }
      }
      
      // Only show visual feedback with valid delta
      setLiveTrim({
        clipId: trimState.clipId,
        edge: trimState.edge,
        deltaX: validDeltaVisual
      })
      
      return
    }
    
    if (!draggedClip || !timelineRef.current) return

    const timelineRect = timelineRef.current.getBoundingClientRect()
    const mouseXInTimeline = e.clientX - timelineRect.left - 96
    const relativeY = e.clientY - timelineRect.top
    const relativeX = mouseXInTimeline - dragOffset

    const clip = timelineClips.find(c => c.id === draggedClip)
    if (!clip) return

    const clipVisualDuration = (clip.duration / PIXELS_PER_SECOND) * pixelsPerSecond
    const gridSize = pixelsPerSecond
    let snappedVisualX = Math.max(0, Math.round(relativeX / gridSize) * gridSize)
    
    const snapThreshold = 15
    const trackIndex = Math.floor((relativeY - RULER_HEIGHT) / TRACK_HEIGHT)
    const targetTrack = trackIndex >= 0 && trackIndex < tracks.length ? tracks[trackIndex] : null
    
    if (targetTrack) {
      const otherClips = timelineClips.filter(c => 
        c.trackId === targetTrack && c.id !== draggedClip
      )
      
      for (const otherClip of otherClips) {
        const otherVisualStart = (otherClip.startTime / PIXELS_PER_SECOND) * pixelsPerSecond
        const otherVisualEnd = otherVisualStart + (otherClip.duration / PIXELS_PER_SECOND) * pixelsPerSecond
        
        if (Math.abs(relativeX - otherVisualEnd) < snapThreshold) {
          snappedVisualX = otherVisualEnd
          break
        }
        
        const currentClipEnd = relativeX + clipVisualDuration
        if (Math.abs(currentClipEnd - otherVisualStart) < snapThreshold) {
          snappedVisualX = otherVisualStart - clipVisualDuration
          break
        }
        
        if (Math.abs(relativeX - otherVisualStart) < snapThreshold) {
          snappedVisualX = otherVisualStart
          break
        }
        
        if (Math.abs(currentClipEnd - otherVisualEnd) < snapThreshold) {
          snappedVisualX = otherVisualEnd - clipVisualDuration
          break
        }
      }
    }
    
    // Validate target track compatibility
    const snappedX = (snappedVisualX / pixelsPerSecond) * PIXELS_PER_SECOND
    let validTargetTrack: string | undefined = undefined
    
    if (targetTrack) {
      const isVideoTrack = targetTrack.startsWith("V")
      const isVideoClip = clip.type === "video"
      
      if ((isVideoClip && isVideoTrack) || (!isVideoClip && !isVideoTrack)) {
        validTargetTrack = targetTrack
      }
    }
    
    // Instant visual feedback with CSS transform
    setLiveTransform({
      clipId: draggedClip,
      x: snappedVisualX,
      trackId: validTargetTrack
    })

    const updates: Partial<TimelineClip> = { startTime: snappedX }
    if (validTargetTrack && validTargetTrack !== clip.trackId) {
      updates.trackId = validTargetTrack
    }

    pendingUpdateRef.current = { clipId: draggedClip, updates }
    },
    [draggedClip, dragOffset, timelineClips, tracks, pixelsPerSecond, trimState, mediaFiles]
    )

  const handleMouseUp = useCallback(() => {
    // Apply any pending updates
    if (pendingUpdateRef.current) {
      updateClip(pendingUpdateRef.current.clipId, pendingUpdateRef.current.updates)
      pendingUpdateRef.current = null
    }
    
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    
    setDraggedClip(null)
    draggedClipRef.current = null
    setDragOffset(0)
    setLiveTransform(null)
    setLiveTrim(null)
    setTrimState(null)
    lastUpdateTimeRef.current = 0
  }, [updateClip])

  // Close context menu on click anywhere
  useEffect(() => {
    const handleClick = () => setContextMenu(null)
    const handleScroll = () => setContextMenu(null)
    if (contextMenu) {
      document.addEventListener('click', handleClick)
      document.addEventListener('scroll', handleScroll, true)
      return () => {
        document.removeEventListener('click', handleClick)
        document.removeEventListener('scroll', handleScroll, true)
      }
    }
  }, [contextMenu])

  useEffect(() => {
    if (draggedClip || trimState) {
      // Use capture phase to ensure we always get the mouseup event
      const handleMouseUpCapture = (e: MouseEvent) => {
        handleMouseUp()
      }
      
      // Handle Escape key to cancel drag/trim
      const handleEscape = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          handleMouseUp()
        }
      }
      
      // Listen on both window and document to catch all mouseup events
      window.addEventListener("mousemove", handleMouseMove)
      window.addEventListener("mouseup", handleMouseUpCapture, true) // Capture phase
      document.addEventListener("mouseup", handleMouseUpCapture, true) // Also on document
      
      // Also clear drag state if mouse leaves the window
      window.addEventListener("mouseleave", handleMouseUp)
      
      // Allow Escape key to cancel drag/trim
      window.addEventListener("keydown", handleEscape)
      
      return () => {
        window.removeEventListener("mousemove", handleMouseMove)
        window.removeEventListener("mouseup", handleMouseUpCapture, true)
        document.removeEventListener("mouseup", handleMouseUpCapture, true)
        window.removeEventListener("mouseleave", handleMouseUp)
        window.removeEventListener("keydown", handleEscape)
      }
    }
  }, [draggedClip, trimState, handleMouseMove, handleMouseUp])

  // Handle drops from media panel
  const handleTrackDragOver = useCallback((e: React.DragEvent, trackId: string) => {
    e.preventDefault()
    e.stopPropagation()
    setDropTargetTrack(trackId)

    // Get media info for preview
    const mediaId = e.dataTransfer.getData("application/x-media-id")
    if (!mediaId || !timelineRef.current) return

    const media = mediaFiles.find((m) => m.id === mediaId)
    if (!media) return

    const mediaClipType = getMediaClipType(media.type)
    const targetClipType: TimelineClip["type"] = trackId.startsWith("V") ? "video" : "audio"
    if (mediaClipType !== targetClipType) {
      setDropTargetTrack(null)
      setDragPreview(null)
      e.dataTransfer.dropEffect = "none"
      return
    }

    // Calculate position relative to timeline
    const timelineRect = timelineRef.current.getBoundingClientRect()
    const relativeX = e.clientX - timelineRect.left - 96 // Subtract track label width

    // Check for NLP search result time range to get duration
    const clipStartStr = e.dataTransfer.getData("application/x-clip-start")
    const clipEndStr = e.dataTransfer.getData("application/x-clip-end")
    
    let clipDuration: number
    
    if (clipStartStr && clipEndStr) {
      const clipStart = parseFloat(clipStartStr)
      const clipEnd = parseFloat(clipEndStr)
      clipDuration = (clipEnd - clipStart) * pixelsPerSecond
    } else {
      clipDuration = Math.max(80, media.durationSeconds * pixelsPerSecond)
    }

    // Snap to grid based on zoom level (visual pixels)
    const gridSize = pixelsPerSecond // 1 second grid
    let snappedX = Math.max(0, Math.round(relativeX / gridSize) * gridSize)

    // Snap to other clips on this track (higher priority than grid)
    const snapThreshold = 15 // Pixels
    const clipsOnTrack = timelineClips.filter(c => c.trackId === trackId)
    let isSnapped = false
    
    for (const clip of clipsOnTrack) {
      const clipVisualStart = (clip.startTime / PIXELS_PER_SECOND) * pixelsPerSecond
      const clipVisualEnd = clipVisualStart + (clip.duration / PIXELS_PER_SECOND) * pixelsPerSecond
      
      // Snap to the end of existing clip (place new clip right after)
      if (Math.abs(relativeX - clipVisualEnd) < snapThreshold) {
        snappedX = clipVisualEnd
        isSnapped = true
        break
      }
      
      // Snap to the start of existing clip (place new clip right before)
      const newClipEnd = relativeX + clipDuration
      if (Math.abs(newClipEnd - clipVisualStart) < snapThreshold) {
        snappedX = clipVisualStart - clipDuration
        isSnapped = true
        break
      }
      
      // Snap start to start
      if (Math.abs(relativeX - clipVisualStart) < snapThreshold) {
        snappedX = clipVisualStart
        isSnapped = true
        break
      }
      
      // Snap end to end
      if (Math.abs(newClipEnd - clipVisualEnd) < snapThreshold) {
        snappedX = clipVisualEnd - clipDuration
        isSnapped = true
        break
      }
    }

    // Format label for preview
    let clipLabel = media.name
    if (clipStartStr && clipEndStr) {
      const clipStart = parseFloat(clipStartStr)
      const clipEnd = parseFloat(clipEndStr)
      const formatTime = (s: number) => {
        const mins = Math.floor(s / 60)
        const secs = Math.floor(s % 60)
        return `${mins}:${secs.toString().padStart(2, "0")}`
      }
      clipLabel = `${media.name} (${formatTime(clipStart)} - ${formatTime(clipEnd)})`
    }

    setDragPreview({
      x: snappedX,
      trackId,
      duration: clipDuration,
      label: clipLabel,
      isSnapped,
    })
  }, [getMediaClipType, mediaFiles, pixelsPerSecond, timelineClips])

  const handleTrackDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    // Only clear if actually leaving the timeline area
    if (e.currentTarget === e.target) {
      setDropTargetTrack(null)
      setDragPreview(null)
    }
  }, [])

  const handleTrackDrop = useCallback(
    (e: React.DragEvent, trackId: string) => {
      e.preventDefault()
      e.stopPropagation()
      if (trackLocked[trackId]) {
        setDropTargetTrack(null)
        setDragPreview(null)
        return
      }
      
      // Use the preview position if available (which includes snapping)
      const previewPosition = dragPreview?.x
      
      setDropTargetTrack(null)
      setDragPreview(null)

      const mediaId = e.dataTransfer.getData("application/x-media-id")
      if (!mediaId) return

      const media = mediaFiles.find((m) => m.id === mediaId)
      if (!media) return

      const mediaClipType = getMediaClipType(media.type)
      const targetClipType: TimelineClip["type"] = trackId.startsWith("V") ? "video" : "audio"
      if (mediaClipType !== targetClipType) return

      // Check for NLP search result time range (from AI search)
      const clipStartStr = e.dataTransfer.getData("application/x-clip-start")
      const clipEndStr = e.dataTransfer.getData("application/x-clip-end")
      
      let mediaOffset = 0 // Start from beginning of source media by default
      let clipDuration: number
      let clipLabel = media.name
      
      if (clipStartStr && clipEndStr) {
        // NLP search result with specific time range
        const clipStart = parseFloat(clipStartStr)
        const clipEnd = parseFloat(clipEndStr)
        mediaOffset = clipStart * PIXELS_PER_SECOND // Convert seconds to base pixels
        clipDuration = Math.max(80, (clipEnd - clipStart) * PIXELS_PER_SECOND)
        
        // Format time for label
        const formatTime = (s: number) => {
          const mins = Math.floor(s / 60)
          const secs = Math.floor(s % 60)
          return `${mins}:${secs.toString().padStart(2, "0")}`
        }
        clipLabel = `${media.name} (${formatTime(clipStart)} - ${formatTime(clipEnd)})`
      } else {
        // Full media clip
        clipDuration = Math.max(80, media.durationSeconds * PIXELS_PER_SECOND)
      }

      // Use preview position if available (includes snapping), otherwise calculate position
      let startPosition: number
      if (previewPosition !== undefined) {
        // Convert visual pixels from preview to base pixels
        startPosition = (previewPosition / pixelsPerSecond) * PIXELS_PER_SECOND
      } else {
        // Fallback: Find clips on this track and get the end position of the last one
        const clipsOnTrack = timelineClips.filter((clip) => clip.trackId === trackId)
        
        if (clipsOnTrack.length === 0) {
          // No clips on track - place at the beginning
          startPosition = 0
        } else {
          // Find the rightmost clip end position
          const lastClipEnd = clipsOnTrack.reduce((max, clip) => {
            const clipEnd = clip.startTime + clip.duration
            return Math.max(max, clipEnd)
          }, 0)
          startPosition = lastClipEnd
        }
      }

      const newClip: TimelineClip = {
        id: `clip-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        mediaId: media.id,
        trackId,
        startTime: startPosition,
        duration: clipDuration,
        sourceDuration: clipDuration,
        playbackRate: 1,
        mediaOffset: mediaOffset,
        label: clipLabel,
        type: mediaClipType,
        transform: DEFAULT_CLIP_TRANSFORM,
        effects: DEFAULT_CLIP_EFFECTS,
      }

      addClipToTimeline(newClip)
    },
    [addClipToTimeline, dragPreview, getMediaClipType, mediaFiles, pixelsPerSecond, timelineClips, trackLocked]
  )

  // Calculate time from mouse position
  const getTimeFromMouseEvent = useCallback((e: MouseEvent | React.MouseEvent) => {
    if (!timelineRef.current) return null
    const timelineRect = timelineRef.current.getBoundingClientRect()
    const relativeX = e.clientX - timelineRect.left
    if (relativeX >= 0) {
      return Math.max(0, relativeX / pixelsPerSecond)
    }
    return null
  }, [pixelsPerSecond])

  // Handle scrubbing (drag to move playhead)
  const handleTimelineMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!timelineRef.current) return
      
      // Prevent text selection during drag
      e.preventDefault()
      e.stopPropagation()
      
      // Check if we clicked on a clip
      const target = e.target as HTMLElement
      if (target.closest("[data-clip-id]")) return

      const newTime = getTimeFromMouseEvent(e)
      if (newTime !== null) {
        // 使用 seekTo 支持播放中点击跳转；仅拖拽时在 handleScrubMove 中暂停
        const clampedTime = Math.max(0, newTime)
        seekTo(clampedTime)
        setSelectedClipId(null)
        setIsScrubbing(true)
      }
    },
    [seekTo, setSelectedClipId, getTimeFromMouseEvent, setIsScrubbing]
  )

  // Handle scrubbing mousemove
  const handleScrubMove = useCallback(
    (e: MouseEvent) => {
      if (!isScrubbing) return
      // Prevent text selection and default behaviors during drag
      e.preventDefault()
      e.stopPropagation()
      // 拖拽时暂停播放，避免 RAF 覆盖 scrubbing 位置
      if (isPlaying) setIsPlaying(false)
      const newTime = getTimeFromMouseEvent(e)
      if (newTime !== null) {
        const clampedTime = Math.max(0, newTime)
        setCurrentTime(clampedTime)
      }
    },
    [isScrubbing, isPlaying, setIsPlaying, setCurrentTime, getTimeFromMouseEvent]
  )

  // Handle scrubbing mouseup
  const handleScrubEnd = useCallback(() => {
    setIsScrubbing(false)
  }, [])

  // Add/remove scrubbing event listeners
  useEffect(() => {
    if (isScrubbing) {
      // Prevent text selection globally during scrubbing
      const originalUserSelect = document.body.style.userSelect
      const originalCursor = document.body.style.cursor
      const originalWebkitUserSelect = (document.body.style as any).webkitUserSelect
      
      document.body.style.userSelect = 'none'
      document.body.style.cursor = 'ew-resize'
      ;(document.body.style as any).webkitUserSelect = 'none'
      
      // Also prevent selection on the document
      const preventSelect = (e: Event) => e.preventDefault()
      document.addEventListener('selectstart', preventSelect)
      document.addEventListener('dragstart', preventSelect)
      
      window.addEventListener("mousemove", handleScrubMove)
      window.addEventListener("mouseup", handleScrubEnd)
      return () => {
        document.body.style.userSelect = originalUserSelect
        document.body.style.cursor = originalCursor
        ;(document.body.style as any).webkitUserSelect = originalWebkitUserSelect
        document.removeEventListener('selectstart', preventSelect)
        document.removeEventListener('dragstart', preventSelect)
        window.removeEventListener("mousemove", handleScrubMove)
        window.removeEventListener("mouseup", handleScrubEnd)
      }
    }
  }, [isScrubbing, handleScrubMove, handleScrubEnd])

  // Handle scroll wheel zoom on timeline
  useEffect(() => {
    const timelineElement = timelineRef.current
    if (!timelineElement) return

    const handleWheel = (e: WheelEvent) => {
      // Check if Ctrl or Cmd is pressed (standard zoom gesture)
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        
        // Determine zoom direction (negative deltaY = zoom in, positive = zoom out)
        if (e.deltaY < 0) {
          // Zoom in
          if (zoomLevel < 500) {
            zoomIn()
          }
        } else {
          // Zoom out
          if (zoomLevel > 25) {
            zoomOut()
          }
        }
      }
    }

    timelineElement.addEventListener('wheel', handleWheel, { passive: false })
    
    return () => {
      timelineElement.removeEventListener('wheel', handleWheel)
    }
  }, [zoomLevel, zoomIn, zoomOut])

  const handleDeleteClip = useCallback(
    (e: React.MouseEvent, clipId: string) => {
      e.stopPropagation()
      removeClip(clipId)
    },
    [removeClip]
  )

  // Format time for ruler (MM:SS)
  const formatRulerTime = (seconds: number): string => {
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60)
    return `${m}:${s.toString().padStart(2, "0")}`
  }

  const formatDragTime = (seconds: number): string => {
    // For durations under 1 minute, show seconds with 1 decimal
    if (seconds < 60) {
      return `${seconds.toFixed(1)}s`
    }
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60)
    return `${m}:${s.toString().padStart(2, "0")}`
  }

  return (
    <div className="flex h-full flex-col">
      {/* Timeline Header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-primary)] px-4">
        <div className="flex items-center gap-3">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[var(--text-tertiary)]">{tt("title", "时间线")}</div>
          {/* Editing Toolbar */}
          <div className="flex items-center gap-1 border-l border-[var(--border-primary)] pl-3 ml-3">
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <Button
                variant={canCut ? "default" : "ghost"}
                size="sm"
                className={`h-7 w-7 p-0 transition-colors ${
                  canCut ? "bg-[var(--accent)] text-[var(--accent-on)] shadow-md" : ""
                }`}
                onClick={handleCut}
                disabled={!canCut}
                title={tt("cutAtPlayhead", "在播放头处分割片段（S）")}
              >
                <Scissors className="h-3.5 w-3.5" />
              </Button>
            </motion.div>
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={handleDelete}
                disabled={!selectedClipId && !activeClip}
                title={tt("deleteClip", "删除片段（Delete）")}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </motion.div>
            <div className="w-px h-3 bg-[var(--border-primary)] mx-0.5" />
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={undo}
                disabled={!canUndo}
                title={tt("undo", "撤销（Ctrl+Z / Cmd+Z）")}
              >
                <Undo2 className="h-3.5 w-3.5" />
              </Button>
            </motion.div>
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={redo}
                disabled={!canRedo}
                title={tt("redo", "重做（Ctrl+Shift+Z / Cmd+Shift+Z）")}
              >
                <Redo2 className="h-3.5 w-3.5" />
              </Button>
            </motion.div>
            <div className="w-px h-3 bg-[var(--border-primary)] mx-0.5" />
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={handleCopy}
                disabled={!selectedClipId && !activeClip}
                title={tt("copyClip", "复制片段（Ctrl+C / Cmd+C）")}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </motion.div>
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={pasteClip}
                disabled={!canPaste}
                title={tt("pasteClip", "粘贴片段（Ctrl+V / Cmd+V）")}
              >
                <Clipboard className="h-3.5 w-3.5" />
              </Button>
            </motion.div>
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={handleDuplicate}
                disabled={!selectedClipId && !activeClip}
                title={tt("duplicateClip", "复制一份片段（Ctrl+D / Cmd+D）")}
              >
                <CopyPlus className="h-3.5 w-3.5" />
              </Button>
            </motion.div>
          </div>
          <div className="font-mono text-xs text-[var(--text-muted)] bg-[var(--bg-secondary)] px-2 py-0.5 rounded">
            {formatRulerTime(currentTime)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <motion.button 
            onClick={zoomToFit}
            className="rounded px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            title={tt("zoomToFitTitle", "缩放以适配全部片段")}
          >
            {tt("zoomToFit", "适配")}
          </motion.button>
          <div className="flex items-center gap-1">
            <motion.button 
              onClick={zoomOut}
              disabled={zoomLevel <= 25}
              className="rounded px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              whileHover={{ scale: zoomLevel > 25 ? 1.05 : 1 }}
              whileTap={{ scale: zoomLevel > 25 ? 0.95 : 1 }}
              title={tt("zoomOutTitle", "缩小（最长查看 10 分钟）")}
            >
              −
            </motion.button>
            <div className="px-2 text-xs text-[var(--text-muted)] font-mono min-w-[48px] text-center">
              {zoomLevel}%
            </div>
            <motion.button 
              onClick={zoomIn}
              disabled={zoomLevel >= 500}
              className="rounded px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              whileHover={{ scale: zoomLevel < 500 ? 1.05 : 1 }}
              whileTap={{ scale: zoomLevel < 500 ? 0.95 : 1 }}
              title={tt("zoomInTitle", "放大（查看更多细节）")}
            >
              +
            </motion.button>
          </div>
        </div>
      </div>

      {/* Timeline Tracks */}
      <div className="flex flex-1 overflow-hidden min-h-0">
        {/* Track Labels - 与右侧轨道对齐：先 ruler 占位 (h-6)，再 4 轨道 (h-12) */}
        <div className="w-24 shrink-0 flex flex-col border-r border-[var(--border-primary)] bg-[var(--bg-secondary)]">
          {/* Ruler spacer - 与时间标尺等高 */}
          <div className="h-6 shrink-0 border-b border-[var(--border-primary)]" />
          {tracks.map((track) => {
            const isMuted = trackMuted[track] ?? false
            const isLocked = trackLocked[track] ?? false
            const isVisible = trackVisible[track] ?? true
            return (
              <div key={track} className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border-primary)] px-2">
                <div className="flex items-center gap-0.5 shrink-0">
                  {/* 静音按钮 - 扩大点击区域 */}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); setTrackMuted(track, !isMuted) }}
                    className={`min-w-[22px] min-h-[22px] flex items-center justify-center rounded cursor-pointer transition-colors ${isMuted ? "text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}
                    title={isMuted ? tt("unmuteTrack", "取消静音") : tt("muteTrack", "静音轨道")}
                  >
                    {isMuted ? (
                      <VolumeX className="h-3 w-3" />
                    ) : (
                      <Volume2 className="h-3 w-3" />
                    )}
                  </button>
                  {/* 锁定按钮 */}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); setTrackLocked(track, !isLocked) }}
                    className={`min-w-[22px] min-h-[22px] flex items-center justify-center rounded cursor-pointer transition-colors ${isLocked ? "text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}
                    title={isLocked ? tt("unlockTrack", "解锁轨道") : tt("lockTrack", "锁定轨道")}
                  >
                    {isLocked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
                  </button>
                  {/* 显示/隐藏按钮 */}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); setTrackVisible(track, !isVisible) }}
                    className={`min-w-[22px] min-h-[22px] flex items-center justify-center rounded cursor-pointer transition-colors ${!isVisible ? "text-[var(--text-muted)]/50" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"}`}
                    title={isVisible ? tt("hideTrack", "隐藏轨道") : tt("showTrack", "显示轨道")}
                  >
                    {isVisible ? <Eye className="h-2.5 w-2.5" /> : <EyeOff className="h-2.5 w-2.5" />}
                  </button>
                </div>
                <div className={`text-xs font-medium truncate ${!isVisible ? "text-[var(--text-muted)]/50" : "text-[var(--text-primary)]"}`}>{track}</div>
              </div>
            )
          })}
        </div>

        {/* Timeline Grid - scroll-smooth 实现平滑滚动 */}
        <div
          ref={timelineRef}
          className={`relative flex-1 min-w-0 overflow-x-auto overflow-y-hidden scrollbar-thin select-none scroll-smooth ${
            isScrubbing ? "cursor-ew-resize" : trimState ? "cursor-ew-resize" : draggedClip ? "cursor-grabbing" : dropTargetTrack ? "cursor-copy" : ""
          }`}
          onMouseDown={handleTimelineMouseDown}
          style={{ 
            userSelect: 'none',
            WebkitUserSelect: 'none',
            MozUserSelect: 'none',
            msUserSelect: 'none'
          } as React.CSSProperties}
        >
          {/* Time Ruler - Dynamic based on zoom level */}
          <div className="sticky top-0 z-10 flex h-6 shrink-0 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]">
            {(() => {
              // Calculate ruler segments based on zoom
              // At 100% zoom: 10px/sec, show every 8 seconds (80px segments)
              // At 25% zoom (10 min view): 2.5px/sec, show every 30 seconds
              // At 500% zoom: 50px/sec, show every 2 seconds
              const secondsPerSegment = zoomLevel <= 50 ? 30 : zoomLevel <= 100 ? 8 : zoomLevel <= 200 ? 4 : 2
              const segmentWidth = secondsPerSegment * pixelsPerSecond
              
              // Always show at least up to 10 minutes (600 seconds) so timeline is usable
              // Users can zoom out to see full 10 minutes, or zoom in to see detail
              const maxTimelineSeconds = 600 // 10 minutes max
              const numSegments = Math.ceil(maxTimelineSeconds / secondsPerSegment)
              
              return Array.from({ length: numSegments }).map((_, i) => (
                <div key={i} className="shrink-0 border-r border-[var(--border-primary)]" style={{ width: `${segmentWidth}px` }}>
                  <div className="px-2 text-[11px] text-[var(--text-muted)]">
                    {formatRulerTime(i * secondsPerSegment)}
                  </div>
                </div>
              ))
            })()}
          </div>

          {/* Tracks Content */}
          <div className="relative">
            {tracks.map((track, index) => {
              const isLocked = trackLocked[track] ?? false
              const isVisible = trackVisible[track] ?? true
              return (
              <div
                key={track}
                className={`flex h-12 shrink-0 border-b transition-all relative ${
                  dropTargetTrack === track 
                    ? "bg-[var(--accent-bg)] border-[var(--accent)] shadow-inner ring-1 ring-[var(--accent-border)] ring-inset" 
                    : "border-[var(--border-primary)]"
                } ${!isVisible ? "opacity-40 pointer-events-none" : ""}`}
                style={{
                  background: dropTargetTrack === track
                    ? undefined
                    : index < 2
                      ? 'var(--bg-deep)'
                      : 'var(--bg-sunken)',
                }}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = isLocked ? 'none' : 'copy'
                  if (!isLocked) handleTrackDragOver(e, track)
                  else setDropTargetTrack(null)
                }}
                onDragLeave={handleTrackDragLeave}
                onDrop={(e) => {
                  e.preventDefault()
                  if (!isLocked) handleTrackDrop(e, track)
                }}
              >
                {/* Drop zone indicator */}
                {dropTargetTrack === track && (
                  <div className="absolute inset-0 rounded-lg border-2 border-dashed border-[var(--accent)] pointer-events-none animate-pulse" />
                )}
                {/* Grid lines - sync with ruler */}
                <div className="absolute inset-0 flex pointer-events-none">
                  {(() => {
                    const secondsPerSegment = zoomLevel <= 50 ? 30 : zoomLevel <= 100 ? 8 : zoomLevel <= 200 ? 4 : 2
                    const segmentWidth = secondsPerSegment * pixelsPerSecond
                    const maxTimelineSeconds = 600 // Match ruler
                    const numSegments = Math.ceil(maxTimelineSeconds / secondsPerSegment)
                    
                    return Array.from({ length: numSegments }).map((_, i) => (
                      <div key={i} className="shrink-0 border-r border-[var(--border-primary)]/30" style={{ width: `${segmentWidth}px` }} />
                    ))
                  })()}
                </div>

                {/* Drag preview - shows where clip will be placed */}
                {dragPreview && dragPreview.trackId === track && (
                  <div
                    className={`absolute z-30 mx-1 my-1.5 h-9 rounded-lg border-2 pointer-events-none transition-all shadow-2xl ${
                      dragPreview.isSnapped 
                        ? "border-solid border-[var(--success)] bg-[var(--success-bg)] ring-2 ring-[var(--success-border)] ring-offset-1 ring-offset-[var(--bg-primary)]" 
                        : "border-dashed border-[var(--info)] bg-[var(--info-bg)] ring-2 ring-[var(--info-border)] ring-offset-1 ring-offset-[var(--bg-primary)] animate-pulse"
                    }`}
                    style={{ left: `${dragPreview.x}px`, width: `${dragPreview.duration}px` }}
                  >
                    {/* Clip info overlay */}
                    <div className="flex h-full items-center justify-center px-2">
                      <div className={`text-xs font-bold px-3 py-1 rounded-md shadow-lg backdrop-blur-sm whitespace-nowrap ${
                        dragPreview.isSnapped 
                          ? "bg-[var(--success)] text-[var(--bg-primary)]" 
                          : "bg-[var(--info)] text-[var(--bg-primary)]"
                      }`}>
                        {dragPreview.isSnapped && "🧲 "}
                        {dragPreview.label}
                      </div>
                    </div>
                    
                    {/* Duration and position indicator at top */}
                    <div className={`absolute -top-7 left-0 right-0 flex items-center justify-center`}>
                      <div className={`text-[11px] font-semibold px-2 py-1 rounded shadow-md whitespace-nowrap ${
                        dragPreview.isSnapped 
                          ? "bg-[var(--success)] text-[var(--bg-primary)]" 
                          : "bg-[var(--info)] text-[var(--bg-primary)]"
                      }`}>
                        ⏱ {formatDragTime(dragPreview.duration / pixelsPerSecond)} • 📍 {formatRulerTime(dragPreview.x / pixelsPerSecond)}
                      </div>
                    </div>
                    
                    {/* Vertical start indicator with arrow */}
                    <div className={`absolute -left-1 top-0 bottom-0 w-1 rounded-l ${
                      dragPreview.isSnapped ? "bg-[var(--success)]" : "bg-[var(--info)]"
                    }`}>
                      <div className={`absolute top-1/2 -translate-y-1/2 -left-2 ${
                        dragPreview.isSnapped ? "text-[var(--success-text)]" : "text-[var(--info-text)]"
                      }`}>▶</div>
                    </div>
                    
                    {/* Vertical end indicator with arrow */}
                    <div className={`absolute -right-1 top-0 bottom-0 w-1 rounded-r ${
                      dragPreview.isSnapped ? "bg-[var(--success)]" : "bg-[var(--info)]"
                    }`}>
                      <div className={`absolute top-1/2 -translate-y-1/2 -right-2 ${
                        dragPreview.isSnapped ? "text-[var(--success-text)]" : "text-[var(--info-text)]"
                      }`}>◀</div>
                    </div>
                    
                    {/* Full-height position line */}
                    <div className={`absolute left-0 -top-2 bottom-0 w-0.5 ${
                      dragPreview.isSnapped ? "bg-[var(--success)]" : "bg-[var(--info)]"
                    }`} style={{ height: 'calc(100% + 8px)' }}></div>
                  </div>
                )}

                {timelineClips
                  .filter((clip) => {
                    // Check if clip should be shown on this track
                    const isOnThisTrack = clip.trackId === track
                    const isBeingDraggedToThisTrack = liveTransform?.clipId === clip.id && liveTransform?.trackId === track
                    const isDraggedAwayFromThisTrack = liveTransform?.clipId === clip.id && liveTransform?.trackId && liveTransform.trackId !== track && clip.trackId === track
                    
                    return (isOnThisTrack && !isDraggedAwayFromThisTrack) || isBeingDraggedToThisTrack
                  })
                  .map((clip) => {
                    const media = mediaFiles.find((m) => m.id === clip.mediaId)
                    const speedLabel = formatPlaybackRate(getClipPlaybackRate(clip))
                    const showSpeedBadge = Math.abs(getClipPlaybackRate(clip) - 1) > 0.001
                    // Convert stored base pixels to visual pixels based on zoom
                    let visualStartTime = (clip.startTime / PIXELS_PER_SECOND) * pixelsPerSecond
                    let visualDuration = (clip.duration / PIXELS_PER_SECOND) * pixelsPerSecond
                    
                    // Apply live transform for instant feedback
                    if (liveTransform && liveTransform.clipId === clip.id) {
                      visualStartTime = liveTransform.x
                    }
                    
                    // Apply live trim for instant feedback
                    if (liveTrim && liveTrim.clipId === clip.id) {
                      if (liveTrim.edge === 'left') {
                        visualStartTime += liveTrim.deltaX
                        visualDuration -= liveTrim.deltaX
                      } else {
                        visualDuration += liveTrim.deltaX
                      }
                    }
                    
                    return (
                    <div
                      key={clip.id}
                        data-clip-id={clip.id}
                      onMouseDown={(e) => handleClipMouseDown(e, clip.id)}
                      onContextMenu={(e) => handleClipContextMenu(e, clip.id)}
                        className={`absolute z-10 mx-1 my-1.5 h-9 rounded border overflow-hidden group ${
                        clip.type === "video" ? "bg-[var(--accent)]/80 border-[var(--accent)]" : "bg-[var(--info)]/80 border-[var(--info)]"
                        } ${draggedClip === clip.id ? "opacity-70 cursor-grabbing z-50" : trimState?.clipId === clip.id ? "cursor-ew-resize z-50" : "cursor-grab"} ${
                          selectedClipId === clip.id ? "ring-2 ring-white" : ""
                        } ${activeClip?.id === clip.id ? "ring-2 ring-red-500/50" : ""}`}
                      style={{ left: `${visualStartTime}px`, width: `${Math.max(20, visualDuration)}px` }}
                    >
                      {clip.type === "video" ? (
                          <div className="flex h-full items-center gap-1.5 px-2">
                            {media?.thumbnail ? (
                              <img 
                                src={media.thumbnail} 
                                alt="" 
                                className="h-6 w-10 object-cover rounded-sm shrink-0"
                              />
                            ) : (
                              <Film className="h-3 w-3 text-[var(--accent-on)]/80 shrink-0" />
                            )}
                            <div className="flex min-w-0 items-center gap-1">
                              <div className="text-[11px] font-medium text-[var(--accent-on)] truncate">
                                {clip.label}
                              </div>
                              {showSpeedBadge && (
                                <span className="shrink-0 rounded-md bg-[var(--overlay-light)] px-1 py-0.5 text-[11px] font-semibold text-[var(--overlay-foreground)]/90">
                                  {speedLabel}
                                </span>
                              )}
                            </div>
                        </div>
                      ) : (
                        <div className="h-full">
                          <div className="flex h-full items-center gap-1.5 px-2">
                              <Volume2 className="h-3 w-3 shrink-0 text-[var(--text-primary)]/60" />
                            {showSpeedBadge && (
                              <span className="shrink-0 rounded-md bg-[var(--overlay-light)] px-1 py-0.5 text-[11px] font-semibold text-[var(--overlay-foreground)]/90">
                                {speedLabel}
                              </span>
                            )}
                            {/* Simple waveform visualization */}
                            <div className="flex h-full flex-1 items-center gap-px">
                                {Array.from({ length: Math.min(40, Math.floor(clip.duration / 8)) }).map((_, i) => (
                                <div
                                  key={i}
                                  className="flex-1 bg-[var(--text-primary)]/60"
                                  style={{ height: `${30 + Math.random() * 70}%` }}
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                        
                        {/* Trim handles - always visible */}
                        <div
                          data-trim-handle="true"
                          className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-linear-to-r from-white/40 to-transparent hover:from-white/70 hover:to-white/20 transition-all z-20 border-r-2 border-white/60 hover:border-white/90 shadow-lg"
                          onMouseDown={(e) => handleTrimStart(e, clip.id, 'left')}
                          title="Drag to trim start"
                        >
                          {/* Grip lines */}
                          <div className="absolute inset-y-0 left-0.5 flex flex-col items-center justify-center gap-0.5">
                            <div className="w-0.5 h-1 bg-white/80 rounded-full"></div>
                            <div className="w-0.5 h-1 bg-white/80 rounded-full"></div>
                            <div className="w-0.5 h-1 bg-white/80 rounded-full"></div>
                          </div>
                        </div>
                        <div
                          data-trim-handle="true"
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-linear-to-l from-white/40 to-transparent hover:from-white/70 hover:to-white/20 transition-all z-20 border-l-2 border-white/60 hover:border-white/90 shadow-lg"
                          onMouseDown={(e) => handleTrimStart(e, clip.id, 'right')}
                          title="Drag to trim end"
                        >
                          {/* Grip lines */}
                          <div className="absolute inset-y-0 right-0.5 flex flex-col items-center justify-center gap-0.5">
                            <div className="w-0.5 h-1 bg-white/80 rounded-full"></div>
                            <div className="w-0.5 h-1 bg-white/80 rounded-full"></div>
                            <div className="w-0.5 h-1 bg-white/80 rounded-full"></div>
                          </div>
                        </div>
                        
                        {/* Delete button on hover - moved away from trim handle */}
                        <button
                          onClick={(e) => handleDeleteClip(e, clip.id)}
                          className="absolute top-0.5 right-3 rounded-md bg-[var(--overlay-heavy)] p-1 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--error)] cursor-pointer z-30 shadow-lg"
                        >
                          <Trash2 className="h-3 w-3 text-[var(--overlay-foreground)]" />
                        </button>
                    </div>
                    )
                  })}
              </div>
            )
          })}

            {/* Playhead - synced with video */}
            <div
              className="absolute top-0 z-20 h-full w-0.5 bg-[var(--error)]"
              style={{ left: `${playheadPosition}px` }}
            >
              {/* Draggable playhead handle */}
              <div 
                className="absolute -top-1 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-[var(--error)] ring-2 ring-[var(--bg-primary)] shadow-lg cursor-ew-resize hover:scale-125 transition-transform select-none"
                onMouseDown={(e) => {
                  e.stopPropagation()
                  e.preventDefault() // Prevent text selection
                  // Pause playback if playing
                  if (isPlaying) {
                    setIsPlaying(false)
                  }
                  const newTime = getTimeFromMouseEvent(e)
                  if (newTime !== null) {
                    // Allow dragging past the timeline end
                    const clampedTime = Math.max(0, newTime)
                    setCurrentTime(clampedTime)
                  }
                  setIsScrubbing(true)
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Empty state hint */}
      {timelineClips.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center text-[var(--text-muted)]/50">
            <Film className="h-8 w-8 mx-auto mb-2" />
            <p className="text-sm">{tt("emptyHint", "将媒体拖到这里开始剪辑")}</p>
          </div>
        </div>
      )}

      {/* Context Menu - 与 CutOS 一致，增加 Paste、Duplicate */}
      {contextMenu && (
        <div
          className="fixed z-50 bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-md shadow-lg py-1 min-w-[160px] animate-in fade-in slide-in-from-top-1 duration-150"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="w-full px-3 py-2 text-sm text-left hover:bg-[var(--accent-bg)] hover:text-[var(--accent)] flex items-center gap-2 cursor-pointer"
            onClick={() => {
              const clip = timelineClips.find(c => c.id === contextMenu.clipId)
              if (clip) {
                splitClip(contextMenu.clipId, currentTime)
              }
              setContextMenu(null)
            }}
            disabled={!activeClip || activeClip.id !== contextMenu.clipId}
          >
            <Scissors className="h-3.5 w-3.5" />
            {tt("splitAtPlayhead", "在播放头处分割")}
            <span className="ml-auto text-xs text-[var(--text-muted)]">S</span>
          </button>
          <button
            className="w-full px-3 py-2 text-sm text-left hover:bg-[var(--accent-bg)] hover:text-[var(--accent)] flex items-center gap-2 cursor-pointer"
            onClick={() => {
              copyClip(contextMenu.clipId)
              setContextMenu(null)
            }}
          >
            <Copy className="h-3.5 w-3.5" />
            {tt("copy", "复制")}
            <span className="ml-auto text-xs text-[var(--text-muted)]">Ctrl+C</span>
          </button>
          <button
            className="w-full px-3 py-2 text-sm text-left hover:bg-[var(--accent-bg)] hover:text-[var(--accent)] flex items-center gap-2 cursor-pointer"
            onClick={() => {
              copyClip(contextMenu.clipId)
              pasteClip()
              setContextMenu(null)
            }}
          >
            <CopyPlus className="h-3.5 w-3.5" />
            {tt("duplicate", "复制一份")}
            <span className="ml-auto text-xs text-[var(--text-muted)]">Ctrl+D</span>
          </button>
          <button
            className="w-full px-3 py-2 text-sm text-left hover:bg-[var(--accent-bg)] hover:text-[var(--accent)] flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={() => {
              pasteClip()
              setContextMenu(null)
            }}
            disabled={!canPaste}
          >
            <Clipboard className="h-3.5 w-3.5" />
            {tt("paste", "粘贴")}
            <span className="ml-auto text-xs text-[var(--text-muted)]">Ctrl+V</span>
          </button>
          <div className="h-px bg-[var(--border-primary)] my-1" />
          <button
            className="w-full px-3 py-2 text-sm text-left hover:bg-[var(--error-bg)] hover:text-[var(--error-text)] flex items-center gap-2 cursor-pointer"
            onClick={() => {
              removeClip(contextMenu.clipId)
              setContextMenu(null)
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {tt("delete", "删除")}
            <span className="ml-auto text-xs text-[var(--text-muted)]">Del</span>
          </button>
        </div>
      )}
    </div>
  )
}
