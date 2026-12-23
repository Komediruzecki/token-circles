/**
 * The mail layout of 2026-10-11 (renderMail in emailTemplates.ts), on its own: the shape every mail
 * in it shares, whatever it says. The mails themselves are tested in email-templates.test.ts.
 *
 * The shape is the one the design settled: the wordmark above the card, the engraved art flush at
 * the top of the card, then an eyebrow, one headline, one or two short paragraphs, a button and at
 * most one list of numbered steps, and the footer outside the card. Dark by default, paper in light
 * mode through prefers-color-scheme, and every dark colour also an attribute, which classic Outlook
 * reads where it ignores CSS.
 */
import { describe, expect, it } from 'vitest';
import { renderMail, type MailSpec } from '../src/emailTemplates';
import { FAKE_SENDER, FAKE_SENDER_HTML, fakeSenderPartsIn } from './helpers/fake-sender';

const LINK = 'https://app.example/#thing?a=1&b=2';

const SPEC: MailSpec = {
  subject: 'A subject for the layout test',
  preheader: 'The line beside the subject.',
  art: 'banner',
  headline: 'One headline.',
  paragraphs: ['The first paragraph.', 'The second paragraph.'],
  buttons: [{ label: 'Do the thing', href: LINK }],
  notes: ['A note under the button.'],
  paste: LINK,
  aside: 'Below the rule.',
  reason: 'You are getting this because a test asked for it.',
  assetOrigin: 'https://dev.example',
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * The markup of the card: from its <td class="tc-card"> to the </td> that closes it, found by
 * counting the cells opened and closed inside it.
 */
function cardOf(html: string): { start: number; end: number; inner: string } {
  const start = html.indexOf('<td class="tc-card"');
  expect(start, 'the card').toBeGreaterThan(-1);
  const tags = /<td\b|<\/td>/g;
  tags.lastIndex = start + 1;
  let depth = 1;
  for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
    depth += tag[0] === '</td>' ? -1 : 1;
    if (depth === 0) {
      const end = tag.index + tag[0].length;
      return { start, end, inner: html.slice(html.indexOf('>', start) + 1, tag.index) };
    }
  }
  throw new Error('the card is never closed');
}

describe('the mail layout', () => {
  it('puts the wordmark above the card, the art flush at its top, and the footer outside it', () => {
    const { html } = renderMail(SPEC);
    const card = cardOf(html);

    const wordmark = html.indexOf('https://dev.example/icon-192.png');
    expect(wordmark).toBeGreaterThan(-1);
    expect(wordmark).toBeLessThan(card.start);
    expect(html.slice(wordmark, card.start)).toContain('Token Circles');

    // The first row of the card is the art, in a cell with no padding, its top corners rounded
    // like the card's.
    const firstRow =
      /^<table[^>]*><tr><td style="padding:0;font-size:0;line-height:0"><img [^>]*>/.exec(
        card.inner
      );
    expect(firstRow, card.inner.slice(0, 300)).not.toBeNull();
    expect(firstRow![0]).toContain('banner-engraved-night-v1.jpg');
    expect(firstRow![0]).toContain('border-radius:18px 18px 0 0');

    const footer = html.indexOf('Your money, in clear orbit.');
    expect(footer).toBeGreaterThan(card.end);
    expect(html.indexOf(SPEC.reason)).toBeGreaterThan(card.end);
    expect(card.inner).not.toContain('Your money, in clear orbit.');
  });

  it('holds the card at 600 px in classic Outlook, in a table only Outlook for Windows reads', () => {
    // Outlook for Windows ignores max-width, so the card would run the width of the window: a
    // conditional comment that only its Word engine reads wraps the column in a fixed 600 px table.
    const { html } = renderMail(SPEC);
    const card = cardOf(html);
    const blocks = [...html.matchAll(/<!--\[if mso\]>([\s\S]*?)<!\[endif\]-->/g)];
    expect(blocks.map((block) => block[1])).toEqual([
      '<table role="presentation" align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px"><tr><td>',
      '</td></tr></table>',
    ]);
    const [open, close] = blocks;
    // Around the whole column: the wordmark, the card and the footer.
    expect(open!.index).toBeLessThan(html.indexOf('https://dev.example/icon-192.png'));
    expect(open!.index).toBeLessThan(card.start);
    expect(close!.index).toBeGreaterThan(card.end);
    expect(close!.index).toBeGreaterThan(html.indexOf(SPEC.reason));
    // Inside the page's centring cell, and nothing but the column between the two.
    expect(html.slice(0, open!.index)).toMatch(
      /<td align="center" style="padding:22px 12px 30px">\n$/
    );
    expect(html.slice(close!.index + close![0].length)).toMatch(
      /^\n<\/td><\/tr><\/table>\n<\/body>/
    );
  });

  it('holds the headline, the paragraphs, the button, its notes and the aside inside the card, in that order', () => {
    const { inner } = cardOf(renderMail(SPEC).html);
    const order = [
      '<h1',
      'One&nbsp;headline.',
      'The first paragraph.',
      'The second paragraph.',
      '>Do the thing</a>',
      'A note under the button.',
      'If the button doesn&#39;t open, paste this into your browser:',
      'Below the rule.',
    ].map((part) => inner.indexOf(part));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // One headline.
    expect(inner.match(/<h1\b/g)).toHaveLength(1);
  });

  it('is dark by default, with every colour of the page, the card and the button also set as an attribute', () => {
    const { html } = renderMail(SPEC);
    // Drawn dark, declared "light only" so the Gmail apps do not recolour it (mail-color-scheme.test.ts).
    expect(html).toContain('<meta name="color-scheme" content="light only">');
    expect(html).toMatch(
      /<body id="body" class="tc-page" bgcolor="#0b1020" style="[^"]*background:#0b1020/
    );
    expect(html).toMatch(/<table [^>]*class="tc-page"[^>]*bgcolor="#0b1020"/);
    expect(html).toMatch(/<td class="tc-card" bgcolor="#151d31" style="background:#151d31/);
    expect(html).toMatch(/<td class="tc-btn-td" bgcolor="#6e9bff" style="background:#6e9bff/);
    expect(html).toContain('color:#eef2ff');
  });

  it('turns to paper in light mode through prefers-color-scheme', () => {
    const { html } = renderMail(SPEC);
    const light = /@media \(prefers-color-scheme: light\) \{([\s\S]*?)\n\}/.exec(html);
    expect(light).not.toBeNull();
    for (const rule of [
      '.tc-page { background:#eeeae1 !important; }',
      '.tc-card { background:#fbf9f4 !important; }',
      '.tc-text { color:#141b30 !important; }',
      '.tc-link { color:#2f5cc4 !important; }',
      '.tc-btn-td { background:#2f5cc4 !important; }',
      '.tc-btn { color:#ffffff !important; }',
    ]) {
      expect(light![1]).toContain(rule);
    }
  });

  it('sets every word in the system font stack, never a serif', () => {
    const { html } = renderMail(SPEC);
    expect(html).toContain(FONT);
    expect(html).not.toMatch(/Georgia|Times New Roman|[^-]serif/);
  });

  it('loads its art and the wordmark from the sending app, under names that never change', () => {
    const banner = renderMail(SPEC).html;
    expect(banner).toContain(
      '<img src="https://dev.example/email/banner-engraved-night-v1.jpg" width="600" height="180" alt=""'
    );
    const hero = renderMail({
      ...SPEC,
      art: 'hero',
      artHref: 'https://app.example/#dashboard',
    }).html;
    expect(hero).toContain(
      '<a href="https://app.example/#dashboard" style="display:block"><img src="https://dev.example/email/hero-engraved-night-v1.jpg" width="600" height="280" alt=""'
    );
    // The production app when the caller names no origin.
    expect(renderMail({ ...SPEC, assetOrigin: undefined }).html).toContain(
      'src="https://tokencircles.com/email/banner-engraved-night-v1.jpg"'
    );
  });

  it('escapes every word and link it is given', () => {
    const { html } = renderMail({
      ...SPEC,
      headline: 'A <script>headline</script>',
      paragraphs: [['To ', { strong: '<b>new</b>@example.com' }, '.']],
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('A&nbsp;&lt;script&gt;headline&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;new&lt;/b&gt;@example.com</strong>');
    expect(html).toContain('href="https://app.example/#thing?a=1&amp;b=2"');
  });

  it('writes a text twin with the same words and links, and no markup', () => {
    const { text } = renderMail({
      ...SPEC,
      paragraphs: [['To ', { strong: 'new@example.com' }, ', today.'], 'The second paragraph.'],
    });
    for (const part of [
      'One headline.',
      'To new@example.com, today.',
      'The second paragraph.',
      `Do the thing: ${LINK}`,
      'A note under the button.',
      'Below the rule.',
      SPEC.reason,
      'https://tokencircles.com',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/<[a-z/][^>]*>/i);
    expect(text).not.toContain('&#39;');
  });

  it('shows a code large and monospaced, right under the headline', () => {
    const { html, text } = renderMail({ ...SPEC, code: '123456' });
    const code = /<td class="tc-code"[^>]*>([\s\S]*?)<\/td>/.exec(html);
    expect(code).not.toBeNull();
    expect(code![1]).toContain('>123456<');
    expect(code![1]).toMatch(/font:700 3\dpx\/1(\.\d+)? ui-monospace,/);
    expect(html.indexOf('123456')).toBeGreaterThan(html.indexOf('One&nbsp;headline.'));
    expect(html.indexOf('123456')).toBeLessThan(html.indexOf('The first paragraph.'));
    expect(text).toContain('One headline.\n\n123456\n');
  });

  it('takes a second button, set apart from the first as the quieter one', () => {
    const { html, text } = renderMail({
      ...SPEC,
      buttons: [
        { label: 'Sign in', href: 'https://app.example/' },
        { label: 'Reset password', href: 'https://app.example/#reset' },
      ],
    });
    expect(html).toMatch(
      /<td class="tc-btn-td" bgcolor="#6e9bff"[^>]*><a class="tc-btn"[^>]*>Sign in<\/a>/
    );
    expect(html).toMatch(/<td class="tc-btn2-td"[^>]*><a class="tc-btn2"[^>]*>Reset password<\/a>/);
    expect(html).not.toMatch(/<td class="tc-btn2-td"[^>]*bgcolor/);
    expect(text).toContain(
      'Sign in: https://app.example/\nReset password: https://app.example/#reset'
    );
  });

  it('makes its button full width on a phone, and stacks a second one under the first', () => {
    const phone = /@media \(max-width: 480px\) \{([\s\S]*?)\n\}/.exec(renderMail(SPEC).html);
    expect(phone).not.toBeNull();
    for (const rule of [
      '.tc-btn-table { width:100% !important; }',
      '.tc-btn-table td { display:block !important; width:auto !important; }',
      '.tc-btn-gap { height:10px !important; }',
      '.tc-btn, .tc-btn2 { display:block !important; text-align:center !important; }',
    ]) {
      expect(phone![1]).toContain(rule);
    }
    const two = renderMail({
      ...SPEC,
      buttons: [
        { label: 'Sign in', href: 'https://app.example/' },
        { label: 'Reset password', href: 'https://app.example/' },
      ],
    }).html;
    expect(two).toMatch(/<\/td><td class="tc-btn-gap"[^>]*>&nbsp;<\/td><td class="tc-btn2-td"/);
  });

  it('numbers its steps, each with its link', () => {
    const { html, text } = renderMail({
      ...SPEC,
      steps: {
        title: 'Where to go first',
        items: [
          { title: 'First', text: 'Do this first.', link: { label: 'Open A', href: 'https://a/' } },
          { title: 'Second', text: 'Then this.', link: { label: 'Open B', href: 'https://b/' } },
        ],
      },
    });
    expect(html).toMatch(/>1<\/td><td valign="top"><div class="tc-text"[^>]*>First<\/div>/);
    expect(html).toMatch(/>2<\/td><td valign="top"><div class="tc-text"[^>]*>Second<\/div>/);
    expect(html).toContain('>Open A →</a>');
    expect(text).toContain(
      'Where to go first\n\n1. First\nDo this first.\nOpen A: https://a/\n\n2. Second'
    );
  });

  it('leaves a step without a link as its title and words, in the HTML and the text twin', () => {
    // For a mail whose reader cannot open a page yet, as before an address is confirmed.
    const { html, text } = renderMail({
      ...SPEC,
      steps: {
        title: 'Once you are in',
        items: [
          { title: 'First', text: 'Do this first.' },
          { title: 'Second', text: 'Then this.', link: { label: 'Open B', href: 'https://b/' } },
        ],
      },
    });
    const first = /<div class="tc-text"[^>]*>First<\/div>([\s\S]*?)<\/td><\/tr><\/table>/.exec(
      html
    );
    expect(first).not.toBeNull();
    expect(first![1]).not.toContain('<a ');
    expect(html).toContain('>Open B →</a>');
    expect(text).toContain('1. First\nDo this first.\n\n2. Second\nThen this.\nOpen B: https://b/');
  });

  it('centres the footer, one block a line, with the reason set apart at its foot', () => {
    const unsubUrl = 'https://api.example/api/notifications/unsubscribe?token=t';
    const { html, text } = renderMail({ ...SPEC, unsubUrl });
    const footer = html.slice(cardOf(html).end);
    expect(footer).toMatch(/^\s*<\/tr>\s*<tr><td align="center" style="[^"]*text-align:center">/);
    const blocks = [...footer.matchAll(/<p [^>]*style="([^"]*)">(.*?)<\/p>/g)];
    const words = blocks.map((b) => b[2]!.replace(/<[^>]+>/g, '').replaceAll('&nbsp;', ' '));
    expect(words).toEqual([
      'Your money, in clear orbit. Open source and local-first.',
      'About · GitHub · Terms · Privacy'.replaceAll('·', '&middot;'),
      `&copy; ${new Date().getUTCFullYear()} Token Circles &middot; AGPL-3.0`,
      'hello@tokencircles.com',
      `${SPEC.reason} Unsubscribe`,
    ]);
    // The row of links breaks nowhere: no-break spaces round each dot, and nowrap on the row.
    expect(blocks[1]![1]).toContain('white-space:nowrap');
    expect(blocks[1]![2]!.replace(/<[^>]+>/g, '')).not.toMatch(/ /);
    expect(blocks[4]![1]).toMatch(/^margin:18px 0 0;/);
    // The tagline breaks only between its sentences: "local-first." never splits at its hyphen.
    expect(blocks[0]![2]).toBe(
      '<span style="white-space:nowrap">Your money, in clear orbit.</span> <span style="white-space:nowrap">Open source and local-first.</span>'
    );
    expect(text.slice(text.indexOf('Your money, in clear orbit.'))).toBe(
      [
        'Your money, in clear orbit. Open source and local-first.',
        'Open the app: https://tokencircles.com',
        'About: https://about.tokencircles.com',
        'GitHub: https://github.com/Komediruzecki/token-circles',
        'Terms: https://about.tokencircles.com/terms',
        'Privacy: https://about.tokencircles.com/privacy',
        `© ${new Date().getUTCFullYear()} Token Circles · AGPL-3.0`,
        'hello@tokencircles.com',
        '',
        SPEC.reason,
        `Unsubscribe: ${unsubUrl}`,
      ].join('\n')
    );
  });

  it("prints the sender's legal name and postal address under the contact address, above the reason", () => {
    // US CAN-SPAM wants the sender's postal address in every commercial mail, and the owner's rule
    // puts it on every mail: a line for the name, one for the address, muted 12 px like the
    // copyright and the contact address, in the HTML and the text twin alike.
    const unsubUrl = 'https://api.example/api/notifications/unsubscribe?token=t';
    const { html, text } = renderMail({ ...SPEC, unsubUrl, sender: FAKE_SENDER });
    const footer = html.slice(cardOf(html).end);
    const blocks = [...footer.matchAll(/<p [^>]*style="([^"]*)">(.*?)<\/p>/g)];
    const words = blocks.map((b) => b[2]!.replace(/<[^>]+>/g, '').replaceAll('&nbsp;', ' '));
    expect(words.slice(2)).toEqual([
      `&copy; ${new Date().getUTCFullYear()} Token Circles &middot; AGPL-3.0`,
      'hello@tokencircles.com',
      'Primjer Studio, obrt za testiranje, vl. Ana Primjer',
      'Testna ulica 1, 10000 Zagreb, Croatia',
      `${SPEC.reason} Unsubscribe`,
    ]);
    for (const [line, style] of [
      [blocks[4]!, 'margin:4px 0 0;'],
      [blocks[5]!, 'margin:0;'],
    ] as const) {
      expect(line[0]).toMatch(/^<p class="tc-muted" style="/);
      expect(line[1]).toBe(`${style}font:12px/1.6 ${FONT};color:#8f9cbd;`);
    }
    // The reason stays set apart, 18 px below the address.
    expect(blocks[6]![1]).toMatch(/^margin:18px 0 0;/);
    expect(text.slice(text.indexOf('hello@tokencircles.com'))).toBe(
      [
        'hello@tokencircles.com',
        'Primjer Studio, obrt za testiranje, vl. Ana Primjer',
        'Testna ulica 1, 10000 Zagreb, Croatia',
        '',
        SPEC.reason,
        `Unsubscribe: ${unsubUrl}`,
      ].join('\n')
    );
  });

  it('lets the sender wrap on a phone, keeping the last two words of the name and the postcode with its city', () => {
    // A 320 px phone leaves the footer 264 px, less than a long legal name needs, so neither line
    // is nowrap. Each breaks only at a space, so no line starts with a dot or a comma.
    const { html } = renderMail({ ...SPEC, sender: FAKE_SENDER });
    for (const line of FAKE_SENDER_HTML) expect(html).toContain(line);
    const lines = [...html.matchAll(/<p [^>]*style="([^"]*)">([^<]*)<\/p>/g)].filter((m) =>
      FAKE_SENDER_HTML.includes(`>${m[2]}</p>` as (typeof FAKE_SENDER_HTML)[number])
    );
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line[1]).not.toContain('nowrap');
  });

  it.each([
    ['no sender', undefined],
    ['an empty name', { ...FAKE_SENDER, name: '' }],
    ['a street of spaces', { ...FAKE_SENDER, street: '   ' }],
    ['no city', { ...FAKE_SENDER, city: undefined as unknown as string }],
    ['an empty country', { ...FAKE_SENDER, country: '' }],
  ])('leaves the name and the address out, with nothing in their place, given %s', (_, sender) => {
    const unsubUrl = 'https://api.example/api/notifications/unsubscribe?token=t';
    const mail = renderMail({ ...SPEC, unsubUrl, sender });
    // The same mail, word for word, as one rendered with no sender at all.
    expect(mail).toEqual(renderMail({ ...SPEC, unsubUrl }));
    expect(fakeSenderPartsIn(mail)).toEqual([]);
    expect(mail.text).toContain(`hello@tokencircles.com\n\n${SPEC.reason}`);
  });

  it("escapes the sender's name and address in the HTML, and keeps them as written in the text twin", () => {
    const sender = {
      name: 'Primjer & Test <b>Studio</b> "Proba"',
      street: "Testna <script>alert('x')</script> 1",
      city: '10000 Zagreb',
      country: 'Croatia',
    };
    const { html, text } = renderMail({ ...SPEC, sender });
    expect(html).not.toContain('<b>Studio');
    expect(html).not.toContain('<script>');
    expect(html).toContain(
      '>Primjer &amp; Test &lt;b&gt;Studio&lt;/b&gt;&nbsp;&quot;Proba&quot;</p>'
    );
    expect(html).toContain(
      '>Testna &lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; 1, 10000&nbsp;Zagreb, Croatia</p>'
    );
    expect(text).toContain(`\n${sender.name}\n${sender.street}, 10000 Zagreb, Croatia\n`);
  });

  it('weighs a few kilobytes, far under the 102 KB at which Gmail clips a mail', () => {
    const { html } = renderMail(SPEC);
    expect(new TextEncoder().encode(html).length).toBeLessThan(12 * 1024);
  });

  it('takes tables of figures: escaped, aligned, each row a line of the text twin', () => {
    const { html, text } = renderMail({
      ...SPEC,
      tables: [
        {
          title: 'Where it <went>',
          columns: [{ label: 'Name' }, { label: 'Amount', align: 'right' }],
          rows: [
            {
              cells: [{ text: 'Rent & <b>more</b>', dot: '#6e9bff' }, { text: '€950.00' }],
              text: '- Rent & <b>more</b>: €950.00',
            },
            {
              cells: [
                { text: 'Odd', dot: 'url(javascript:x)' },
                { text: 'In 3 days', tone: 'over' },
              ],
              text: '- Odd: in 3 days',
            },
          ],
        },
        { rows: [], empty: 'Nothing here.' },
      ],
    });
    const { inner } = cardOf(html);
    expect(inner).toContain('Where it &lt;went&gt;');
    expect(inner).toContain('Rent &amp; &lt;b&gt;more&lt;/b&gt;');
    expect(inner).not.toContain('<b>more</b>');
    expect(inner).toMatch(
      /<td class="tc-text tc-rule tc-cell tc-cell-gap" align="right"[^>]*white-space:nowrap[^>]*>€950\.00<\/td>/
    );
    // A colour that is not #rrggbb never reaches a style; a number keeps its unit.
    expect(inner).toContain('background:#6e9bff');
    expect(inner).not.toContain('javascript');
    expect(inner).toMatch(/<td class="tc-over [^>]*color:#ff9d9d[^>]*>In 3&nbsp;days<\/td>/);
    expect(inner).toContain('Nothing here.');
    // Under the paragraphs, above the button.
    expect(inner.indexOf('The second paragraph.')).toBeLessThan(inner.indexOf('Where it'));
    expect(inner.indexOf('Nothing here.')).toBeLessThan(inner.indexOf('>Do the thing</a>'));
    expect(text).toContain(
      'The second paragraph.\n\nWhere it <went>\n- Rent & <b>more</b>: €950.00\n- Odd: in 3 days\n\nNothing here.\n\nDo the thing:'
    );
    // The status colours turn darker on paper, and only a mail with a table carries their rules.
    const light = /@media \(prefers-color-scheme: light\) \{([\s\S]*?)\n\}/.exec(html)![1]!;
    expect(light).toContain('.tc-over { color:#b42318 !important; }');
    expect(renderMail(SPEC).html).not.toContain('.tc-over');
  });

  it("puts a reminder's unsubscribe link in the footer, after the reason, and in the text twin", () => {
    const unsubUrl = 'https://api.example/api/notifications/unsubscribe?token=t&x=1';
    const { html, text } = renderMail({ ...SPEC, unsubUrl });
    const card = cardOf(html);
    const link = html.indexOf(
      'href="https://api.example/api/notifications/unsubscribe?token=t&amp;x=1"'
    );
    expect(link).toBeGreaterThan(card.end);
    expect(link).toBeGreaterThan(html.indexOf(SPEC.reason));
    expect(text.endsWith(`${SPEC.reason}\nUnsubscribe: ${unsubUrl}`)).toBe(true);
    expect(renderMail(SPEC).html).not.toContain('Unsubscribe');
  });

  it('words the unsubscribe link as the mail asks, in the footer and in the text twin', () => {
    // The week-one mails' link stops those two mails only, and says so.
    const unsubUrl = 'https://api.example/api/notifications/unsubscribe?token=t&list=week-one';
    const { html, text } = renderMail({ ...SPEC, unsubUrl, unsubLabel: 'Stop first-week mails' });
    expect(html).toContain(
      'href="https://api.example/api/notifications/unsubscribe?token=t&amp;list=week-one" style="color:#'
    );
    expect(html).toMatch(/>Stop first-week mails<\/a>/);
    expect(html).not.toContain('>Unsubscribe<');
    expect(text.endsWith(`${SPEC.reason}\nStop first-week mails: ${unsubUrl}`)).toBe(true);
  });
});
