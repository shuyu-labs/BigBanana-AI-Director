import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { callNewApi, requestDashboard, revokeDashboardSession, startDashboardSession, verifyDashboardSession } from './newApiDashboardAuth.mjs';

const SESSION_COOKIE_NAME = 'bigbanana_new_api_sid';
const SESSION_TTL_SECONDS = Number.parseInt(process.env.NEW_API_PROXY_SESSION_TTL || '604800', 10);
const ALLOW_PRIVATE_HOSTS = String(process.env.NEW_API_ALLOW_PRIVATE_HOSTS || '').toLowerCase() === 'true';
const ALLOWED_HOST_SUFFIXES = String(process.env.NEW_API_ALLOWED_HOSTS || '')
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);
const DEFAULT_GATEWAY_ENDPOINT = process.env.NEW_API_PROXY_DEFAULT_ENDPOINT || 'https://api.antsk.cn';
const DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS = Number.parseInt(
  process.env.NEW_API_PROXY_TIMEOUT_MS || '900000',
  10
);
const GATEWAY_ROUTE_PREFIX = '/api/antsk-proxy';
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'cookie',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
]);

const sessions = new Map();

const json = (res, statusCode, payload) => {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
};

const readBody = async (req) => {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text);
};

const parseCookieHeader = (cookieHeader = '') => {
  return cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const separatorIndex = part.indexOf('=');
      if (separatorIndex <= 0) return acc;

      const key = part.slice(0, separatorIndex).trim();
      const value = part.slice(separatorIndex + 1).trim();
      acc[key] = value;
      return acc;
    }, {});
};

const isPrivateHostname = (hostname) => {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '::1') return true;
  if (/^127\./.test(lower)) return true;
  if (/^10\./.test(lower)) return true;
  if (/^192\.168\./.test(lower)) return true;

  const match172 = lower.match(/^172\.(\d+)\./);
  if (match172) {
    const secondOctet = Number.parseInt(match172[1], 10);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }

  return false;
};

const normalizeEndpoint = (value) => String(value || '').trim().replace(/\/+$/, '');

const validateEndpoint = (value) => {
  const normalized = normalizeEndpoint(value);
  if (!normalized) {
    throw new Error('缺少 EndPoint');
  }

  let url;
  try {
    url = new URL(normalized);
  } catch {
    throw new Error('EndPoint 格式不正确');
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('EndPoint 仅支持 http/https');
  }

  if (!ALLOW_PRIVATE_HOSTS && isPrivateHostname(url.hostname)) {
    throw new Error('不允许访问私网或本地地址');
  }

  if (ALLOWED_HOST_SUFFIXES.length > 0) {
    const hostname = url.hostname.toLowerCase();
    const allowed = ALLOWED_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
    if (!allowed) {
      throw new Error('该 EndPoint 不在允许列表中');
    }
  }

  return normalized;
};

const getCookieSecureFlag = (req) => {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (forwardedProto === 'https') return true;
  return Boolean(req.socket?.encrypted);
};

const setSessionCookie = (req, res, sessionId) => {
  const secure = getCookieSecureFlag(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${sessionId}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];

  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
};

const clearSessionCookie = (req, res) => {
  const secure = getCookieSecureFlag(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];

  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
};

const cleanupExpiredSessions = () => {
  const now = Date.now();
  for (const [key, session] of sessions.entries()) {
    if (!session?.expiresAt || session.expiresAt <= now) {
      sessions.delete(key);
    }
  }
};

const getLocalSession = (req) => {
  cleanupExpiredSessions();

  const cookies = parseCookieHeader(req.headers.cookie || '');
  const sessionId = cookies[SESSION_COOKIE_NAME];
  if (!sessionId) return null;

  const session = sessions.get(sessionId);
  if (!session) return null;

  session.expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  return { sessionId, session };
};

const saveLocalSession = (session) => {
  const sessionId = crypto.randomUUID();
  sessions.set(sessionId, {
    ...session,
    expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
  });
  return sessionId;
};

const destroyLocalSession = (sessionId) => {
  if (!sessionId) return;
  const session = sessions.get(sessionId);
  if (session) session.closed = true;
  sessions.delete(sessionId);
};

const buildQueryString = (params = {}) => {
  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    query.set(key, String(value));
  });

  const queryString = query.toString();
  return queryString ? `?${queryString}` : '';
};

const parseUpstreamJson = async (response) => {
  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { success: false, message: text, data: null };
  }
};

const normalizeUpstreamEnvelope = (response, payload) => {
  if (payload && typeof payload === 'object' && 'success' in payload) {
    return payload;
  }

  if (payload === null) {
    return {
      success: response.ok,
      message: response.ok ? '' : `Upstream returned an empty response (HTTP ${response.status || 500})`,
      data: null,
    };
  }

  if (payload && typeof payload === 'object' && ('message' in payload || 'data' in payload || 'url' in payload)) {
    const rawMessage = typeof payload.message === 'string' ? payload.message.trim() : '';
    const normalizedMessage = rawMessage.toLowerCase();
    const success = response.ok && !['error', 'fail', 'failed'].includes(normalizedMessage);

    return {
      success,
      message: success && normalizedMessage === 'success' ? '' : rawMessage,
      data: payload.data ?? null,
      ...(payload.url ? { url: payload.url } : {}),
    };
  }

  if (response.ok) {
    return {
      success: true,
      message: '',
      data: payload,
    };
  }

  return {
    success: false,
    message: typeof payload === 'string' && payload ? payload : `Upstream response error (HTTP ${response.status || 500})`,
    data: null,
  };
};

const copyIncomingHeaders = (req) => {
  const headers = {};

  Object.entries(req.headers || {}).forEach(([key, value]) => {
    const normalizedKey = String(key || '').toLowerCase();
    if (!normalizedKey || HOP_BY_HOP_HEADERS.has(normalizedKey)) {
      return;
    }

    if (Array.isArray(value)) {
      headers[normalizedKey] = value
        .filter((item) => item !== undefined)
        .map((item) => String(item));
      return;
    }

    if (value !== undefined) {
      headers[normalizedKey] = String(value);
    }
  });

  return headers;
};

const normalizeGatewayTimeoutMs = (value) => {
  const parsed = Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 900000;
};

const proxyGatewayRequest = async (
  req,
  res,
  requestUrl,
  gatewayEndpoint,
  timeoutMs = DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS
) => {
  const method = String(req.method || 'GET').toUpperCase();
  const upstreamPath = requestUrl.pathname.slice(GATEWAY_ROUTE_PREFIX.length) || '/';
  const upstreamUrl = `${gatewayEndpoint}${upstreamPath}${requestUrl.search}`;
  const headers = copyIncomingHeaders(req);
  const normalizedTimeoutMs = normalizeGatewayTimeoutMs(timeoutMs);

  // Node's built-in fetch uses Undici, whose default response-header timeout is
  // 300 seconds. Image generation can legitimately take 5-10 minutes, so use
  // the native HTTP client here and enforce the product-level timeout ourselves.
  await new Promise((resolve, reject) => {
    const target = new URL(upstreamUrl);
    const transport = target.protocol === 'https:' ? https : http;
    let settled = false;
    let upstreamResponse;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve();
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      reject(error);
    };

    const upstreamRequest = transport.request(
      target,
      { method, headers },
      (incoming) => {
        upstreamResponse = incoming;
        res.statusCode = incoming.statusCode || 502;

        Object.entries(incoming.headers).forEach(([key, value]) => {
          const normalizedKey = String(key || '').toLowerCase();
          if (!normalizedKey || HOP_BY_HOP_HEADERS.has(normalizedKey) || value === undefined) {
            return;
          }
          res.setHeader(key, value);
        });

        incoming.once('error', fail);
        res.once('finish', finish);
        res.once('close', finish);
        incoming.pipe(res);
      }
    );

    const timeoutId = setTimeout(() => {
      const timeoutSeconds = Math.round(normalizedTimeoutMs / 1000);
      const error = new Error(`New API gateway request timed out after ${timeoutSeconds} seconds.`);
      error.code = 'ETIMEDOUT';
      upstreamResponse?.destroy(error);
      upstreamRequest.destroy(error);
    }, normalizedTimeoutMs);

    upstreamRequest.once('error', fail);
    req.once('aborted', () => {
      const error = new Error('Client aborted the gateway request.');
      error.code = 'ECONNABORTED';
      upstreamRequest.destroy(error);
    });

    if (['GET', 'HEAD'].includes(method)) {
      upstreamRequest.end();
    } else {
      req.pipe(upstreamRequest);
    }
  });
};

const proxyStatus = async (req, res, endpoint) => {
  const response = await callNewApi({ endpoint, path: '/api/status' });
  const payload = normalizeUpstreamEnvelope(response, await parseUpstreamJson(response));
  json(res, response.status || 200, payload);
};

const proxyVerification = async (req, res, endpoint, body) => {
  const email = String(body.email || '').trim();
  const response = await callNewApi({
    endpoint,
    path: `/api/verification${buildQueryString({ email, turnstile: body.turnstile })}`,
  });

  const payload = normalizeUpstreamEnvelope(response, await parseUpstreamJson(response));
  json(res, response.status || 200, payload);
};

const proxyRegister = async (req, res, endpoint, body) => {
  const { turnstile, ...registration } = body;
  const response = await callNewApi({
    endpoint,
    path: `/api/user/register${buildQueryString({ turnstile })}`,
    method: 'POST',
    body: registration,
  });

  const payload = normalizeUpstreamEnvelope(response, await parseUpstreamJson(response));
  json(res, response.status || 200, payload);
};

const SESSION_EXPIRED = { success: false, code: 'NEW_API_SESSION_EXPIRED', message: '登录会话已失效，请重新登录', data: null };
const EMPTY_SESSION = { success: true, message: '', data: null };
const readAccountPayload = async (response) => normalizeUpstreamEnvelope(response, await parseUpstreamJson(response));

const proxyLogin = async (req, res, endpoint, body) => {
  const result = await startDashboardSession(endpoint, body);
  if (result.session) {
    destroyLocalSession(getLocalSession(req)?.sessionId);
    setSessionCookie(req, res, saveLocalSession(result.session));
  }
  json(res, result.status, result.payload);
};

const proxyTwoFactor = async (req, res, body) => {
  const local = getLocalSession(req);
  if (!local?.session.pending) return json(res, 401, SESSION_EXPIRED);
  const result = await verifyDashboardSession(local.session, body.code);
  if (result.session) {
    destroyLocalSession(local.sessionId);
    setSessionCookie(req, res, saveLocalSession(result.session));
  } else if (result.payload.code === SESSION_EXPIRED.code) {
    destroyLocalSession(local.sessionId);
  }
  json(res, result.status, result.payload);
};

const proxySession = async (req, res, endpoint) => {
  const local = getLocalSession(req);
  if (!local?.session.user || (endpoint && local.session.endpoint !== endpoint)) return json(res, 200, EMPTY_SESSION);
  const result = await requestDashboard(local.session, { path: '/api/user/self', readPayload: readAccountPayload });
  if (result.payload.code === SESSION_EXPIRED.code) {
    destroyLocalSession(local.sessionId);
    return json(res, 200, EMPTY_SESSION);
  }
  json(res, result.status, result.payload);
};

const proxyLogout = async (req, res) => {
  const local = getLocalSession(req);
  clearSessionCookie(req, res);
  if (!local) return json(res, 200, EMPTY_SESSION);
  destroyLocalSession(local.sessionId);
  try {
    const result = await revokeDashboardSession(local.session);
    json(res, result.status, result.payload);
  } catch {
    json(res, 502, { success: false, message: '本地已退出，但 New API 未确认撤销会话', data: null });
  }
};

const proxyAuthed = async (req, res, upstreamPath, options = {}) => {
  const local = getLocalSession(req);
  if (!local?.session.user) return json(res, 401, SESSION_EXPIRED);
  const method = options.method || req.method || 'GET';
  const logPath = upstreamPath.replace(/([?&]turnstile=)[^&]*/g, '$1[redacted]');
  console.log('[new-api-proxy]', method, logPath);
  const result = await requestDashboard(local.session, { path: upstreamPath, method, body: options.body, readPayload: readAccountPayload });
  if (result.payload.code === SESSION_EXPIRED.code) destroyLocalSession(local.sessionId);
  json(res, result.status, result.payload);
};

export const createNewApiProxyHandler = (options = {}) => {
  const gatewayEndpoint = validateEndpoint(options.defaultGatewayEndpoint || DEFAULT_GATEWAY_ENDPOINT);
  const gatewayRequestTimeoutMs = normalizeGatewayTimeoutMs(
    options.gatewayRequestTimeoutMs ?? DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS
  );

  return async (req, res, next) => {
    const requestUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = requestUrl.pathname;

    if (!pathname.startsWith('/api/new-api') && !pathname.startsWith(GATEWAY_ROUTE_PREFIX)) {
      if (typeof next === 'function') {
        next();
        return;
      }

      json(res, 404, { success: false, message: 'Not Found', data: null });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (pathname.startsWith(GATEWAY_ROUTE_PREFIX)) {
      try {
        await proxyGatewayRequest(req, res, requestUrl, gatewayEndpoint, gatewayRequestTimeoutMs);
      } catch (error) {
        if (res.headersSent || res.writableEnded) {
          res.destroy(error instanceof Error ? error : undefined);
          return;
        }
        json(res, 502, {
          success: false,
          message: error instanceof Error ? error.message : 'Gateway proxy failed',
          data: null,
        });
      }
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    try {
      const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.method).toUpperCase())
        ? await readBody(req)
        : {};

      const endpointInput = body.endpoint || requestUrl.searchParams.get('endpoint');
      const endpoint = endpointInput ? validateEndpoint(endpointInput) : '';

      if (pathname === '/api/new-api/status' && req.method === 'GET') {
        await proxyStatus(req, res, endpoint);
        return;
      }

      if (pathname === '/api/new-api/verification' && req.method === 'POST') {
        await proxyVerification(req, res, endpoint, body);
        return;
      }

      if (pathname === '/api/new-api/register' && req.method === 'POST') {
        await proxyRegister(req, res, endpoint, body);
        return;
      }

      if (pathname === '/api/new-api/session/login' && req.method === 'POST') {
        await proxyLogin(req, res, endpoint, body);
        return;
      }

      if (pathname === '/api/new-api/session/2fa' && req.method === 'POST') {
        await proxyTwoFactor(req, res, body);
        return;
      }

      if (pathname === '/api/new-api/session' && req.method === 'GET') {
        await proxySession(req, res, endpoint);
        return;
      }

      if (pathname === '/api/new-api/session/logout' && req.method === 'POST') {
        await proxyLogout(req, res);
        return;
      }

      if (pathname === '/api/new-api/self' && req.method === 'GET') {
        await proxyAuthed(req, res, '/api/user/self');
        return;
      }

      if (pathname === '/api/new-api/topup/info' && req.method === 'GET') {
        await proxyAuthed(req, res, '/api/user/topup/info');
        return;
      }

      if (pathname === '/api/new-api/subscription/plans' && req.method === 'GET') {
        await proxyAuthed(req, res, '/api/subscription/plans');
        return;
      }

      if (pathname === '/api/new-api/subscription/self' && req.method === 'GET') {
        await proxyAuthed(req, res, '/api/subscription/self');
        return;
      }

      if (pathname === '/api/new-api/aff' && req.method === 'GET') {
        await proxyAuthed(req, res, '/api/user/aff');
        return;
      }

      if (pathname === '/api/new-api/aff_transfer' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/user/aff_transfer', { method: 'POST', body });
        return;
      }

      if (pathname === '/api/new-api/subscription/self/preference' && req.method === 'PUT') {
        await proxyAuthed(req, res, '/api/subscription/self/preference', { method: 'PUT', body });
        return;
      }

      if (pathname === '/api/new-api/checkin' && req.method === 'GET') {
        await proxyAuthed(
          req,
          res,
          `/api/user/checkin${buildQueryString({
            month: requestUrl.searchParams.get('month'),
          })}`,
        );
        return;
      }

      if (pathname === '/api/new-api/checkin' && req.method === 'POST') {
        await proxyAuthed(
          req,
          res,
          `/api/user/checkin${buildQueryString({
            turnstile: body.turnstile || requestUrl.searchParams.get('turnstile'),
          })}`,
          { method: 'POST' },
        );
        return;
      }

      if (pathname === '/api/new-api/amount' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/user/amount', { method: 'POST', body });
        return;
      }

      if (pathname === '/api/new-api/pay' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/user/pay', { method: 'POST', body });
        return;
      }

      if (pathname === '/api/new-api/subscription/stripe/pay' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/subscription/stripe/pay', { method: 'POST', body });
        return;
      }

      if (pathname === '/api/new-api/subscription/creem/pay' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/subscription/creem/pay', { method: 'POST', body });
        return;
      }

      if (pathname === '/api/new-api/subscription/epay/pay' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/subscription/epay/pay', { method: 'POST', body });
        return;
      }

      if (pathname === '/api/new-api/topup' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/user/topup', { method: 'POST', body });
        return;
      }

      if (pathname === '/api/new-api/tokens' && req.method === 'GET') {
        await proxyAuthed(
          req,
          res,
          `/api/token/${buildQueryString({
            p: requestUrl.searchParams.get('p'),
            size: requestUrl.searchParams.get('size'),
          })}`,
        );
        return;
      }

      if (pathname === '/api/new-api/tokens' && req.method === 'POST') {
        await proxyAuthed(req, res, '/api/token/', { method: 'POST', body });
        return;
      }

      const tokenStatusMatch = pathname.match(/^\/api\/new-api\/tokens\/(\d+)\/status$/);
      if (tokenStatusMatch && req.method === 'PATCH') {
        await proxyAuthed(req, res, '/api/token/?status_only=true', {
          method: 'PUT',
          body: {
            id: Number.parseInt(tokenStatusMatch[1], 10),
            status: body.status,
          },
        });
        return;
      }

      const tokenKeyMatch = pathname.match(/^\/api\/new-api\/tokens\/(\d+)\/key$/);
      if (tokenKeyMatch && req.method === 'POST') {
        await proxyAuthed(req, res, `/api/token/${tokenKeyMatch[1]}/key`, { method: 'POST' });
        return;
      }

      const tokenDeleteMatch = pathname.match(/^\/api\/new-api\/tokens\/(\d+)$/);
      if (tokenDeleteMatch && req.method === 'DELETE') {
        await proxyAuthed(req, res, `/api/token/${tokenDeleteMatch[1]}`, { method: 'DELETE' });
        return;
      }

      if (pathname === '/api/new-api/logs' && req.method === 'GET') {
        const logQueryParams = {
          p: requestUrl.searchParams.get('p'),
          page_size: requestUrl.searchParams.get('page_size'),
          type: requestUrl.searchParams.get('type'),
          channel: requestUrl.searchParams.get('channel'),
          token_name: requestUrl.searchParams.get('token_name'),
          model_name: requestUrl.searchParams.get('model_name'),
          group: requestUrl.searchParams.get('group'),
          request_id: requestUrl.searchParams.get('request_id'),
          start_timestamp: requestUrl.searchParams.get('start_timestamp'),
          end_timestamp: requestUrl.searchParams.get('end_timestamp'),
        };
        console.log(`[new-api-proxy] logs query params:`, JSON.stringify(logQueryParams));
        await proxyAuthed(
          req,
          res,
          `/api/log/self${buildQueryString(logQueryParams)}`,
        );
        return;
      }

      if (pathname === '/api/new-api/tasks' && req.method === 'GET') {
        await proxyAuthed(
          req,
          res,
          `/api/task/self${buildQueryString({
            p: requestUrl.searchParams.get('p'),
            page_size: requestUrl.searchParams.get('page_size'),
            channel_id: requestUrl.searchParams.get('channel_id'),
            task_id: requestUrl.searchParams.get('task_id'),
            platform: requestUrl.searchParams.get('platform'),
            status: requestUrl.searchParams.get('status'),
            action: requestUrl.searchParams.get('action'),
            start_timestamp: requestUrl.searchParams.get('start_timestamp'),
            end_timestamp: requestUrl.searchParams.get('end_timestamp'),
          })}`,
        );
        return;
      }

      if (pathname === '/api/new-api/logs/stat' && req.method === 'GET') {
        await proxyAuthed(
          req,
          res,
          `/api/log/self/stat${buildQueryString({
            type: requestUrl.searchParams.get('type'),
            channel: requestUrl.searchParams.get('channel'),
            token_name: requestUrl.searchParams.get('token_name'),
            model_name: requestUrl.searchParams.get('model_name'),
            group: requestUrl.searchParams.get('group'),
            start_timestamp: requestUrl.searchParams.get('start_timestamp'),
            end_timestamp: requestUrl.searchParams.get('end_timestamp'),
          })}`,
        );
        return;
      }

      json(res, 404, { success: false, message: '未找到对应代理接口', data: null });
    } catch (error) {
      json(res, 500, {
        success: false,
        message: error instanceof Error ? error.message : '代理服务异常',
        data: null,
      });
    }
  };
};
