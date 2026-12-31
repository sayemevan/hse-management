import { describe, expect, it } from 'vitest';

import { renderLayout, senderWithName } from '../src/platform/email/email-layout';

describe('US-072 the sender line', () => {
  const from = 'HSE Platform <no-reply@example.com>';

  it('names the company in front of the platform', () => {
    expect(senderWithName(from, 'Acme Construction')).toBe(
      '"Acme Construction (HSE Platform)" <no-reply@example.com>',
    );
    expect(senderWithName(from, undefined)).toBe(from);
    expect(senderWithName('no-reply@example.com', 'شركة البناء')).toBe(
      '"شركة البناء" <no-reply@example.com>',
    );
  });

  it('a name can add neither an address nor a header', () => {
    const line = senderWithName(from, 'A" <evil@example.com>\r\nBcc: x@example.com');
    expect(line).not.toMatch(/[\r\n]/);
    expect(line.match(/[<>"]/g)).toEqual(['"', '"', '<', '>']);
    expect(line.endsWith('<no-reply@example.com>')).toBe(true);
  });
});

describe('US-072 the layout', () => {
  it('turns isolates into markup and escapes what people wrote', () => {
    const { html } = renderLayout('ar', {
      subject: 's',
      heading: 'h',
      paragraphs: ['\u2066RMX-02\u2069 <b>'],
      footer: '\u2068Acme Co.\u2069',
    });
    expect(html).toContain('<span dir="ltr">RMX-02</span> &lt;b&gt;');
    expect(html).toContain('<bdi>Acme Co.</bdi>');
  });
});
