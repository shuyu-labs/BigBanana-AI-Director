import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowUpRight, ArrowLeft, BadgeDollarSign, CreditCard, Key, Loader2, Power, RefreshCcw, User } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAlert } from './GlobalAlert';
import { setGlobalApiKey } from '../services/aiService';
import {
  NewApiLog,
  NewApiLogStats,
  NewApiSession,
  NewApiSessionExpiredError,
  NewApiSubscriptionSelf,
  NewApiStatus,
  NewApiSubscriptionPlanItem,
  NewApiTask,
  NewApiToken,
  NewApiTopupInfo,
  bootstrapNewApiSession,
  createNewApiToken,
  deleteNewApiToken,
  fetchNewApiStatus,
  getNewApiEndpoint,
  getNewApiLogs,
  getNewApiLogsStat,
  getNewApiSelf,
  getNewApiSubscriptionPlans,
  getNewApiSubscriptionSelf,
  getNewApiTasks,
  getNewApiTokenKey,
  getNewApiTokens,
  getNewApiTopupInfo,
  loginNewApiUser,
  logoutNewApiUser,
  redeemNewApiCode,
  registerNewApiUser,
  requestNewApiAmount,
  requestNewApiPay,
  requestNewApiSubscriptionCreemPay,
  requestNewApiSubscriptionEpayPay,
  requestNewApiSubscriptionStripePay,
  sendNewApiVerificationCode,
  subscribeNewApiSessionExpired,
  updateNewApiSubscriptionPreference,
  updateNewApiTokenStatus,
  verifyNewApiTwoFactor,
} from '../services/newApiService';
import { AuthView } from './account-center/AuthView';
import { BillingPanel } from './account-center/BillingPanel';
import { AuthTab } from './account-center/internal';
import { LogsPanel } from './account-center/LogsPanel';
import { OverviewPanel } from './account-center/OverviewPanel';
import { AccountTab, LoginFormState, LogView, RegisterFormState, TokenFormState } from './account-center/types';
import {
  creditsToQuota,
  ensureTokenKeyPrefix,
  formatDateTime,
  formatDateTimeInput,
  formatQuotaInUsd,
  getActiveSubscriptionOverview,
  normalizePayMethods,
  submitPaymentForm,
  toUnixTimestamp,
  TOKEN_STATUS_DISABLED,
  TOKEN_STATUS_ENABLED,
} from './account-center/utils';
import { cardClassName, SectionCard } from './account-center/ui';
import { TokensPanel } from './account-center/TokensPanel';

const createDefaultTokenForm = (): TokenFormState => ({
  name: 'BigBanana',
  unlimitedQuota: true,
  creditsLimit: '1',
  expiredAt: '',
});

type AutoProjectTokenSetupResult =
  | { status: 'skipped' }
  | { status: 'created' }
  | { status: 'failed'; message: string };

const buildDefaultTokenPayload = (status: NewApiStatus | null) => {
  const defaults = createDefaultTokenForm();
  const creditsLimit = Number(defaults.creditsLimit || '0');
  return {
    name: defaults.name.trim(),
    unlimited_quota: defaults.unlimitedQuota,
    remain_quota: defaults.unlimitedQuota ? 0 : creditsToQuota(creditsLimit, status),
    expired_time: defaults.expiredAt ? Math.floor(Date.parse(defaults.expiredAt) / 1000) : -1,
  };
};

const normalizeTopupAmountValue = (value: string | number) => {
  const numericValue = Number(String(value).trim());
  return Number.isFinite(numericValue) ? numericValue : null;
};

const getFirstConfiguredTopupAmount = (amountOptions?: number[]) => {
  const firstOption = amountOptions?.find((option) => {
    const numericValue = normalizeTopupAmountValue(option);
    return numericValue !== null && numericValue > 0;
  });

  return firstOption === undefined ? '' : String(firstOption);
};

const isConfiguredTopupAmount = (amount: string, amountOptions?: number[]) => {
  const normalizedAmount = normalizeTopupAmountValue(amount);
  if (normalizedAmount === null || normalizedAmount <= 0) return false;

  return (amountOptions ?? []).some((option) => normalizeTopupAmountValue(option) === normalizedAmount);
};

const ACCOUNT_TABS = [
  { key: 'overview' as AccountTab, labelKey: '总览', descriptionKey: '看余额、状态和下一步动作', icon: User },
  { key: 'billing' as AccountTab, labelKey: '充值', descriptionKey: '充值、预估金额、兑换码', icon: CreditCard },
  { key: 'tokens' as AccountTab, labelKey: '令牌', descriptionKey: '管理本机默认 Key', icon: Key },
  { key: 'logs' as AccountTab, labelKey: '日志', descriptionKey: '查看消费、错误与模型调用', icon: Activity },
];

const ACCOUNT_EXTERNAL_LINKS = [
  {
    key: 'pricing-link',
    labelKey: '模型价格',
    descriptionKey: '在新页面查看全部模型定价',
    icon: BadgeDollarSign,
    href: 'https://api.antsk.cn/pricing',
  },
];

const isAccountTabValue = (value: string | null): value is AccountTab =>
  value === 'overview' || value === 'billing' || value === 'tokens' || value === 'logs';

const isAuthTabValue = (value: string | null): value is AuthTab =>
  value === 'login' || value === 'register';

const NEW_API_AFF_CODE_STORAGE_KEY = 'bigbanana_new_api_aff_code';

const NewApiConsole: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation('accountCenter');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const { showAlert } = useAlert();
  const activeEndpoint = getNewApiEndpoint();

  const [status, setStatus] = useState<NewApiStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [session, setSession] = useState<NewApiSession | null>(null);
  const [authTab, setAuthTab] = useState<AuthTab>('login');
  const [authLoading, setAuthLoading] = useState(false);
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false);
  const [activeTab, setActiveTab] = useState<AccountTab>('overview');
  const setupIntent = useMemo(() => new URLSearchParams(location.search).get('intent') === 'setup-generation', [location.search]);

  const [loginForm, setLoginForm] = useState<LoginFormState>({ username: '', password: '', twoFactorCode: '' });
  const [registerForm, setRegisterForm] = useState<RegisterFormState>({ username: '', email: '', verificationCode: '', password: '', confirmPassword: '', affCode: '' });

  const [verificationLoading, setVerificationLoading] = useState(false);
  const [walletLoading, setWalletLoading] = useState(false);

  const [topupInfo, setTopupInfo] = useState<NewApiTopupInfo | null>(null);
  const [topupInfoLoading, setTopupInfoLoading] = useState(false);
  const [payableAmount, setPayableAmount] = useState<number | null>(null);
  const [topupAmount, setTopupAmount] = useState('');
  const [redeemCode, setRedeemCode] = useState('');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('');
  const [estimateLoading, setEstimateLoading] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [subscriptionPlans, setSubscriptionPlans] = useState<NewApiSubscriptionPlanItem[]>([]);
  const [subscriptionSelf, setSubscriptionSelf] = useState<NewApiSubscriptionSelf | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [billingPreferenceLoading, setBillingPreferenceLoading] = useState(false);

  const [tokens, setTokens] = useState<NewApiToken[]>([]);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [tokenPage, setTokenPage] = useState(1);
  const [tokenTotal, setTokenTotal] = useState(0);
  const [tokenPageSize] = useState(10);
  const [createTokenLoading, setCreateTokenLoading] = useState(false);
  const [tokenForm, setTokenForm] = useState<TokenFormState>(createDefaultTokenForm());
  const [revealedTokenKeys, setRevealedTokenKeys] = useState<Record<number, boolean>>({});
  const [resolvedTokenKeys, setResolvedTokenKeys] = useState<Record<number, string>>({});
  const [tokenKeyLoadingMap, setTokenKeyLoadingMap] = useState<Record<number, boolean>>({});

  const defaultStart = useMemo(() => formatDateTimeInput(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)), []);
  const defaultEnd = useMemo(() => formatDateTimeInput(new Date()), []);
  const [logView, setLogView] = useState<LogView>('usage');
  const [logType, setLogType] = useState(2);
  const [logStart, setLogStart] = useState(defaultStart);
  const [logEnd, setLogEnd] = useState(defaultEnd);
  const [logTokenName, setLogTokenName] = useState('');
  const [logModelName, setLogModelName] = useState('');
  const [logs, setLogs] = useState<NewApiLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logPage, setLogPage] = useState(1);
  const [logPageSize] = useState(20);
  const [logTotal, setLogTotal] = useState(0);
  const [logStats, setLogStats] = useState<NewApiLogStats | null>(null);
  const [taskStart, setTaskStart] = useState(defaultStart);
  const [taskEnd, setTaskEnd] = useState(defaultEnd);
  const [taskTaskId, setTaskTaskId] = useState('');
  const [taskStatus, setTaskStatus] = useState('');
  const [taskPlatform, setTaskPlatform] = useState('');
  const [tasks, setTasks] = useState<NewApiTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [taskPage, setTaskPage] = useState(1);
  const [taskPageSize] = useState(20);
  const [taskTotal, setTaskTotal] = useState(0);

  const [profileLoaded, setProfileLoaded] = useState(false);
  const [topupLoaded, setTopupLoaded] = useState(false);
  const [subscriptionPrefetchAttempted, setSubscriptionPrefetchAttempted] = useState(false);
  const [tokensLoaded, setTokensLoaded] = useState(false);
  const [logsLoaded, setLogsLoaded] = useState(false);
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const estimateRequestIdRef = useRef(0);
  const tokenKeyRequestsRef = useRef<Record<number, Promise<string>>>({});

  const sessionUserId = session?.userId ?? null;
  const topupMethods = useMemo(() => normalizePayMethods(topupInfo?.pay_methods).filter((item) => item?.name && item?.type), [topupInfo]);
  const activeSubscriptions = subscriptionSelf?.subscriptions ?? [];
  const allSubscriptions = subscriptionSelf?.all_subscriptions ?? [];
  const billingPreference = subscriptionSelf?.billing_preference ?? 'wallet_first';
  const activeSubscriptionOverview = useMemo(() => getActiveSubscriptionOverview(activeSubscriptions), [activeSubscriptions]);
  const shouldShowSubscriptionQuotaCard = subscriptionSelf !== null || topupLoaded || subscriptionLoading || activeSubscriptions.length > 0 || allSubscriptions.length > 0;

  const resetWorkspaceState = useCallback(() => {
    const requestedTab = new URLSearchParams(location.search).get('tab');
    estimateRequestIdRef.current += 1;
    setTopupInfo(null);
    setPayableAmount(null);
    setTopupAmount('');
    setRedeemCode('');
    setSelectedPaymentMethod('');
    setEstimateLoading(false);
    setEstimateError(null);
    setSubscriptionPlans([]);
    setSubscriptionSelf(null);
    setSubscriptionLoading(false);
    setSubscriptionPrefetchAttempted(false);
    setBillingPreferenceLoading(false);
    setTokens([]);
    setTokenPage(1);
    setTokenTotal(0);
    setTokenForm(createDefaultTokenForm());
    setRevealedTokenKeys({});
    setResolvedTokenKeys({});
    setTokenKeyLoadingMap({});
    tokenKeyRequestsRef.current = {};
    setLogs([]);
    setLogPage(1);
    setLogTotal(0);
    setLogStats(null);
    setLogView('usage');
    setLogType(2);
    setLogStart(defaultStart);
    setLogEnd(defaultEnd);
    setLogTokenName('');
    setLogModelName('');
    setTasks([]);
    setTaskPage(1);
    setTaskTotal(0);
    setTaskStart(defaultStart);
    setTaskEnd(defaultEnd);
    setTaskTaskId('');
    setTaskStatus('');
    setTaskPlatform('');
    setProfileLoaded(false);
    setTopupLoaded(false);
    setTokensLoaded(false);
    setLogsLoaded(false);
    setTasksLoaded(false);
    setActiveTab(isAccountTabValue(requestedTab) ? requestedTab : 'overview');
  }, [defaultEnd, defaultStart, location.search]);

  useEffect(() => {
    const nextTab = new URLSearchParams(location.search).get('tab');
    if (isAccountTabValue(nextTab)) {
      setActiveTab(nextTab);
    }
  }, [location.search]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const nextAuthTab = params.get('auth');
    const queryAffCode = String(params.get('aff') || '').trim();
    const storedAffCode = typeof window !== 'undefined'
      ? String(window.localStorage.getItem(NEW_API_AFF_CODE_STORAGE_KEY) || '').trim()
      : '';
    const nextAffCode = queryAffCode || storedAffCode;

    if (isAuthTabValue(nextAuthTab)) {
      setAuthTab(nextAuthTab);
    } else if (queryAffCode && !session) {
      setAuthTab('register');
    }

    if (queryAffCode && typeof window !== 'undefined') {
      window.localStorage.setItem(NEW_API_AFF_CODE_STORAGE_KEY, queryAffCode);
    }

    if (nextAffCode) {
      setRegisterForm((current) => current.affCode === nextAffCode ? current : { ...current, affCode: nextAffCode });
    }
  }, [location.search, session]);

  const loadStatusAndSession = useCallback(async (endpoint: string, silent = false) => {
    setStatusLoading(true);
    try {
      const [statusResult, sessionResult] = await Promise.allSettled([fetchNewApiStatus(endpoint), bootstrapNewApiSession(endpoint)]);
      if (statusResult.status === 'fulfilled') {
        setStatus(statusResult.value);
      } else {
        setStatus(null);
        if (!silent) showAlert(statusResult.reason instanceof Error ? statusResult.reason.message : tt('获取 new-api 状态失败'), { type: 'error' });
      }
      if (sessionResult.status === 'fulfilled') {
        setSession(sessionResult.value);
        setProfileLoaded(Boolean(sessionResult.value));
      } else if (!silent && !(sessionResult.reason instanceof NewApiSessionExpiredError)) {
        showAlert(sessionResult.reason instanceof Error ? sessionResult.reason.message : tt('刷新账户信息失败'), { type: 'error' });
      }
    } finally {
      setStatusLoading(false);
    }
  }, [showAlert]);

  useEffect(() => subscribeNewApiSessionExpired(() => {
    setSession(null);
    setNeedsTwoFactor(false);
    setLoginForm((current) => ({ ...current, password: '', twoFactorCode: '' }));
    resetWorkspaceState();
    showAlert(tt('登录会话已失效，请重新登录'), { type: 'warning' });
  }), [resetWorkspaceState, showAlert]);

  const refreshProfile = useCallback(async () => {
    setWalletLoading(true);
    try {
      const user = await getNewApiSelf(activeEndpoint);
      setSession((current) => current ? { ...current, user, username: user.username } : current);
      setProfileLoaded(true);
    } catch (error) {
      if (!(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('刷新账户信息失败'), { type: 'error' });
      }
      throw error;
    } finally {
      setWalletLoading(false);
    }
  }, [activeEndpoint, showAlert]);

  const refreshSubscriptionSelf = useCallback(async (options?: { silent?: boolean }) => {
    setSubscriptionLoading(true);
    try {
      const payload = await getNewApiSubscriptionSelf();
      setSubscriptionSelf(payload);
      return payload;
    } catch (error) {
      if (!options?.silent && !(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('获取订阅信息失败'), { type: 'error' });
      }
      throw error;
    } finally {
      setSubscriptionLoading(false);
    }
  }, [showAlert]);

  const loadTopupInfo = useCallback(async () => {
    setTopupInfoLoading(true);
    setSubscriptionLoading(true);
    try {
      const [topupInfoResult, subscriptionPlansResult, subscriptionSelfResult] = await Promise.allSettled([
        getNewApiTopupInfo(),
        getNewApiSubscriptionPlans(),
        getNewApiSubscriptionSelf(),
      ]);

      if (topupInfoResult.status === 'rejected') {
        throw topupInfoResult.reason;
      }

      const info = topupInfoResult.value;
      const methods = normalizePayMethods(info.pay_methods).filter((item) => item?.name && item?.type);
      const defaultTopupMethod = methods.find((item) => !['stripe', 'creem'].includes(item.type))?.type || methods[0]?.type || '';
      setTopupInfo(info);
      setSubscriptionPlans(subscriptionPlansResult.status === 'fulfilled' ? (subscriptionPlansResult.value || []).filter((item) => item?.plan?.id) : []);
      setSubscriptionSelf(subscriptionSelfResult.status === 'fulfilled' ? subscriptionSelfResult.value : null);
      setSelectedPaymentMethod((current) => current || defaultTopupMethod);
      setTopupAmount((current) => {
        const normalizedCurrent = current.trim();
        return isConfiguredTopupAmount(normalizedCurrent, info.amount_options)
          ? normalizedCurrent
          : getFirstConfiguredTopupAmount(info.amount_options);
      });
      setTopupLoaded(true);
    } catch (error) {
      if (!(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('获取充值配置失败'), { type: 'error' });
      }
      throw error;
    } finally {
      setTopupInfoLoading(false);
      setSubscriptionLoading(false);
    }
  }, [showAlert]);

  const loadTokens = useCallback(async (page = 1) => {
    setTokensLoading(true);
    try {
      const payload = await getNewApiTokens(page, tokenPageSize);
      setTokens(payload.items || []);
      setTokenPage(payload.page || page);
      setTokenTotal(payload.total || 0);
      setRevealedTokenKeys({});
      setTokensLoaded(true);
    } catch (error) {
      if (!(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('获取令牌列表失败'), { type: 'error' });
      }
      throw error;
    } finally {
      setTokensLoading(false);
    }
  }, [showAlert, tokenPageSize]);

  const loadLogs = useCallback(async (page = 1) => {
    setLogsLoading(true);
    try {
      const startTimestamp = toUnixTimestamp(logStart);
      const endTimestamp = toUnixTimestamp(logEnd);
      const [pageData, statsData] = await Promise.all([
        getNewApiLogs({ page, pageSize: logPageSize, type: logType, tokenName: logTokenName, modelName: logModelName, startTimestamp, endTimestamp }),
        logType === 2
          ? getNewApiLogsStat({ type: logType, tokenName: logTokenName, modelName: logModelName, startTimestamp, endTimestamp })
          : Promise.resolve(null),
      ]);
      setLogs(pageData.items || []);
      setLogPage(pageData.page || page);
      setLogTotal(pageData.total || 0);
      setLogStats(statsData);
      setLogsLoaded(true);
    } catch (error) {
      if (!(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('获取使用日志失败'), { type: 'error' });
      }
      throw error;
    } finally {
      setLogsLoading(false);
    }
  }, [logEnd, logModelName, logPageSize, logStart, logTokenName, logType, showAlert]);

  const handleLogTypeChange = useCallback((nextType: number) => {
    if (logType === nextType) {
      return;
    }
    setLogType(nextType);
    setLogPage(1);
    setLogs([]);
    setLogTotal(0);
    setLogStats(null);
    setLogsLoaded(false);
  }, [logType]);

  const loadTasks = useCallback(async (page = 1) => {
    setTasksLoading(true);
    try {
      const startTimestamp = toUnixTimestamp(taskStart);
      const endTimestamp = toUnixTimestamp(taskEnd);
      const pageData = await getNewApiTasks({
        page,
        pageSize: taskPageSize,
        taskId: taskTaskId,
        platform: taskPlatform,
        status: taskStatus,
        startTimestamp,
        endTimestamp,
      });
      setTasks(pageData.items || []);
      setTaskPage(pageData.page || page);
      setTaskTotal(pageData.total || 0);
      setTasksLoaded(true);
    } catch (error) {
      if (!(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('获取任务日志失败'), { type: 'error' });
      }
      throw error;
    } finally {
      setTasksLoading(false);
    }
  }, [showAlert, taskEnd, taskPageSize, taskPlatform, taskStart, taskStatus, taskTaskId]);

  useEffect(() => {
    loadStatusAndSession(activeEndpoint, true).catch(() => undefined);
  }, [activeEndpoint, loadStatusAndSession]);

  useEffect(() => {
    if (!sessionUserId) {
      resetWorkspaceState();
      return;
    }
    if (!profileLoaded) {
      refreshProfile().catch(() => undefined);
      return;
    }
    if (activeTab === 'billing' && !topupLoaded) {
      loadTopupInfo().catch(() => undefined);
      return;
    }
    if (activeTab === 'tokens' && !tokensLoaded) {
      loadTokens(1).catch(() => undefined);
      return;
    }
    if (activeTab === 'logs' && logView === 'usage' && !logsLoaded) {
      loadLogs(1).catch(() => undefined);
      return;
    }
    if (activeTab === 'logs' && logView === 'tasks' && !tasksLoaded) {
      loadTasks(1).catch(() => undefined);
    }
  }, [sessionUserId, activeTab, logView, profileLoaded, topupLoaded, tokensLoaded, logsLoaded, tasksLoaded, refreshProfile, loadTopupInfo, loadTokens, loadLogs, loadTasks, resetWorkspaceState]);

  useEffect(() => {
    if (!sessionUserId || !profileLoaded || activeTab === 'billing' || topupLoaded || subscriptionSelf !== null || subscriptionPrefetchAttempted) {
      return;
    }

    setSubscriptionPrefetchAttempted(true);
    refreshSubscriptionSelf({ silent: true }).catch(() => undefined);
  }, [sessionUserId, profileLoaded, activeTab, topupLoaded, subscriptionSelf, subscriptionPrefetchAttempted, refreshSubscriptionSelf]);

  useEffect(() => {
    if (!sessionUserId || activeTab !== 'billing' || !topupLoaded) {
      estimateRequestIdRef.current += 1;
      setEstimateLoading(false);
      return;
    }

    if (!isConfiguredTopupAmount(topupAmount, topupInfo?.amount_options)) {
      setEstimateLoading(false);
      setEstimateError(null);
      setPayableAmount(null);
      return;
    }

    const amountValue = Number(topupAmount);
    const requestId = estimateRequestIdRef.current + 1;
    estimateRequestIdRef.current = requestId;

    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      setEstimateLoading(false);
      setEstimateError(null);
      setPayableAmount(null);
      return;
    }

    setEstimateLoading(true);
    setEstimateError(null);
    setPayableAmount(null);

    const timer = window.setTimeout(async () => {
      try {
        const estimatedAmount = await requestNewApiAmount(amountValue);
        if (estimateRequestIdRef.current !== requestId) {
          return;
        }
        setPayableAmount(estimatedAmount);
      } catch {
        if (estimateRequestIdRef.current !== requestId) {
          return;
        }
        setPayableAmount(null);
        setEstimateError(tt('暂时无法获取预估金额，请以支付页显示为准。'));
      } finally {
        if (estimateRequestIdRef.current === requestId) {
          setEstimateLoading(false);
        }
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [activeTab, sessionUserId, topupAmount, topupInfo, topupLoaded]);

  const handleBillingPreferenceChange = useCallback(async (nextPreference: string) => {
    if (!nextPreference || nextPreference === billingPreference) {
      return;
    }

    const previousSubscriptionSelf = subscriptionSelf;
    setBillingPreferenceLoading(true);
    setSubscriptionSelf((current) => ({
      ...(current || {}),
      billing_preference: nextPreference,
    }));

    try {
      const payload = await updateNewApiSubscriptionPreference(nextPreference);
      setSubscriptionSelf((current) => ({
        ...(current || {}),
        ...payload,
        billing_preference: payload.billing_preference || nextPreference,
        subscriptions: payload.subscriptions ?? current?.subscriptions ?? previousSubscriptionSelf?.subscriptions ?? [],
        all_subscriptions: payload.all_subscriptions ?? current?.all_subscriptions ?? previousSubscriptionSelf?.all_subscriptions ?? [],
      }));
      showAlert(tt('计费偏好已更新。'), { type: 'success' });
    } catch (error) {
      setSubscriptionSelf(previousSubscriptionSelf);
      showAlert(error instanceof Error ? error.message : tt('更新计费偏好失败'), { type: 'error' });
    } finally {
      setBillingPreferenceLoading(false);
    }
  }, [billingPreference, showAlert, subscriptionSelf]);

  const copyTextToClipboard = useCallback(async (text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to legacy copy
    }

    if (typeof document === 'undefined') {
      return false;
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }, []);

  const resolveTokenKey = useCallback(async (token: NewApiToken) => {
    const tokenId = token?.id;
    if (!tokenId) {
      const error = new Error(tt('令牌不存在。'));
      showAlert(error.message, { type: 'error' });
      throw error;
    }

    if (resolvedTokenKeys[tokenId]) {
      return resolvedTokenKeys[tokenId];
    }

    if (tokenKeyRequestsRef.current[tokenId]) {
      return tokenKeyRequestsRef.current[tokenId];
    }

    const request = (async () => {
      setTokenKeyLoadingMap((current) => ({ ...current, [tokenId]: true }));
      try {
        const fullKey = await getNewApiTokenKey(tokenId);
        setResolvedTokenKeys((current) => ({ ...current, [tokenId]: fullKey }));
        return fullKey;
      } catch (error) {
        const message = error instanceof Error ? error.message : tt('获取完整令牌失败。');
        showAlert(message, { type: 'error' });
        throw error instanceof Error ? error : new Error(message);
      } finally {
        delete tokenKeyRequestsRef.current[tokenId];
        setTokenKeyLoadingMap((current) => {
          const next = { ...current };
          delete next[tokenId];
          return next;
        });
      }
    })();

    tokenKeyRequestsRef.current[tokenId] = request;
    return request;
  }, [resolvedTokenKeys, showAlert]);

  const handleToggleTokenKeyVisibility = useCallback(async (token: NewApiToken) => {
    const tokenId = token?.id;
    if (!tokenId) return;

    if (revealedTokenKeys[tokenId]) {
      setRevealedTokenKeys((current) => ({ ...current, [tokenId]: false }));
      return;
    }

    try {
      await resolveTokenKey(token);
      setRevealedTokenKeys((current) => ({ ...current, [tokenId]: true }));
    } catch {
      // error already surfaced to the user
    }
  }, [resolveTokenKey, revealedTokenKeys]);

  const handleCopyTokenKey = useCallback(async (token: NewApiToken) => {
    try {
      const fullKey = ensureTokenKeyPrefix(await resolveTokenKey(token));
      const copied = await copyTextToClipboard(fullKey);
      if (!copied) {
        showAlert(tt('复制失败，请手动重试。'), { type: 'error' });
        return;
      }
      showAlert(tt('完整 Key 已复制到剪贴板。'), { type: 'success' });
    } catch {
      // error already surfaced to the user
    }
  }, [copyTextToClipboard, resolveTokenKey, showAlert]);

  const applyProjectTokenKey = useCallback((fullKey: string) => {
    localStorage.setItem('antsk_api_key', fullKey);
    setGlobalApiKey(fullKey);
  }, []);

  const syncTokenPageState = useCallback((payload: { items?: NewApiToken[]; page?: number; total?: number }, fallbackPage = 1) => {
    setTokens(payload.items || []);
    setTokenPage(payload.page || fallbackPage);
    setTokenTotal(payload.total || 0);
    setRevealedTokenKeys({});
    setTokensLoaded(true);
  }, []);

  const ensureDefaultProjectTokenAfterLogin = useCallback(async (): Promise<AutoProjectTokenSetupResult> => {
    try {
      setTokensLoading(true);
      const initialPayload = await getNewApiTokens(1, tokenPageSize);
      syncTokenPageState(initialPayload, 1);
      if ((initialPayload.items || []).length > 0) {
        return { status: 'skipped' };
      }

      setCreateTokenLoading(true);
      await createNewApiToken(buildDefaultTokenPayload(status));

      const refreshedPayload = await getNewApiTokens(1, tokenPageSize);
      syncTokenPageState(refreshedPayload, 1);
      const createdToken = (refreshedPayload.items || [])[0];
      if (!createdToken?.id) {
        return { status: 'failed', message: tt('登录成功，但自动创建默认令牌后未能重新获取令牌列表，请前往“令牌”页手动确认。') };
      }

      const fullKey = ensureTokenKeyPrefix(await getNewApiTokenKey(createdToken.id));
      setResolvedTokenKeys((current) => ({ ...current, [createdToken.id]: fullKey }));
      applyProjectTokenKey(fullKey);
      return { status: 'created' };
    } catch (error) {
      if (error instanceof NewApiSessionExpiredError) throw error;
      return {
        status: 'failed',
        message: error instanceof Error
          ? tt('登录成功，但自动创建默认令牌失败：{{message}}', { message: error.message })
          : tt('登录成功，但未能创建默认令牌。请到“令牌”页手动创建并设为本机默认。'),
      };
    } finally {
      setTokensLoading(false);
      setCreateTokenLoading(false);
    }
  }, [applyProjectTokenKey, status, syncTokenPageState, tokenPageSize]);

  const validateTurnstile = (turnstile?: string) => {
    if (!status) {
      showAlert(tt('无法读取账号验证配置，请点击“刷新数据”后重试。'), { type: 'error' });
      return false;
    }
    if (status.turnstile_check && !turnstile) {
      showAlert(tt('请先完成人机验证。'), { type: 'warning' });
      return false;
    }
    return true;
  };

  const handleLogin = async (turnstile?: string) => {
    if (authLoading || statusLoading) return;
    if (!loginForm.username.trim() || !loginForm.password.trim()) {
      showAlert(tt('请输入用户名和密码。'), { type: 'warning' });
      return;
    }
    if (!validateTurnstile(turnstile)) return;
    setAuthLoading(true);
    try {
      const result = await loginNewApiUser({ username: loginForm.username.trim(), password: loginForm.password, turnstile }, activeEndpoint);
      if (result.requireTwoFactor) {
        setNeedsTwoFactor(true);
        showAlert(tt('该账号开启了 2FA，请继续输入一次性验证码。'), { type: 'info' });
        return;
      }
      resetWorkspaceState();
      setNeedsTwoFactor(false);
      setSession(result.session || null);
      setProfileLoaded(Boolean(result.session));
      setLoginForm((current) => ({ ...current, password: '', twoFactorCode: '' }));
      const autoSetupResult = await ensureDefaultProjectTokenAfterLogin();
      if (autoSetupResult.status === 'created') {
        showAlert(tt('登录成功，新令牌已设为本机浏览器所有项目的默认 Key。'), { type: 'success' });
        return;
      }
      if (autoSetupResult.status === 'failed') {
        showAlert(autoSetupResult.message, { type: 'warning' });
        return;
      }
      showAlert(tt('登录成功。'), { type: 'success' });
    } catch (error) {
      if (!(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('登录失败'), { type: 'error' });
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyTwoFactor = async () => {
    if (authLoading || statusLoading) return;
    if (!loginForm.twoFactorCode.trim()) {
      showAlert(tt('请输入 2FA 验证码。'), { type: 'warning' });
      return;
    }
    setAuthLoading(true);
    try {
      const result = await verifyNewApiTwoFactor(loginForm.twoFactorCode.trim(), activeEndpoint);
      resetWorkspaceState();
      setNeedsTwoFactor(false);
      setSession(result.session || null);
      setProfileLoaded(Boolean(result.session));
      setLoginForm((current) => ({ ...current, password: '', twoFactorCode: '' }));
      const autoSetupResult = await ensureDefaultProjectTokenAfterLogin();
      if (autoSetupResult.status === 'created') {
        showAlert(tt('登录成功，新令牌已设为本机浏览器所有项目的默认 Key。'), { type: 'success' });
        return;
      }
      if (autoSetupResult.status === 'failed') {
        showAlert(autoSetupResult.message, { type: 'warning' });
        return;
      }
      showAlert(tt('登录成功。'), { type: 'success' });
    } catch (error) {
      if (!(error instanceof NewApiSessionExpiredError)) {
        showAlert(error instanceof Error ? error.message : tt('2FA 校验失败'), { type: 'error' });
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (turnstile?: string) => {
    if (!registerForm.username.trim()) {
      showAlert(tt('请输入用户名。'), { type: 'warning' });
      return;
    }
    if (registerForm.password.length < 8) {
      showAlert(tt('密码长度至少 8 位。'), { type: 'warning' });
      return;
    }
    if (registerForm.password !== registerForm.confirmPassword) {
      showAlert(tt('两次输入的密码不一致。'), { type: 'warning' });
      return;
    }
    if (status?.email_verification && (!registerForm.email.trim() || !registerForm.verificationCode.trim())) {
      showAlert(tt('当前注册流程需要邮箱验证，请填写邮箱和验证码。'), { type: 'warning' });
      return;
    }
    if (!validateTurnstile(turnstile)) return;
    setAuthLoading(true);
    try {
      await registerNewApiUser({
        username: registerForm.username.trim(),
        password: registerForm.password,
        email: registerForm.email.trim() || undefined,
        verification_code: registerForm.verificationCode.trim() || undefined,
        aff_code: registerForm.affCode.trim() || undefined,
        turnstile,
      }, activeEndpoint);
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(NEW_API_AFF_CODE_STORAGE_KEY);
      }
      setAuthTab('login');
      setLoginForm((current) => ({ ...current, username: registerForm.username.trim(), password: '' }));
      showAlert(tt('注册成功，请直接登录。'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('注册失败'), { type: 'error' });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendVerificationCode = async (turnstile?: string) => {
    if (!registerForm.email.trim()) {
      showAlert(tt('请先填写邮箱地址。'), { type: 'warning' });
      return;
    }
    if (!validateTurnstile(turnstile)) return;
    setVerificationLoading(true);
    try {
      await sendNewApiVerificationCode(registerForm.email.trim(), activeEndpoint, turnstile);
      showAlert(tt('验证码已发送，请检查邮箱。'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('验证码发送失败'), { type: 'error' });
    } finally {
      setVerificationLoading(false);
    }
  };

  const handleLogout = async () => {
    setAuthLoading(true);
    try {
      await logoutNewApiUser();
      showAlert(tt('已退出登录。'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('退出登录失败'), { type: 'error' });
    } finally {
      resetWorkspaceState();
      setNeedsTwoFactor(false);
      setSession(null);
      setAuthLoading(false);
    }
  };

  const handleOnlinePay = async () => {
    if (!selectedPaymentMethod) {
      showAlert(tt('请选择支付方式。'), { type: 'warning' });
      return;
    }

    if (!topupInfo?.amount_options?.length) {
      showAlert(tt('当前未配置可选充值金额。'), { type: 'warning' });
      return;
    }

    if (!isConfiguredTopupAmount(topupAmount, topupInfo.amount_options)) {
      showAlert(tt('请选择预设充值金额。'), { type: 'warning' });
      return;
    }

    const amountValue = Number(topupAmount);

    setPaymentLoading(true);
    try {
      const { url, params } = await requestNewApiPay(amountValue, selectedPaymentMethod);
      if (!url) throw new Error(tt('支付链接为空'));
      submitPaymentForm(url, params);
      showAlert(tt('支付页面已在新窗口中拉起。支付完成后可点击刷新余额。'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('拉起支付失败'), { type: 'error' });
    } finally {
      setPaymentLoading(false);
    }
  };

  const handleSubscriptionPay = async (planId: number, paymentMethod: string) => {
    if (!planId) {
      showAlert(tt('订阅套餐配置不完整。'), { type: 'warning' });
      return;
    }

    setPaymentLoading(true);
    try {
      if (paymentMethod === 'stripe') {
        const { pay_link } = await requestNewApiSubscriptionStripePay(planId);
        if (!pay_link) throw new Error(tt('Stripe 支付链接为空'));
        window.open(pay_link, '_blank', 'noopener,noreferrer');
      } else if (paymentMethod === 'creem') {
        const { checkout_url } = await requestNewApiSubscriptionCreemPay(planId);
        if (!checkout_url) throw new Error(tt('Creem 支付链接为空'));
        window.open(checkout_url, '_blank', 'noopener,noreferrer');
      } else {
        const { url, params } = await requestNewApiSubscriptionEpayPay(planId, paymentMethod);
        if (!url) throw new Error(tt('支付链接为空'));
        submitPaymentForm(url, params);
      }

      showAlert(tt('订阅支付页面已在新窗口中拉起。'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('拉起订阅支付失败'), { type: 'error' });
    } finally {
      setPaymentLoading(false);
    }
  };

  const handleRedeemCode = async () => {
    if (!redeemCode.trim()) {
      showAlert(tt('请输入兑换码。'), { type: 'warning' });
      return;
    }
    setPaymentLoading(true);
    try {
      const quota = await redeemNewApiCode(redeemCode.trim());
      setRedeemCode('');
      await refreshProfile();
      showAlert(tt('兑换成功，到账额度：{{quota}}。', { quota: formatQuotaInUsd(quota, status) }), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('兑换失败'), { type: 'error' });
    } finally {
      setPaymentLoading(false);
    }
  };

  const handleCreateToken = async (): Promise<boolean> => {
    if (!tokenForm.name.trim()) {
      showAlert(tt('请输入令牌名称。'), { type: 'warning' });
      return false;
    }
    const creditsLimit = Number(tokenForm.creditsLimit || '0');
    if (!tokenForm.unlimitedQuota && (!Number.isFinite(creditsLimit) || creditsLimit < 0)) {
      showAlert(tt('请输入正确的额度上限。'), { type: 'warning' });
      return false;
    }
    setCreateTokenLoading(true);
    try {
      await createNewApiToken({
        name: tokenForm.name.trim(),
        unlimited_quota: tokenForm.unlimitedQuota,
        remain_quota: tokenForm.unlimitedQuota ? 0 : creditsToQuota(creditsLimit, status),
        expired_time: tokenForm.expiredAt ? Math.floor(Date.parse(tokenForm.expiredAt) / 1000) : -1,
      });
      await loadTokens(1);
      setTokenForm(createDefaultTokenForm());
      showAlert(tt('令牌已创建，可复制或设为本机默认 Key。'), { type: 'success' });
      return true;
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('创建令牌失败'), { type: 'error' });
      return false;
    } finally {
      setCreateTokenLoading(false);
    }
  };

  const handleToggleToken = async (token: NewApiToken) => {
    const nextStatus = token.status === TOKEN_STATUS_ENABLED ? TOKEN_STATUS_DISABLED : TOKEN_STATUS_ENABLED;
    setTokensLoading(true);
    try {
      await updateNewApiTokenStatus(token.id, nextStatus);
      await loadTokens(tokenPage);
      showAlert(nextStatus === TOKEN_STATUS_ENABLED ? tt('令牌已启用。') : tt('令牌已禁用。'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('更新令牌状态失败'), { type: 'error' });
    } finally {
      setTokensLoading(false);
    }
  };

  const handleDeleteToken = async (token: NewApiToken) => {
    showAlert(tt('确定删除令牌「{{name}}」吗？', { name: token.name }), {
      type: 'warning',
      showCancel: true,
      onConfirm: async () => {
        try {
          await deleteNewApiToken(token.id);
          await loadTokens(Math.max(1, tokenPage));
          showAlert(tt('令牌已删除。'), { type: 'success' });
        } catch (error) {
          showAlert(error instanceof Error ? error.message : tt('删除令牌失败'), { type: 'error' });
        }
      },
    });
  };

  const handleUseTokenInProject = useCallback(async (token: NewApiToken) => {
    try {
      const fullKey = ensureTokenKeyPrefix(await resolveTokenKey(token));
      applyProjectTokenKey(fullKey);
      showAlert(tt('已设为本机所有项目的默认 Key。返回后请确认生成，不会自动提交。'), { type: 'success' });
    } catch {
      // error already surfaced to the user
    }
  }, [applyProjectTokenKey, resolveTokenKey, showAlert]);

  const currentTab = ACCOUNT_TABS.find((item) => item.key === activeTab) || ACCOUNT_TABS[0];

  return (
    <div className="h-screen overflow-y-auto bg-[var(--bg-base)] text-[var(--text-secondary)] p-8 md:p-12 font-sans selection:bg-[var(--selection-bg)]">
      <div className="max-w-7xl mx-auto">
        <header className="mb-10 border-b border-[var(--border-subtle)] pb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-xs font-mono uppercase tracking-wide text-[var(--text-tertiary)] hover:text-[var(--text-primary)] mb-6 group">
              <ArrowLeft className="w-3 h-3 group-hover:-translate-x-1 transition-transform" /> {tt('返回')}
            </button>
            <h1 className="text-3xl font-light text-[var(--text-primary)] tracking-tight mb-2 flex items-center gap-3">
              {tt('账号中心')}
              <span className="text-[var(--text-muted)] text-lg">/</span>
              <span className="text-[var(--text-muted)] text-sm font-mono tracking-widest uppercase">Account Center</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={() => void loadStatusAndSession(activeEndpoint)} disabled={authLoading || statusLoading} className="group flex items-center gap-2 px-4 py-3 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60">
              {statusLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
              <span className="font-medium text-xs tracking-widest uppercase">{tt('刷新数据')}</span>
            </button>
            {session && (
              <button onClick={() => void handleLogout()} disabled={authLoading || statusLoading} className="group flex items-center gap-2 px-4 py-3 border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 transition-colors disabled:opacity-60">
                <Power className="w-4 h-4" />
                <span className="font-medium text-xs tracking-widest uppercase">{tt('退出登录')}</span>
              </button>
            )}
          </div>
        </header>

        {setupIntent && (
          <div className="mb-6">
            <SectionCard
              title={tt('生成前准备')}
              description={
                session
                  ? tt('设置本机默认 Key 后，返回编辑器确认生成。模型和提供商的专属 Key 优先。')
                  : tt('登录后可在“令牌”页设置本机默认 Key。')
              }
              action={session ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setActiveTab('billing')}
                    className="border border-[var(--border-primary)] px-4 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {tt('去充值')}
                  </button>
                  <button
                    onClick={() => setActiveTab('tokens')}
                    className="bg-[var(--btn-primary-bg)] px-4 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                  >
                    {tt('去令牌')}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setAuthTab('login')}
                  className="bg-[var(--btn-primary-bg)] px-4 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                >
                  {tt('先登录')}
                </button>
              )}
            >
              <div className="grid gap-4 md:grid-cols-3">
                <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
                  <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">Step 01</div>
                  <div className="mt-2 text-sm font-semibold text-[var(--text-primary)]">{session ? tt('确认余额') : tt('登录账户')}</div>
                  <div className="mt-2 text-[11px] leading-6 text-[var(--text-tertiary)]">
                    {session ? tt('当前余额：{{quota}}。如果不足，先去充值。', { quota: formatQuotaInUsd(session.user?.quota, status) }) : tt('先登录后，充值、令牌和日志页才会解锁。')}
                  </div>
                </div>
                <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
                  <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">Step 02</div>
                  <div className="mt-2 text-sm font-semibold text-[var(--text-primary)]">{tt('充值到账')}</div>
                  <div className="mt-2 text-[11px] leading-6 text-[var(--text-tertiary)]">
                    {tt('在“充值”页完成在线充值或兑换码兑换，到账后再继续下一步。')}
                  </div>
                </div>
                <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
                  <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">Step 03</div>
                  <div className="mt-2 text-sm font-semibold text-[var(--text-primary)]">{tt('创建并回填令牌')}</div>
                  <div className="mt-2 text-[11px] leading-6 text-[var(--text-tertiary)]">
                    {tt('在“令牌”页创建 Key，点击“设为本机默认”。此设置适用于本浏览器内的所有项目。')}
                  </div>
                </div>
              </div>
            </SectionCard>
          </div>
        )}

        {!session ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-full max-w-2xl">
              <AuthView
                key={`${activeEndpoint}:${authTab}:${status?.turnstile_check}:${status?.turnstile_site_key}`}
                status={status}
                statusLoading={statusLoading}
                authTab={authTab}
                setAuthTab={setAuthTab}
                needsTwoFactor={needsTwoFactor}
                authLoading={authLoading}
                verificationLoading={verificationLoading}
                loginForm={loginForm}
                setLoginForm={setLoginForm}
                registerForm={registerForm}
                setRegisterForm={setRegisterForm}
                onLogin={handleLogin}
                onVerifyTwoFactor={handleVerifyTwoFactor}
                onRegister={handleRegister}
                onSendVerificationCode={handleSendVerificationCode}
              />
            </div>
          </div>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
            <aside className="space-y-5 xl:sticky xl:top-6 xl:self-start">
              <div className={`${cardClassName} min-w-0 p-5`}>
                <div className="w-12 h-12 border border-[var(--border-secondary)] flex items-center justify-center bg-[var(--accent-bg)] text-[var(--accent-text)]"><User className="w-6 h-6" /></div>
                <div className="mt-4 break-words text-sm font-bold text-[var(--text-primary)] tracking-wide">{session.username}</div>
                <div className="mt-1 text-[11px] text-[var(--text-tertiary)] font-mono">{tt('已登录，可直接管理余额、令牌与日志')}</div>
                <div className="mt-5 grid gap-3">
                  <div className="min-w-0 border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3"><div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('余额')}</div><div className="mt-2 break-all text-2xl font-light text-[var(--text-primary)]">{formatQuotaInUsd(session.user?.quota, status)}</div></div>
                  {shouldShowSubscriptionQuotaCard && (
                    <div className="min-w-0 border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('订阅额度')}</div>
                        <span className={`inline-flex items-center border px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider ${activeSubscriptionOverview.activeCount > 0 ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-[var(--border-primary)] text-[var(--text-tertiary)]'}`}>
                          {subscriptionLoading && !topupLoaded ? tt('同步中') : activeSubscriptionOverview.activeCount > 0 ? tt('{{count}} 个生效中', { count: activeSubscriptionOverview.activeCount }) : tt('无生效')}
                        </span>
                      </div>
                      <div className="mt-2 break-all text-2xl font-light text-[var(--text-primary)]">
                        {subscriptionLoading && !topupLoaded ? (
                          <span className="inline-flex items-center gap-2 text-sm font-normal text-[var(--text-tertiary)]">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {tt('同步中')}
                          </span>
                        ) : activeSubscriptionOverview.activeCount === 0 ? (
                          '—'
                        ) : activeSubscriptionOverview.hasUnlimitedQuota ? (
                          tt('不限额')
                        ) : (
                          formatQuotaInUsd(activeSubscriptionOverview.remainingQuota, status)
                        )}
                      </div>
                      <div className="mt-2 text-[11px] font-mono leading-relaxed text-[var(--text-tertiary)]">
                        {subscriptionLoading && !topupLoaded
                          ? tt('正在同步当前订阅额度')
                          : activeSubscriptionOverview.activeCount === 0
                            ? allSubscriptions.length > 0
                              ? tt('当前没有生效订阅，可在右侧订阅套餐里续费或新购。')
                              : tt('购买套餐后，订阅额度会显示在这里。')
                            : activeSubscriptionOverview.hasUnlimitedQuota
                              ? tt('当前有 {{count}} 个生效订阅，订阅额度不限。', { count: activeSubscriptionOverview.activeCount })
                              : tt('剩余 {{remaining}} / 总额 {{total}}。', { remaining: formatQuotaInUsd(activeSubscriptionOverview.remainingQuota, status), total: formatQuotaInUsd(activeSubscriptionOverview.totalQuota, status) })}
                      </div>
                      {activeSubscriptionOverview.activeCount > 0 && activeSubscriptionOverview.nearestEndTime && (
                        <div className="mt-1 text-[11px] font-mono leading-relaxed text-[var(--text-tertiary)]">
                          {tt('最近到期：{{time}}', { time: formatDateTime(activeSubscriptionOverview.nearestEndTime) })}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="min-w-0 border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3"><div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('用户组')}</div><div className="mt-2 break-words text-sm font-medium text-[var(--text-secondary)]">{session.user?.group || tt('默认分组')}</div></div>
                </div>
              </div>
              <div className={`${cardClassName} p-3`}>
                {ACCOUNT_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.key;
                  return (
                    <button key={tab.key} onClick={() => setActiveTab(tab.key)} className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors border-l-2 ${isActive ? 'border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--text-primary)]' : 'border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}>
                      <Icon className={`mt-0.5 w-4 h-4 shrink-0 ${isActive ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'}`} />
                      <span><span className="block font-medium text-xs tracking-wider uppercase">{tt(tab.labelKey)}</span><span className={`mt-1 block text-[11px] font-mono leading-5 ${isActive ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-muted)]'}`}>{tt(tab.descriptionKey)}</span></span>
                    </button>
                  );
                })}
                {ACCOUNT_EXTERNAL_LINKS.map((link) => {
                  const Icon = link.icon;
                  return (
                    <a
                      key={link.key}
                      href={link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors border-l-2 border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      <span className="flex-1">
                        <span className="block font-medium text-xs tracking-wider uppercase">{tt(link.labelKey)}</span>
                        <span className="mt-1 block text-[11px] font-mono leading-5 text-[var(--text-muted)]">{tt(link.descriptionKey)}</span>
                      </span>
                      <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    </a>
                  );
                })}
              </div>
            </aside>

            <main className="min-w-0 space-y-6">
              <SectionCard title={tt(currentTab.labelKey)} description={tt(currentTab.descriptionKey)}>
                <div className="text-[11px] text-[var(--text-muted)] font-mono leading-relaxed">{tt('选择左侧模块，即可完成充值、密钥管理和用量查询。')}</div>
              </SectionCard>

              {activeTab === 'overview' && <OverviewPanel status={status} session={session} walletLoading={walletLoading} onRefreshProfile={refreshProfile} onTabChange={setActiveTab} />}
              {activeTab === 'billing' && <BillingPanel status={status} session={session} topupInfo={topupInfo} topupInfoLoading={topupInfoLoading} walletLoading={walletLoading} paymentLoading={paymentLoading} estimateLoading={estimateLoading} estimateError={estimateError} topupMethods={topupMethods} subscriptionPlans={subscriptionPlans} subscriptionLoading={subscriptionLoading} billingPreference={billingPreference} billingPreferenceLoading={billingPreferenceLoading} activeSubscriptions={activeSubscriptions} allSubscriptions={allSubscriptions} selectedPaymentMethod={selectedPaymentMethod} setSelectedPaymentMethod={setSelectedPaymentMethod} topupAmount={topupAmount} setTopupAmount={setTopupAmount} payableAmount={payableAmount} redeemCode={redeemCode} setRedeemCode={setRedeemCode} onOnlinePay={handleOnlinePay} onSubscriptionPay={handleSubscriptionPay} onChangeBillingPreference={handleBillingPreferenceChange} onRedeemCode={handleRedeemCode} onRefreshProfile={refreshProfile} onRefreshSubscriptions={refreshSubscriptionSelf} />}
              {activeTab === 'tokens' && <TokensPanel status={status} tokens={tokens} tokensLoading={tokensLoading} tokenPage={tokenPage} tokenTotal={tokenTotal} tokenPageSize={tokenPageSize} createTokenLoading={createTokenLoading} tokenForm={tokenForm} setTokenForm={setTokenForm} resolvedTokenKeys={resolvedTokenKeys} revealedTokenKeys={revealedTokenKeys} tokenKeyLoadingMap={tokenKeyLoadingMap} onCreateToken={handleCreateToken} onRefreshTokens={() => loadTokens(tokenPage)} onPageChange={loadTokens} onToggleToken={handleToggleToken} onDeleteToken={handleDeleteToken} onToggleTokenKeyVisibility={handleToggleTokenKeyVisibility} onCopyTokenKey={handleCopyTokenKey} onUseTokenInProject={handleUseTokenInProject} />}
              {activeTab === 'logs' && <LogsPanel status={status} logView={logView} setLogView={setLogView} logs={logs} logsLoading={logsLoading} logStats={logStats} logType={logType} setLogType={handleLogTypeChange} logStart={logStart} setLogStart={setLogStart} logEnd={logEnd} setLogEnd={setLogEnd} logTokenName={logTokenName} setLogTokenName={setLogTokenName} logModelName={logModelName} setLogModelName={setLogModelName} logPage={logPage} logPageSize={logPageSize} logTotal={logTotal} onUsageSearch={() => loadLogs(1)} onUsagePageChange={loadLogs} tasks={tasks} tasksLoading={tasksLoading} taskStart={taskStart} setTaskStart={setTaskStart} taskEnd={taskEnd} setTaskEnd={setTaskEnd} taskTaskId={taskTaskId} setTaskTaskId={setTaskTaskId} taskStatus={taskStatus} setTaskStatus={setTaskStatus} taskPlatform={taskPlatform} setTaskPlatform={setTaskPlatform} taskPage={taskPage} taskPageSize={taskPageSize} taskTotal={taskTotal} onTaskSearch={() => loadTasks(1)} onTaskPageChange={loadTasks} />}
            </main>
          </div>
        )}
      </div>
    </div>
  );
};

export default NewApiConsole;
