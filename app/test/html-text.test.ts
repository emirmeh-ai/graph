import { describe, expect, it } from 'vitest';
import { htmlToText } from '../src/engine/htmlText';

describe('htmlToText', () => {
  it('leaves plain text alone', () => {
    expect(htmlToText('  plain  ', true)).toBe('plain');
    expect(htmlToText('a & b', false)).toBe('a & b');
  });

  it('turns breaks and block ends into lines or spaces', () => {
    const html = '<b>fw-01</b><br>HA pair<div>site&nbsp;A</div><p>last</p>';
    expect(htmlToText(html, true)).toBe('fw-01\nHA pair\nsite A\nlast');
    expect(htmlToText(html, false)).toBe('fw-01 HA pair site A last');
  });

  it('decodes entities and drops tags without keeping markup as text', () => {
    expect(htmlToText('&lt;not a tag&gt; <i>x</i>', false)).toBe('<not a tag> x');
    expect(htmlToText('<span style="color:red">red</span>', true)).toBe('red');
  });
});
