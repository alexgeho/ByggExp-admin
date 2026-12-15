// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { boldTextFromNode, boldTextToHtml } from './BoldTextArea';

const read = (html) => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return boldTextFromNode(el);
};

describe('BoldTextArea (owner 15.12)', () => {
  it('shows <b>…</b> as bold and keeps lines', () => {
    expect(boldTextToHtml('<b>Koll</b>\n• A & B')).toBe('<b>Koll</b><br>• A &amp; B');
    expect(boldTextToHtml('<i>x</i>')).toBe('&lt;i&gt;x&lt;/i&gt;');
  });
  it('reads bold, strong, divs and line breaks back to text', () => {
    expect(read('<b>Koll på pengarna – 290 kr/mån</b><br>• Offerter')).toBe('<b>Koll på pengarna – 290 kr/mån</b>\n• Offerter');
    expect(read('a<div><strong>b</strong></div><div>c</div>')).toBe('a\n<b>b</b>\nc');
    expect(read('<b>x</b><b>y</b><br>')).toBe('<b>xy</b>');
    expect(read('<span style="font-weight: 700">z</span>')).toBe('<b>z</b>');
  });
  it('round-trips', () => {
    const v = '<b>Koll på jobbet – 690 kr/mån</b>\n• Mobilapp\n\nslut';
    expect(read(boldTextToHtml(v))).toBe(v);
  });
});
