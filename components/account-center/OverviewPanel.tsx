import React from 'react';
import { Activity, CreditCard, Key, Loader2, RefreshCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NewApiSession, NewApiStatus } from '../../services/newApiService';
import { CheckinPanel } from './CheckinPanel';
import { InvitePanel } from './InvitePanel';
import { AccountTab } from './types';
import { formatQuotaInUsd } from './utils';
import { SectionCard, StatCard } from './ui';

interface OverviewPanelProps {
  status: NewApiStatus | null;
  session: NewApiSession;
  walletLoading: boolean;
  onRefreshProfile: () => Promise<void>;
  onTabChange: (tab: AccountTab) => void;
}

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  status,
  session,
  walletLoading,
  onRefreshProfile,
  onTabChange,
}) => {
  const { t } = useTranslation('accountCenter');
  const user = session.user;
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });

  return (
    <div className="space-y-6">
      <SectionCard
        title={tt('账号总览')}
        description={tt('查看可用余额、消费记录和令牌状态。')}
        action={(
          <button
            onClick={() => void onRefreshProfile()}
            disabled={walletLoading}
            className="flex items-center gap-2 px-4 py-3 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60"
          >
            {walletLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
            <span className="font-medium text-xs tracking-widest uppercase">{tt('刷新账户')}</span>
          </button>
        )}
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <StatCard label={tt('当前余额')} value={formatQuotaInUsd(user?.quota, status)} valueClassName="break-all" hint={tt('用于当前账号可消费额度')} />
          <StatCard label={tt('累计消耗')} value={formatQuotaInUsd(user?.used_quota, status)} valueClassName="break-all" hint={tt('便于快速判断最近使用情况')} />
          <StatCard label={tt('请求次数')} value={user?.request_count ?? 0} hint={tt('来自当前账号累计调用记录')} />
          <StatCard label={tt('用户组')} value={user?.group || tt('默认分组')} valueClassName="break-words" hint={tt('决定当前账号可用的资源池与权限范围')} />
        </div>
      </SectionCard>

      <CheckinPanel status={status} onRefreshProfile={onRefreshProfile} />

      <InvitePanel status={status} session={session} onRefreshProfile={onRefreshProfile} />

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <SectionCard title={tt('快捷动作')} description={tt('高频动作不需要再下翻整页寻找。')}>
          <div className="grid gap-4 md:grid-cols-3">
            <button onClick={() => onTabChange('billing')} className="p-4 border border-[var(--border-primary)] hover:border-[var(--border-secondary)] bg-[var(--bg-primary)] hover:bg-[var(--bg-secondary)] transition-colors text-left">
              <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-bold">
                <CreditCard className="w-4 h-4 text-[var(--accent-text)]" />
                {tt('去充值')}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono mt-2">{tt('余额不足时直接进入充值与兑换模块')}</div>
            </button>
            <button onClick={() => onTabChange('tokens')} className="p-4 border border-[var(--border-primary)] hover:border-[var(--border-secondary)] bg-[var(--bg-primary)] hover:bg-[var(--bg-secondary)] transition-colors text-left">
              <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-bold">
                <Key className="w-4 h-4 text-[var(--accent-text)]" />
                {tt('管理令牌')}
              </div>
              <div className="text-xs text-[var(--text-tertiary)] mt-2">{tt('创建令牌或更换本机默认 Key')}</div>
            </button>
            <button onClick={() => onTabChange('logs')} className="p-4 border border-[var(--border-primary)] hover:border-[var(--border-secondary)] bg-[var(--bg-primary)] hover:bg-[var(--bg-secondary)] transition-colors text-left">
              <div className="flex items-center gap-2 text-[var(--text-primary)] text-sm font-bold">
                <Activity className="w-4 h-4 text-[var(--accent-text)]" />
                {tt('查看日志')}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono mt-2">{tt('快速定位消费、错误和模型使用情况')}</div>
            </button>
          </div>
        </SectionCard>

        <SectionCard title={tt('账号信息')} description={tt('只保留用户真正关心的账号资料，不展示后台接入细节。')}>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="min-w-0 border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
              <div className="flex items-center gap-2 text-[var(--text-muted)] mb-2"><span className="text-[11px] font-mono uppercase tracking-widest">{tt('用户名')}</span></div>
              <div className="break-words text-2xl font-light text-[var(--text-primary)]">{user?.display_name || session.username}</div>
              <div className="mt-2 text-[11px] text-[var(--text-tertiary)] font-mono leading-relaxed">{tt('登录后在当前站点内直接管理账户能力')}</div>
            </div>
            <div className="min-w-0 border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
              <div className="flex items-center gap-2 text-[var(--text-muted)] mb-2"><span className="text-[11px] font-mono uppercase tracking-widest">{tt('邮箱')}</span></div>
              <div className="break-all text-2xl font-light text-[var(--text-primary)]">{user?.email || tt('未绑定邮箱')}</div>
              <div className="mt-2 text-[11px] text-[var(--text-tertiary)] font-mono leading-relaxed">{tt('用于注册验证、找回密码或接收通知')}</div>
            </div>
            <div className="min-w-0 border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
              <div className="flex items-center gap-2 text-[var(--text-muted)] mb-2"><span className="text-[11px] font-mono uppercase tracking-widest">{tt('邀请码')}</span></div>
              <div className="break-all text-2xl font-light text-[var(--text-primary)]">{user?.aff_code || tt('未生成')}</div>
              <div className="mt-2 text-[11px] text-[var(--text-tertiary)] font-mono leading-relaxed">{tt('可用于邀请协作者或参与平台活动')}</div>
            </div>
            <div className="min-w-0 border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
              <div className="flex items-center gap-2 text-[var(--text-muted)] mb-2"><span className="text-[11px] font-mono uppercase tracking-widest">{tt('账户状态')}</span></div>
              <div className="break-words text-2xl font-light text-[var(--text-primary)]">{user?.status === 1 ? tt('正常') : tt('可用')}</div>
              <div className="mt-2 text-[11px] text-[var(--text-tertiary)] font-mono leading-relaxed">{tt('如有额度、令牌或支付异常，可先刷新账户信息')}</div>
            </div>
          </div>
        </SectionCard>
      </div>
    </div>
  );
};
