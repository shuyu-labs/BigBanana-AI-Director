import React from 'react';
import { Copy, Eye, EyeOff, Key, Loader2, Plus, RefreshCcw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NewApiStatus, NewApiToken } from '../../services/newApiService';
import { TokenFormState } from './types';
import { ensureTokenKeyPrefix, formatDateTime, formatQuota, getTokenStatusMeta, maskTokenKey } from './utils';
import { EmptyState, SectionCard } from './ui';

interface TokensPanelProps {
  status: NewApiStatus | null;
  tokens: NewApiToken[];
  tokensLoading: boolean;
  tokenPage: number;
  tokenTotal: number;
  tokenPageSize: number;
  createTokenLoading: boolean;
  tokenForm: TokenFormState;
  setTokenForm: React.Dispatch<React.SetStateAction<TokenFormState>>;
  resolvedTokenKeys: Record<number, string>;
  revealedTokenKeys: Record<number, boolean>;
  tokenKeyLoadingMap: Record<number, boolean>;
  onCreateToken: () => Promise<boolean>;
  onRefreshTokens: () => Promise<void>;
  onPageChange: (page: number) => Promise<void>;
  onToggleToken: (token: NewApiToken) => Promise<void>;
  onDeleteToken: (token: NewApiToken) => Promise<void>;
  onToggleTokenKeyVisibility: (token: NewApiToken) => Promise<void>;
  onCopyTokenKey: (token: NewApiToken) => Promise<void>;
  onUseTokenInProject: (token: NewApiToken) => Promise<void>;
}

export const TokensPanel: React.FC<TokensPanelProps> = ({
  status,
  tokens,
  tokensLoading,
  tokenPage,
  tokenTotal,
  tokenPageSize,
  createTokenLoading,
  tokenForm,
  setTokenForm,
  resolvedTokenKeys,
  revealedTokenKeys,
  tokenKeyLoadingMap,
  onCreateToken,
  onRefreshTokens,
  onPageChange,
  onToggleToken,
  onDeleteToken,
  onToggleTokenKeyVisibility,
  onCopyTokenKey,
  onUseTokenInProject,
}) => {
  const { t } = useTranslation('accountCenter');
  const tt = (key: string, options?: Record<string, unknown>) => t(key, { defaultValue: key, ...options });
  const totalPages = Math.max(1, Math.ceil(tokenTotal / tokenPageSize));
  const [isCreateFormOpen, setIsCreateFormOpen] = React.useState(false);

  const handleCreate = async () => {
    const created = await onCreateToken();
    if (created) {
      setIsCreateFormOpen(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-6">
        <SectionCard title={tt('创建新令牌')} description={tt('为令牌命名，可选填额度和到期时间。')}>
          {isCreateFormOpen ? (
            <div className="space-y-4">
              <input
                value={tokenForm.name}
                onChange={(event) => setTokenForm((current) => ({ ...current, name: event.target.value }))}
                placeholder={tt('令牌名称')}
                className="w-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3 outline-none transition-colors focus:border-[var(--accent)]"
              />

              <div className="grid gap-4 md:grid-cols-2">
                <input
                  type="datetime-local"
                  value={tokenForm.expiredAt}
                  onChange={(event) => setTokenForm((current) => ({ ...current, expiredAt: event.target.value }))}
                  className="w-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3 outline-none transition-colors focus:border-[var(--accent)]"
                />

                <label className="flex items-center gap-3 border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={tokenForm.unlimitedQuota}
                    onChange={(event) => setTokenForm((current) => ({ ...current, unlimitedQuota: event.target.checked }))}
                    className="h-4 w-4"
                  />
                  {tt('创建无限额度令牌')}
                </label>
              </div>

              {!tokenForm.unlimitedQuota && (
                <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-4 text-sm leading-6 text-[var(--text-tertiary)]">
                  {tt('已关闭无限额度时，系统会按默认的 1 点额度创建令牌，不再单独展示额度输入框。')}
                </div>
              )}

              <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-4 text-sm leading-6 text-[var(--text-tertiary)]">
                {tt('建议按用途命名，例如“分镜试拍”。')}
              </div>

              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  onClick={() => setIsCreateFormOpen(false)}
                  disabled={createTokenLoading}
                  className="flex items-center justify-center gap-2 px-4 py-3 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors text-xs font-bold uppercase tracking-widest disabled:opacity-60"
                >
                  {tt('取消')}
                </button>
                <button
                  onClick={() => void handleCreate()}
                  disabled={createTokenLoading}
                  className="flex items-center justify-center gap-2 px-4 py-3 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] transition-colors text-xs font-bold uppercase tracking-widest disabled:opacity-60"
                >
                  {createTokenLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  {tt('确认创建')}
                </button>
              </div>
            </div>
          ) : (
            <div className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-5 py-6 text-center">
              <button
                onClick={() => setIsCreateFormOpen(true)}
                className="mt-5 flex items-center justify-center gap-2 px-5 py-3 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] transition-colors text-xs font-bold uppercase tracking-widest"
              >
                <Plus className="w-4 h-4" /> {tt('创建新令牌')}
              </button>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={tt('令牌列表')}
          description={tt('默认 Key 适用于本机所有项目。模型和提供商的专属 Key 优先。')}
          action={(
            <button
              onClick={() => void onRefreshTokens()}
              disabled={tokensLoading}
              className="flex items-center gap-2 px-4 py-3 border border-[var(--border-primary)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60"
            >
              {tokensLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />}
              <span className="font-medium text-xs tracking-widest uppercase">{tt('刷新令牌')}</span>
            </button>
          )}
        >
          <div className="space-y-4">
            <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
              {tokensLoading ? (
                <div className="flex min-h-[220px] items-center justify-center text-[var(--text-tertiary)]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : tokens.length === 0 ? (
                <EmptyState title={tt('还没有令牌')} description={tt('在“令牌”页创建 Key，点击“设为本机默认”。此设置适用于本浏览器内的所有项目。')} />
              ) : (
                tokens.map((token) => {
                  const statusMeta = getTokenStatusMeta(token.status);
                  const isKeyVisible = Boolean(revealedTokenKeys[token.id]);
                  const resolvedTokenKey = resolvedTokenKeys[token.id];
                  const isTokenKeyLoading = Boolean(tokenKeyLoadingMap[token.id]);
                  const displayKey = isKeyVisible && resolvedTokenKey
                    ? ensureTokenKeyPrefix(resolvedTokenKey)
                    : maskTokenKey(token.key);
                  return (
                    <div key={token.id} className="border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-5">
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="text-sm font-bold text-[var(--text-primary)]">{token.name}</div>
                            <span className={`px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider ${statusMeta.className}`}>{statusMeta.label}</span>
                          </div>
                          <div className="mt-2 break-all font-mono text-sm text-[var(--text-tertiary)]">{displayKey}</div>
                        </div>

                        <div className="flex flex-wrap gap-2 xl:justify-end">
                          <button onClick={() => void onToggleTokenKeyVisibility(token)} disabled={isTokenKeyLoading} className="flex items-center gap-2 border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60">
                            {isTokenKeyLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isKeyVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />} {isKeyVisible ? tt('隐藏 Key') : tt('查看 Key')}
                          </button>
                          <button onClick={() => void onCopyTokenKey(token)} disabled={isTokenKeyLoading} className="flex items-center gap-2 border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60">
                            <Copy className="w-3.5 h-3.5" /> {tt('复制 Key')}
                          </button>
                          <button onClick={() => void onUseTokenInProject(token)} disabled={isTokenKeyLoading} className="flex items-center gap-2 border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-60">
                            <Key className="w-3.5 h-3.5" /> {tt('设为本机默认')}
                          </button>
                          {(token.status === 1 || token.status === 2) && (
                            <button onClick={() => void onToggleToken(token)} className="border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors">
                              {token.status === 1 ? tt('禁用') : tt('启用')}
                            </button>
                          )}
                          <button onClick={() => void onDeleteToken(token)} className="flex items-center gap-2 border border-[var(--error-border)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--error-text)] hover:bg-[var(--error-bg)] transition-colors">
                            <Trash2 className="w-3.5 h-3.5" /> {tt('删除')}
                          </button>
                        </div>
                      </div>

                      <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                        <div>
                          <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('剩余额度')}</div>
                          <div className="mt-1 text-sm font-bold text-[var(--text-primary)]">{token.unlimited_quota ? tt('无限额度') : formatQuota(token.remain_quota, status)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('累计消耗')}</div>
                          <div className="mt-1 text-sm font-bold text-[var(--text-primary)]">{formatQuota(token.used_quota, status)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('创建时间')}</div>
                          <div className="mt-1 text-sm font-bold text-[var(--text-primary)]">{formatDateTime(token.created_time)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">{tt('到期时间')}</div>
                          <div className="mt-1 text-sm font-bold text-[var(--text-primary)]">{token.expired_time === -1 ? tt('永不过期') : formatDateTime(token.expired_time)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {tokenTotal > tokenPageSize && (
              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-widest">
                <span>{tt('第 {{page}} / {{totalPages}} 页，共 {{total}} 条', { page: tokenPage, totalPages, total: tokenTotal })}</span>
                <div className="flex gap-2">
                  <button onClick={() => void onPageChange(Math.max(1, tokenPage - 1))} disabled={tokenPage <= 1} className="border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-40">{tt('上一页')}</button>
                  <button onClick={() => void onPageChange(Math.min(totalPages, tokenPage + 1))} disabled={tokenPage >= totalPages} className="border border-[var(--border-primary)] px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:border-[var(--border-secondary)] transition-colors disabled:opacity-40">{tt('下一页')}</button>
                </div>
              </div>
            )}
          </div>
        </SectionCard>
      </div>
    </div>
  );
};
