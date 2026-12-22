export interface LightTipPayload {
  message: string;
  durationMs?: number;
}

type LightTipHandler = (payload: LightTipPayload) => void;

let registeredLightTipHandler: LightTipHandler | null = null;

export const registerLightTipHandler = (
  handler: LightTipHandler
): (() => void) => {
  registeredLightTipHandler = handler;

  return () => {
    if (registeredLightTipHandler === handler) {
      registeredLightTipHandler = null;
    }
  };
};

export const showLightTip = (payload: LightTipPayload | string): void => {
  const normalized =
    typeof payload === 'string'
      ? { message: payload }
      : payload;

  const message = String(normalized.message || '').trim();
  if (!message || !registeredLightTipHandler) {
    return;
  }

  registeredLightTipHandler({
    durationMs: normalized.durationMs,
    message,
  });
};
