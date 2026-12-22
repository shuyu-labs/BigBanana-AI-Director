import i18n from '../locales';

interface FriendlyModerationOptions {
  includeUnknownReasonCode?: boolean;
}

interface ModerationReasonCopy {
  label: string;
  suggestion: string;
}

const tm = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`common:moderation.${key}`, { defaultValue: key, ...options });

const getModerationReasonCopy = (): Record<string, ModerationReasonCopy> => ({
  violence: {
    label: tm('reasons.violence.label'),
    suggestion: tm('reasons.violence.suggestion'),
  },
  'graphic-violence': {
    label: tm('reasons.graphicViolence.label'),
    suggestion: tm('reasons.graphicViolence.suggestion'),
  },
  sexual: {
    label: tm('reasons.sexual.label'),
    suggestion: tm('reasons.sexual.suggestion'),
  },
  'people-in-user-uploads': {
    label: tm('reasons.peopleInUserUploads.label'),
    suggestion: tm('reasons.peopleInUserUploads.suggestion'),
  },
});

const getSoraRealPersonReferenceMessage = () =>
  tm('soraRealPersonReferenceMessage');

const normalizeModerationReason = (reason: string): string =>
  reason.trim().toLowerCase().replace(/_/g, '-');

const extractModerationReasons = (message: string): string[] => {
  const matched = message.match(/Possible reasons:\s*([^\n]+)/i);
  if (!matched?.[1]) return [];

  const reasonSegment = matched[1].trim().replace(/[.。]+$/, '');
  return Array.from(
    new Set(
      reasonSegment
        .split(',')
        .map(normalizeModerationReason)
        .filter(Boolean)
    )
  );
};

const buildUnknownReasonCopy = (
  reason: string,
  includeUnknownReasonCode: boolean
): string => {
  if (!includeUnknownReasonCode) {
    return tm('unknownReason');
  }

  return tm('unknownReasonWithCode', { reason });
};

export const toFriendlyModerationMessage = (
  message?: string | null,
  options: FriendlyModerationOptions = {}
): string | null => {
  if (!message) return null;
  if (!/blocked by our moderation system/i.test(message) && !/Possible reasons:/i.test(message)) {
    return null;
  }

  const moderationReasonCopy = getModerationReasonCopy();
  const reasons = extractModerationReasons(message);
  const lines = [tm('reviewFailed')];

  if (reasons.length === 0) {
    lines.push(tm('generalSuggestion'));
    return lines.join('\n');
  }

  if (reasons.includes('people-in-user-uploads')) {
    const soraRealPersonReferenceMessage = getSoraRealPersonReferenceMessage();
    const otherReasons = reasons.filter((reason) => reason !== 'people-in-user-uploads');
    if (otherReasons.length === 0) {
      return soraRealPersonReferenceMessage;
    }

    const detailLines = [soraRealPersonReferenceMessage, tm('alsoHandleIssues')];
    otherReasons.forEach((reason) => {
      const copy = moderationReasonCopy[reason];
      detailLines.push(
        copy
          ? `- ${copy.label}：${copy.suggestion}`
          : `- ${buildUnknownReasonCopy(reason, !!options.includeUnknownReasonCode)}`
      );
    });
    return detailLines.join('\n');
  }

  lines.push(tm('suggestHowToModify'));
  reasons.forEach((reason) => {
    const copy = moderationReasonCopy[reason];
    lines.push(
      copy
        ? `- ${copy.label}：${copy.suggestion}`
        : `- ${buildUnknownReasonCopy(reason, !!options.includeUnknownReasonCode)}`
    );
  });

  return lines.join('\n');
};
