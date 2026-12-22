import i18n from '../locales';

const DEFAULT_NEW_API_ENDPOINT = String(import.meta.env.VITE_NEW_API_ENDPOINT ?? 'https://api.antsk.cn').trim() || 'https://api.antsk.cn';

const tc = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`common:${key}`, { defaultValue: key, ...options });

const NEW_API_ENDPOINT_STORAGE_KEY = 'bigbanana_new_api_endpoint';
const NEW_API_SESSION_STORAGE_KEY = 'bigbanana_new_api_session';

const normalizeEndpoint = (endpoint: string): string => String(endpoint || '').trim().replace(/\/+$/, '');

const buildQueryString = (params: Record<string, string | number | undefined>) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === '') return;
    query.set(key, String(value));
  });
  const queryString = query.toString();
  return queryString ? `?${queryString}` : '';
};

export interface NewApiStatus {
  system_name?: string;
  server_address?: string;
  email_verification?: boolean;
  turnstile_check?: boolean;
  turnstile_site_key?: string;
  checkin_enabled?: boolean;
  top_up_link?: string;
  quota_per_unit?: number;
  display_in_currency?: boolean;
  quota_display_type?: string;
  custom_currency_symbol?: string;
  custom_currency_exchange_rate?: number;
  version?: string;
}

export interface NewApiAuthUser {
  id: number;
  username: string;
  display_name?: string;
  role?: number;
  status?: number;
  group?: string;
  require_2fa?: boolean;
}

export interface NewApiUser {
  id: number;
  username: string;
  display_name?: string;
  role?: number;
  status?: number;
  email?: string;
  group?: string;
  quota?: number;
  used_quota?: number;
  request_count?: number;
  aff_code?: string;
  aff_count?: number;
  aff_quota?: number;
  aff_history_quota?: number;
  inviter_id?: number;
  permissions?: Record<string, unknown>;
}

export interface NewApiSession {
  endpoint: string;
  userId: number;
  username: string;
  user?: NewApiUser;
}

export interface NewApiPage<T> {
  page: number;
  page_size: number;
  total: number;
  items: T[];
}

export interface NewApiPayMethod {
  name: string;
  type: string;
  color?: string;
  min_topup?: string | number;
}

export interface NewApiTopupInfo {
  enable_online_topup?: boolean;
  enable_stripe_topup?: boolean;
  enable_creem_topup?: boolean;
  creem_products?: string;
  pay_methods?: NewApiPayMethod[] | string;
  min_topup?: number;
  stripe_min_topup?: number;
  amount_options?: number[];
  discount?: Record<string, number>;
}

export interface NewApiSubscriptionPlan {
  id: number;
  title?: string;
  subtitle?: string;
  price_amount?: number;
  currency?: string;
  duration_unit?: string;
  duration_value?: number;
  custom_seconds?: number;
  total_amount?: number;
  quota_reset_period?: string;
  quota_reset_custom_seconds?: number;
  upgrade_group?: string;
  max_purchase_per_user?: number;
  stripe_price_id?: string;
  creem_product_id?: string;
}

export interface NewApiSubscriptionPlanItem {
  plan?: NewApiSubscriptionPlan;
}

export interface NewApiUserSubscription {
  id: number;
  plan_id: number;
  amount_total?: number;
  amount_used?: number;
  start_time?: number;
  end_time?: number;
  status?: string;
}

export interface NewApiSubscriptionSummary {
  subscription?: NewApiUserSubscription;
}

export interface NewApiSubscriptionSelf {
  billing_preference?: string;
  subscriptions?: NewApiSubscriptionSummary[];
  all_subscriptions?: NewApiSubscriptionSummary[];
}

export interface NewApiToken {
  id: number;
  user_id: number;
  key: string;
  status: number;
  name: string;
  created_time: number;
  accessed_time: number;
  expired_time: number;
  remain_quota: number;
  unlimited_quota: boolean;
  model_limits_enabled: boolean;
  model_limits: string;
  allow_ips?: string | null;
  used_quota: number;
  group: string;
  cross_group_retry?: boolean;
}

export interface NewApiTokenCreatePayload {
  name: string;
  remain_quota: number;
  unlimited_quota: boolean;
  expired_time: number;
  group?: string;
  model_limits_enabled?: boolean;
  model_limits?: string;
  allow_ips?: string | null;
  cross_group_retry?: boolean;
}

export interface NewApiLog {
  id: number;
  user_id: number;
  created_at: number;
  type: number;
  content: string;
  username: string;
  token_name: string;
  model_name: string;
  quota: number;
  prompt_tokens: number;
  completion_tokens: number;
  use_time: number;
  is_stream: boolean;
  channel: number;
  channel_name?: string;
  token_id: number;
  group: string;
  ip?: string;
  request_id?: string;
  other?: string;
}

export interface NewApiLogStats {
  quota: number;
  rpm: number;
  tpm: number;
}

export interface NewApiTask {
  id: number;
  created_at: number;
  updated_at: number;
  task_id: string;
  platform: string;
  user_id: number;
  group?: string;
  channel_id?: number;
  quota?: number;
  action?: string;
  status?: string;
  fail_reason?: string;
  result_url?: string;
  submit_time?: number;
  start_time?: number;
  finish_time?: number;
  progress?: string;
  properties?: unknown;
  username?: string;
  data?: unknown;
}

export interface NewApiCheckinRecord {
  checkin_date: string;
  quota_awarded: number;
}

export interface NewApiCheckinStats {
  checked_in_today?: boolean;
  total_checkins?: number;
  total_quota?: number;
  checkin_count?: number;
  records?: NewApiCheckinRecord[];
}

export interface NewApiCheckinStatus {
  enabled?: boolean;
  min_quota?: number;
  max_quota?: number;
  stats?: NewApiCheckinStats;
}

export interface NewApiCheckinResult {
  quota_awarded: number;
  checkin_date: string;
}

interface NewApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  url?: string;
}

export interface NewApiLoginResult {
  requireTwoFactor: boolean;
  session?: NewApiSession;
  user?: NewApiUser;
}

export interface NewApiLogsQuery {
  page?: number;
  pageSize?: number;
  type?: number;
  channelId?: number | string;
  tokenName?: string;
  modelName?: string;
  group?: string;
  requestId?: string;
  startTimestamp?: number;
  endTimestamp?: number;
}

export interface NewApiTasksQuery {
  page?: number;
  pageSize?: number;
  channelId?: number | string;
  taskId?: string;
  platform?: string;
  status?: string;
  action?: string;
  startTimestamp?: number;
  endTimestamp?: number;
}

const unwrapEnvelope = <T>(payload: NewApiEnvelope<T>): T => {
  if (!payload.success) {
    throw new Error(payload.message || tc('请求失败'));
  }
  return payload.data;
};

let sessionEpoch = 0;
let confirmedSession: NewApiSession | null = null;
let expirationReported = false;
const sessionExpiredListeners = new Set<() => void>();

export class NewApiSessionExpiredError extends Error {
  constructor() {
    super(tc('登录会话已失效，请重新登录'));
  }
}

export function subscribeNewApiSessionExpired(listener: () => void) {
  sessionExpiredListeners.add(listener);
  return () => { sessionExpiredListeners.delete(listener); };
}

// Old clients cached the entire upstream auth response. Never read it back.
try {
  if (typeof window !== 'undefined') window.localStorage.removeItem(NEW_API_SESSION_STORAGE_KEY);
} catch {
  // Login uses cookies, not browser storage.
}

export function clearNewApiSession() {
  sessionEpoch += 1;
  confirmedSession = null;
}

function reportExpiredSession() {
  clearNewApiSession();
  if (expirationReported) return;
  expirationReported = true;
  for (const listener of sessionExpiredListeners) listener();
}

const proxyFetch = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const epoch = sessionEpoch;
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  const payload = (await response.json()) as T;
  if (epoch !== sessionEpoch) throw new NewApiSessionExpiredError();
  if (response.status === 401 && (payload as { code?: string } | null)?.code === 'NEW_API_SESSION_EXPIRED') {
    reportExpiredSession();
    throw new NewApiSessionExpiredError();
  }
  if (!response.ok) {
    const message = (payload as { message?: string })?.message;
    throw new Error(
      message ||
        tc('请求失败（{{status}}）', {
          status: response.status,
        }),
    );
  }
  return payload;
};

const toSession = (endpoint: string, user: NewApiUser): NewApiSession => ({
  endpoint: normalizeEndpoint(endpoint),
  userId: user.id,
  username: user.username,
  user,
});

export const getNewApiEndpoint = (): string => {
  const endpoint = normalizeEndpoint(DEFAULT_NEW_API_ENDPOINT);
  if (typeof window !== 'undefined') {
    const stored = window.localStorage.getItem(NEW_API_ENDPOINT_STORAGE_KEY);
    if (stored && normalizeEndpoint(stored) !== endpoint) {
      window.localStorage.removeItem(NEW_API_ENDPOINT_STORAGE_KEY);
    }
  }
  return endpoint;
};

export const setNewApiEndpoint = (endpoint: string): string => {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(NEW_API_ENDPOINT_STORAGE_KEY);
  }
  return getNewApiEndpoint();
};

export const getNewApiSession = (): NewApiSession | null => confirmedSession;

export const fetchNewApiStatus = async (endpoint = getNewApiEndpoint()): Promise<NewApiStatus> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiStatus>>(`/api/new-api/status${buildQueryString({ endpoint })}`);
  return unwrapEnvelope(payload);
};

export const bootstrapNewApiSession = async (endpoint = getNewApiEndpoint()): Promise<NewApiSession | null> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiUser | null>>('/api/new-api/session' + buildQueryString({ endpoint }));
  const user = unwrapEnvelope(payload);
  const session = user && Number.isSafeInteger(user.id) && user.id > 0 ? toSession(endpoint, user) : null;
  confirmedSession = session;
  if (session) expirationReported = false;
  return session;
};

async function confirmNewApiLogin(endpoint: string): Promise<NewApiLoginResult> {
  const session = await bootstrapNewApiSession(endpoint);
  if (!session) throw new Error(tc('无法建立登录会话，请重试或检查浏览器是否允许本站 Cookie'));
  return { requireTwoFactor: false, session, user: session.user };
}

export const sendNewApiVerificationCode = async (email: string, endpoint = getNewApiEndpoint(), turnstile?: string): Promise<void> => {
  const payload = await proxyFetch<NewApiEnvelope<null>>('/api/new-api/verification', {
    method: 'POST',
    body: JSON.stringify({ endpoint, email, turnstile }),
  });
  unwrapEnvelope(payload);
};

export const registerNewApiUser = async (
  input: { username: string; password: string; email?: string; verification_code?: string; aff_code?: string; turnstile?: string },
  endpoint = getNewApiEndpoint(),
): Promise<void> => {
  const payload = await proxyFetch<NewApiEnvelope<null>>('/api/new-api/register', {
    method: 'POST',
    body: JSON.stringify({ endpoint, ...input }),
  });
  unwrapEnvelope(payload);
};

export const loginNewApiUser = async (
  input: { username: string; password: string; turnstile?: string },
  endpoint = getNewApiEndpoint(),
): Promise<NewApiLoginResult> => {
  clearNewApiSession();
  expirationReported = false;
  const payload = await proxyFetch<NewApiEnvelope<NewApiAuthUser>>('/api/new-api/session/login', {
    method: 'POST',
    body: JSON.stringify({ endpoint, ...input }),
  });
  const authUser = unwrapEnvelope(payload);
  if (authUser.require_2fa) {
    return { requireTwoFactor: true };
  }
  return confirmNewApiLogin(endpoint);
};

export const verifyNewApiTwoFactor = async (code: string, endpoint = getNewApiEndpoint()): Promise<NewApiLoginResult> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiAuthUser>>('/api/new-api/session/2fa', {
    method: 'POST',
    body: JSON.stringify({ endpoint, code }),
  });
  unwrapEnvelope(payload);
  return confirmNewApiLogin(endpoint);
};

export const logoutNewApiUser = async (): Promise<void> => {
  clearNewApiSession();
  const payload = await proxyFetch<NewApiEnvelope<null>>('/api/new-api/session/logout', { method: 'POST' });
  unwrapEnvelope(payload);
};

export const getNewApiSelf = async (endpoint = getNewApiEndpoint()): Promise<NewApiUser> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiUser>>('/api/new-api/self');
  const user = unwrapEnvelope(payload);
  confirmedSession = toSession(endpoint, user);
  return user;
};

export const getNewApiTopupInfo = async (): Promise<NewApiTopupInfo> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiTopupInfo>>('/api/new-api/topup/info');
  return unwrapEnvelope(payload);
};

export const getNewApiSubscriptionPlans = async (): Promise<NewApiSubscriptionPlanItem[]> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiSubscriptionPlanItem[]>>('/api/new-api/subscription/plans');
  return unwrapEnvelope(payload) || [];
};

export const getNewApiSubscriptionSelf = async (): Promise<NewApiSubscriptionSelf> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiSubscriptionSelf>>('/api/new-api/subscription/self');
  return unwrapEnvelope(payload) || {};
};

export const getNewApiAffCode = async (): Promise<string> => {
  const payload = await proxyFetch<NewApiEnvelope<string>>('/api/new-api/aff');
  return String(unwrapEnvelope(payload) || '').trim();
};

export const transferNewApiAffQuota = async (quota: number): Promise<void> => {
  const payload = await proxyFetch<NewApiEnvelope<null>>('/api/new-api/aff_transfer', {
    method: 'POST',
    body: JSON.stringify({ quota }),
  });
  unwrapEnvelope(payload);
};

export const updateNewApiSubscriptionPreference = async (billingPreference: string): Promise<NewApiSubscriptionSelf> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiSubscriptionSelf>>('/api/new-api/subscription/self/preference', {
    method: 'PUT',
    body: JSON.stringify({ billing_preference: billingPreference }),
  });
  return unwrapEnvelope(payload) || {};
};

export const requestNewApiAmount = async (amount: number): Promise<number> => {
  const payload = await proxyFetch<NewApiEnvelope<string | number>>('/api/new-api/amount', {
    method: 'POST',
    body: JSON.stringify({ amount }),
  });
  const value = unwrapEnvelope(payload);
  return Number(value);
};

export const requestNewApiPay = async (amount: number, paymentMethod: string): Promise<{ url: string; params: Record<string, string> }> => {
  const payload = await proxyFetch<NewApiEnvelope<Record<string, string>>>('/api/new-api/pay', {
    method: 'POST',
    body: JSON.stringify({ amount, payment_method: paymentMethod }),
  });
  return {
    url: payload.url || '',
    params: unwrapEnvelope(payload) || {},
  };
};

export const requestNewApiSubscriptionStripePay = async (planId: number): Promise<{ pay_link?: string }> => {
  const payload = await proxyFetch<NewApiEnvelope<{ pay_link?: string }>>('/api/new-api/subscription/stripe/pay', {
    method: 'POST',
    body: JSON.stringify({ plan_id: planId }),
  });
  return unwrapEnvelope(payload) || {};
};

export const requestNewApiSubscriptionCreemPay = async (planId: number): Promise<{ checkout_url?: string }> => {
  const payload = await proxyFetch<NewApiEnvelope<{ checkout_url?: string }>>('/api/new-api/subscription/creem/pay', {
    method: 'POST',
    body: JSON.stringify({ plan_id: planId }),
  });
  return unwrapEnvelope(payload) || {};
};

export const requestNewApiSubscriptionEpayPay = async (planId: number, paymentMethod: string): Promise<{ url: string; params: Record<string, string> }> => {
  const payload = await proxyFetch<NewApiEnvelope<Record<string, string>>>('/api/new-api/subscription/epay/pay', {
    method: 'POST',
    body: JSON.stringify({ plan_id: planId, payment_method: paymentMethod }),
  });
  return {
    url: payload.url || '',
    params: unwrapEnvelope(payload) || {},
  };
};

export const redeemNewApiCode = async (code: string): Promise<number> => {
  const payload = await proxyFetch<NewApiEnvelope<number>>('/api/new-api/topup', {
    method: 'POST',
    body: JSON.stringify({ key: code }),
  });
  return unwrapEnvelope(payload);
};

export const getNewApiTokens = async (page = 1, pageSize = 10): Promise<NewApiPage<NewApiToken>> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiPage<NewApiToken>>>(`/api/new-api/tokens${buildQueryString({ p: page, size: pageSize })}`);
  return unwrapEnvelope(payload);
};

export const getNewApiTokenKey = async (tokenId: number): Promise<string> => {
  const payload = await proxyFetch<NewApiEnvelope<{ key?: string }>>(`/api/new-api/tokens/${tokenId}/key`, {
    method: 'POST',
  });
  const data = unwrapEnvelope(payload) || {};
  const key = String(data.key || '').trim();
  if (!key) {
    throw new Error(tc('未获取到完整令牌。'));
  }
  return key;
};

export const createNewApiToken = async (input: NewApiTokenCreatePayload): Promise<void> => {
  const payload = await proxyFetch<NewApiEnvelope<null>>('/api/new-api/tokens', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  unwrapEnvelope(payload);
};

export const updateNewApiTokenStatus = async (tokenId: number, status: number): Promise<void> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiToken>>(`/api/new-api/tokens/${tokenId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  unwrapEnvelope(payload);
};

export const deleteNewApiToken = async (tokenId: number): Promise<void> => {
  const payload = await proxyFetch<NewApiEnvelope<null>>(`/api/new-api/tokens/${tokenId}`, {
    method: 'DELETE',
  });
  unwrapEnvelope(payload);
};

export const getNewApiLogs = async (query: NewApiLogsQuery): Promise<NewApiPage<NewApiLog>> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiPage<NewApiLog>>>(`/api/new-api/logs${buildQueryString({
    p: query.page ?? 1,
    page_size: query.pageSize ?? 20,
    type: query.type ?? 2,
    channel: query.channelId,
    token_name: query.tokenName,
    model_name: query.modelName,
    group: query.group,
    request_id: query.requestId,
    start_timestamp: query.startTimestamp,
    end_timestamp: query.endTimestamp,
  })}`);
  return unwrapEnvelope(payload);
};

export const getNewApiLogsStat = async (query: Omit<NewApiLogsQuery, 'page' | 'pageSize' | 'requestId'>): Promise<NewApiLogStats> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiLogStats>>(`/api/new-api/logs/stat${buildQueryString({
    type: query.type ?? 2,
    channel: query.channelId,
    token_name: query.tokenName,
    model_name: query.modelName,
    group: query.group,
    start_timestamp: query.startTimestamp,
    end_timestamp: query.endTimestamp,
  })}`);
  return unwrapEnvelope(payload);
};

export const getNewApiTasks = async (query: NewApiTasksQuery): Promise<NewApiPage<NewApiTask>> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiPage<NewApiTask>>>(`/api/new-api/tasks${buildQueryString({
    p: query.page ?? 1,
    page_size: query.pageSize ?? 20,
    channel_id: query.channelId,
    task_id: query.taskId,
    platform: query.platform,
    status: query.status,
    action: query.action,
    start_timestamp: query.startTimestamp,
    end_timestamp: query.endTimestamp,
  })}`);
  return unwrapEnvelope(payload);
};

export const getNewApiCheckinStatus = async (month: string): Promise<NewApiCheckinStatus> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiCheckinStatus>>(`/api/new-api/checkin${buildQueryString({ month })}`);
  return unwrapEnvelope(payload) || { stats: { records: [] } };
};

export const checkInNewApi = async (turnstile?: string): Promise<NewApiCheckinResult> => {
  const payload = await proxyFetch<NewApiEnvelope<NewApiCheckinResult>>('/api/new-api/checkin', {
    method: 'POST',
    body: turnstile ? JSON.stringify({ turnstile }) : undefined,
  });
  return unwrapEnvelope(payload);
};
