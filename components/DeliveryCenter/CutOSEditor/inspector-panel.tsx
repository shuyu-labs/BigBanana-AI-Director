"use client"

import { useState, useRef, useEffect, useCallback } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { useTranslation } from "react-i18next"
import { Send, MessageSquarePlus, Zap, Loader2, AlertCircle, Mic, RotateCcw } from "lucide-react"
import { useEditor } from "./editor-context"
import { useVideoAgent } from "./agent/use-agent"
import { getProviderById } from "@/services/modelRegistry"
import { AutoEnhanceModal } from "./auto-enhance-modal"
import { KodeEventTimeline } from "@/components/KodeDebugUI"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"

export function InspectorPanel() {
  return (
    <div className="flex h-full flex-col">
      <AgentTab />
    </div>
  )
}

function AgentTab() {
  const { t, i18n } = useTranslation("deliveryCenter")
  const tt = (key: string, defaultValue: string, options?: Record<string, unknown>) =>
    t(`cutosEditor.inspector.${key}`, { defaultValue, ...options })
  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    isLoading,
    isLoadingHistory,
    sendQuickAction,
    clearChat,
    resetCurrentKodeSession,
    clearAllKodeSessions,
    isResettingKodeSessions,
    status,
    sendMessage,
  } = useVideoAgent()
  const { timelineClips } = useEditor()
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const [showNewChatDialog, setShowNewChatDialog] = useState(false)
  const [showAutoEnhanceModal, setShowAutoEnhanceModal] = useState(false)
  const [showSessionActionsDialog, setShowSessionActionsDialog] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [transcriptionError, setTranscriptionError] = useState<string | null>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, status])

  const handleQuickAction = (action: string) => {
    sendQuickAction(action)
  }

  const handleNewChat = () => setShowNewChatDialog(true)
  const confirmNewChat = () => {
    clearChat()
    setShowNewChatDialog(false)
  }
  const handleResetSession = useCallback(async () => {
    const success = await resetCurrentKodeSession({ skipConfirm: true, clearUi: true })
    if (success) {
      setShowSessionActionsDialog(false)
    }
  }, [resetCurrentKodeSession])

  const handleClearAllSessions = useCallback(async () => {
    const success = await clearAllKodeSessions({ skipConfirm: true, clearUi: true })
    if (success) {
      setShowSessionActionsDialog(false)
    }
  }, [clearAllKodeSessions])

  const activeToolCalls = messages.reduce((count, message) => {
    const runningCount = message.toolCalls?.filter((toolCall) => toolCall.status === "running").length ?? 0
    return count + runningCount
  }, 0)
  const loopStatusText =
    status === "submitted"
      ? tt("loopStatus.planning", "BigBanana 正在规划下一步...")
      : activeToolCalls > 0
      ? tt("loopStatus.toolExecution", "BigBanana 正在执行 {{count}} 个工具...", { count: activeToolCalls })
      : status === "streaming"
      ? tt("loopStatus.streaming", "正在生成回复...")
      : null

  const transcriptionTargetLang = (i18n.resolvedLanguage || i18n.language || "zh").split("-")[0] || "zh"

  const startRecording = useCallback(async () => {
    setTranscriptionError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" })
      audioChunksRef.current = []
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data)
      }
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" })
        const dashScopeKey = getProviderById("qwen")?.apiKey
        if (!dashScopeKey) {
          setTranscriptionError(tt("errors.dashScopeKeyMissing", "请先在模型设置中配置 DashScope API Key"))
          setIsTranscribing(false)
          return
        }
        setIsTranscribing(true)
        try {
          const reader = new FileReader()
          const dataUrl = await new Promise<string>((resolve, reject) => {
            reader.onloadend = () => resolve(reader.result as string)
            reader.onerror = reject
            reader.readAsDataURL(audioBlob)
          })
          const res = await fetch("/api/cutos/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audioDataUrl: dataUrl, apiKey: dashScopeKey, targetLang: transcriptionTargetLang }),
          })
          if (!res.ok) {
            const err = await res.json()
            throw new Error(err.error || tt("errors.transcriptionFailed", "语音转写失败"))
          }
          const { text } = await res.json()
          if (text?.trim()) await sendMessage({ text: text.trim() })
        } catch (err) {
          setTranscriptionError(err instanceof Error ? err.message : tt("errors.transcriptionFailed", "语音转写失败"))
        } finally {
          setIsTranscribing(false)
        }
      }
      mediaRecorder.start()
      mediaRecorderRef.current = mediaRecorder
      setIsRecording(true)
    } catch {
      setTranscriptionError(tt("errors.microphoneDenied", "无法访问麦克风，请检查浏览器权限。"))
    }
  }, [sendMessage, transcriptionTargetLang, tt])

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.stop()
      mediaRecorderRef.current = null
      setIsRecording(false)
    }
  }, [])

  const toggleRecording = useCallback(() => {
    if (isRecording) stopRecording()
    else startRecording()
  }, [isRecording, startRecording, stopRecording])

  useEffect(() => {
    if (transcriptionError) {
      const t = setTimeout(() => setTranscriptionError(null), 5000)
      return () => clearTimeout(t)
    }
  }, [transcriptionError])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if ((e.key === "`" || e.key === "Backquote") && !isLoading && !isTranscribing && !isRecording) {
        e.preventDefault()
        startRecording()
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if ((e.key === "`" || e.key === "Backquote") && isRecording) {
        e.preventDefault()
        stopRecording()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
    }
  }, [isLoading, isTranscribing, isRecording, startRecording, stopRecording])

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-primary)] px-4">
        <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--text-tertiary)]">{tt("title", "AI 剪辑助手")}</span>
        <div className="flex items-center gap-1.5">
          <motion.button
            onClick={() => setShowSessionActionsDialog(true)}
            disabled={isLoading || isResettingKodeSessions}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            title={tt("buttons.sessionManagement", "会话管理")}
            whileHover={{ scale: isLoading || isResettingKodeSessions ? 1 : 1.05 }}
            whileTap={{ scale: isLoading || isResettingKodeSessions ? 1 : 0.95 }}
          >
            <RotateCcw className="h-3 w-3" />
            {tt("buttons.session", "会话")}
          </motion.button>
          <motion.button
            onClick={() => setShowAutoEnhanceModal(true)}
            disabled={isLoading || timelineClips.length === 0}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-bg)] disabled:cursor-not-allowed disabled:opacity-50"
            title={tt("buttons.autoEnhance", "智能增强")}
            whileHover={{ scale: isLoading || timelineClips.length === 0 ? 1 : 1.05 }}
            whileTap={{ scale: isLoading || timelineClips.length === 0 ? 1 : 0.95 }}
          >
            <Zap className="h-3 w-3" />
            {tt("buttons.autoEnhance", "智能增强")}
          </motion.button>
          <motion.button
            onClick={handleNewChat}
            disabled={isLoading || messages.length === 0}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            title={tt("buttons.newChat", "开始新对话")}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <MessageSquarePlus className="h-3 w-3" />
            {tt("buttons.newChatShort", "新对话")}
          </motion.button>
        </div>
      </div>

      <AutoEnhanceModal
        open={showAutoEnhanceModal}
        onOpenChange={setShowAutoEnhanceModal}
        onEnhance={(prompt) => sendQuickAction(prompt)}
      />
      <Dialog open={showSessionActionsDialog} onOpenChange={setShowSessionActionsDialog}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tt("dialogs.sessionManagement.title", "会话管理")}</DialogTitle>
            <DialogDescription>
              {tt("dialogs.sessionManagement.description", "你可以重置当前时间线编辑会话，或者清空当前浏览器里的本地 BigBanana 会话缓存。")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <motion.button
              type="button"
              onClick={() => setShowSessionActionsDialog(false)}
              className="inline-flex items-center justify-center rounded-md border border-[var(--border-primary)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              {tt("dialogs.sessionManagement.cancel", "取消")}
            </motion.button>
            <motion.button
              type="button"
              disabled={isLoading || isResettingKodeSessions}
              onClick={() => void handleResetSession()}
              className="inline-flex items-center justify-center rounded-md border border-[var(--border-primary)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed"
              whileHover={{ scale: isLoading || isResettingKodeSessions ? 1 : 1.02 }}
              whileTap={{ scale: isLoading || isResettingKodeSessions ? 1 : 0.98 }}
            >
              {tt("dialogs.sessionManagement.resetCurrent", "重置当前会话")}
            </motion.button>
            <motion.button
              type="button"
              disabled={isLoading || isResettingKodeSessions}
              onClick={() => void handleClearAllSessions()}
              className="inline-flex items-center justify-center rounded-md bg-[var(--error)] px-4 py-2 text-sm font-medium text-[var(--accent-on)] transition-colors hover:bg-[var(--error)]/90 disabled:opacity-50 disabled:cursor-not-allowed"
              whileHover={{ scale: isLoading || isResettingKodeSessions ? 1 : 1.02 }}
              whileTap={{ scale: isLoading || isResettingKodeSessions ? 1 : 0.98 }}
            >
              {tt("dialogs.sessionManagement.clearLocal", "清空本地会话")}
            </motion.button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin">
        <AnimatePresence>
          {isLoadingHistory && (
            <motion.div className="flex justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <div className="flex items-center gap-2 text-xs text-[var(--text-tertiary)]">
                <Loader2 className="h-3 w-3 animate-spin" />
                {tt("loadingHistory", "正在加载聊天记录...")}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {!isLoadingHistory && messages.length === 0 && (
            <motion.div
              className="flex justify-start"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 25 }}
            >
              <div className="max-w-[85%] rounded-lg px-3 py-2 text-xs bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]">
                {tt("emptyGreeting", "你好！我是你的 AI 剪辑助手。我可以帮你分割、裁剪、删除、移动片段，也可以应用效果。直接告诉我你想怎么剪就行。")}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="popLayout">
          {messages.map((message, i) => {
            const isLastMessage = i === messages.length - 1
            const isStreaming = isLastMessage && message.role === "assistant" && status === "streaming"
            const hasContent = message.content.trim().length > 0
            const hasToolCalls = message.toolCalls && message.toolCalls.length > 0
            const hasKodeEvents = message.kodeEvents && message.kodeEvents.length > 0
            const hasLoopSteps = typeof message.steps === "number" && message.steps > 0

            if (message.role === "assistant" && !hasContent && !hasToolCalls && !hasKodeEvents && !isStreaming) return null

            return (
              <motion.div
                key={message.id}
                className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
                initial={{ opacity: 0, y: 10, x: message.role === "user" ? 20 : -20 }}
                animate={{ opacity: 1, y: 0, x: 0 }}
                transition={{ type: "spring", stiffness: 350, damping: 25, delay: isLastMessage ? 0 : 0.05 }}
                layout
              >
                <motion.div
                  className={`max-w-[85%] rounded-lg text-xs ${
                    message.role === "user"
                      ? "bg-[var(--accent)] text-[var(--accent-on)] px-3 py-2"
                      : "bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]"
                  }`}
                  whileHover={{ scale: 1.01 }}
                  transition={{ type: "spring", stiffness: 400, damping: 25 }}
                >
                  {(hasLoopSteps || hasKodeEvents || hasToolCalls) && (
                    <div className={`space-y-1 ${hasContent ? "px-3 pt-2 pb-1" : "p-2"}`}>
                      {hasLoopSteps && (
                        <div className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/20">
                          <span>{tt("planSteps", "计划 {{count}} 步", { count: message.steps })}</span>
                        </div>
                      )}
                      {hasKodeEvents && (
                        <KodeEventTimeline
                          events={message.kodeEvents || []}
                          variant="compact"
                        />
                      )}
                      {hasToolCalls && message.toolCalls!.map((tc, tcIndex) => (
                        <motion.div
                          key={tc.id}
                          className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] ${
                            tc.status === "success"
                              ? "bg-[var(--success-bg)] text-[var(--success-text)]"
                              : tc.status === "error"
                              ? "bg-[var(--error-bg)] text-[var(--error-text)]"
                              : "bg-[var(--info-bg)] text-[var(--info-text)]"
                          }`}
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: tcIndex * 0.1, type: "spring", stiffness: 400, damping: 20 }}
                        >
                          {tc.status === "running" && <Loader2 className="h-3 w-3 animate-spin" />}
                          {tc.status === "success" && (
                            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 20 }}>
                              <span className="text-[var(--success-text)]">✓</span>
                            </motion.div>
                          )}
                          {tc.status === "error" && (
                            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 20 }}>
                              <AlertCircle className="h-3 w-3" />
                            </motion.div>
                          )}
                          <span>{tc.description}</span>
                        </motion.div>
                      ))}
                    </div>
                  )}

                  {hasContent && (
                    <div className={hasToolCalls ? "px-3 pb-2 pt-1" : "px-3 py-2"}>
                      {message.content}
                      {isStreaming && (
                        <motion.span
                          className="inline-block w-1.5 h-3 ml-0.5 bg-[var(--text-primary)]/70"
                          animate={{ opacity: [1, 0.3, 1] }}
                          transition={{ duration: 0.8, repeat: Infinity, ease: "easeInOut" }}
                        />
                      )}
                    </div>
                  )}

                  {!hasContent && !hasToolCalls && isStreaming && (
                    <div className="px-3 py-2">
                      <motion.span
                        className="inline-block w-1.5 h-3 bg-[var(--text-primary)]/70"
                        animate={{ opacity: [1, 0.3, 1] }}
                        transition={{ duration: 0.8, repeat: Infinity, ease: "easeInOut" }}
                      />
                    </div>
                  )}
                </motion.div>
              </motion.div>
            )
          })}
        </AnimatePresence>

        <AnimatePresence>
          {loopStatusText && (
            <motion.div
              className="flex justify-start"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ type: "spring", stiffness: 300, damping: 25 }}
            >
              <div className="max-w-[85%] rounded-lg px-3 py-2 text-xs bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)] flex items-center gap-2">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{loopStatusText}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSubmit} className="border-t border-[var(--border-primary)] p-3">
        <div className="flex gap-2 items-center">
          <input
            type="text"
            placeholder={tt("inputPlaceholder", "告诉 AI 你想怎么剪...")}
            value={input}
            onChange={handleInputChange}
            disabled={isLoading || isRecording}
            className="flex-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
          />
          {input.trim() ? (
            <motion.button
              type="submit"
              className="flex items-center justify-center rounded-md bg-[var(--accent)] px-3 py-2.5 text-[var(--accent-on)] hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              disabled={!input.trim() || isLoading}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 400, damping: 17 }}
            >
              <Send className="h-3.5 w-3.5" />
            </motion.button>
          ) : (
            <div className="relative">
              <AnimatePresence>
                {isRecording && (
                  <>
                    <motion.div
                      className="absolute inset-0 rounded-md bg-[var(--error)]"
                      initial={{ opacity: 0.6, scale: 1 }}
                      animate={{ opacity: 0, scale: 1.8 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 1, repeat: Infinity, ease: "easeOut" }}
                    />
                    <motion.div
                      className="absolute inset-0 rounded-md bg-[var(--error)]"
                      initial={{ opacity: 0.4, scale: 1 }}
                      animate={{ opacity: 0, scale: 1.5 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 1, repeat: Infinity, ease: "easeOut", delay: 0.3 }}
                    />
                  </>
                )}
              </AnimatePresence>
              <motion.button
                type="button"
                onClick={toggleRecording}
                disabled={isLoading || isTranscribing}
                className={`relative flex items-center justify-center rounded-md px-3 py-2.5 text-[var(--accent-on)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                  isRecording ? "bg-[var(--error)]" : "bg-[var(--accent)]"
                }`}
                title={isRecording ? tt("voice.stop", "停止录音") : tt("voice.start", "开始语音录入")}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                animate={isRecording ? { backgroundColor: ["#ef4444", "#dc2626", "#ef4444"] } : {}}
                transition={{
                  backgroundColor: { duration: 0.8, repeat: Infinity, ease: "easeInOut" },
                  scale: { type: "spring", stiffness: 400, damping: 17 },
                }}
              >
                <AnimatePresence mode="wait">
                  {isTranscribing ? (
                    <motion.div
                      key="transcribing"
                      initial={{ opacity: 0, rotate: 0 }}
                      animate={{ opacity: 1, rotate: 360 }}
                      exit={{ opacity: 0 }}
                      transition={{ rotate: { duration: 1, repeat: Infinity, ease: "linear" } }}
                    >
                      <Loader2 className="h-3.5 w-3.5" />
                    </motion.div>
                  ) : isRecording ? (
                    <motion.div
                      key="recording"
                      className="flex items-center gap-0.5"
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      transition={{ type: "spring", stiffness: 500, damping: 25 }}
                    >
                      {[0, 1, 2].map((i) => (
                        <motion.div
                          key={i}
                          className="w-0.5 bg-white rounded-full"
                          animate={{ height: ["8px", "14px", "8px"] }}
                          transition={{
                            duration: 0.5,
                            repeat: Infinity,
                            ease: "easeInOut",
                            delay: i * 0.15,
                          }}
                        />
                      ))}
                    </motion.div>
                  ) : (
                    <motion.div
                      key="idle"
                      initial={{ opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      transition={{ type: "spring", stiffness: 500, damping: 25 }}
                    >
                      <Mic className="h-3.5 w-3.5" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.button>
            </div>
          )}
        </div>
        <AnimatePresence>
          {transcriptionError && (
            <motion.div
              className="mt-2 flex items-center gap-2 rounded-md bg-[var(--error-bg)] border border-[var(--error-border)] px-3 py-2 text-[11px] text-[var(--error-text)]"
              initial={{ opacity: 0, y: -10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
            >
              <AlertCircle className="h-3 w-3 flex-shrink-0" />
              <span className="flex-1">{transcriptionError}</span>
              <button type="button" onClick={() => setTranscriptionError(null)} className="text-[var(--error-text)]/60 hover:text-[var(--error-text)]">
                ✕              </button>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {isTranscribing && !transcriptionError && (
            <motion.div
              className="mt-2 flex items-center gap-2 text-[11px] text-[var(--text-tertiary)]"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>{tt("voice.transcribing", "正在转写语音...")}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </form>

      <Dialog open={showNewChatDialog} onOpenChange={setShowNewChatDialog}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tt("dialogs.newChat.title", "开始新对话？")}</DialogTitle>
            <DialogDescription>
              {tt("dialogs.newChat.description", "这会清空当前对话记录，且无法撤销。")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <motion.button
              onClick={() => setShowNewChatDialog(false)}
              className="inline-flex items-center justify-center rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--accent-bg)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              transition={{ type: "spring", stiffness: 400, damping: 17 }}
            >
              {tt("dialogs.newChat.cancel", "取消")}
            </motion.button>
            <motion.button
              onClick={confirmNewChat}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-[var(--error)] px-4 py-2 text-sm font-medium text-[var(--accent-on)] hover:bg-[var(--error)]/90 transition-colors cursor-pointer"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              transition={{ type: "spring", stiffness: 400, damping: 17 }}
            >
              <MessageSquarePlus className="h-4 w-4" />
              {tt("dialogs.newChat.confirm", "开始新对话")}
            </motion.button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
