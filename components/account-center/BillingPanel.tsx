import React, { useMemo } from 'react';
import { ChevronDown, CreditCard, ExternalLink, Loader2, RefreshCcw } from 'lucide-react';
import {
  NewApiPayMethod,
  NewApiSession,
  NewApiStatus,
  NewApiSubscriptionPlan,
  NewApiSubscriptionPlanItem,
  NewApiSubscriptionSummary,
  NewApiTopupInfo,
} from '../../services/newApiService';
import i18n from '../../locales';
import { formatPayableAmount, formatQuotaInUsd, getQuotaPerUnit } from './utils';
import { EmptyState, SectionCard, StatCard } from './ui';

const tt = (key: string, options?: Record<string, unknown>) => i18n.t(`accountCenter:${key}`, { defaultValue: key, ...options });

const formatPaymentMethodName = (method: Pick<NewApiPayMethod, 'type' | 'name'>) => {
  const normalizedType = String(method.type || '').trim().toLowerCase();
  const normalizedName = String(method.name || '').trim();

  const typeKeyMap: Record<string, string> = {
    alipay: '支付宝',
    wxpay: '微信支付',
    wechat: '微信支付',
    wechatpay: '微信支付',
    qqpay: 'QQ 支付',
    unionpay: '银联',
    card: '银行卡',
    bankcard: '银行卡',
  };

  const resolvedKey = typeKeyMap[normalizedType] || normalizedName;
  return tt(resolvedKey || method.type || method.name || '支付方式');
};

interface BillingPanelProps {
  status: NewApiStatus | null;
  session: NewApiSession;
  topupInfo: NewApiTopupInfo | null;
  topupInfoLoading: boolean;
  walletLoading: boolean;
  paymentLoading: boolean;
  estimateLoading: boolean;
  estimateError: string | null;
  topupMethods: NewApiPayMethod[];
  subscriptionPlans: NewApiSubscriptionPlanItem[];
  subscriptionLoading: boolean;
  billingPreference: string;
  billingPreferenceLoading: boolean;
  activeSubscriptions: NewApiSubscriptionSummary[];
  allSubscriptions: NewApiSubscriptionSummary[];
  selectedPaymentMethod: string;
  setSelectedPaymentMethod: React.Dispatch<React.SetStateAction<string>>;
  topupAmount: string;
  setTopupAmount: React.Dispatch<React.SetStateAction<string>>;
  payableAmount: number | null;
  redeemCode: string;
  setRedeemCode: React.Dispatch<React.SetStateAction<string>>;
  onOnlinePay: () => Promise<void>;
  onSubscriptionPay: (planId: number, paymentMethod: string) => Promise<void>;
  onChangeBillingPreference: (value: string) => Promise<void>;
  onRedeemCode: () => Promise<void>;
  onRefreshProfile: () => Promise<void>;
  onRefreshSubscriptions: () => Promise<unknown>;
}

const normalizeDisplayAmount = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2));

const RMB_PER_USD_BENCHMARK = 7;

const formatRmbAmount = (value: number | null | undefined) => {
  if (!Number.isFinite(Number(value)) || Number(value) <= 0) return tt('待配置');
  return `¥${normalizeDisplayAmount(Number(value))}`;
};

const getPlanCurrentRmbPrice = (plan: NewApiSubscriptionPlan | undefined) => {
  const value = Number(plan?.price_amount ?? 0);
  return Number.isFinite(value) && value > 0 ? value : null;
};

const getPlanQuotaUsd = (plan: NewApiSubscriptionPlan | undefined, status: NewApiStatus | null) => {
  const totalAmount = Number(plan?.total_amount ?? 0);
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) return null;

  const quotaPerUnit = getQuotaPerUnit(status);
  const usdQuota = totalAmount / quotaPerUnit;
  return Number.isFinite(usdQuota) && usdQuota > 0 ? usdQuota : null;
};

const formatUsdQuotaValue = (quota: number | undefined, status: NewApiStatus | null) => {
  const value = Number(quota ?? 0);
  if (!Number.isFinite(value) || value <= 0) return '$0';
  const quotaPerUnit = getQuotaPerUnit(status);
  return `$${normalizeDisplayAmount(value / quotaPerUnit)}`;
};

const formatPlanQuotaSummary = (plan: NewApiSubscriptionPlan | undefined, status: NewApiStatus | null) => {
  const usdQuota = getPlanQuotaUsd(plan, status);
  if (usdQuota === null) return tt('不限');
  return `$${normalizeDisplayAmount(usdQuota)} ${tt('美金额度')}`;
};

const getPlanOriginalRmbPrice = (plan: NewApiSubscriptionPlan | undefined, status: NewApiStatus | null) => {
  const usdQuota = getPlanQuotaUsd(plan, status);
  if (usdQuota === null) return null;
  return usdQuota * RMB_PER_USD_BENCHMARK;
};

const getPlanDiscountText = (plan: NewApiSubscriptionPlan | undefined, status: NewApiStatus | null) => {
  const currentRmbPrice = getPlanCurrentRmbPrice(plan);
  const originalRmbPrice = getPlanOriginalRmbPrice(plan, status);
  if (currentRmbPrice === null || originalRmbPrice === null || originalRmbPrice <= 0) return null;

  const discount = (currentRmbPrice / originalRmbPrice) * 10;
  return `${discount.toFixed(1)} ${tt('折')}`;
};

const getTopupDiscountValue = (discountMap: Record<string, number> | undefined, amount: number | string) => {
  if (!discountMap) return null;

  const numericAmount = Number(String(amount).trim());
  if (!Number.isFinite(numericAmount)) return null;

  const candidateKeys = Array.from(new Set([
    String(amount).trim(),
    String(numericAmount),
    normalizeDisplayAmount(numericAmount),
  ])).filter(Boolean);

  for (const key of candidateKeys) {
    const value = discountMap[key];
    if (value === undefined || value === null) continue;
    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : null;
  }

  const matchedEntry = Object.entries(discountMap).find(([key]) => Number(key) === numericAmount);
  if (!matchedEntry) return null;

  const numericValue = Number(matchedEntry[1]);
  return Number.isFinite(numericValue) ? numericValue : null;
};

const formatTopupDiscountLabel = (discount: number | null) => {
  if (discount === null) return null;

  const value = Number(discount);
  if (!Number.isFinite(value) || value <= 0) return null;

  let foldValue = 0;
  if (value <= 1) {
    foldValue = value * 10;
  } else if (value <= 10) {
    foldValue = value;
  } else if (value <= 100) {
    foldValue = value / 10;
  } else {
    return null;
  }

  if (!Number.isFinite(foldValue) || foldValue <= 0 || Math.abs(foldValue - 10) < 0.0001) return null;
  return `${normalizeDisplayAmount(Number(foldValue.toFixed(2)))}${tt('折')}`;
};

const formatSubscriptionPrice = (plan: NewApiSubscriptionPlan | undefined, status: NewApiStatus | null) => {
  return formatRmbAmount(getPlanCurrentRmbPrice(plan));
};

const formatSubscriptionDuration = (plan: NewApiSubscriptionPlan | undefined) => {
  const unit = plan?.duration_unit || 'month';
  const value = Number(plan?.duration_value || 1);
  const unitLabels: Record<string, string> = {
    year: tt('年'),
    month: tt('个月'),
    day: tt('天'),
    hour: tt('小时'),
    custom: tt('自定义'),
  };

  if (unit === 'custom') {
    const seconds = Number(plan?.custom_seconds || 0);
    if (seconds >= 86400) return `${Math.floor(seconds / 86400)} ${tt('天')}`;
    if (seconds >= 3600) return `${Math.floor(seconds / 3600)} ${tt('小时')}`;
    return `${seconds} ${tt('秒')}`;
  }

  return `${value} ${unitLabels[unit] || unit}`;
};

const formatSubscriptionResetPeriod = (plan: NewApiSubscriptionPlan | undefined) => {
  const period = plan?.quota_reset_period || 'never';
  if (period === 'never') return tt('不重置');
  if (period === 'daily') return tt('每天');
  if (period === 'weekly') return tt('每周');
  if (period === 'monthly') return tt('每月');
  if (period === 'custom') {
    const seconds = Number(plan?.quota_reset_custom_seconds || 0);
    if (seconds >= 86400) return `${Math.floor(seconds / 86400)} ${tt('天')}`;
    if (seconds >= 3600) return `${Math.floor(seconds / 3600)} ${tt('小时')}`;
    if (seconds >= 60) return `${Math.floor(seconds / 60)} ${tt('分钟')}`;
    return `${seconds} ${tt('秒')}`;
  }
  return tt('不重置');
};

const formatPlanLimit = (limit: number | undefined) => {
  const value = Number(limit ?? 0);
  return Number.isFinite(value) && value > 0 ? tt('每月限购 {{value}}', { value }) : null;
};

const formatBillingPreference = (value: string) => {
  switch (value) {
    case 'subscription_first':
      return tt('优先订阅');
    case 'subscription_only':
      return tt('仅用订阅');
    case 'wallet_only':
      return tt('仅用钱包');
    case 'wallet_first':
    default:
      return tt('优先钱包');
  }
};

const isSubscriptionPreference = (value: string) => value === 'subscription_first' || value === 'subscription_only';

const formatSubscriptionStatus = (status: string | undefined, isExpired: boolean) => {
  if (status === 'cancelled') return tt('已作废');
  if (status === 'active' && !isExpired) return tt('生效');
  return tt('已过期');
};

const formatSubscriptionEndPrefix = (status: string | undefined, isExpired: boolean) => {
  if (status === 'cancelled') return tt('作废于');
  if (status === 'active' && !isExpired) return tt('至');
  return tt('过期于');
};

const getRemainingDays = (subscription: NewApiSubscriptionSummary) => {
  const endTime = Number(subscription.subscription?.end_time || 0);
  if (!endTime) return 0;
  const now = Date.now() / 1000;
  return Math.max(0, Math.ceil((endTime - now) / 86400));
};

const getUsagePercent = (subscription: NewApiSubscriptionSummary) => {
  const total = Number(subscription.subscription?.amount_total || 0);
  const used = Number(subscription.subscription?.amount_used || 0);
  if (total <= 0) return 0;
  return Math.round((used / total) * 100);
};

const formatSubscriptionTime = (timestamp?: number) => {
  if (!timestamp) return '—';
  return new Date(timestamp * 1000).toLocaleString('zh-CN', { hour12: false });
};

const StatusPill: React.FC<{ active?: boolean; children: React.ReactNode }> = ({ active = false, children }) => (
  <span className={`inline-flex items-center border px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider ${active ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]' : 'border-[var(--border-primary)] text-[var(--text-tertiary)]'}`}>
    {children}
  </span>
);

export const BillingPanel: React.FC<BillingPanelProps> = ({
  status,
  session,
  topupInfo,
  topupInfoLoading,
  walletLoading,
  paymentLoading,
  estimateLoading,
  estimateError,
  topupMethods,
  subscriptionPlans,
  subscriptionLoading,
  billingPreference,
  billingPreferenceLoading,
  activeSubscriptions,
  allSubscriptions,
  selectedPaymentMethod,
  setSelectedPaymentMethod,
  topupAmount,
  setTopupAmount,
  payableAmount,
  redeemCode,
  setRedeemCode,
  onOnlinePay,
  onSubscriptionPay,
  onChangeBillingPreference,
  onRedeemCode,
  onRefreshProfile,
  onRefreshSubscriptions,
}) => {
  const amountOptions = topupInfo?.amount_options ?? [];
  const normalizedTopupAmount = topupAmount.trim();
  const normalizedTopupAmountValue = Number(normalizedTopupAmount);
  const estimatedOriginalTopupPrice = Number.isFinite(normalizedTopupAmountValue) && normalizedTopupAmountValue > 0
    ? normalizedTopupAmountValue * RMB_PER_USD_BENCHMARK
    : null;
  const topupDiscountMap = topupInfo?.discount;
  const selectedTopupDiscountLabel = formatTopupDiscountLabel(getTopupDiscountValue(topupDiscountMap, normalizedTopupAmount));
  const onlineTopupMethods = (topupInfo?.enable_online_topup === false ? [] : topupMethods).filter((method) => !['stripe', 'creem'].includes(method.type));
  const walletPayMethods = topupInfo?.enable_online_topup ? onlineTopupMethods : [];
  const hasPaymentMethod = onlineTopupMethods.length > 0;
  const hasConfiguredTopupAmounts = amountOptions.length > 0;
  const hasSelectedConfiguredTopupAmount = Number.isFinite(normalizedTopupAmountValue)
    && amountOptions.some((amount) => Number(amount) === normalizedTopupAmountValue);
  const hasSubscriptionPlans = subscriptionPlans.length > 0;
  const hasAnySubscription = allSubscriptions.length > 0;
  const hasActiveSubscription = activeSubscriptions.length > 0;
  const disableSubscriptionPreference = !hasActiveSubscription;
  const shouldFallbackToWallet = disableSubscriptionPreference && isSubscriptionPreference(billingPreference);
  const displayedBillingPreference = shouldFallbackToWallet ? 'wallet_first' : billingPreference;
  const subscriptionPreferenceOptions = [
    {
      value: 'subscription_first',
      label: disableSubscriptionPreference ? tt('优先订阅（无生效）') : tt('优先订阅'),
      disabled: disableSubscriptionPreference,
    },
    { value: 'wallet_first', label: tt('优先钱包') },
    {
      value: 'subscription_only',
      label: disableSubscriptionPreference ? tt('仅用订阅（无生效）') : tt('仅用订阅'),
      disabled: disableSubscriptionPreference,
    },
    { value: 'wallet_only', label: tt('仅用钱包') },
  ];

  const paymentMethodTypes = new Set(topupMethods.map((method) => method.type));
  if (topupInfo?.enable_stripe_topup && subscriptionPlans.some((item) => item.plan?.stripe_price_id)) {
    paymentMethodTypes.add('stripe');
  }
  if (topupInfo?.enable_creem_topup && subscriptionPlans.some((item) => item.plan?.creem_product_id)) {
    paymentMethodTypes.add('creem');
  }

  const planTitleMap = useMemo(() => {
    const map = new Map<number, string>();
    subscriptionPlans.forEach((item) => {
      if (item.plan?.id) {
        map.set(item.plan.id, item.plan.title || '');
      }
    });
    return map;
  }, [subscriptionPlans]);

  const planPurchaseCountMap = useMemo(() => {
    const map = new Map<number, number>();
    allSubscriptions.forEach((item) => {
      const planId = item.subscription?.plan_id;
      if (!planId) return;
      map.set(planId, (map.get(planId) || 0) + 1);
    });
    return map;
  }, [allSubscriptions]);

  return (
    <div className="space-y-6">
      <SectionCard
        title={tt('充值与余额')}
        description={tt('选择充值、订阅或兑换码，支付后可刷新余额。')}
        action={(
          <button
            onClick={() => void onRefreshProfile()}
            disabled={walletLoading}
            className="flex items-center gap-2 px-4 py-3 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60"
          >
            {walletLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
            <span className="font-medium text-xs tracking-widest uppercase">{tt('刷新余额')}</span>
          </button>
        )}
      >
        <div className="grid gap-4 md:grid-cols-3">
          <StatCard label={tt('当前余额')} value={formatQuotaInUsd(session.user?.quota, status)} hint={tt('支付完成后可在这里立即确认到账')} />
          <StatCard label={tt('累计消耗')} value={formatQuotaInUsd(session.user?.used_quota, status)} hint={tt('帮助你判断近期使用强度')} />
          <StatCard label={tt('支付方式')} value={paymentMethodTypes.size || 0} hint={topupInfoLoading || subscriptionLoading ? tt('正在同步支付渠道') : tt('当前可选支付渠道数量')} />
        </div>
      </SectionCard>

      {(subscriptionLoading || hasSubscriptionPlans || hasAnySubscription) && (
        <SectionCard title={tt('订阅套餐')} description={tt('这里用于购买套餐、查看当前订阅和调整扣费顺序；当前订阅额度已同步展示到左侧余额下方。')}>
          {subscriptionLoading ? (
            <div className="flex min-h-[220px] items-center justify-center text-[var(--text-tertiary)]">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-base font-semibold text-[var(--text-primary)]">{tt('我的订阅')}</div>
                    {activeSubscriptions.length > 0 ? <StatusPill active>{tt('{{count}} 个生效中', { count: activeSubscriptions.length })}</StatusPill> : <StatusPill>{tt('无生效')}</StatusPill>}
                    {allSubscriptions.length > activeSubscriptions.length && <StatusPill>{tt('{{count}} 个已过期', { count: allSubscriptions.length - activeSubscriptions.length })}</StatusPill>}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative min-w-[148px]">
                      <select
                        value={displayedBillingPreference}
                        onChange={(event) => void onChangeBillingPreference(event.target.value)}
                        disabled={billingPreferenceLoading}
                        className="h-10 w-full appearance-none border border-[var(--border-primary)] bg-[var(--bg-primary)] pl-4 pr-10 text-sm text-[var(--text-primary)] outline-none transition-colors hover:border-[var(--border-secondary)] focus:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {subscriptionPreferenceOptions.map((option) => (
                          <option key={option.value} value={option.value} disabled={option.disabled}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      {billingPreferenceLoading ? (
                        <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--text-tertiary)]" />
                      ) : (
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
                      )}
                    </div>
                    <button
                      onClick={() => void onRefreshSubscriptions()}
                      disabled={subscriptionLoading || billingPreferenceLoading}
                      className="flex items-center gap-2 border border-[var(--border-primary)] px-3 py-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60"
                    >
                      <RefreshCcw className={`w-4 h-4 ${subscriptionLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {shouldFallbackToWallet && (
                  <div className="mt-3 text-xs leading-6 text-[var(--text-tertiary)]">
                    {tt('已保存偏好为“{{value}}”，当前无生效订阅，将自动使用钱包。', { value: formatBillingPreference(billingPreference) })}
                  </div>
                )}

                {hasAnySubscription ? (
                  <div className="mt-4 space-y-4 border-t border-[var(--border-primary)] pt-4">
                    {allSubscriptions.map((item, index) => {
                      const subscription = item.subscription;
                      const totalAmount = Number(subscription?.amount_total || 0);
                      const usedAmount = Number(subscription?.amount_used || 0);
                      const remainAmount = totalAmount > 0 ? Math.max(0, totalAmount - usedAmount) : 0;
                      const isExpired = Number(subscription?.end_time || 0) < Date.now() / 1000;
                      const isActive = subscription?.status === 'active' && !isExpired;
                      const title = subscription?.plan_id ? planTitleMap.get(subscription.plan_id) : '';

                      return (
                        <div key={subscription?.id || index} className={index > 0 ? 'border-t border-[var(--border-primary)] pt-4' : ''}>
                          <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
                              <span className="font-medium text-[var(--text-primary)]">{title ? tt('{{title}} · 订阅 #{{id}}', { title, id: subscription?.id }) : tt('订阅 #{{id}}', { id: subscription?.id })}</span>
                              <StatusPill active={isActive}>{formatSubscriptionStatus(subscription?.status, isExpired)}</StatusPill>
                            </div>
                            {isActive && <span className="text-[var(--text-tertiary)]">{tt('剩余 {{days}} 天', { days: getRemainingDays(item) })}</span>}
                          </div>

                          <div className="mt-2 text-sm text-[var(--text-tertiary)]">
                            {formatSubscriptionEndPrefix(subscription?.status, isExpired)} {formatSubscriptionTime(subscription?.end_time)}
                          </div>

                          <div className="mt-2 text-sm text-[var(--text-tertiary)]">
                            {tt('总额度:')}{' '}
                            {totalAmount > 0 ? (
                              <>
                                {tt('{{used}}/{{total}} · 剩余 {{remain}} 美金额度', { used: formatUsdQuotaValue(usedAmount, status), total: formatUsdQuotaValue(totalAmount, status), remain: formatUsdQuotaValue(remainAmount, status) })}
                                <span className="ml-2">{tt('已用 {{percent}}%', { percent: getUsagePercent(item) })}</span>
                              </>
                            ) : tt('不限')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-4 text-sm text-[var(--text-tertiary)]">{tt('当前没有生效订阅，购买套餐后额度会显示在左侧余额下方。')}</div>
                )}
              </div>

              {hasSubscriptionPlans ? (
                <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                  {subscriptionPlans.map((item, index) => {
                    const plan = item.plan;
                    if (!plan?.id) return null;

                    const limit = Number(plan.max_purchase_per_user || 0);
                    const count = planPurchaseCountMap.get(plan.id) || 0;
                    const reachedLimit = limit > 0 && count >= limit;
                    const isRecommended = index === 0 && subscriptionPlans.length > 1;
                    const resetText = formatSubscriptionResetPeriod(plan);
                    const originalRmbPrice = getPlanOriginalRmbPrice(plan, status);
                    const discountText = getPlanDiscountText(plan, status);
                    const availableMethods = [
                      ...(plan.stripe_price_id && topupInfo?.enable_stripe_topup ? [{ key: 'stripe', label: 'Stripe' }] : []),
                      ...(plan.creem_product_id && topupInfo?.enable_creem_topup ? [{ key: 'creem', label: 'Creem' }] : []),
                      ...walletPayMethods.map((method) => ({ key: method.type, label: formatPaymentMethodName(method) })),
                    ];
                    const planBenefits = [
                      tt('有效期: {{value}}', { value: formatSubscriptionDuration(plan) }),
                      ...(resetText !== tt('不重置') ? [tt('额度重置: {{value}}', { value: resetText })] : []),
                      tt('总额度: {{value}}', { value: formatPlanQuotaSummary(plan, status) }),
                      ...(formatPlanLimit(plan.max_purchase_per_user) ? [formatPlanLimit(plan.max_purchase_per_user) as string] : []),
                      ...(plan.upgrade_group ? [tt('升级分组: {{value}}', { value: plan.upgrade_group })] : []),
                    ];

                    return (
                      <div key={plan.id} className={`flex h-full flex-col border bg-[var(--bg-secondary)] p-5 ${isRecommended ? 'border-[var(--accent)] shadow-[0_0_0_1px_rgba(99,102,241,0.35)]' : 'border-[var(--border-primary)]'}`}>
                        <div className="min-h-[72px]">
                          <div className="flex flex-wrap items-center gap-2">
                            {isRecommended && <span className="bg-[var(--accent-bg)] px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider text-[var(--accent-text)]">{tt('推荐')}</span>}
                            <div className="text-2xl font-semibold leading-tight text-[var(--text-primary)] break-words">{plan.title || tt('订阅套餐')}</div>
                          </div>
                          {plan.subtitle && <div className="mt-2 line-clamp-2 text-sm leading-6 text-[var(--text-tertiary)]">{plan.subtitle}</div>}
                        </div>

                        <div className="mt-6 text-4xl font-semibold text-[var(--text-primary)]">{formatSubscriptionPrice(plan, status)}</div>
                        {(originalRmbPrice !== null || discountText) && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--text-tertiary)]">
                            {originalRmbPrice !== null && <span className="line-through">{tt('原价 {{value}}', { value: formatRmbAmount(originalRmbPrice) })}</span>}
                            {discountText && <span className="border border-[var(--success-border)] bg-[var(--success-bg)] px-2 py-0.5 text-[11px] font-mono text-[var(--success-text)]">{discountText}</span>}
                            <span>{tt('按 $1=¥{{value}} 计算', { value: RMB_PER_USD_BENCHMARK })}</span>
                          </div>
                        )}

                        <div className="mt-5 space-y-2 text-sm text-[var(--text-secondary)]">
                          {planBenefits.map((benefit) => (
                            <div key={benefit} className="flex items-start gap-2">
                              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-tertiary)]" />
                              <span>{benefit}</span>
                            </div>
                          ))}
                        </div>

                        <div className="mt-6 border-t border-[var(--border-primary)] pt-4">
                          {availableMethods.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {availableMethods.map((method) => (
                                <button
                                  key={`${plan.id}-${method.key}`}
                                  onClick={() => void onSubscriptionPay(plan.id, method.key)}
                                  disabled={paymentLoading || reachedLimit}
                                  className="flex items-center gap-2 border border-[var(--border-primary)] px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60"
                                >
                                  {paymentLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ExternalLink className="w-4 h-4" />}
                                  {reachedLimit ? tt('已达上限') : `${method.label}`}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div className="text-sm text-[var(--text-tertiary)]">{tt('当前套餐暂未配置可用支付渠道。')}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : !hasAnySubscription ? (
                <EmptyState title={tt('当前没有可购买订阅套餐')} description={tt('如果你已经在 new-api 后端配置了订阅商品，请确认当前账号具备查看套餐的权限。')} />
              ) : null}
            </div>
          )}
        </SectionCard>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.08fr_0.92fr]">
        <SectionCard title={tt('在线充值')} description={tt('金额会自动预估，无需额外点击计算，适合直接给钱包补充额度。')}>
          {topupInfoLoading ? (
            <div className="flex min-h-[240px] items-center justify-center text-[var(--text-tertiary)]">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : !hasPaymentMethod ? (
            <EmptyState title={tt('当前没有可用钱包充值方式')} description={tt('如果你使用的是自建 new-api 实例，请先在后端配置在线支付渠道；订阅套餐和兑换码仍可在本页继续处理。')} />
          ) : (
            <div className="space-y-5">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {onlineTopupMethods.map((method) => (
                  <button
                    key={method.type}
                    onClick={() => setSelectedPaymentMethod(method.type)}
                    className={`border px-4 py-4 text-left transition-colors ${selectedPaymentMethod === method.type ? 'border-[var(--accent)] bg-[var(--accent-bg)]' : 'border-[var(--border-primary)] bg-[var(--bg-secondary)] hover:border-[var(--border-secondary)] hover:bg-[var(--bg-hover)]'}`}
                  >
                    <div className="font-semibold">{formatPaymentMethodName(method)}</div>
                    <div className="mt-1 text-xs text-[var(--text-tertiary)]">{method.type}</div>
                    {method.min_topup && <div className="mt-3 text-xs text-[var(--text-tertiary)]">{tt('最低充值：{{value}}', { value: method.min_topup })}</div>}
                  </button>
                ))}
              </div>

              {amountOptions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {amountOptions.map((amount) => {
                    const isSelected = Number.isFinite(normalizedTopupAmountValue) && Number(amount) === normalizedTopupAmountValue;
                    const discountLabel = formatTopupDiscountLabel(getTopupDiscountValue(topupDiscountMap, amount));

                    return (
                      <button
                        key={amount}
                        onClick={() => setTopupAmount(String(amount))}
                        className={`inline-flex min-h-[52px] min-w-[68px] flex-col items-center justify-center border px-3 py-2 text-sm transition-colors ${isSelected ? 'border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--accent-text)]' : 'border-[var(--border-primary)] text-[var(--text-secondary)] hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)]'}`}
                      >
                        <span className="leading-none">{`${normalizeDisplayAmount(amount)}$`}</span>
                        {discountLabel && (
                          <span className={`mt-1 text-[11px] leading-none ${isSelected ? 'opacity-80' : 'text-[var(--text-tertiary)]'}`}>
                            {discountLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {!hasConfiguredTopupAmounts && (
                <div className="text-sm text-[var(--text-tertiary)]">{tt('当前未配置可选充值金额，请联系管理员补充配置。')}</div>
              )}

              <div className="flex">
                <button
                  onClick={() => void onOnlinePay()}
                  disabled={paymentLoading || !hasPaymentMethod || !hasSelectedConfiguredTopupAmount}
                  className="flex w-full items-center justify-center gap-2 px-4 py-3 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] transition-colors text-xs font-bold uppercase tracking-widest disabled:opacity-60"
                >
                  {paymentLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                  {tt('立即支付')}
                </button>
              </div>

              {selectedTopupDiscountLabel && (
                <div className="text-xs text-[var(--text-tertiary)]">
                  {tt('当前充值金额享 {{discount}} 优惠。', { discount: selectedTopupDiscountLabel })}
                </div>
              )}

              <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-4">
                <div className="flex items-center gap-2 text-sm text-[var(--text-tertiary)]">
                  <span>{tt('预估支付金额')}</span>
                  {estimateLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                </div>
                <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-2">
                  {!estimateLoading && estimatedOriginalTopupPrice !== null && (
                    <span className="text-sm text-[var(--text-tertiary)] line-through">
                      {tt('原价 {{value}}', { value: formatRmbAmount(estimatedOriginalTopupPrice) })}
                    </span>
                  )}
                  <div className="text-2xl font-semibold text-[var(--text-primary)]">{estimateLoading ? tt('自动计算中…') : formatPayableAmount(payableAmount, status)}</div>
                </div>
                {estimateError && (
                  <div className="mt-2 text-sm text-[var(--text-tertiary)] leading-6">
                    {estimateError}
                  </div>
                )}
              </div>
            </div>
          )}
        </SectionCard>

        <div className="space-y-6">
          <SectionCard
            title={tt('兑换码')}
            description={tt('适合运营活动、手动发放额度，或从官方兑换码页购买后回到这里兑换。')}
            action={status?.top_up_link ? (
              <a
                href={status.top_up_link}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 px-4 py-3 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                <span className="font-medium text-xs tracking-widest uppercase">{tt('购买兑换码')}</span>
              </a>
            ) : undefined}
          >
            <div className="space-y-3">
              <input
                value={redeemCode}
                onChange={(event) => setRedeemCode(event.target.value)}
                placeholder={tt('输入兑换码')}
                className="w-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3 outline-none transition-colors focus:border-[var(--accent)]"
              />
              <button
                onClick={() => void onRedeemCode()}
                disabled={paymentLoading}
                className="flex w-full items-center justify-center gap-2 px-4 py-3 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60"
              >
                {paymentLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                <span className="font-bold text-xs tracking-widest uppercase">{tt('立即兑换')}</span>
              </button>
            </div>
          </SectionCard>

          <SectionCard title={tt('使用提示')} description={tt('按下面步骤完成在线充值或兑换码兑换，金额会自动更新。')}>
            <ul className="space-y-3 text-xs leading-relaxed text-[var(--text-tertiary)]">
                <li>- {tt('在线充值：先选择支付方式，再选择预设充值金额，确认无误后点击“立即支付”。')}</li>
                <li>- {tt('金额说明：切换充值金额后，下方“预估支付金额”会自动计算，无需额外操作。')}</li>
              <li>- {tt('兑换码使用：已有兑换码时，直接在右上方输入兑换码并点击“立即兑换”。')}</li>
              <li>- {tt('购买兑换码：如果还没有兑换码，可先点击“购买兑换码”，购买完成后返回此处兑换到账。')}</li>
              {topupInfo?.min_topup !== undefined && <li>- {tt('当前最小充值数量：{{value}}', { value: topupInfo.min_topup })}</li>}
            </ul>
          </SectionCard>
        </div>
      </div>
    </div>
  );
};
