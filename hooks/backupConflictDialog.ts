interface ConflictDialogOptions {
  title: string;
  message: string;
  cancel: string;
  copy: string;
  overwrite: string;
  signal: AbortSignal;
}

// GlobalAlert has two actions and treats Escape/backdrop as Cancel. Never map that action to a write.
export function chooseBackupConflictMode(options: ConflictDialogOptions): Promise<'copy' | 'merge' | null> | undefined {
  if (typeof document === 'undefined') return;
  const dialog = document.createElement('dialog');
  if (!dialog.showModal) return;
  dialog.className = 'm-auto w-[min(36rem,94vw)] max-h-[90dvh] rounded-2xl border border-[var(--border-secondary)] bg-[var(--bg-elevated)] p-0 text-[var(--text-primary)] shadow-xl backdrop:bg-black/50';
  dialog.setAttribute('aria-label', options.title);
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  const form = document.createElement('form');
  form.method = 'dialog';
  form.className = 'flex max-h-[90dvh] flex-col gap-4 p-5';
  const heading = document.createElement('h2');
  heading.className = 'text-lg font-medium';
  heading.textContent = options.title;
  const body = document.createElement('div');
  body.tabIndex = 0;
  body.className = 'overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6 text-[var(--text-secondary)]';
  body.textContent = options.message;
  const actions = document.createElement('div');
  actions.className = 'flex flex-wrap justify-end gap-2 text-sm';
  const addButton = (value: string, text: string, style: string) => {
    const button = document.createElement('button');
    button.type = 'submit';
    button.value = value;
    button.className = `rounded-lg px-3 py-2 ${style}`;
    button.textContent = text;
    actions.append(button);
  };
  addButton('cancel', options.cancel, 'hover:bg-[var(--bg-hover)]');
  addButton('merge', options.overwrite, 'border border-[var(--error-border)] text-[var(--error-text)]');
  addButton('copy', options.copy, 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]');
  form.append(heading, body, actions);
  dialog.append(form);
  document.body.append(dialog);

  return new Promise(resolve => {
    const cancel = () => dialog.close('cancel');
    options.signal.addEventListener('abort', cancel, { once: true });
    dialog.addEventListener('close', () => {
      options.signal.removeEventListener('abort', cancel);
      dialog.remove();
      const value = dialog.returnValue;
      resolve(value === 'copy' || value === 'merge' ? value : null);
    }, { once: true });
    dialog.showModal();
  });
}
