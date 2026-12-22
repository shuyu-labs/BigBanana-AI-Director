"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  MessageSquare,
  RotateCcw,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";

type TranslateFn = (
  key: string,
  options?: Record<string, unknown>
) => string;

export type KodeDebugEvent = {
  id: string;
  type: "text" | "tool:start" | "tool:end" | "tool:error" | "done";
  status: "info" | "success" | "error";
  label: string;
  detail?: string;
  inputSummary?: string;
  outputSummary?: string;
  error?: string;
  durationMs?: number;
  step?: number;
};

export type KodeDebugSession = {
  agentId: string;
  templateId?: string;
  messageCount: number;
  toolCallCount: number;
};

type KodeDebugVariant = "default" | "compact";

const EVENT_VARIANTS: Record<
  KodeDebugVariant,
  {
    wrapper: string;
    header: string;
    itemPadding: string;
    connectorLeft: string;
    connectorTop: string;
    iconWrapper: string;
    cardBase: string;
    label: string;
    detail: string;
    input: string;
    meta: string;
  }
> = {
  default: {
    wrapper:
      "rounded-xl border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-3",
    header:
      "flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-widest text-[var(--text-tertiary)]",
    itemPadding: "pl-6",
    connectorLeft: "left-[7px]",
    connectorTop: "top-5",
    iconWrapper: "absolute left-0 top-1.5 text-[var(--text-tertiary)]",
    cardBase: "rounded-lg border px-3 py-2",
    label: "text-xs font-semibold",
    detail: "mt-1 text-[11px] leading-5 text-[var(--text-secondary)]",
    input:
      "mt-1 break-all text-[11px] leading-5 text-[var(--text-tertiary)]",
    meta: "mt-1 text-[11px] uppercase tracking-widest text-[var(--text-tertiary)]",
  },
  compact: {
    wrapper:
      "space-y-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)]/80 p-2",
    header:
      "flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]",
    itemPadding: "pl-5",
    connectorLeft: "left-[5px]",
    connectorTop: "top-4",
    iconWrapper: "absolute left-0 top-1 text-[var(--text-tertiary)]",
    cardBase: "rounded-md border px-2.5 py-2",
    label: "text-[11px] font-medium leading-4",
    detail: "mt-1 text-[11px] leading-4 text-[var(--text-secondary)]",
    input:
      "mt-1 break-all text-[11px] leading-4 text-[var(--text-tertiary)]",
    meta: "mt-1 text-[11px] uppercase tracking-wider text-[var(--text-tertiary)]",
  },
};

const SESSION_VARIANTS: Record<
  KodeDebugVariant,
  {
    wrapper: string;
    headerRow: string;
    title: string;
    badge: string;
    block: string;
    blockTitle: string;
    blockBody: string;
    blockMeta: string;
    recentList: string;
    recentItem: string;
    recentTitle: string;
    recentMeta: string;
    actions: string;
    actionPrimary: string;
    actionSecondary: string;
    iconSize: string;
  }
> = {
  default: {
    wrapper:
      "rounded-xl border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3",
    headerRow: "flex items-center justify-between gap-2",
    title:
      "flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-[var(--text-tertiary)]",
    badge:
      "rounded-full border border-[var(--border-primary)] bg-[var(--bg-primary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]",
    block:
      "rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2",
    blockTitle: "text-[11px] font-semibold text-[var(--text-primary)]",
    blockBody: "mt-1 break-all text-[11px] leading-5 text-[var(--text-secondary)]",
    blockMeta: "mt-2 text-[11px] leading-5 text-[var(--text-tertiary)]",
    recentList: "space-y-1",
    recentItem:
      "rounded-lg border border-[var(--border-primary)]/70 bg-[var(--bg-primary)] px-3 py-2",
    recentTitle:
      "break-all text-[11px] font-semibold leading-5 text-[var(--text-primary)]",
    recentMeta: "mt-1 text-[11px] leading-5 text-[var(--text-tertiary)]",
    actions: "mt-3 flex flex-wrap gap-2",
    actionPrimary:
      "inline-flex items-center gap-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-surface)] px-3 py-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50",
    actionSecondary:
      "inline-flex items-center gap-2 rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50",
    iconSize: "h-3.5 w-3.5",
  },
  compact: {
    wrapper: "border-b border-[var(--border-primary)] p-3",
    headerRow: "flex items-center justify-between gap-2",
    title:
      "flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]",
    badge:
      "rounded-full border border-[var(--border-primary)] bg-[var(--bg-primary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]",
    block:
      "rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2",
    blockTitle: "text-[11px] font-medium text-[var(--text-primary)]",
    blockBody: "mt-1 break-all text-[11px] leading-4 text-[var(--text-secondary)]",
    blockMeta: "mt-1 text-[11px] leading-4 text-[var(--text-tertiary)]",
    recentList: "space-y-1",
    recentItem:
      "rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2",
    recentTitle:
      "break-all text-[11px] font-medium leading-4 text-[var(--text-primary)]",
    recentMeta: "mt-1 text-[11px] leading-4 text-[var(--text-tertiary)]",
    actions: "mt-3 flex flex-wrap gap-2",
    actionPrimary:
      "inline-flex items-center gap-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed",
    actionSecondary:
      "inline-flex items-center gap-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-2.5 py-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed",
    iconSize: "h-3 w-3",
  },
};

function getEventStatusClassName(status: KodeDebugEvent["status"]): string {
  if (status === "success") {
    return "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--text-primary)]";
  }
  if (status === "error") {
    return "border-[var(--error-border)] bg-[var(--error-bg)] text-[var(--text-primary)]";
  }
  return "border-[var(--border-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]";
}

function getEventBadgeLabel(
  event: KodeDebugEvent,
  translate: TranslateFn,
): string {
  if (event.type === "text") return translate("kodeDebug.badges.response");
  if (event.type === "tool:start") return translate("kodeDebug.badges.toolStart");
  if (event.type === "tool:end") return translate("kodeDebug.badges.toolDone");
  if (event.type === "tool:error") return translate("kodeDebug.badges.toolError");
  return translate("kodeDebug.badges.done");
}

function renderEventIcon(event: KodeDebugEvent, variant: KodeDebugVariant) {
  const iconClassName =
    variant === "compact" ? "h-3 w-3" : "h-3.5 w-3.5";

  if (event.type === "text") {
    return <MessageSquare className={iconClassName} />;
  }
  if (event.type === "tool:error" || event.status === "error") {
    return <AlertCircle className={iconClassName} />;
  }
  if (
    event.type === "tool:end" ||
    event.type === "done" ||
    event.status === "success"
  ) {
    return <CheckCircle2 className={iconClassName} />;
  }
  if (event.type === "tool:start") {
    return <Wrench className={iconClassName} />;
  }
  return <Loader2 className={cn(iconClassName, "animate-spin")} />;
}

function getCollapsedSummary(
  events: KodeDebugEvent[],
  translate: TranslateFn,
): string {
  const toolEventCount = events.filter((event) => event.type.startsWith("tool:")).length;
  const hasError = events.some((event) => event.status === "error");

  if (hasError) {
    return translate("kodeDebug.summaries.hasError");
  }

  if (toolEventCount > 0) {
    return translate("kodeDebug.summaries.withTools", { count: toolEventCount });
  }

  return translate("kodeDebug.summaries.thoughtOnly");
}

export function KodeEventTimeline({
  events,
  variant = "default",
  className,
  defaultExpanded = false,
}: {
  events: KodeDebugEvent[];
  variant?: KodeDebugVariant;
  className?: string;
  defaultExpanded?: boolean;
}) {
  const { t } = useTranslation("common");
  const tt = (key: string, options?: Record<string, unknown>) =>
    t(key, { defaultValue: key, ...options });
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  if (!events.length) return null;

  const styles = EVENT_VARIANTS[variant];
  const collapsedSummary = getCollapsedSummary(events, tt);
  const ChevronIcon = isExpanded ? ChevronDown : ChevronRight;
  const summaryClassName =
    variant === "compact"
      ? "mt-2 text-[11px] leading-4 text-[var(--text-tertiary)]"
      : "mt-2 text-[11px] leading-5 text-[var(--text-secondary)]";

  return (
    <div className={cn(styles.wrapper, className)}>
      <button
        type="button"
        className="w-full text-left"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((prev) => !prev)}
      >
        <div className={cn(styles.header, "transition-colors hover:text-[var(--text-primary)]")}>
          <span className="flex items-center gap-1.5">
            <ChevronIcon className={variant === "compact" ? "h-3 w-3" : "h-3.5 w-3.5"} />
            <span>{tt("kodeDebug.eventHistoryTitle")}</span>
          </span>
          <span>{tt("kodeDebug.eventCount", { count: events.length })}</span>
        </div>
        {!isExpanded && <div className={summaryClassName}>{collapsedSummary}</div>}
      </button>
      {isExpanded && <div className="mt-3 space-y-2">
        {events.map((event, index) => (
          <div key={event.id} className={cn("relative", styles.itemPadding)}>
            {index < events.length - 1 && (
              <div
                className={cn(
                  "absolute h-[calc(100%+0.5rem)] w-px bg-[var(--border-primary)]",
                  styles.connectorLeft,
                  styles.connectorTop,
                )}
              />
            )}
            <div className={styles.iconWrapper}>
              {renderEventIcon(event, variant)}
            </div>
            <div
              className={cn(
                styles.cardBase,
                getEventStatusClassName(event.status),
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className={styles.label}>{event.label}</div>
                <span className="rounded-full border border-current/15 px-1.5 py-0.5 text-[11px] opacity-80">
                  {getEventBadgeLabel(event, tt)}
                </span>
              </div>
              {event.detail && <div className={styles.detail}>{event.detail}</div>}
              {event.inputSummary && (
                <div className={styles.input}>{tt("kodeDebug.inputLabel")}: {event.inputSummary}</div>
              )}
              {event.outputSummary && (
                <div
                  className={cn(
                    styles.detail,
                    "whitespace-pre-wrap text-[var(--text-primary)]",
                  )}
                >
                  {tt("kodeDebug.resultLabel")}: {event.outputSummary}
                </div>
              )}
              {event.error && (
                <div
                  className={cn(
                    styles.detail,
                    "whitespace-pre-wrap text-[var(--text-primary)]",
                  )}
                >
                  {tt("kodeDebug.errorLabel")}: {event.error}
                </div>
              )}
              {(event.durationMs || event.step) && (
                <div className={styles.meta}>
                  {event.durationMs
                    ? `${Math.max(1, Math.round(event.durationMs))} ms`
                    : null}
                  {event.durationMs && event.step ? " · " : null}
                  {event.step ? tt("kodeDebug.step", { count: event.step }) : null}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>}
    </div>
  );
}

export function KodeSessionDebugCard({
  variant = "default",
  title,
  totalSessions,
  isLoading,
  currentSessionTitle,
  currentSessionId,
  currentSession,
  currentSessionEmptyText,
  storeDir,
  recentSessions,
  onResetCurrent,
  onClearAll,
  disableActions,
  isResetting,
  className,
}: {
  variant?: KodeDebugVariant;
  title?: string;
  totalSessions: number;
  isLoading?: boolean;
  currentSessionTitle: string;
  currentSessionId: string;
  currentSession: KodeDebugSession | null;
  currentSessionEmptyText: string;
  storeDir?: string;
  recentSessions: KodeDebugSession[];
  onResetCurrent?: () => void;
  onClearAll?: () => void;
  disableActions?: boolean;
  isResetting?: boolean;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const tt = (key: string, options?: Record<string, unknown>) =>
    t(key, { defaultValue: key, ...options });
  const styles = SESSION_VARIANTS[variant];
  const iconClassName = styles.iconSize;
  const displayStoreDir = storeDir?.replace(/\.kode-bigbanana/gi, ".bigbanana");
  const resolvedTitle = title || tt("kodeDebug.localStoreTitle");

  return (
    <div className={cn(styles.wrapper, className)}>
      <div className={styles.headerRow}>
        <div className={styles.title}>
          <RotateCcw className={iconClassName} />
          {resolvedTitle}
        </div>
        {isLoading ? (
          <Loader2 className={cn(iconClassName, "animate-spin text-[var(--text-tertiary)]")} />
        ) : (
          <span className={styles.badge}>{tt("kodeDebug.totalSessions", { count: totalSessions })}</span>
        )}
      </div>

      <div className="mt-3 space-y-2">
        <div className={styles.block}>
          <div className={styles.blockTitle}>{currentSessionTitle}</div>
          <div className={styles.blockBody}>{currentSessionId}</div>
          <div className={styles.blockMeta}>
            {currentSession
              ? tt("kodeDebug.currentSessionStats", {
                  messageCount: currentSession.messageCount,
                  toolCallCount: currentSession.toolCallCount,
                })
              : currentSessionEmptyText}
          </div>
        </div>

        {displayStoreDir && (
          <div className={styles.block}>
            <div className={cn(styles.blockTitle, "uppercase tracking-wider")}>
              {tt("kodeDebug.localPath")}
            </div>
            <div className={styles.blockBody}>{displayStoreDir}</div>
          </div>
        )}

        {recentSessions.length > 0 && (
          <div className={styles.recentList}>
            {recentSessions.map((session) => (
              <div key={session.agentId} className={styles.recentItem}>
                <div className={styles.recentTitle}>{session.agentId}</div>
                <div className={styles.recentMeta}>
                  {tt("kodeDebug.recentSessionMeta", {
                    templateId: session.templateId || tt("kodeDebug.unknownTemplate"),
                    messageCount: session.messageCount,
                    toolCallCount: session.toolCallCount,
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {(onResetCurrent || onClearAll) && (
        <div className={styles.actions}>
          {onResetCurrent && (
            <button
              type="button"
              onClick={onResetCurrent}
              disabled={disableActions || isResetting}
              className={styles.actionPrimary}
            >
              {isResetting ? (
                <Loader2 className={cn(iconClassName, "animate-spin")} />
              ) : (
                <RotateCcw className={iconClassName} />
              )}
              {tt("kodeDebug.resetCurrent")}
            </button>
          )}
          {onClearAll && (
            <button
              type="button"
              onClick={onClearAll}
              disabled={disableActions || isResetting}
              className={styles.actionSecondary}
            >
              <AlertCircle className={iconClassName} />
              {tt("kodeDebug.clearAllLocal")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
