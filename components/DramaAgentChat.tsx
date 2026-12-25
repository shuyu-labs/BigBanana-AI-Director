import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle, ArrowDown, ArrowDownLeft, ArrowLeft, ArrowUp, BookOpen, Check, CheckCircle2,
  ChevronDown, Clapperboard, Ellipsis, Film, History, LayoutTemplate, Lightbulb, Loader2,
  MessagesSquare, PenLine, ScanLine, SlidersHorizontal, Square, Trash2, Undo2, X,
} from 'lucide-react';
import type { WorkspaceEpisode } from '../core/types';
import DramaAssistantArt from './DramaAssistantArt';
import { getShotDisplayKey } from '../services/storyboardIdUtils';
import {
  getDramaAgentBriefFields, getDramaAgentWorkflowTemplates,
  type DramaAgentBriefFieldKey, type DramaAgentMemory, type DramaAgentMessageRecord,
} from '../services/dramaAgentSessionService';
import { actionLabels } from '../services/dramaAgentLoop';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './DeliveryCenter/CutOSEditor/ui/dialog';
import AgentMarkdown from './AgentMarkdown';
import './dramaAgentChat.css';

type Panel = 'chat' | 'templates' | 'preferences' | 'history' | 'reset' | 'reset-all';
type Approval = {
  id: string;
  risk: 'low' | 'medium' | 'high';
  previews: { actionType: string; summary: string; details: string[]; usesCredits?: boolean; script?: string }[];
};
type Props = {
  open: boolean;
  setOpen: (open: boolean) => void;
  launcherRef: React.RefObject<HTMLButtonElement | null>;
  episode: WorkspaceEpisode;
  contextShotId?: string;
  messages: DramaAgentMessageRecord[];
  draftReply: string;
  activity: string;
  stopping: boolean;
  toast: string;
  stageBusy: boolean;
  resetting: boolean;
  pending: Approval | null;
  memory: DramaAgentMemory;
  changes: { id: string; summary: string; details: string[]; status: 'open' | 'reverted' }[];
  onSend: (text: string, button?: 'approve' | 'cancel') => void;
  onStop: () => void;
  onReset: (all: boolean) => Promise<boolean>;
  onRollback: (id: string) => void;
  onBriefChange: (field: DramaAgentBriefFieldKey, value: string) => void;
  onBibleChange: (field: keyof DramaAgentMemory['bible'], value: string) => void;
};

const useCopy = () => {
  const { t } = useTranslation('dramaAgent');
  return (key: string, values?: Record<string, unknown>) => t(key, { nsSeparator: false, keySeparator: false, defaultValue: key, ...values });
};

function Welcome({ selected, episode, onPick }: {
  selected: boolean; episode: WorkspaceEpisode; onPick: (prompt: string) => void;
}) {
  const td = useCopy();
  const hasStory = Boolean(episode.rawScript?.trim() || episode.scriptData);
  const hasShots = episode.shots.length > 0;
  const ideas: [typeof PenLine, string][] = selected ? [
    [ScanLine, '帮我看看这个镜头怎么拍更好'], [MessagesSquare, '把这段对白改得更自然'], [Film, '帮我设计这个镜头的第一帧'],
  ] : hasShots ? [
    [ScanLine, '看看这集还有哪些镜头没做完'], [PenLine, '让开场更抓人'], [Film, '选一个镜头试做短视频'],
  ] : hasStory ? [
    [PenLine, '帮我润色剧本的开头'], [BookOpen, '把剧本拆成分镜'], [Film, '帮我设计主角的造型'],
  ] : [
    [Lightbulb, '给我三个有反转的故事灵感'], [PenLine, '写一个 30 秒的治愈小故事'], [Film, '带我一步步做第一集'],
  ];
  return (
    <div className="da-welcome">
      <DramaAssistantArt className="da-welcome-art" />
      <h2>{td(selected ? '这一镜，想怎么拍？' : hasStory || hasShots ? '这集，我们接着做什么？' : '想讲一个什么故事？')}</h2>
      <p>{td(hasStory || hasShots ? '我会参考这集的内容，改动前先给你看。' : '一句灵感就能开始，边聊边改。')}</p>
      <div className="da-ideas">
        {ideas.map(([Icon, text]) => (
          <button type="button" key={text} onClick={() => onPick(td(text))}>
            <Icon size={17} />{td(text)}<ArrowDownLeft size={15} />
          </button>
        ))}
      </div>
    </div>
  );
}

const ChatMessage = React.memo(({ message }: { message: DramaAgentMessageRecord }) => {
  const td = useCopy();
  if (message.role === 'user') return <div className="da-user">{message.content}</div>;
  if (message.toolCalls?.length) {
    const failed = message.tone === 'error';
    const Icon = failed ? AlertCircle : message.tone === 'success' ? CheckCircle2 : History;
    const legacy = /^Loop \d+/.test(message.content);
    return (
      <details className="da-receipt" data-tone={message.tone}>
        <summary><Icon size={15} />
          {legacy ? td('查看处理结果') : message.content}<ChevronDown size={14} />
        </summary>
        {message.toolCalls.map(call => (
          <p key={call.id}><strong>{td(actionLabels[call.name] || call.label)}</strong> · {call.outputSummary || call.error || td('未完成')}</p>
        ))}
      </details>
    );
  }
  if (!message.content.trim()) return null;
  return (
    <div className="da-response" data-tone={message.tone}>
      <DramaAssistantArt className="da-response-art" alt={td('漫剧助手')} />
      <AgentMarkdown content={message.content} />
    </div>
  );
});

function Proposal({ plan, disabled, onSend }: { plan: Approval; disabled: boolean; onSend: Props['onSend'] }) {
  const td = useCopy();
  const budget = plan.previews.some(item => item.actionType === 'auto_production');
  const billed = plan.previews.some(item => item.usesCredits || item.actionType.startsWith('generate_') ||
    ['analyze_script', 'enrich_visuals'].includes(item.actionType));
  return (
    <section className="da-proposal" aria-label={td('待确认变更')}>
      {plan.previews.map(({ actionType, summary, details, script }, index) => (
        <div key={`${actionType}-${index}`}>
          <h3>{summary}</h3>
          {details.slice(0, 2).map((text, i) => <p key={i}>{text}</p>)}
          {script && (
            <details>
              <summary>{td('查看剧本全文')}<ChevronDown size={14} /></summary>
              <p>{script}</p>
            </details>
          )}
          {details.length > 2 && (
            <details open={plan.risk === 'high'}>
              <summary>{td('更多细节')}<ChevronDown size={14} /></summary>
              {details.slice(2).map((text, i) => <p key={i}>{text}</p>)}
            </details>
          )}
        </div>
      ))}
      {!budget && (billed || plan.risk === 'high') && (
        <p className="da-caution"><AlertCircle size={14} />{td(billed ? '生成会消耗额度，请先核对范围。' : '这会改动已有内容，请先核对。')}</p>
      )}
      <div className="da-actions">
        <button type="button" className="da-primary" disabled={disabled} onClick={() => onSend('', 'approve')}>
          <Check size={16} />{td(budget ? '查看预算' : '确认执行')}
        </button>
        <button type="button" className="da-quiet" onClick={() => onSend('', 'cancel')}>{td('取消计划')}</button>
      </div>
    </section>
  );
}

const bibleFields = [
  ['worldRules', '世界观规则'], ['characterVoiceRules', '角色说话方式'], ['costumeRules', '服装禁忌'],
  ['sceneAnchors', '场景视觉锚点'], ['cameraLanguage', '镜头语言'], ['platformGuardrails', '平台审核红线'], ['notes', '补充备注'],
] as const;

function Preferences({ memory, disabled, onBriefChange, onBibleChange }: Pick<Props, 'memory' | 'onBriefChange' | 'onBibleChange'> & { disabled: boolean }) {
  const td = useCopy();
  return (
    <div className="da-settings">
      <p>{td('都可以不填。这里的设置会自动保存，供之后创作时参考。')}</p>
      <details open>
        <summary>{td('故事和画面')}<ChevronDown size={16} /></summary>
        <div className="da-fields">
          {bibleFields.map(([key, label]) => (
            <label key={key}>{td(label)}
              <textarea rows={2} disabled={disabled} value={memory.bible[key] || ''}
                onChange={event => onBibleChange(key, event.target.value)} />
            </label>
          ))}
        </div>
      </details>
      <details>
        <summary>{td('制作要求')}<ChevronDown size={16} /></summary>
        <div className="da-fields">
          {getDramaAgentBriefFields().map(field => (
            <label key={field.key}>{field.label}
              <input disabled={disabled} placeholder={field.placeholder} value={memory.brief[field.key] || ''}
                onChange={event => onBriefChange(field.key, event.target.value)} />
            </label>
          ))}
        </div>
      </details>
      {!!memory.pinnedDecisions.length && (
        <details>
          <summary>{td('已记录的决定')}<ChevronDown size={16} /></summary>
          {memory.pinnedDecisions.map(text => <p key={text}>{text}</p>)}
        </details>
      )}
    </div>
  );
}

export default function DramaAgentChat({
  open, setOpen, launcherRef, episode, contextShotId, messages, draftReply, activity, stopping, toast,
  stageBusy, resetting, pending, memory, changes, onSend, onStop, onReset, onRollback, onBriefChange, onBibleChange,
}: Props) {
  const td = useCopy();
  const [input, setInput] = useState('');
  const [panel, setPanel] = useState<Panel>('chat');
  const [more, setMore] = useState(false);
  const [scrolledUp, setScrolledUp] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  // The dialog portal can mount after the parent's effects (and remount on open).
  // Track the actual scroll element so each new instance gets a resize observer.
  const [conversation, setConversation] = useState<HTMLDivElement | null>(null);
  const follow = useRef(true);
  const lastScrollTop = useRef(0);
  const index = episode.shots.findIndex(shot => shot.id === contextShotId);
  const selected = index >= 0;
  const working = !!activity;
  const busy = stageBusy || working || resetting;
  const latest = changes.find(item => item.status === 'open');
  const empty = !messages.length && !working && !pending;
  const title = {
    chat: '漫剧助手', templates: '常用模板', preferences: '创作偏好', history: '最近修改', reset: '清空本集对话', 'reset-all': '清空所有对话',
  }[panel];
  const context = [episode.title || td('第 {{number}} 集', { number: episode.episodeNumber }),
    selected && td('镜头 {{number}}', { number: getShotDisplayKey(episode.shots[index].id, index) }),
  ].filter(Boolean).join(' · ');

  const scrollDown = () => {
    follow.current = true;
    setScrolledUp(false);
    if (conversation) {
      conversation.scrollTop = conversation.scrollHeight;
      lastScrollTop.current = conversation.scrollTop;
    }
  };
  useLayoutEffect(() => {
    if (!open) {
      setMore(false);
      setPanel('chat');
    }
    follow.current = true;
    lastScrollTop.current = 0;
    setScrolledUp(false);
  }, [open, panel]);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      if (panel !== 'chat') backButton.current?.focus();
      else if (window.matchMedia('(pointer: fine)').matches) composer.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, panel]);
  useLayoutEffect(() => {
    const textarea = composer.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [input, open, panel]);
  useLayoutEffect(() => {
    if (open && !empty && panel === 'chat' && follow.current) scrollDown();
  }, [conversation, empty, open, panel, messages, draftReply, activity, pending]);

  useLayoutEffect(() => {
    if (!open || !conversation || panel !== 'chat') return;
    const observer = new ResizeObserver(() => {
      if (!empty && follow.current) scrollDown();
    });
    observer.observe(conversation);
    return () => observer.disconnect();
  }, [conversation, empty, open, panel]);

  const pick = (prompt: string) => {
    setInput(text => text.trim() ? `${text}\n${prompt}` : prompt);
    setPanel('chat');
    requestAnimationFrame(() => composer.current?.focus());
  };
  const submit = (text: string, button?: 'approve' | 'cancel') => {
    if ((busy && button !== 'cancel') || (!button && !text.trim())) return;
    scrollDown();
    if (!button) setInput('');
    onSend(text, button);
    composer.current?.focus();
  };
  const show = (next: Panel) => { setMore(false); setPanel(next); };
  const placeholder = pending ? td('想调整？直接告诉我哪里要改…')
    : !empty ? td('接着聊，或告诉我哪里要改…')
    : selected ? td('比如：把这个镜头改成近景…') : td('说说你的想法，或粘贴一段故事…');

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="drama-agent-dialog z-[90] overflow-hidden p-0"
        showCloseButton={false}
        style={{ left: 'auto', top: 'auto', transform: 'none' }}
        onOpenAutoFocus={event => {
          event.preventDefault();
          if (!empty) scrollDown();
          if (window.matchMedia('(pointer: fine)').matches) composer.current?.focus();
          else moreButton.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => { event.preventDefault(); launcherRef.current?.focus({ preventScroll: true }); }}
        onEscapeKeyDown={event => {
          if (document.querySelector('[role="alertdialog"]')) { event.preventDefault(); return; }
          if (more || panel !== 'chat') {
            event.preventDefault();
            show('chat');
            moreButton.current?.focus();
          }
        }}
        onInteractOutside={event => {
          if (document.querySelector('[role="alertdialog"]')) event.preventDefault();
        }}
      >
        <header className="da-header">
          {panel === 'chat' ? <Clapperboard className="da-brand" size={20} /> : (
            <button type="button" ref={backButton} className="da-icon" aria-label={td('返回对话')} onClick={() => show('chat')}><ArrowLeft size={19} /></button>
          )}
          <DialogTitle>{td(title)}</DialogTitle>
          <DialogDescription className="truncate" title={context}>{context}</DialogDescription>
          {panel === 'chat' && (
            <div className="da-more" onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMore(false);
            }}>
              <button type="button" ref={moreButton} aria-expanded={more} aria-label={td('更多选项')} title={td('更多选项')}
                className="da-icon" onClick={() => setMore(value => !value)}><Ellipsis size={20} /></button>
              {more && (
                <div className="da-menu">
                  <button type="button" onClick={() => show('preferences')}><SlidersHorizontal />{td('创作偏好')}</button>
                  {!!changes.length && <button type="button" onClick={() => show('history')}><History />{td('最近修改')}</button>}
                  <button type="button" disabled={working} onClick={() => show('reset')}><Trash2 />{td('清空本集对话')}</button>
                </div>
              )}
            </div>
          )}
          <button type="button" className="da-icon" aria-label={td('关闭')} onClick={() => setOpen(false)}><X size={19} /></button>
        </header>
        {panel === 'chat' ? (
          <>
            <div className="da-thread">
              <div className="da-scroll" ref={setConversation} onScroll={event => {
                const el = event.currentTarget;
                // A resize or streaming a long paragraph can increase the distance
                // to the bottom without the reader actually scrolling away.
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) follow.current = true;
                else if (el.scrollTop < lastScrollTop.current) follow.current = false;
                lastScrollTop.current = el.scrollTop;
                setScrolledUp(!follow.current);
              }}>
                {empty ? <Welcome episode={episode} selected={selected} onPick={pick} /> : (
                  <div className="da-messages" role="log" aria-label={td('对话记录')}>
                    {messages.map(message => <ChatMessage key={message.id} message={message} />)}
                    {working && !stopping && draftReply && (
                      <div className="da-response">
                        <DramaAssistantArt className="da-response-art" />
                        <AgentMarkdown content={draftReply} />
                      </div>
                    )}
                    {working && (stopping || !draftReply) && (
                      <div className="da-progress" role="status">
                        <Loader2 className="motion-safe:animate-spin" size={15} />{stopping ? td('正在停止，已提交的任务可能仍会完成…') : activity}
                      </div>
                    )}
                    {pending && <Proposal key={pending.id} plan={pending} onSend={submit} disabled={busy || !!input.trim()} />}
                  </div>
                )}
              </div>
              {scrolledUp && !empty && (
                <button type="button" className="da-latest da-icon" onClick={scrollDown} aria-label={td('回到最新消息')}><ArrowDown size={16} /></button>
              )}
            </div>
            <footer className="da-footer">
              {(toast || stageBusy) && <div className="da-notice" role="status">{toast || td('工作台正在处理任务，完成后就能发送。')}</div>}
              <div className="da-compose">
                <textarea
                  rows={2} ref={composer} value={input} aria-label={td('输入消息')} placeholder={placeholder}
                  onChange={event => setInput(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                      event.preventDefault();
                      submit(input);
                    }
                  }}
                />
                <div className="da-tools">
                  {!working && !pending && (
                    <button type="button" className="da-quiet" onClick={() => show('templates')}>
                      <LayoutTemplate size={15} />{td('常用模板')}
                    </button>
                  )}
                  {latest && !pending && !working && (
                    <button type="button" className="da-quiet" onClick={() => show('history')}><Undo2 size={15} />{td('最近修改')}</button>
                  )}
                  {working ? (
                    <button type="button" className="da-send" disabled={stopping} title={td('停止')} aria-label={td('停止')} onClick={onStop}>
                      <Square size={14} fill="currentColor" />
                    </button>
                  ) : (
                    <button type="button" className="da-send" disabled={busy || !input.trim()} aria-label={td('发送')} title={td('发送')} onClick={() => submit(input)}>
                      <ArrowUp size={20} strokeWidth={2.5} />
                    </button>
                  )}
                </div>
              </div>
            </footer>
          </>
        ) : (
          <div className="da-panel da-scroll" key={panel}>
            {panel === 'templates' && getDramaAgentWorkflowTemplates().map(template => (
              <button type="button" key={template.id} className="da-template" onClick={() => pick(template.prompt)}>
                <span>{template.title}</span><p>{template.description}</p><ArrowDownLeft size={16} />
              </button>
            ))}
            {panel === 'preferences' && (
              <Preferences memory={memory} disabled={busy || !!pending} onBriefChange={onBriefChange} onBibleChange={onBibleChange} />
            )}
            {panel === 'history' && changes.map(item => (
              <section key={item.id} className="da-change">
                <h3>{item.summary}</h3>
                {item.details.map((detail, i) => <p key={i}>{detail}</p>)}
                {item.status === 'reverted' ? <p>{td('已撤销')}</p> : (
                  <button type="button" className="da-quiet" disabled={busy || !!pending || latest?.id !== item.id}
                    onClick={() => { onRollback(item.id); show('chat'); }}>
                    <Undo2 size={15} />{td(latest?.id === item.id ? '撤销这次修改' : '请先撤销较新的修改')}
                  </button>
                )}
              </section>
            ))}
            {(panel === 'reset' || panel === 'reset-all') && (
              <div className="da-reset">
                <p>{td(panel === 'reset' ? '清空本集对话？不会删除剧本、素材或创作偏好。' : '将清空当前浏览器中此账号所有项目的漫剧助手对话，无法恢复。项目内容和创作偏好会保留。')}</p>
                <div className="da-actions">
                  <button type="button" className="da-primary" disabled={resetting} onClick={async () => {
                    if (await onReset(panel === 'reset-all')) {
                      setInput('');
                      show('chat');
                    }
                  }}>{td('确认清空')}</button>
                  <button type="button" className="da-quiet" onClick={() => show('chat')}>{td('取消')}</button>
                </div>
                {panel === 'reset' && <button type="button" className="da-quiet" disabled={resetting} onClick={() => show('reset-all')}>{td('清空所有对话')}</button>}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
