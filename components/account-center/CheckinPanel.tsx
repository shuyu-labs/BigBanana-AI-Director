import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Gift, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAlert } from '../GlobalAlert';
import { checkInNewApi, getNewApiCheckinStatus, NewApiCheckinRecord, NewApiCheckinStatus, NewApiStatus } from '../../services/newApiService';
import { formatQuota } from './utils';
import { SectionCard } from './ui';
import { TurnstileWidget } from './TurnstileWidget';

interface CheckinPanelProps {
  status: NewApiStatus | null;
  onRefreshProfile: () => Promise<void>;
}

interface CalendarCell {
  dateKey: string;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const EMPTY_CHECKIN_DATA: NewApiCheckinStatus = {
  enabled: false,
  min_quota: 0,
  max_quota: 0,
  stats: {
    checked_in_today: false,
    total_checkins: 0,
    total_quota: 0,
    checkin_count: 0,
    records: [],
  },
};

const formatMonthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

const formatDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const parseMonthKey = (monthKey: string) => {
  const [yearText, monthText] = monthKey.split('-');
  const year = Number.parseInt(yearText, 10);
  const month = Number.parseInt(monthText, 10);
  return new Date(year, Math.max(0, month - 1), 1);
};

const shiftMonth = (monthKey: string, offset: number) => {
  const next = parseMonthKey(monthKey);
  next.setMonth(next.getMonth() + offset);
  return formatMonthKey(next);
};

const buildCalendarCells = (monthKey: string): CalendarCell[] => {
  const currentMonthDate = parseMonthKey(monthKey);
  const currentMonth = currentMonthDate.getMonth();
  const firstDay = new Date(currentMonthDate.getFullYear(), currentMonth, 1);
  const startDate = new Date(firstDay);
  startDate.setDate(firstDay.getDate() - firstDay.getDay());
  const todayKey = formatDateKey(new Date());

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + index);
    const dateKey = formatDateKey(date);
    return {
      dateKey,
      day: date.getDate(),
      inCurrentMonth: date.getMonth() === currentMonth,
      isToday: dateKey === todayKey,
    };
  });
};

const normalizeCheckinData = (value: NewApiCheckinStatus | null | undefined): NewApiCheckinStatus => {
  const stats = value?.stats;
  return {
    enabled: value?.enabled ?? false,
    min_quota: Number(value?.min_quota ?? 0),
    max_quota: Number(value?.max_quota ?? 0),
    stats: {
      checked_in_today: Boolean(stats?.checked_in_today),
      total_checkins: Number(stats?.total_checkins ?? 0),
      total_quota: Number(stats?.total_quota ?? 0),
      checkin_count: Number(stats?.checkin_count ?? 0),
      records: Array.isArray(stats?.records) ? stats?.records : [],
    },
  };
};

export const CheckinPanel: React.FC<CheckinPanelProps> = ({ status, onRefreshProfile }) => {
  const { t, i18n } = useTranslation('accountCenter');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const { showAlert } = useAlert();
  const [loading, setLoading] = useState(false);
  const [checkinLoading, setCheckinLoading] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean | null>(null);
  const [currentMonth, setCurrentMonth] = useState(() => formatMonthKey(new Date()));
  const [checkinData, setCheckinData] = useState<NewApiCheckinStatus>(EMPTY_CHECKIN_DATA);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const records = checkinData.stats?.records || [];
  const checkedInToday = Boolean(checkinData.stats?.checked_in_today);
  const turnstileRequired = Boolean(status?.turnstile_check);

  const checkinRecordsMap = useMemo(() => {
    return records.reduce<Record<string, number>>((map, record: NewApiCheckinRecord) => {
      if (record?.checkin_date) {
        map[record.checkin_date] = Number(record.quota_awarded || 0);
      }
      return map;
    }, {});
  }, [records]);

  const monthlyQuota = useMemo(() => {
    return records.reduce((total, record) => total + Number(record.quota_awarded || 0), 0);
  }, [records]);

  const calendarCells = useMemo(() => buildCalendarCells(currentMonth), [currentMonth]);

  const monthLabel = useMemo(() => {
    return parseMonthKey(currentMonth).toLocaleDateString(i18n.language === 'en' ? 'en-US' : 'zh-CN', {
      year: 'numeric',
      month: 'long',
    });
  }, [currentMonth, i18n.language]);

  const summaryText = useMemo(() => {
    if (!initialLoaded) {
      return tt('正在同步签到状态...');
    }
    if (checkedInToday) {
      return tt('今日已签到，累计签到 {{count}} 天。', { count: checkinData.stats?.total_checkins || 0 });
    }
    return tt('每日签到可获得随机额度奖励，到账后会直接加到余额里。');
  }, [checkedInToday, checkinData.stats?.total_checkins, initialLoaded, tt]);

  const fetchCheckinStatus = useCallback(async (month: string) => {
    const isFirstLoad = !initialLoaded;
    setLoading(true);
    try {
      const data = normalizeCheckinData(await getNewApiCheckinStatus(month));
      setCheckinData(data);
      if (isFirstLoad) {
        setIsCollapsed(Boolean(data.stats?.checked_in_today));
        setInitialLoaded(true);
      }
      return data;
    } catch (error) {
      if (isFirstLoad) {
        setIsCollapsed(false);
        setInitialLoaded(true);
      }
      showAlert(error instanceof Error ? error.message : tt('获取签到状态失败'), { type: 'error' });
      return EMPTY_CHECKIN_DATA;
    } finally {
      setLoading(false);
    }
  }, [initialLoaded, showAlert]);

  useEffect(() => {
    if (!status?.checkin_enabled) {
      return;
    }
    void fetchCheckinStatus(currentMonth);
  }, [currentMonth, fetchCheckinStatus, status?.checkin_enabled]);

  const handleCheckin = useCallback(async () => {
    if (turnstileRequired && !turnstileToken) {
      showAlert(tt('请先完成人机验证。'), { type: 'warning' });
      return;
    }

    const token = turnstileRequired ? turnstileToken : undefined;
    setTurnstileToken('');
    setCheckinLoading(true);
    try {
      const result = await checkInNewApi(token);
      const signedMonth = formatMonthKey(new Date());
      showAlert(tt('签到成功，获得 {{quota}}。', { quota: formatQuota(result.quota_awarded, status, 6) }), { type: 'success' });
      setIsCollapsed(false);
      setCurrentMonth(signedMonth);
      await Promise.allSettled([
        fetchCheckinStatus(signedMonth),
        onRefreshProfile(),
      ]);
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('签到失败'), { type: 'error' });
    } finally {
      setCheckinLoading(false);
      if (turnstileRequired) setTurnstileResetKey((current) => current + 1);
    }
  }, [fetchCheckinStatus, onRefreshProfile, showAlert, status, turnstileRequired, turnstileToken]);

  if (!status?.checkin_enabled) {
    return null;
  }

  return (
    <SectionCard
      title={tt('每日签到')}
      description={tt('每天可签到一次，奖励自动加入余额。')}
      action={(
        <button
          aria-label={tt('每日签到')}
          onClick={() => void handleCheckin()}
          disabled={checkinLoading || !initialLoaded || checkedInToday || (turnstileRequired && !turnstileToken)}
          className="flex items-center gap-2 border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-[var(--success-text)] transition-colors hover:bg-[var(--success-bg)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {checkinLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gift className="h-4 w-4" />}
          <span className="font-medium text-xs tracking-widest uppercase">
            {!initialLoaded ? tt('加载中') : checkedInToday ? tt('今日已签到') : tt('立即签到')}
          </span>
        </button>
      )}
    >
      <button
        type="button"
        onClick={() => setIsCollapsed((current) => (current === null ? false : !current))}
        className="flex w-full items-center gap-3 border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-4 text-left transition-colors hover:border-[var(--border-secondary)]"
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--success-bg)] text-[var(--success-text)]">
          <CalendarCheck className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-[var(--text-primary)]">{tt('签到概览')}</div>
          <div className="mt-1 text-xs leading-6 text-[var(--text-tertiary)]">{summaryText}</div>
        </div>
        <div className="shrink-0 text-[var(--text-muted)]">
          {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </div>
      </button>

      {turnstileRequired && !checkedInToday && (
        <div className="mt-4">
          <TurnstileWidget
            key={status?.turnstile_site_key}
            siteKey={status?.turnstile_site_key}
            resetKey={turnstileResetKey}
            onTokenChange={setTurnstileToken}
          />
        </div>
      )}

      {!isCollapsed && (
        <div className="mt-5 space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 text-center">
              <div className="text-2xl font-light text-[var(--text-primary)]">{checkinData.stats?.total_checkins || 0}</div>
              <div className="mt-2 text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">{tt('累计签到')}</div>
            </div>
            <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 text-center">
              <div className="break-all text-2xl font-light text-[var(--text-primary)]">{formatQuota(monthlyQuota, status, 6)}</div>
              <div className="mt-2 text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">{tt('本月获得')}</div>
            </div>
            <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 text-center">
              <div className="break-all text-2xl font-light text-[var(--text-primary)]">{formatQuota(checkinData.stats?.total_quota, status, 6)}</div>
              <div className="mt-2 text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">{tt('累计获得')}</div>
            </div>
          </div>

          <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-primary)] px-4 py-3">
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">{monthLabel}</div>
                <div className="mt-1 text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">
                  {loading ? tt('同步中') : tt('本月已签到 {{count}} 次', { count: checkinData.stats?.checkin_count || 0 })}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentMonth((value) => shiftMonth(value, -1))}
                  className="flex h-9 w-9 items-center justify-center border border-[var(--border-primary)] text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={tt('上一月')}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentMonth((value) => shiftMonth(value, 1))}
                  className="flex h-9 w-9 items-center justify-center border border-[var(--border-primary)] text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={tt('下一月')}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[720px]">
                <div className="grid grid-cols-7 border-b border-[var(--border-primary)]">
                  {WEEKDAY_LABELS.map((label) => (
                    <div key={label} className="px-3 py-3 text-center text-[11px] font-mono uppercase tracking-widest text-[var(--text-tertiary)]">
                      {tt(label)}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {calendarCells.map((cell) => {
                    const quotaAwarded = checkinRecordsMap[cell.dateKey];
                    const isCheckedIn = quotaAwarded !== undefined;

                    return (
                      <div
                        key={cell.dateKey}
                        className={`min-h-[96px] border-r border-b border-[var(--border-primary)] p-2 ${
                          cell.inCurrentMonth ? 'bg-[var(--bg-primary)]' : 'bg-[var(--bg-base)] text-[var(--text-muted)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                            cell.isToday ? 'bg-[var(--accent)] text-[var(--btn-primary-text)]' : ''
                          }`}>
                            {cell.day}
                          </span>
                          {isCheckedIn && (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--success-bg)] text-[var(--success-text)]">
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                        {isCheckedIn && (
                          <div className="mt-7 break-all text-[11px] font-mono leading-5 text-[var(--success-text)]">
                            {formatQuota(quotaAwarded, status, 6)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-4 text-xs leading-7 text-[var(--text-tertiary)]">
            <ul className="list-disc space-y-1 pl-5">
              <li>{tt('每日签到可获得随机额度奖励。')}</li>
              <li>{tt('签到奖励会直接增加到账户余额里，无需额外领取。')}</li>
              <li>{tt('每天仅可签到一次，若已签到按钮会自动置灰。')}</li>
            </ul>
          </div>
        </div>
      )}
    </SectionCard>
  );
};
