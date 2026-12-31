export class CodePanel {
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.textarea = document.getElementById('code-editor');
    this.statusEl = document.getElementById('code-status');
    this.checkedCountEl = document.getElementById('checked-count');
    this.scopeButtons = Array.from(document.querySelectorAll('.pill-btn[data-scope]'));

    this.scope = 'active'; // 'active' | 'checked' | 'all'
    this.isTyping = false;
    this.debounceTimer = null;

    this._bindEvents();
  }

  _bindEvents() {
    this.scopeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setScope(btn.dataset.scope);
      });
    });

    this.textarea.addEventListener('focus', () => {
      this.isTyping = true;
    });

    this.textarea.addEventListener('blur', () => {
      this.isTyping = false;
      this.callbacks.onCommit?.();
    });

    this.textarea.addEventListener('input', () => {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => this._applyText(), 120);
    });

    document.getElementById('btn-copy-json').addEventListener('click', () => {
      this.callbacks.onCopyJson?.(this.textarea.value);
    });

    document.getElementById('btn-copy-claude').addEventListener('click', () => {
      this.callbacks.onCopyForClaude?.(this.textarea.value, this.scope);
    });

    document.getElementById('btn-paste-json').addEventListener('click', () => {
      this.callbacks.onPasteJson?.();
    });

    document.getElementById('btn-format-json').addEventListener('click', () => {
      try {
        const parsed = JSON.parse(stripCodeFences(this.textarea.value));
        this.textarea.value = JSON.stringify(parsed, null, 2);
        this.setStatus(true, 'Formatted');
      } catch (err) {
        this.setStatus(false, 'Invalid JSON');
      }
    });
  }

  setScope(scope) {
    this.scope = scope;
    this.scopeButtons.forEach((b) => b.classList.toggle('active', b.dataset.scope === scope));
    this.isTyping = false;
    this.callbacks.onScopeChange?.(scope);
  }

  setCheckedCount(count) {
    this.checkedCountEl.textContent = String(count);
  }

  setStatus(ok, message) {
    this.statusEl.className = 'code-status ' + (ok ? 'ok' : 'err');
    this.statusEl.textContent = message;
  }

  syncFromState(payload, force = false) {
    if (this.isTyping && !force) return;
    const nextText = JSON.stringify(payload, null, 2);
    if (this.textarea.value !== nextText) {
      const scrollTop = this.textarea.scrollTop;
      this.textarea.value = nextText;
      this.textarea.scrollTop = scrollTop;
    }
    this.setStatus(true, 'Live Sync');
  }

  _applyText() {
    const raw = stripCodeFences(this.textarea.value).trim();
    if (!raw) {
      this.setStatus(false, 'Empty JSON');
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      this.callbacks.onCodeEdit?.(parsed, this.scope);
      this.setStatus(true, 'Live Sync');
    } catch (err) {
      this.setStatus(false, 'JSON Syntax Error');
    }
  }
}

export function stripCodeFences(text) {
  let s = String(text || '').trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '');
  }
  return s;
}
