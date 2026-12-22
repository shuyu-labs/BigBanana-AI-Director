import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';

const temp = await mkdtemp(path.resolve('node_modules', '.new-api-turnstile-test-'));
const nativeFetch = globalThis.fetch;
const storage = new Map();
const scripts = [];
const widgets = new Map();
const removedWidgets = [];
const alerts = [];
const upstreamRequests = [];
let readyCalls = 0;
let widgetSequence = 0;
let renderer;
let upstream;
let proxy;
let rejectToken = false;
let requireTwoFactor = false;
let checkedInToday = false;
let cookie = '';
let blockCookie = false;
let refreshFailure = 0;
let nextLoginIsNearExpiry = false;
let verificationUnavailable = false;
let forceAccessExpired = false;
let tokenPermissionDenied = false;
let lastSession;
let sessionSequence = 0;
const upstreamSessions = new Map();
const proxyLoginReplies = [];
let scriptTimeout;
let passed = 0;
const siteKey = 'test-public-site-key';
const status = { turnstile_check: true, turnstile_site_key: siteKey, checkin_enabled: true };
const user = { id: 7, username: 'test-user', quota: 100 };
const localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};
const turnstile = {
  ready: (callback) => {
    readyCalls++;
    if (scripts.some((script) => !script.removed && (script.async || script.defer))) {
      throw new Error('[Cloudflare Turnstile] Remove async/defer from the Turnstile api.js script tag before using turnstile.ready().');
    }
    callback();
  },
  render: (container, options) => {
    const id = `widget-${++widgetSequence}`;
    widgets.set(id, options);
    return id;
  },
  remove: (id) => {
    removedWidgets.push(id);
    widgets.delete(id);
  },
};
globalThis.localStorage = localStorage;
globalThis.window = {
  localStorage,
  setTimeout: (callback, milliseconds) => {
    if (milliseconds === 15000) {
      scriptTimeout = callback;
      return -1;
    }
    return setTimeout(callback, milliseconds);
  },
  clearTimeout: (id) => {
    if (id === -1) scriptTimeout = undefined;
    else clearTimeout(id);
  },
};
globalThis.document = {
  createElement: () => ({
    remove() {
      this.removed = true;
    },
  }),
  head: { appendChild: (script) => scripts.push(script) },
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.turnstileTestAlerts = alerts;
globalThis.turnstileTestTranslate = (key, options = {}) =>
  Object.entries(options).reduce((text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)), key);

const listen = async (server) => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
};
const close = async (server) => {
  if (!server?.listening) return;
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
};
const unmount = async () => {
  if (renderer) await act(async () => renderer.unmount());
  renderer = undefined;
};
const mount = async (element) => {
  await unmount();
  await act(async () => {
    renderer = create(element, { createNodeMock: () => ({}) });
  });
};
const text = () => JSON.stringify(renderer.toJSON());
const latestWidget = () => [...widgets.values()].at(-1);
const completeChallenge = async (token = 'test-token') => {
  await act(async () => latestWidget().callback(token));
};
const submitButton = () => renderer.root.findAllByType('button').find((node) => node.props.type === 'submit');
const submit = async () => {
  await act(async () => renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }));
};
const test = async (name, run) => {
  await run();
  passed++;
  console.log(`PASS ${name}`);
};
const lastRequest = (pathname, method) => upstreamRequests.filter((request) =>
  request.url.pathname === pathname && (!method || request.method === method)).at(-1);

try {
  process.env.NEW_API_ALLOW_PRIVATE_HOSTS = 'true';
  const { createNewApiProxyHandler } = await import('../server/newApiProxyCore.mjs');
  const respond = (res, data, success = true, code) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success, message: success ? '' : 'Turnstile verification failed', data, code }));
  };
  const writeBundle = (res, existing) => {
    const session = existing || { sid: 'test-sid-' + ++sessionSequence, generation: 0 };
    session.generation += 1;
    session.refresh = session.sid + '.private-refresh-' + session.generation;
    session.access = session.sid + '.private-access-' + session.generation;
    upstreamSessions.set(session.sid, session);
    lastSession = session;
    res.setHeader('Set-Cookie', [
      'new_api_refresh=' + session.refresh + '; Path=/api/user/auth; HttpOnly',
      'new_api_has_session=1; Path=/',
    ]);
    return respond(res, {
      user, access_token: session.access, token_type: 'Bearer', session: { sid: session.sid },
      access_expires_at: Math.floor(Date.now() / 1000) + (nextLoginIsNearExpiry && !existing ? 20 : 600),
    });
  };
  const rejectAuth = (res, status, code) => {
    res.statusCode = status;
    return respond(res, null, false, code);
  };
  upstream = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    upstreamRequests.push({ url, body, method: req.method, headers: req.headers });
    if (url.pathname === '/api/status') return respond(res, status);
    if (url.pathname === '/api/user/login/encryption-key') return respond(res, { enabled: false });
    if (url.pathname === '/api/user/login/verify') {
      if (body?.flow_token !== 'private-flow' || body?.method !== '2fa' || body?.code !== '123456') {
        return rejectAuth(res, 200, 'TWOFA_CODE_INVALID');
      }
      return writeBundle(res);
    }
    if (url.pathname === '/api/user/auth/refresh' || url.pathname === '/api/user/auth/logout') {
      const session = upstreamSessions.get(req.headers['x-auth-session']);
      if (!session || req.headers.cookie !== 'new_api_refresh=' + session.refresh) {
        return rejectAuth(res, 401, 'AUTH_UNAUTHORIZED');
      }
      if (req.headers.origin !== endpoint) return rejectAuth(res, 403, 'AUTH_ORIGIN_FORBIDDEN');
      if (url.pathname.endsWith('/logout')) {
        upstreamSessions.delete(session.sid);
        return respond(res, null);
      }
      if (refreshFailure) return rejectAuth(res, refreshFailure, refreshFailure === 401 ? 'AUTH_SESSION_REVOKED' : 'AUTH_INTERNAL_ERROR');
      forceAccessExpired = false;
      return writeBundle(res, session);
    }
    if (!['/api/user/login', '/api/user/register', '/api/verification'].includes(url.pathname)) {
      const session = [...upstreamSessions.values()].find((record) => req.headers.authorization === 'Bearer ' + record.access);
      if (!session || req.headers.cookie || req.headers['new-api-user']) return rejectAuth(res, 401, 'AUTH_UNAUTHORIZED');
      if (forceAccessExpired) return rejectAuth(res, 401, 'AUTH_TOKEN_EXPIRED');
    }
    if (url.pathname === '/api/user/checkin' && req.method === 'GET') {
      return respond(res, { enabled: true, stats: { checked_in_today: checkedInToday, records: [] } });
    }
    if (['/api/user/login', '/api/user/register', '/api/verification', '/api/user/checkin'].includes(url.pathname)) {
      if (rejectToken) return respond(res, null, false);
      if (url.pathname === '/api/user/login') {
        if (requireTwoFactor || verificationUnavailable) {
          return respond(res, {
            require_verification: true, flow_token: 'private-flow',
            methods: [{ method: verificationUnavailable ? 'passkey' : '2fa', available: true }],
            expires_at: Math.floor(Date.now() / 1000) + 300,
          });
        }
        return writeBundle(res);
      }
      if (url.pathname === '/api/user/checkin') {
        checkedInToday = true;
        return respond(res, { quota_awarded: 3 });
      }
      return respond(res, null);
    }
    if (url.pathname === '/api/user/self') return respond(res, user);
    if (url.pathname === '/api/token/') {
      if (tokenPermissionDenied) return rejectAuth(res, 403, 'AUTH_INSUFFICIENT_PRIVILEGE');
      return respond(res, { items: [{ id: 1, name: 'existing-token' }], total: 1 });
    }
    if (url.pathname === '/api/subscription/self') return respond(res, { subscriptions: [] });
    res.statusCode = 404;
    return respond(res, null, false);
  });
  const endpoint = await listen(upstream);
  proxy = http.createServer(createNewApiProxyHandler({ defaultGatewayEndpoint: endpoint }));
  const proxyOrigin = await listen(proxy);
  globalThis.fetch = async (input, init = {}) => {
    assert.equal(typeof input, 'string');
    if (!input.startsWith('/api/new-api')) {
      assert.ok(input.startsWith(`${endpoint}/`), 'Tests must not make external network requests');
      return nativeFetch(input, init);
    }
    const response = await nativeFetch(`${proxyOrigin}${input}`, {
      ...init, headers: { ...init.headers, ...(cookie ? { Cookie: cookie } : {}) },
    });
    const sessionCookie = response.headers.get('set-cookie');
    if (sessionCookie && !blockCookie) cookie = sessionCookie.includes('Max-Age=0') ? '' : sessionCookie.split(';')[0];
    if (input.startsWith('/api/new-api/session/') && init.method === 'POST') {
      proxyLoginReplies.push({ body: await response.clone().json(), setCookie: sessionCookie });
    }
    return response;
  };

  const output = path.join(temp, 'account-center.mjs');
  storage.set('bigbanana_new_api_session', JSON.stringify({ user: { access_token: 'old-fixture-credential' } }));
  await build({
    stdin: {
      contents: `
        export { TurnstileWidget } from './components/account-center/TurnstileWidget';
        export { AuthView } from './components/account-center/AuthView';
        export { CheckinPanel } from './components/account-center/CheckinPanel';
        export { default as NewApiConsole } from './components/NewApiConsole';
        export * from './services/newApiService';
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    outfile: output,
    bundle: true,
    format: 'esm',
    platform: 'node',
    packages: 'external',
    define: { 'import.meta.env': JSON.stringify({ VITE_NEW_API_ENDPOINT: endpoint }) },
    plugins: [{
      name: 'account-test-boundaries',
      setup(builder) {
        builder.onResolve({ filter: /react-i18next$|\/locales$|\/GlobalAlert$|\/aiService$/ }, (args) =>
          ({ path: args.path, namespace: 'test-boundary' }));
        builder.onResolve({ filter: /\/(BillingPanel|LogsPanel|OverviewPanel|TokensPanel)$/ }, (args) =>
          ({ path: args.path, namespace: 'test-panel' }));
        builder.onLoad({ filter: /.*/, namespace: 'test-boundary' }, (args) => ({
          contents: args.path.endsWith('GlobalAlert')
            ? 'const showAlert = (...args) => globalThis.turnstileTestAlerts.push(args); export const useAlert = () => ({ showAlert });'
            : args.path.endsWith('aiService')
              ? 'export const setGlobalApiKey = () => {};'
              : args.path === 'react-i18next'
                ? 'export const useTranslation = () => ({ t: globalThis.turnstileTestTranslate, i18n: { language: "zh" } });'
                : 'export default { t: globalThis.turnstileTestTranslate };',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'test-panel' }, (args) => ({
          contents: `export const ${args.path.split('/').at(-1)} = () => null;`,
        }));
      },
    }],
  });
  const api = await import(pathToFileURL(output).href);
  assert.equal(storage.has('bigbanana_new_api_session'), false);
  const tokens = [];
  const widgetElement = (resetKey = 0, key = siteKey) =>
    React.createElement(api.TurnstileWidget, { siteKey: key, resetKey, onTokenChange: (token) => tokens.push(token) });

  await test('missing Site Key is visible and never loads a script', async () => {
    await mount(widgetElement(0, ''));
    assert.match(text(), /Site Key/);
    assert.equal(scripts.length, 0);
    assert.equal(tokens.at(-1), '');
  });

  await test('script failure and timeout are explicit, and retry loads only one shared script', async () => {
    await mount(widgetElement());
    assert.equal(scripts.length, 1);
    await act(async () => scripts.at(-1).onerror());
    assert.match(text(), /安全验证加载失败/);
    assert.equal(scripts.at(-1).removed, true);
    await act(async () => renderer.root.findByType('button').props.onClick());
    assert.equal(scripts.length, 2);
    await act(async () => scriptTimeout());
    assert.match(text(), /timed out/);
    assert.equal(scripts.at(-1).removed, true);
    await unmount();
    await mount(React.createElement(React.Fragment, null, widgetElement(), widgetElement()));
    assert.equal(scripts.length, 3);
    assert.equal(scripts.at(-1).async, true);
    assert.equal(scripts.at(-1).defer, true);
    assert.equal(widgets.size, 0);
    window.turnstile = turnstile;
    await act(async () => scripts.at(-1).onload());
    assert.equal(widgets.size, 2);
    assert.equal(readyCalls, 0);
    assert.doesNotMatch(text(), /安全验证加载失败/);
  });

  await test('an already-loaded async SDK renders without ready() or a duplicate script', async () => {
    const preloadedApi = await import(`${pathToFileURL(output).href}?preloaded-sdk`);
    const scriptCount = scripts.length;
    await mount(React.createElement(preloadedApi.TurnstileWidget, {
      siteKey, resetKey: 0, onTokenChange: (token) => tokens.push(token),
    }));
    assert.equal(scripts.length, scriptCount);
    assert.equal(widgets.size, 1);
    assert.equal(readyCalls, 0);
    await completeChallenge('preloaded-token');
    assert.equal(tokens.at(-1), 'preloaded-token');
  });

  await test('token expiry, timeout and errors clear tokens; reset and unmount remove widgets', async () => {
    await mount(widgetElement());
    await completeChallenge();
    assert.equal(tokens.at(-1), 'test-token');
    assert.match(text(), /人机验证已通过/);
    await act(async () => latestWidget()['expired-callback']());
    assert.equal(tokens.at(-1), '');
    assert.match(text(), /验证已过期/);
    await act(async () => renderer.root.findByType('button').props.onClick());
    await completeChallenge('new-token');
    await act(async () => latestWidget()['timeout-callback']());
    assert.equal(tokens.at(-1), '');
    assert.match(text(), /验证超时/);
    await act(async () => latestWidget()['error-callback']('110200'));
    assert.match(text(), /110200/);
    await completeChallenge();
    const removedBefore = removedWidgets.length;
    await act(async () => renderer.update(widgetElement(1)));
    assert.equal(tokens.at(-1), '');
    assert.equal(removedWidgets.length, removedBefore + 1);
    await unmount();
    assert.equal(widgets.size, 0);
  });

  const authProps = {
    status,
    statusLoading: false,
    authTab: 'login',
    setAuthTab() {},
    needsTwoFactor: false,
    authLoading: false,
    verificationLoading: false,
    loginForm: { username: user.username, password: 'test-password', twoFactorCode: '' },
    setLoginForm() {},
    registerForm: { username: user.username, password: 'test-password', confirmPassword: 'test-password', email: 'test@example.com', verificationCode: '123456', affCode: '' },
    setRegisterForm() {},
    onLogin: async () => {},
    onVerifyTwoFactor: async () => {},
    onRegister: async () => {},
    onSendVerificationCode: async () => {},
  };

  await test('login waits for verification, consumes its token and resets after an unsuccessful attempt', async () => {
    const submitted = [];
    await mount(React.createElement(api.AuthView, {
      ...authProps, onLogin: async (token) => submitted.push(token),
    }));
    assert.equal(submitButton().props.disabled, true);
    await completeChallenge();
    assert.equal(submitButton().props.disabled, false);
    const removedBefore = removedWidgets.length;
    await submit();
    assert.deepEqual(submitted, ['test-token']);
    assert.equal(submitButton().props.disabled, true);
    assert.equal(removedWidgets.length, removedBefore + 1);
    await completeChallenge('second-token');
    await submit();
    assert.deepEqual(submitted, ['test-token', 'second-token']);
  });

  await test('email verification and registration require separate tokens and block concurrent actions', async () => {
    const submitted = [];
    await mount(React.createElement(api.AuthView, {
      ...authProps,
      authTab: 'register',
      status: { ...status, email_verification: true },
      onSendVerificationCode: async (token) => submitted.push(['email', token]),
      onRegister: async (token) => submitted.push(['register', token]),
    }));
    const emailButton = () => renderer.root.findAllByType('button').find((node) =>
      node.props.className?.includes('min-w-[168px]'));
    assert.equal(emailButton().props.disabled, true);
    await completeChallenge('email-token');
    await act(async () => emailButton().props.onClick());
    assert.equal(submitButton().props.disabled, true);
    await completeChallenge('registration-token');
    await submit();
    assert.deepEqual(submitted, [['email', 'email-token'], ['register', 'registration-token']]);
    await act(async () => renderer.update(React.createElement(api.AuthView, {
      ...authProps, authTab: 'register', verificationLoading: true,
    })));
    await submit();
    assert.equal(submitButton().props.disabled, true);
    assert.equal(submitted.length, 2);
  });

  await test('disabled Turnstile and 2FA keep their original behavior; missing status blocks submit', async () => {
    const submitted = [];
    await mount(React.createElement(api.AuthView, {
      ...authProps, status: { turnstile_check: false }, onLogin: async (token) => submitted.push(token),
    }));
    assert.equal(submitButton().props.disabled, false);
    assert.equal(widgets.size, 0);
    await submit();
    assert.deepEqual(submitted, [undefined]);
    await mount(React.createElement(api.AuthView, {
      ...authProps, needsTwoFactor: true, onVerifyTwoFactor: async () => submitted.push('2fa'),
    }));
    assert.equal(widgets.size, 0);
    await submit();
    assert.equal(submitted.at(-1), '2fa');
    await mount(React.createElement(api.AuthView, { ...authProps, status: null }));
    assert.equal(submitButton().props.disabled, true);
    assert.match(text(), /无法读取账号验证配置/);
  });

  await test('service and real proxy encode login, register and email tokens as upstream query parameters', async () => {
    const token = 'token+/=&? unicode';
    await api.loginNewApiUser({ username: user.username, password: 'test-password', turnstile: token }, endpoint);
    assert.equal(lastRequest('/api/user/login').url.searchParams.get('turnstile'), token);
    assert.deepEqual(lastRequest('/api/user/login').body, { username: user.username, password: 'test-password' });
    assert.match(cookie, /^bigbanana_new_api_sid=/);
    await api.registerNewApiUser({ username: user.username, password: 'test-password', turnstile: token }, endpoint);
    assert.equal(lastRequest('/api/user/register').url.searchParams.get('turnstile'), token);
    assert.equal(lastRequest('/api/user/register').body.turnstile, undefined);
    await api.sendNewApiVerificationCode('test+alias@example.com', endpoint, token);
    assert.equal(lastRequest('/api/verification').url.searchParams.get('turnstile'), token);
    assert.equal(lastRequest('/api/verification').url.searchParams.get('email'), 'test+alias@example.com');
    assert.equal(lastRequest('/api/verification').method, 'GET');
    await api.loginNewApiUser({ username: user.username, password: 'test-password' }, endpoint);
    assert.equal(lastRequest('/api/user/login').url.search, '');
  });

  await test('rc.52 2FA binds its server-only flow token to the pending cookie and rotates the local session', async () => {
    requireTwoFactor = true;
    const login = await api.loginNewApiUser({ username: user.username, password: 'test-password', turnstile: '2fa-login-token' }, endpoint);
    assert.equal(login.requireTwoFactor, true);
    const pendingCookie = cookie;
    assert.deepEqual(proxyLoginReplies.at(-1).body.data, { require_2fa: true });
    assert.equal(await api.bootstrapNewApiSession(endpoint), null);
    await assert.rejects(api.verifyNewApiTwoFactor('bad-code', endpoint), /Turnstile verification failed/);
    assert.equal(cookie, pendingCookie);
    const result = await api.verifyNewApiTwoFactor('123456', endpoint);
    assert.equal(result.session.userId, user.id);
    assert.notEqual(cookie, pendingCookie);
    assert.equal(lastRequest('/api/user/login/verify').headers.cookie, undefined);
    assert.deepEqual(lastRequest('/api/user/login/verify').body, { flow_token: 'private-flow', method: '2fa', code: '123456' });
    assert.equal(lastRequest('/api/user/login/verify').url.search, '');
    requireTwoFactor = false;
    rejectToken = true;
    const previousCookie = cookie;
    await assert.rejects(api.loginNewApiUser({ username: user.username, password: 'test-password', turnstile: 'invalid-token' }, endpoint), /Turnstile verification failed/);
    assert.equal(cookie, previousCookie);
    rejectToken = false;
    await api.logoutNewApiUser();
  });

  await test('Cookie confirmation prevents a false login and the browser never receives upstream credentials', async () => {
    blockCookie = true;
    try {
      await assert.rejects(api.loginNewApiUser({ username: user.username, password: 'test-password' }, endpoint), /无法建立登录会话/);
      assert.equal(api.getNewApiSession(), null);
    } finally {
      blockCookie = false;
    }
    const login = await api.loginNewApiUser({ username: user.username, password: 'test-password' }, endpoint);
    assert.equal(login.session.userId, user.id);
    const reply = proxyLoginReplies.at(-1);
    assert.equal(reply.body.data.id, user.id);
    assert.match(reply.setCookie, /^bigbanana_new_api_sid=.*HttpOnly/);
    assert.doesNotMatch(JSON.stringify(reply), /private-access|private-refresh|private-flow|access_token|new_api_refresh/);
    assert.equal(storage.has('bigbanana_new_api_session'), false);
    verificationUnavailable = true;
    await assert.rejects(api.loginNewApiUser({ username: user.username, password: 'test-password' }, endpoint), /没有可用的 2FA/);
    assert.doesNotMatch(JSON.stringify(proxyLoginReplies.at(-1)), /private-flow/);
    verificationUnavailable = false;
    await api.logoutNewApiUser();
  });

  await test('rc.52 renews concurrent account reads once, keeps 403/5xx distinct, and revokes the current credentials on logout', async () => {
    nextLoginIsNearExpiry = true;
    refreshFailure = 503;
    // First cookie-confirmation read needs renewal. A temporary upstream failure must leave the session recoverable.
    await assert.rejects(api.loginNewApiUser({ username: user.username, password: 'test-password' }, endpoint));
    assert.ok(cookie);
    refreshFailure = 0;
    const refreshCalls = () => upstreamRequests.filter((request) => request.url.pathname === '/api/user/auth/refresh').length;
    const before = refreshCalls();
    const [session, tokens, subscription] = await Promise.all([
      api.bootstrapNewApiSession(endpoint), api.getNewApiTokens(), api.getNewApiSubscriptionSelf(),
    ]);
    assert.equal(session.userId, user.id);
    assert.equal(tokens.total, 1);
    assert.deepEqual(subscription.subscriptions, []);
    assert.equal(refreshCalls(), before + 1);
    assert.equal(lastRequest('/api/user/auth/refresh').headers.origin, endpoint);
    assert.equal(lastRequest('/api/user/self').headers.authorization, 'Bearer ' + lastSession.access);
    forceAccessExpired = true;
    await Promise.all([api.getNewApiSelf(endpoint), api.getNewApiTokens()]);
    assert.equal(refreshCalls(), before + 2, 'explicit mid-request expiration also renews only once');
    tokenPermissionDenied = true;
    await assert.rejects(api.getNewApiTokens(), (error) => !(error instanceof api.NewApiSessionExpiredError));
    tokenPermissionDenied = false;
    assert.equal((await api.bootstrapNewApiSession(endpoint)).userId, user.id);
    await api.logoutNewApiUser();
    assert.equal(lastRequest('/api/user/auth/logout', 'POST').headers.cookie, 'new_api_refresh=' + lastSession.refresh);
    assert.equal(upstreamSessions.has(lastSession.sid), false);
    assert.equal(cookie, '');
    assert.equal(await api.bootstrapNewApiSession(endpoint), null);
    nextLoginIsNearExpiry = false;
  });

  const waitFor = async (condition) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (condition()) return;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    }
    assert.fail('Timed out waiting for account state');
  };
  function AccountHarness({ authTab = 'login' }) {
    return React.createElement(MemoryRouter, { initialEntries: [`/account?auth=${authTab}`] }, React.createElement(api.NewApiConsole));
  }
  await test('real account handlers reject unverified login and allow verified login without changing 2FA', async () => {
    storage.delete('bigbanana_new_api_session');
    cookie = '';
    requireTwoFactor = true;
    await mount(React.createElement(AccountHarness));
    await waitFor(() => !renderer.root.findByType(api.AuthView).props.statusLoading);
    const auth = () => renderer.root.findByType(api.AuthView);
    await act(async () => auth().props.setLoginForm({ username: user.username, password: 'test-password', twoFactorCode: '123456' }));
    const count = upstreamRequests.length;
    await act(async () => auth().props.onLogin());
    assert.equal(upstreamRequests.length, count);
    assert.match(alerts.at(-1)[0], /请先完成人机验证/);
    rejectToken = true;
    await completeChallenge('invalid-console-token');
    await submit();
    await waitFor(() => !auth().props.authLoading);
    assert.match(alerts.at(-1)[0], /Turnstile verification failed/);
    assert.equal(submitButton().props.disabled, true);
    rejectToken = false;
    await completeChallenge('console-login-token');
    await submit();
    await waitFor(() => auth().props.needsTwoFactor);
    assert.equal(widgets.size, 0);
    assert.equal(lastRequest('/api/user/login').url.searchParams.get('turnstile'), 'console-login-token');
    await submit();
    await waitFor(() => renderer.root.findAllByType(api.AuthView).length === 0);
    assert.equal(lastRequest('/api/user/login/verify').body.code, '123456');
    requireTwoFactor = false;
  });

  await test('a revoked account returns to the login form without deleting the local project Key', async () => {
    await waitFor(() => alerts.at(-1)?.[0] === '登录成功。');
    storage.set('antsk_api_key', 'fixture-project-key');
    upstreamSessions.delete(lastSession.sid);
    const alertCount = alerts.length;
    await act(async () => {
      try {
        await api.getNewApiSelf(endpoint);
        assert.fail('expected a revoked-session response');
      } catch (error) {
        assert.ok(error instanceof api.NewApiSessionExpiredError);
      }
    });
    assert.equal(renderer.root.findAllByType(api.AuthView).length, 1);
    assert.deepEqual(alerts.slice(alertCount).map(([message]) => message), ['登录会话已失效，请重新登录']);
    assert.equal(storage.get('antsk_api_key'), 'fixture-project-key');
    assert.equal(api.getNewApiSession(), null);
  });

  await test('real registration and email handlers forward fresh tokens and return to a clean login form', async () => {
    await unmount();
    api.clearNewApiSession();
    cookie = '';
    status.email_verification = true;
    await mount(React.createElement(AccountHarness, { authTab: 'register' }));
    const auth = () => renderer.root.findByType(api.AuthView);
    await waitFor(() => !auth().props.statusLoading);
    await act(async () => auth().props.setRegisterForm(authProps.registerForm));
    const count = upstreamRequests.length;
    await act(async () => auth().props.onSendVerificationCode());
    assert.equal(upstreamRequests.length, count);
    await completeChallenge('console-email-token');
    const emailButton = () => renderer.root.findAllByType('button').find((node) =>
      node.props.className?.includes('min-w-[168px]'));
    await act(async () => emailButton().props.onClick());
    await waitFor(() => !auth().props.verificationLoading);
    assert.equal(lastRequest('/api/verification').url.searchParams.get('turnstile'), 'console-email-token');
    assert.equal(submitButton().props.disabled, true);
    await completeChallenge('console-register-token');
    await submit();
    await waitFor(() => auth().props.authTab === 'login');
    assert.equal(lastRequest('/api/user/register').url.searchParams.get('turnstile'), 'console-register-token');
    assert.equal(lastRequest('/api/user/register').body.verification_code, '123456');
    assert.equal(auth().props.loginForm.password, '');
    assert.equal(submitButton().props.disabled, true);
    status.email_verification = false;
    await api.loginNewApiUser({ username: user.username, password: 'test-password', turnstile: 'checkin-session-token' }, endpoint);
  });

  await test('checkin obtains a fresh token and real proxy forwards it using the authenticated session', async () => {
    const originalLog = console.log;
    const logs = [];
    console.log = (...parts) => {
      logs.push(parts.join(' '));
      originalLog(...parts);
    };
    try {
      await mount(React.createElement(api.CheckinPanel, { status, onRefreshProfile: async () => {} }));
      const checkinButton = () => renderer.root.findAllByType('button').find((node) =>
        node.props['aria-label'] === '每日签到');
      await waitFor(() => !text().includes('正在同步签到状态...'));
      assert.equal(checkinButton().props.disabled, true);
      rejectToken = true;
      await completeChallenge('invalid-checkin-token');
      const removedBefore = removedWidgets.length;
      await act(async () => checkinButton().props.onClick());
      await waitFor(() => removedWidgets.length > removedBefore);
      assert.match(alerts.at(-1)[0], /Turnstile verification failed/);
      assert.equal(checkinButton().props.disabled, true);
      rejectToken = false;
      await completeChallenge('checkin-token');
      assert.equal(checkinButton().props.disabled, false);
      await act(async () => checkinButton().props.onClick());
      await waitFor(() => widgets.size === 0);
      const request = lastRequest('/api/user/checkin', 'POST');
      assert.equal(request.url.searchParams.get('turnstile'), 'checkin-token');
      assert.equal(request.headers.authorization, 'Bearer ' + lastSession.access);
      assert.equal(request.headers['new-api-user'], undefined);
      assert.equal(request.body, undefined);
      assert.ok(alerts.some(([message]) => message.includes('签到成功')));
      assert.equal(checkinButton().props.disabled, true);
      assert.ok(logs.some((line) => line.includes('turnstile=[redacted]')));
      assert.ok(logs.every((line) => !line.includes('checkin-token')));
    } finally {
      console.log = originalLog;
    }
  });

  console.log(`\n${passed} Turnstile regression tests passed.`);
} finally {
  await unmount();
  globalThis.fetch = nativeFetch;
  await Promise.all([close(proxy), close(upstream)]);
  await rm(temp, { recursive: true, force: true });
}
