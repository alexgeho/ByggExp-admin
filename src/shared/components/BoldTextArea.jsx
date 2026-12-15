import { useEffect, useRef, useState } from 'react';
import { theme } from 'antd';

// A text field like antd's auto-height TextArea where parts of the text can be
// made bold (owner 15.12, invoice/offer «Textrad»): select text → «B» or Cmd/Ctrl+B.
// The value stays a plain string; bold is kept as <b>…</b> (the PDF prints it
// bold, Fortnox gets the text without tags). Line breaks are "\n".

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function boldTextToHtml(value = '') {
  return escapeHtml(String(value || ''))
    .replace(/&lt;b&gt;([\s\S]*?)&lt;\/b&gt;/g, '<b>$1</b>')
    .replace(/\n/g, '<br>');
}

const BLOCK = new Set(['DIV', 'P', 'LI']);

function isBoldNode(node) {
  if (node.nodeName === 'B' || node.nodeName === 'STRONG') return true;
  const weight = node.style?.fontWeight;
  return weight === 'bold' || Number(weight) >= 600;
}

// Reads what the browser made of the field back into "text + <b>…</b>".
export function boldTextFromNode(root) {
  let out = '';
  const walk = (node, bold) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        const text = child.nodeValue.replace(/\u00a0/g, ' ');
        out += bold ? `<b>${text}</b>` : text;
        return;
      }
      if (child.nodeType !== 1) return;
      if (child.nodeName === 'BR') {
        out += '\n';
        return;
      }
      if (BLOCK.has(child.nodeName) && out && !out.endsWith('\n')) out += '\n';
      walk(child, bold || isBoldNode(child));
    });
  };
  walk(root, false);
  return out
    .replace(/<\/b><b>/g, '')
    .replace(/<b><\/b>/g, '')
    .replace(/<b>(\s+)<\/b>/g, '$1')
    .replace(/\n+$/, '');
}

export default function BoldTextArea({ id, value, onChange, placeholder, boldLabel = 'B' }) {
  const ref = useRef(null);
  const lastValue = useRef(null);
  const [focused, setFocused] = useState(false);
  const [boldActive, setBoldActive] = useState(false);
  const { token } = theme.useToken();

  // Only write into the field when the value came from outside (load, reset),
  // never while typing — so the caret doesn't jump.
  useEffect(() => {
    const next = value || '';
    if (ref.current && next !== lastValue.current) {
      ref.current.innerHTML = boldTextToHtml(next);
      lastValue.current = next;
    }
  }, [value]);

  useEffect(() => {
    if (!focused) return undefined;
    const onSelection = () => {
      try { setBoldActive(document.queryCommandState('bold')); } catch { /* ignore */ }
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, [focused]);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const next = boldTextFromNode(el);
    // An emptied field keeps a stray <br>: clear it so the placeholder shows.
    if (!next && el.innerHTML) el.innerHTML = '';
    lastValue.current = next;
    onChange?.(next);
  };

  const toggleBold = () => {
    const el = ref.current;
    if (!el) return;
    if (!el.contains(document.getSelection()?.anchorNode)) el.focus();
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('bold');
    emit();
  };

  const style = {
    '--bta-border': token.colorBorder,
    '--bta-hover': token.colorPrimaryHover,
    '--bta-focus': token.colorPrimary,
    '--bta-focus-ring': token.controlOutline,
    '--bta-bg': token.colorBgContainer,
    '--bta-text': token.colorText,
    '--bta-placeholder': token.colorTextPlaceholder,
    '--bta-radius': `${token.borderRadius}px`,
    '--bta-error': token.colorError,
  };

  return (
    <div className={`bold-textarea${focused ? ' bold-textarea--focused' : ''}`} style={style}>
      <div
        id={id}
        ref={ref}
        className="bold-textarea__field"
        role="textbox"
        aria-multiline="true"
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder || ''}
        onInput={emit}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); setBoldActive(false); }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
            event.preventDefault();
            toggleBold();
          } else if (event.key === 'Enter') {
            event.preventDefault();
            document.execCommand('insertLineBreak');
            emit();
          }
        }}
        onPaste={(event) => {
          event.preventDefault();
          document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
          emit();
        }}
      />
      <button
        type="button"
        className={`bold-textarea__bold${boldActive ? ' bold-textarea__bold--active' : ''}`}
        title={`${boldLabel} (Cmd/Ctrl+B)`}
        aria-label={boldLabel}
        aria-pressed={boldActive}
        // Keep the text selection when the button is pressed.
        onMouseDown={(event) => event.preventDefault()}
        onClick={toggleBold}
      >
        B
      </button>
    </div>
  );
}
