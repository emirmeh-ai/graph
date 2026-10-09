import { afterEach, describe, expect, it } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { escapeLabelText, sanitizeLabelHtml } from '../src/engine/sanitize';
import { buildSchedule } from '../src/schedule/schedule';

let engine: MaxGraphEngine | undefined;
afterEach(() => {
  engine?.destroy();
  engine = undefined;
  delete (window as unknown as { __xss?: unknown }).__xss;
});

describe('sanitizeLabelHtml', () => {
  it('removes scripts, event handlers, iframes, objects, embeds and images', () => {
    const out = sanitizeLabelHtml(
      '<img src=x onerror="window.__xss=1">a<script>window.__xss=1</script><iframe src="x"></iframe><object data="x"></object><embed src="x"><svg onload="x"></svg><b onclick="x">b</b>',
    );
    expect(out).not.toMatch(/onerror|onclick|onload|<script|<iframe|<object|<embed|<img|<svg/i);
    expect(out).toContain('a');
    expect(out).toContain('<b>b</b>');
  });

  it('drops javascript: (and data:) links but keeps http, https and mailto links', () => {
    expect(sanitizeLabelHtml('<a href="javascript:alert(1)">x</a>')).not.toMatch(/javascript:/i);
    expect(sanitizeLabelHtml('<a href="JaVaScRiPt:alert(1)">x</a>')).not.toMatch(/javascript:/i);
    expect(sanitizeLabelHtml('<a href="data:text/html,<script>x</script>">x</a>')).not.toMatch(/data:/i);
    expect(sanitizeLabelHtml('<a href="https://example.com/a">x</a>')).toContain('href="https://example.com/a"');
    expect(sanitizeLabelHtml('<a href="mailto:a@b.c">x</a>')).toContain('href="mailto:a@b.c"');
  });

  it("keeps draw.io's formatting: b, i, u, br, div, span, font, p, sup, sub, lists and inline styles", () => {
    const html =
      '<b>b</b><i>i</i><u>u</u><br><div style="text-align: center;">d</div><span style="color: rgb(255, 0, 0);">s</span><font color="#ff0000" face="Arial" size="3">f</font><p>p</p><sup>1</sup><sub>2</sub><ul><li>l</li></ul><ol><li>o</li></ol>';
    const out = sanitizeLabelHtml(html);
    for (const tag of ['<b>', '<i>', '<u>', '<br>', '<div style="text-align: center;">', '<span style="color: rgb(255, 0, 0);">', '<font color="#ff0000" face="Arial" size="3">', '<p>', '<sup>', '<sub>', '<ul>', '<ol>', '<li>'])
      expect(out).toContain(tag);
  });

  it('drops styles that would fetch something (the editor makes no network requests)', () => {
    const out = sanitizeLabelHtml('<span style="background-image: url(https://x.test/a.png); color: red">x</span>');
    expect(out).not.toMatch(/url\(/i);
    expect(out).toContain('x');
  });

  it('drops styles written with CSS escapes, comments or other fetching functions', () => {
    const payloads = [
      'background: u\\72l(https://x.test/a.png)',
      'background: \\75rl(https://x.test/a.png)',
      'background: ur\\6c(https://x.test/a.png)',
      'background: u\\000072l(https://x.test/a.png)',
      'background: \\75 rl(https://x.test/a.png)',
      'background-image: image-set("https://x.test/a.png" 1x)',
      'background-image: -webkit-image-set(url(https://x.test/a.png) 1x)',
      'background: image("https://x.test/a.png")',
      'width: expr\\65ssion(alert(1))',
      'width: expression(alert(1))',
      'background: u/**/rl(https://x.test/a.png)',
      'background: url/**/(https://x.test/a.png)',
      'b\\61ckground: url(https://x.test/a.png)',
      'color: red; background: u\\72l(//x.test/a.png); font-weight: bold',
    ];
    for (const p of payloads) {
      const out = sanitizeLabelHtml(`<span style="${p}">x</span>`);
      expect(out, p).not.toMatch(/\\|url|x\.test|expr|image/i);
      expect(out).toContain('x');
    }
    const kept = sanitizeLabelHtml('<span style="color: red; u\\72l: 1; font-weight: bold">x</span>');
    expect(kept).toContain('color: red');
    expect(kept).toContain('font-weight: bold');
    expect(sanitizeLabelHtml('<span style="background-image: linear-gradient(red, blue)">x</span>')).toContain('linear-gradient');
  });

  it('leaves plain text alone', () => {
    expect(sanitizeLabelHtml('core-sw-1')).toBe('core-sw-1');
  });
});

describe('escapeLabelText', () => {
  it('escapes &, < and > so typed text shows literally in an HTML label; newlines become <br>', () => {
    expect(escapeLabelText('<b>x</b> & y')).toBe('&lt;b&gt;x&lt;/b&gt; &amp; y');
    expect(escapeLabelText('a\nb')).toBe('a<br>b');
  });
});

const MODEL = (label: string, style = 'html=1;') => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="${label}" style="${style}" vertex="1" parent="1"><mxGeometry x="10" y="10" width="120" height="40" as="geometry"/></mxCell>
</root></mxGraphModel>`;
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function render(label: string, style?: string) {
  const container = document.body.appendChild(document.createElement('div'));
  engine = new MaxGraphEngine({ container });
  engine.load(MODEL(attr(label), style));
  return container;
}

describe('labels on the canvas', () => {
  it('a malicious HTML label from an imported file renders without handlers or scripts', () => {
    const c = render('<img src=x onerror="window.__xss=1"><b>bold</b><br>line<script>window.__xss=2</script><a href="javascript:window.__xss=3">l</a>');
    expect(c.querySelector('[onerror], script, img')).toBeNull();
    expect([...c.querySelectorAll('a')].every((a) => !/javascript:/i.test(a.getAttribute('href') ?? ''))).toBe(true);
    expect(c.querySelector('b')?.textContent).toBe('bold');
    expect(c.querySelector('br')).not.toBeNull();
    expect((window as unknown as { __xss?: unknown }).__xss).toBeUndefined();
    // The file's data is not changed by rendering: the stored label is kept as it was.
    expect(engine!.getCells()[0].label).toContain('onerror');
  });

  it('a label without html=1 is plain text, as in draw.io', () => {
    const c = render('<b>x</b> & y', 'rounded=1;');
    expect(c.querySelector('b')).toBeNull();
    expect(c.textContent).toContain('<b>x</b> & y');
  });

  it('the exported SVG has no handlers or scripts', () => {
    render('<img src=x onerror="window.__xss=1"><b>bold</b>');
    const svg = engine!.exportSvg()!.svg;
    expect(svg).not.toMatch(/onerror|<script|<img/i);
    expect(svg).toContain('bold');
  });
});

describe('setLabelText (plain-text edits from the schedule and the properties panel)', () => {
  it('on an HTML label, typed markup shows literally and the schedule reads it back as typed', () => {
    const c = render('old');
    engine!.setLabelText('a', '<b>x</b> & y');
    expect(engine!.getCells()[0].label).toBe('&lt;b&gt;x&lt;/b&gt; &amp; y');
    expect(c.querySelector('b')).toBeNull();
    expect(c.textContent).toContain('<b>x</b> & y');
    engine!.undo();
    expect(engine!.getCells()[0].label).toBe('old');
  });

  it('on a plain-text label, the text is stored as typed', () => {
    render('old', 'rounded=1;');
    engine!.setLabelText('a', '<b>x</b> & y');
    expect(engine!.getCells()[0].label).toBe('<b>x</b> & y');
  });

  it('a typed edge label round-trips through the schedule column', () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="200" y="0" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="e" value="" style="html=1;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    engine.setLabelText('e', '<b>x</b> & y');
    expect(buildSchedule(engine.getCells())[0].label).toBe('<b>x</b> & y');
    expect(container.querySelector('b')).toBeNull();
  });
});
