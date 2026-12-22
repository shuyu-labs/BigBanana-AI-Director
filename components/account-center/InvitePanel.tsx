import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Gift, Link2, Loader2, Send, Sparkles, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAlert } from '../GlobalAlert';
import { getNewApiAffCode, NewApiSession, NewApiStatus, transferNewApiAffQuota } from '../../services/newApiService';
import { formatQuota } from './utils';
import { SectionCard, StatCard } from './ui';

interface InvitePanelProps {
  status: NewApiStatus | null;
  session: NewApiSession;
  onRefreshProfile: () => Promise<void>;
}

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);
  const copied = document.execCommand('copy');
  document.body.removeChild(textarea);
  return copied;
};

export const InvitePanel: React.FC<InvitePanelProps> = ({ status, session, onRefreshProfile }) => {
  const { t } = useTranslation('accountCenter');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const { showAlert } = useAlert();
  const user = session.user;
  const [inviteCode, setInviteCode] = useState(user?.aff_code || '');
  const [inviteCodeLoading, setInviteCodeLoading] = useState(false);
  const [transferLoading, setTransferLoading] = useState(false);
  const [copyingTarget, setCopyingTarget] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    setInviteCode(user?.aff_code || '');
  }, [user?.aff_code]);

  const ensureInviteCode = useCallback(async () => {
    if (inviteCode || inviteCodeLoading) {
      return inviteCode;
    }

    setInviteCodeLoading(true);
    try {
      const code = await getNewApiAffCode();
      setInviteCode(code);
      await onRefreshProfile().catch(() => undefined);
      return code;
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('获取邀请码失败'), { type: 'error' });
      return '';
    } finally {
      setInviteCodeLoading(false);
    }
  }, [inviteCode, inviteCodeLoading, onRefreshProfile, showAlert]);

  useEffect(() => {
    if (!inviteCode) {
      void ensureInviteCode();
    }
  }, [ensureInviteCode, inviteCode]);

  const inviteLink = useMemo(() => {
    if (!inviteCode || typeof window === 'undefined') {
      return '';
    }
    const url = new URL(window.location.href);
    url.pathname = '/account';
    url.search = '';
    url.searchParams.set('auth', 'register');
    url.searchParams.set('aff', inviteCode);
    return url.toString();
  }, [inviteCode]);

  const availableInviteQuota = Number(user?.aff_quota || 0);
  const totalInviteQuota = Number(user?.aff_history_quota || 0);
  const inviteCount = Number(user?.aff_count || 0);

  const handleCopy = useCallback(async (target: 'code' | 'link') => {
    const value = target === 'code' ? inviteCode : inviteLink;
    if (!value) {
      showAlert(target === 'code' ? tt('邀请码尚未生成') : tt('邀请链接尚未生成'), { type: 'warning' });
      return;
    }

    setCopyingTarget(target);
    try {
      const copied = await copyTextToClipboard(value);
      if (!copied) {
        throw new Error(tt('复制失败，请手动复制'));
      }
      showAlert(target === 'code' ? tt('邀请码已复制') : tt('邀请链接已复制'), { type: 'success' });
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('复制失败，请手动复制'), { type: 'error' });
    } finally {
      setCopyingTarget(null);
    }
  }, [inviteCode, inviteLink, showAlert]);

  const handleTransferAll = useCallback(async () => {
    if (availableInviteQuota <= 0) {
      showAlert(tt('当前没有可划转的邀请奖励'), { type: 'warning' });
      return;
    }

    setTransferLoading(true);
    try {
      await transferNewApiAffQuota(availableInviteQuota);
      showAlert(tt('已将 {{quota}} 划转到账户余额。', { quota: formatQuota(availableInviteQuota, status, 6) }), { type: 'success' });
      await onRefreshProfile();
    } catch (error) {
      showAlert(error instanceof Error ? error.message : tt('划转邀请奖励失败'), { type: 'error' });
    } finally {
      setTransferLoading(false);
    }
  }, [availableInviteQuota, onRefreshProfile, showAlert, status]);

  return (
    <SectionCard
      title={tt('邀请奖励')}
      description={tt('分享邀请码或链接，查看邀请收益。')}
      action={(
        <button
          onClick={() => void handleTransferAll()}
          disabled={transferLoading || availableInviteQuota <= 0}
          className="flex items-center gap-2 border border-[var(--border-primary)] px-4 py-3 text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {transferLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span className="font-medium text-xs tracking-widest uppercase">{tt('划转全部到余额')}</span>
        </button>
      )}
    >
      <div className="space-y-5">
        <div className="grid gap-4 md:grid-cols-3">
          <StatCard
            label={tt('待使用收益')}
            value={formatQuota(availableInviteQuota, status, 6)}
            hint={tt('邀请奖励先累计在这里，可一键划转到余额。')}
          />
          <StatCard
            label={tt('总收益')}
            value={formatQuota(totalInviteQuota, status, 6)}
            hint={tt('展示邀请带来的累计奖励，便于判断活动效果。')}
          />
          <StatCard
            label={tt('邀请人数')}
            value={inviteCount}
            hint={tt('统计通过你的邀请码注册并产生记录的用户数量。')}
          />
        </div>

        <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
          <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <Gift className="h-4 w-4 text-[var(--accent-text)]" />
              <span className="text-sm font-semibold">{tt('邀请码')}</span>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 break-all text-2xl font-light text-[var(--text-primary)]">
                {inviteCodeLoading ? tt('生成中...') : inviteCode || tt('未生成')}
              </div>
              <button
                onClick={() => void handleCopy('code')}
                disabled={copyingTarget !== null || inviteCodeLoading || !inviteCode}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-[var(--border-primary)] text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)] disabled:opacity-60"
                aria-label={tt('复制邀请码')}
              >
                {copyingTarget === 'code' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-3 text-[11px] font-mono leading-relaxed text-[var(--text-tertiary)]">
              {tt('对方也可以直接在注册表单里手动填写这个邀请码。')}
            </div>
          </div>

          <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <Link2 className="h-4 w-4 text-[var(--accent-text)]" />
              <span className="text-sm font-semibold">{tt('邀请链接')}</span>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <div className="min-w-0 flex-1 break-all border border-[var(--border-primary)] bg-[var(--bg-primary)] px-4 py-3 text-sm text-[var(--text-primary)]">
                {inviteCodeLoading ? tt('正在生成邀请链接...') : inviteLink || tt('邀请码生成后，这里会显示注册链接')}
              </div>
              <button
                onClick={() => void handleCopy('link')}
                disabled={copyingTarget !== null || inviteCodeLoading || !inviteLink}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-[var(--border-primary)] text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-secondary)] hover:text-[var(--text-primary)] disabled:opacity-60"
                aria-label={tt('复制邀请链接')}
              >
                {copyingTarget === 'link' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-3 text-[11px] font-mono leading-relaxed text-[var(--text-tertiary)]">
              {tt('链接会直达 BigBanana 的注册页，并自动带上你的邀请码。')}
            </div>
          </div>
        </div>

        <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-4 text-xs leading-7 text-[var(--text-tertiary)]">
          <div className="mb-2 flex items-center gap-2 text-[var(--text-primary)]">
            <Sparkles className="h-4 w-4 text-[var(--accent-text)]" />
            <span className="text-sm font-semibold">{tt('奖励说明')}</span>
          </div>
          <ul className="list-disc space-y-1 pl-5">
            <li>{tt('邀请好友注册后，对方完成充值，奖励会累计到邀请收益里。')}</li>
            <li>{tt('邀请收益可以直接在这里划转到你的账户余额中。')}</li>
            <li>{tt('如果对方不走链接，也可以在注册页手动填写你的邀请码。')}</li>
          </ul>
        </div>
      </div>
    </SectionCard>
  );
};
