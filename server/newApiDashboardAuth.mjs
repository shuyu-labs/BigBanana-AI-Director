import { constants, createCipheriv, publicEncrypt, randomBytes } from 'node:crypto';

// Keep in sync with BigBanana Canvas's server-only copy of this rc.52 adapter.
const REFRESH_COOKIE = 'new_api_refresh';
const AUTH_EXPIRED = 'NEW_API_SESSION_EXPIRED';
const REFRESH_AHEAD_SECONDS = 30;

const failure = (status, message, code) => ({
  status,
  payload: { success: false, message, data: null, ...(code ? { code } : {}) },
});
const success = (data) => ({ status: 200, payload: { success: true, message: '', data } });
const expired = () => failure(401, '登录会话已失效，请重新登录', AUTH_EXPIRED);
const invalidResponse = () => failure(502, 'New API 登录服务返回了无效的会话');
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** @typedef {{id: number, username: string, [key: string]: unknown}} DashboardUser */
/** @typedef {{accessToken: string, expiresAt: number, refreshCookie: string, sid: string}} Credentials */
/** @typedef {{status: number, payload: {success: boolean, message: string, data: any, code?: string}}} ApiResult */
/**
 * @typedef {{
 *   endpoint: string,
 *   user: DashboardUser | null,
 *   credentials?: Credentials,
 *   pending?: {token: string, expiresAt: number, busy?: boolean},
 *   refreshing?: Promise<ApiResult | null>,
 *   closed?: boolean
 * }} DashboardSession
 */

/**
 * Account calls only. They never forward the browser's authorization headers or cookies.
 * @param {{endpoint: string, path: string, method?: string, body?: unknown, accessToken?: string, refresh?: Credentials}} options
 */
export async function callNewApi({ endpoint, path, method = 'GET', body, accessToken, refresh }) {
  const headers = new Headers({ Accept: 'application/json' });
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', 'Bearer ' + accessToken);
  if (refresh) {
    headers.set('Cookie', REFRESH_COOKIE + '=' + refresh.refreshCookie);
    headers.set('X-Auth-Session', refresh.sid);
    // rc.52 checks the configured upstream origin for cookie-authenticated requests.
    headers.set('Origin', new URL(endpoint).origin);
  }
  return fetch(endpoint + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
}

async function readAuthResult(response) {
  const payload = await response.json().catch(() => null);
  if (response.ok && payload?.success === true) return success(payload.data);
  return failure(response.ok && payload?.success !== false ? 502 : response.status,
    typeof payload?.message === 'string' && payload.message ? payload.message : 'New API 登录请求失败',
    typeof payload?.code === 'string' ? payload.code : undefined);
}

function refreshCookieFromResponse(response) {
  for (const line of response.headers.getSetCookie()) {
    const pair = line.split(';', 1)[0];
    if (pair.startsWith(REFRESH_COOKIE + '=')) return pair.slice(REFRESH_COOKIE.length + 1);
  }
  return '';
}

/** @returns {DashboardUser | null} */
function readUser(user) {
  if (!Number.isSafeInteger(user?.id) || user.id <= 0 || typeof user.username !== 'string' || !user.username.trim()) return null;
  // The login and self DTOs are separate from the auth bundle; keep only account fields that our clients consume.
  const { id, username, display_name, email, role, status, group, quota, used_quota, request_count,
    aff_code, aff_count, aff_quota, aff_history_quota, inviter_id, permissions } = user;
  return { id, username, display_name, email, role, status, group, quota, used_quota, request_count,
    aff_code, aff_count, aff_quota, aff_history_quota, inviter_id, permissions };
}

/** @returns {{user: DashboardUser, credentials: Credentials} | null} */
function readBundle(data, response) {
  const user = readUser(data?.user);
  const accessToken = data?.access_token;
  const expiresAt = data?.access_expires_at;
  const sid = data?.session?.sid;
  const refreshCookie = refreshCookieFromResponse(response);
  if (!user || data?.token_type !== 'Bearer' || typeof accessToken !== 'string' || !accessToken ||
      !Number.isSafeInteger(expiresAt) || expiresAt <= nowSeconds() || typeof sid !== 'string' || !sid || !refreshCookie) return null;
  return { user, credentials: { accessToken, expiresAt, refreshCookie, sid } };
}

function encryptPassword(password, kid, publicKey) {
  // New API's v2 password envelope supports long and non-ASCII passwords.
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from('password-v2:' + kid));
  const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  const wrappedKey = publicEncrypt({
    key: publicKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: 'sha256',
    oaepLabel: Buffer.from('password-v2'),
  }, key);
  return 'v2.' + [wrappedKey, nonce, ciphertext].map((value) => value.toString('base64')).join('.');
}

/**
 * @param {string} endpoint
 * @param {{username?: unknown, password?: unknown, turnstile?: unknown}} input
 * @returns {Promise<ApiResult & {session?: DashboardSession}>}
 */
export async function startDashboardSession(endpoint, { username, password, turnstile }) {
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return failure(400, '请输入用户名和密码');
  }
  const keyResponse = await callNewApi({ endpoint, path: '/api/user/login/encryption-key' });
  const key = await readAuthResult(keyResponse);
  if (!key.payload.success) return key;
  const encryption = key.payload.data;
  if (typeof encryption?.enabled !== 'boolean') return invalidResponse();
  /** @type {Record<string, string>} */
  let body = { username, password };
  if (encryption.enabled) {
    if (typeof encryption.kid !== 'string' || !encryption.kid || typeof encryption.public_key !== 'string') return invalidResponse();
    body = {
      username,
      password_encrypted: encryptPassword(password, encryption.kid, encryption.public_key),
      encryption_key_id: encryption.kid,
    };
  }
  const query = typeof turnstile === 'string' && turnstile ? '?' + new URLSearchParams({ turnstile }) : '';
  const response = await callNewApi({ endpoint, path: '/api/user/login' + query, method: 'POST', body });
  const result = await readAuthResult(response);
  if (!result.payload.success) return result;
  const data = result.payload.data;
  if (data?.require_verification === true) {
    if (!Array.isArray(data.methods) || !data.methods.some((item) => item?.method === '2fa' && item.available === true)) {
      return failure(422, '该账号没有可用的 2FA 验证码方式，请前往 New API 的账号安全设置确认验证方式');
    }
    if (typeof data.flow_token !== 'string' || !data.flow_token ||
        !Number.isSafeInteger(data.expires_at) || data.expires_at <= nowSeconds()) return invalidResponse();
    return {
      ...success({ require_2fa: true }),
      session: { endpoint, user: null, pending: { token: data.flow_token, expiresAt: data.expires_at } },
    };
  }
  const bundle = readBundle(data, response);
  if (!bundle) return invalidResponse();
  return { ...success(bundle.user), session: { endpoint, ...bundle } };
}

/**
 * @param {DashboardSession} session
 * @param {unknown} code
 * @returns {Promise<ApiResult & {session?: DashboardSession}>}
 */
export async function verifyDashboardSession(session, code) {
  const pending = session.pending;
  if (session.closed || !pending || pending.expiresAt <= nowSeconds()) return expired();
  if (typeof code !== 'string' || !code.trim()) return failure(400, '请输入 2FA 验证码');
  if (pending.busy) return failure(409, '正在验证，请稍候');
  pending.busy = true;
  try {
    const response = await callNewApi({
      endpoint: session.endpoint,
      path: '/api/user/login/verify',
      method: 'POST',
      body: { flow_token: pending.token, method: '2fa', code: code.trim() },
    });
    const result = await readAuthResult(response);
    if (!result.payload.success) {
      if (['AUTH_FLOW_INVALID', 'AUTH_UNAUTHORIZED'].includes(result.payload.code)) {
        return expired();
      }
      return result;
    }
    const bundle = readBundle(result.payload.data, response);
    if (!bundle) return invalidResponse();
    if (session.closed) {
      await revokeDashboardSession({ endpoint: session.endpoint, ...bundle });
      return expired();
    }
    session.pending = undefined;
    return { ...success(bundle.user), session: { endpoint: session.endpoint, ...bundle } };
  } finally {
    pending.busy = false;
  }
}

/** @param {DashboardSession} session */
async function refreshDashboardSession(session) {
  if (session.refreshing) return session.refreshing;
  const credentials = session.credentials;
  if (session.closed || !session.user || !credentials) return expired();
  const userId = session.user.id;
  session.refreshing = (async () => {
    const response = await callNewApi({
      endpoint: session.endpoint, path: '/api/user/auth/refresh', method: 'POST', refresh: credentials,
    });
    const result = await readAuthResult(response);
    if (!result.payload.success) {
      if (response.status === 401 || result.payload.code === 'AUTH_SESSION_MISMATCH') {
        session.closed = true;
        return expired();
      }
      return result;
    }
    const bundle = readBundle(result.payload.data, response);
    if (!bundle || bundle.user.id !== userId || bundle.credentials.sid !== credentials.sid) return invalidResponse();
    session.credentials = bundle.credentials;
    session.user = bundle.user;
    return null;
  })();
  try {
    return await session.refreshing;
  } finally {
    session.refreshing = undefined;
  }
}

/**
 * @param {DashboardSession} session
 * @param {{path: string, method?: string, body?: unknown, readPayload: (response: Response) => Promise<ApiResult['payload']>}} request
 * @returns {Promise<ApiResult>}
 */
export async function requestDashboard(session, { path, method = 'GET', body, readPayload }) {
  if (session.closed || !session.user || !session.credentials) return expired();
  if (session.refreshing || session.credentials.expiresAt <= nowSeconds() + REFRESH_AHEAD_SECONDS) {
    const error = await refreshDashboardSession(session);
    if (error) return error;
  }
  if (session.closed) return expired();
  const send = (accessToken) => callNewApi({ endpoint: session.endpoint, path, method, body, accessToken });
  const usedToken = session.credentials.accessToken;
  let response = await send(usedToken);
  let payload = await readPayload(response);
  if (session.closed) return expired();
  // The explicit expiration code comes from upstream auth middleware, before the handler runs.
  if (response.status === 401 && payload.code === 'AUTH_TOKEN_EXPIRED') {
    if (session.refreshing || session.credentials.accessToken === usedToken) {
      const error = await refreshDashboardSession(session);
      if (error) return error;
    }
    if (session.closed) return expired();
    response = await send(session.credentials.accessToken);
    payload = await readPayload(response);
  }
  if (session.closed) return expired();
  if (response.status === 401 && ['AUTH_TOKEN_EXPIRED', 'AUTH_SESSION_REVOKED', 'AUTH_UNAUTHORIZED',
    'AUTH_USER_DISABLED', 'AUTH_USER_INVALID'].includes(payload.code)) {
    session.closed = true;
    return expired();
  }
  if (path === '/api/user/self' && response.ok && payload.success) {
    const user = readUser(payload.data);
    if (!user || user.id !== session.user.id) return invalidResponse();
    session.user = user;
    return success(user);
  }
  return { status: response.status, payload };
}

/** @param {DashboardSession} session */
export async function revokeDashboardSession(session) {
  session.closed = true;
  await session.refreshing?.catch(() => undefined);
  if (!session.credentials) return success(null);
  const response = await callNewApi({
    endpoint: session.endpoint, path: '/api/user/auth/logout', method: 'POST',
    accessToken: session.credentials.accessToken, refresh: session.credentials,
  });
  const result = await readAuthResult(response);
  return result.payload.success ? success(null) : result;
}
