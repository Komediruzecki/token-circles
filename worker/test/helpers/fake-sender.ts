/**
 * A sender plainly not real, for the tests of the legal name and postal address every mail's footer
 * prints (emailTemplates.ts MailSender). A deployment's real sender lives in the repository's
 * secrets and never in a file here.
 */
export const FAKE_SENDER = {
  name: 'Primjer Studio, obrt za testiranje, vl. Ana Primjer',
  street: 'Testna ulica 1',
  city: '10000 Zagreb',
  country: 'Croatia',
} as const;

/** FAKE_SENDER under the names a deployment's vars give it (deploy-worker.yml). */
export const FAKE_SENDER_VARS = {
  PUBLIC_COMPANY_NAME: FAKE_SENDER.name,
  PUBLIC_COMPANY_STREET: FAKE_SENDER.street,
  PUBLIC_COMPANY_CITY: FAKE_SENDER.city,
  PUBLIC_COMPANY_COUNTRY: FAKE_SENDER.country,
} as const;

/** The two lines FAKE_SENDER gives a text twin: the name, then the address. */
export const FAKE_SENDER_TEXT = `${FAKE_SENDER.name}\n${FAKE_SENDER.street}, ${FAKE_SENDER.city}, ${FAKE_SENDER.country}`;

/**
 * The same two lines as the HTML footer ends them: the name's last two words held together, and
 * the postcode with its city.
 */
export const FAKE_SENDER_HTML = [
  '>Primjer Studio, obrt za testiranje, vl. Ana&nbsp;Primjer</p>',
  '>Testna ulica 1, 10000&nbsp;Zagreb, Croatia</p>',
] as const;

/** Whether a mail's HTML and its text twin each carry FAKE_SENDER's two lines. */
export function fakeSenderIn(mail: { html: string; text: string }): {
  html: boolean;
  text: boolean;
} {
  return {
    html: FAKE_SENDER_HTML.every((line) => mail.html.includes(line)),
    text: mail.text.includes(`\n${FAKE_SENDER_TEXT}\n`),
  };
}

/** The parts of FAKE_SENDER's name and street a mail shows anywhere: none, where it names no sender. */
export function fakeSenderPartsIn(mail: { html: string; text: string }): string[] {
  const html = mail.html.replaceAll('&nbsp;', ' ');
  return ['Primjer Studio', 'vl. Ana Primjer', FAKE_SENDER.street].filter(
    (part) => html.includes(part) || mail.text.includes(part)
  );
}
