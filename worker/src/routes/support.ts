import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { sendMail } from '../email';
import { renderSupportAck } from '../emailTemplates';
import { enforce, clientIp, rateLimit } from '../ratelimit';
import { captchaRejection, verifyTurnstileDetailed } from '../turnstile';
import { mailOriginsOf } from '../reminders';
import { requestTimeZone } from '../local-date';
import { CAPTCHA_ACTIONS } from '../../../shared/captchaActions';
import { refusalOf } from '../../../shared/refusal';
import { noProblems, supportProblems } from '../../../shared/signInSchema';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Public support contact form. Relays the user's message to the PRIVATE support inbox
// (env.SUPPORT_EMAIL — a worker secret, never sent to the client) via Resend, with the
// sender's address as reply-to so the team can reply directly. Gated by Turnstile and
// rate-limited per IP.
export const supportRoutes = new Hono<AppEnv>();

supportRoutes.post('/api/support/contact', async (c) => {
  const rl = await enforce(c, `support:${clientIp(c)}`, 5, 3600);
  if (rl) return rl;
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    message?: string;
    subject?: string;
    turnstileToken?: string;
  };
  // This endpoint is unauthenticated and sends TWO emails per accepted request — the relay, and an
  // acknowledgement to a caller-supplied, unverified address. The per-IP cap alone does not bound
  // that: rotating IPs walk straight past it, and the cost lands on the sending domain's
  // reputation, which is what puts recipients on Resend's suppression list in the first place.
  // A captcha is what makes each attempt cost something. Same gate the auth routes already use.
  const captcha = await verifyTurnstileDetailed(c, body.turnstileToken, [CAPTCHA_ACTIONS.support]);
  if (!captcha.ok) return captchaRejection(c, captcha);
  const email = (body.email ?? '').trim();
  const message = (body.message ?? '').trim();
  // The field each problem is about, in the words the form uses (shared/signInSchema.ts).
  const refused = supportProblems({ email, message });
  if (!noProblems(refused)) return c.json(refusalOf(refused), 400);

  // Not configured (no SUPPORT_EMAIL secret) → accept but no-op, so the UI degrades gracefully.
  if (!c.env.SUPPORT_EMAIL) {
    console.log('[support] SUPPORT_EMAIL not configured; message dropped');
    return c.json({ ok: true, delivered: false });
  }

  const subject = ((body.subject ?? '').trim() || 'Support request').slice(0, 120);
  // Short, human-friendly tracking id — included in both emails and the API response so a request
  // is easy to reference. (Email is the record for now; persist to D1 later for a queryable queue.)
  const ticketId = `TC-${crypto.randomUUID().split('-')[0].toUpperCase()}`;
  const html = `<p><strong>Request ID:</strong> ${ticketId}</p>
    <p><strong>From:</strong> ${escapeHtml(email)}</p>
    <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
    <hr>
    <p style="white-space:pre-wrap">${escapeHtml(message)}</p>`;
  const r = await sendMail(
    c.env,
    c.env.SUPPORT_EMAIL,
    `[Token Circles] ${subject} (${ticketId})`,
    html,
    { replyTo: email }
  );
  // Ties the ticket to the Resend row. `r.sent` only means Resend took the message: a suppressed
  // recipient is accepted with a 2xx and never delivered, so when a request goes missing this
  // pairing is what turns "somewhere in the logs" into one lookup.
  console.log(`[support] ${ticketId} relay sent=${r.sent} resendId=${r.id ?? 'none'}`);

  // Best-effort acknowledgement back to the user. Sent ONLY if the support relay actually went
  // through, and it deliberately does NOT echo the user-supplied message back: `email` is
  // unverified, so reflecting attacker-chosen text would turn this into a branded, DKIM-signed
  // phishing/spam relay to arbitrary recipients. A generic confirmation + ticket id carries no
  // attacker-controlled payload. Per-email rate-limited too, so one target address can't be mailed
  // repeatedly from rotating IPs. No reply-to override → replies go to From (hello@), keeping
  // SUPPORT_EMAIL private.
  const ackRl = await rateLimit(c.env, `support-email:${email.toLowerCase()}`, 3, 3600);
  if (r.sent && ackRl.ok) {
    const ack = renderSupportAck({
      ticketId,
      ...mailOriginsOf(c.env),
      timeZone: requestTimeZone(c),
    });
    await sendMail(c.env, email, ack.subject, ack.html, { text: ack.text }).catch(() => {
      /* ack is best-effort; the support message already went through */
    });
  }

  return c.json({ ok: true, delivered: r.sent, ticketId });
});
