/**
 * Every link in every mail goes to the sending environment's origins: the app it serves, the
 * about site it links to (ABOUT_ORIGIN) and the API its links run through (A20). On dev and on a
 * self-hosted Worker the wordmark, "Open the app", the reminders' buttons, the footer and the
 * articles pointed at production while the import link beside them did not. Named no origins, a
 * mail keeps production's, as before.
 */
import { describe, expect, it } from 'vitest';
import deployWorkerWorkflow from '../../.github/workflows/deploy-worker.yml?raw';
import { mailSamples } from '../scripts/mail-samples';
import { mailSenderOf } from '../src/emailTemplates';
import type { Env } from '../src/index';
import { aboutOrigin, mailOriginsOf, mailOriginsWithApp } from '../src/reminders';
import { FAKE_SENDER, FAKE_SENDER_VARS } from './helpers/fake-sender';
import { mailAddresses, offOrigins } from './helpers/mail-links';
import { wrangler } from './helpers/wrangler-config';

const RUN = {
  appUrl: 'https://app.example.test',
  aboutUrl: 'https://about.example.test',
  apiUrl: 'https://api.example.test',
};

describe('the links in every mail', () => {
  const samples = mailSamples({ ...RUN, assetOrigin: RUN.appUrl });

  it.each(samples.map((sample) => [sample.name, sample] as const))(
    "%s goes only to the run's origins",
    (_, sample) => {
      const mail = sample.render();
      expect(mailAddresses(mail).length).toBeGreaterThan(0);
      expect(offOrigins(mail, [RUN.appUrl, RUN.aboutUrl, RUN.apiUrl])).toEqual([]);
    }
  );

  it('links the footer to the about site the run names', () => {
    const welcome = samples.find((sample) => sample.name === 'welcome')!.render();
    for (const page of ['', '/terms', '/privacy']) {
      expect(welcome.html).toContain(`href="${RUN.aboutUrl}${page}"`);
    }
    expect(welcome.text).toContain(`Open the app: ${RUN.appUrl}`);
  });

  it.each(mailSamples().map((sample) => [sample.name, sample] as const))(
    "%s keeps production's origins when the caller names none",
    (_, sample) => {
      expect(
        offOrigins(sample.render(), [
          'https://tokencircles.com',
          'https://about.tokencircles.com',
          'https://api.tokencircles.com',
        ])
      ).toEqual([]);
    }
  );
});

describe("a deployment's about site", () => {
  const configured = wrangler();

  it('is the one dev names, and production keeps the default', () => {
    expect(configured.env.dev!.vars!.ABOUT_ORIGIN).toBe('https://dev.about.tokencircles.com');
    // Production's value is the default in code, so nothing in its block changes it.
    expect(configured.env.prod!.vars!.ABOUT_ORIGIN).toBeUndefined();
    expect(aboutOrigin({} as Env)).toBe('https://about.tokencircles.com');
  });

  it("is read from ABOUT_ORIGIN, beside the app the mails' links open", () => {
    const run = {
      ABOUT_ORIGIN: RUN.aboutUrl,
      CORS_ORIGIN: RUN.appUrl,
    } as Env;
    expect(aboutOrigin(run)).toBe(RUN.aboutUrl);
    expect(mailOriginsOf(run)).toEqual({
      appUrl: RUN.appUrl,
      aboutUrl: RUN.aboutUrl,
      assetOrigin: RUN.appUrl,
    });
  });
});

describe("a deployment's sender, the legal name and postal address in every footer", () => {
  it('is read from its four PUBLIC_COMPANY_* vars, beside its origins', () => {
    const run = {
      ABOUT_ORIGIN: RUN.aboutUrl,
      CORS_ORIGIN: RUN.appUrl,
      ...FAKE_SENDER_VARS,
    } as Env;
    expect(mailOriginsOf(run)).toEqual({
      appUrl: RUN.appUrl,
      aboutUrl: RUN.aboutUrl,
      assetOrigin: RUN.appUrl,
      sender: FAKE_SENDER,
    });
    // A mail a request sends links into the app that request came from, with the same sender.
    const local = 'http://127.0.0.1:3840';
    expect(mailOriginsWithApp(run, local)).toEqual({
      appUrl: local,
      aboutUrl: RUN.aboutUrl,
      assetOrigin: local,
      sender: FAKE_SENDER,
    });
  });

  it('is none where the deployment names none, as in local development and the tests', () => {
    expect(mailOriginsOf({} as Env).sender).toBeUndefined();
    expect(mailOriginsWithApp({} as Env, RUN.appUrl).sender).toBeUndefined();
  });

  it.each(Object.keys(FAKE_SENDER_VARS))(
    'is none while %s is unset, empty or blank, and reading it throws nothing',
    (name) => {
      for (const value of [undefined, '', ' \n\t ']) {
        const vars = { ...FAKE_SENDER_VARS, [name]: value };
        expect(mailSenderOf(vars)).toBeUndefined();
        expect(mailOriginsOf(vars as Env).sender).toBeUndefined();
      }
    }
  );

  it('trims each value and reads a run of spaces or line breaks in it as one space', () => {
    expect(
      mailSenderOf({
        PUBLIC_COMPANY_NAME: '  Primjer Studio,\n obrt za testiranje,  vl. Ana Primjer \n',
        PUBLIC_COMPANY_STREET: 'Testna ulica 1 ',
        PUBLIC_COMPANY_CITY: '10000   Zagreb',
        PUBLIC_COMPANY_COUNTRY: '\tCroatia',
      })
    ).toEqual(FAKE_SENDER);
  });

  it('reads a value that is not text as none, and throws nothing', () => {
    expect(mailSenderOf({ ...FAKE_SENDER_VARS, PUBLIC_COMPANY_CITY: { city: 1 } })).toBeUndefined();
    expect(mailSenderOf({ ...FAKE_SENDER_VARS, PUBLIC_COMPANY_COUNTRY: 385 })).toBeUndefined();
  });

  it('is what every deploy hands the Worker, under the names it reads', () => {
    // A name the Worker reads that the deploy does not pass would leave every footer without the
    // address, and nothing would say so. What the two steps do with the values is in
    // frontend/src/__tests__/deploySenderAddress.test.ts, which runs them.
    const steps = deployWorkerWorkflow.split(/\n {6}- /).slice(1);
    const step = (name: string) => {
      const found = steps.filter((s) => s.startsWith(`name: ${name}`));
      expect(found, name).toHaveLength(1);
      return found[0]!;
    };
    const check = step("Check the sender's name and address secrets");
    const checkRegistry = step('Check the seller registry number secret (prod)');
    const deploy = step('Deploy worker');
    const names = Object.keys(FAKE_SENDER_VARS);
    const passed = [...deploy.matchAll(/--var "([A-Z_]+):\$\{\1\}"/g)].map((flag) => flag[1]);
    expect([...passed].sort()).toEqual([...names, 'SELLER_REGISTRY_NUMBER'].sort());
    // Each comes from the repository secret of that name.
    for (const name of names) {
      for (const s of [check, deploy])
        expect(s).toContain(`\n          ${name}: \${{ secrets.${name} }}`);
    }
    for (const s of [checkRegistry, deploy]) {
      expect(s).toContain(
        '\n          SELLER_REGISTRY_NUMBER: ${{ secrets.SELLER_REGISTRY_NUMBER }}'
      );
    }
  });

  it('is in no block of wrangler.jsonc: the deploy passes it, from repository secrets', () => {
    const configured = wrangler();
    const blocks = [configured.vars, ...Object.values(configured.env).map((env) => env.vars)];
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (const vars of blocks) {
      for (const name of [...Object.keys(FAKE_SENDER_VARS), 'SELLER_REGISTRY_NUMBER'])
        expect(vars ?? {}).not.toHaveProperty(name);
    }
  });
});
