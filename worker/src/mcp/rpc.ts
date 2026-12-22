import type { Context } from 'hono';
import type { AppEnv } from '../index';
import { assertScope } from '../apitoken';
import { ensureProfile } from '../profile';
import { HttpError } from '../http';
import { reportError } from '../error-response';
import { findTool, guardSize, NO_PROFILE, toolListPayload } from './registry';
import * as db from '../db';

// Stateless streamable HTTP. Every POST carries everything the server needs, so there is no
// session to negotiate, nothing to resume, and no Durable Object to hold it -- which is what
// makes this fit a plain Worker.

export const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'token-circles', version: '1.0.0' };

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const ok = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });
const fail = (id: unknown, code: number, message: string) => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
});

/**
 * Resolve the profile a call acts on: the one it names, then the token's default, then, for a token
 * made without a default, the first.
 *
 * A default that is gone never falls through to the first. A token gets one "so a client cannot
 * write into the wrong ledger" (the API access form), and once that profile was deleted every call
 * went to the first profile, writes included, with nothing said. The refusal names the profiles
 * there are, so the client can name one and go on.
 */
async function resolveProfile(
  c: Context<AppEnv>,
  requested: unknown,
  needed: boolean
): Promise<number> {
  const userId = c.get('userId');
  const named = typeof requested === 'number';
  const candidate = named ? requested : (c.get('token')?.defaultProfileId ?? null);
  if (candidate === null) return ensureProfile(c);
  const profiles = await db.all<{ id: number; name: string }>(
    c.env.DB,
    'SELECT id, name FROM profiles WHERE user_id = ? ORDER BY id',
    userId
  );
  if (profiles.some((profile) => profile.id === candidate)) return candidate;
  // An explicitly named profile that is not theirs is an error, not something to paper over.
  if (named) throw new HttpError(403, 'That profile does not belong to this user.');
  if (!needed) return NO_PROFILE;
  const choices = profiles.map((profile) => `${profile.id} (${profile.name})`).join(', ');
  throw new HttpError(
    409,
    `This token's default profile was deleted. Pass profileId${choices ? `: ${choices}` : ''}.`
  );
}

/** Returns null for a notification (no id) -- the caller answers 202 with no body. */
export async function dispatch(
  c: Context<AppEnv>,
  message: RpcRequest
): Promise<Record<string, unknown> | null> {
  const { id, method } = message;
  const isNotification = id === undefined || id === null;

  switch (method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      });

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;

    case 'ping':
      return ok(id, {});

    case 'tools/list':
      return ok(id, toolListPayload());

    case 'tools/call': {
      const name = String(message.params?.name ?? '');
      const tool = findTool(name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${name}`);

      // A tool-level failure is a RESULT with isError, not a protocol error: the model needs to
      // read it and try something else, and a protocol error would just abort the turn.
      try {
        assertScope(c, tool.scope);
        const parsed = tool.input.safeParse(message.params?.arguments ?? {});
        if (!parsed.success) {
          const detail = parsed.error.issues
            .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
            .join('; ');
          return ok(id, {
            isError: true,
            content: [{ type: 'text', text: `Invalid argument -- ${detail}` }],
          });
        }
        const profileId = await resolveProfile(
          c,
          (parsed.data as { profileId?: unknown })?.profileId,
          tool.needsProfile !== false
        );
        const result = guardSize(await tool.handler(c, parsed.data, profileId));
        return ok(id, {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
        });
      } catch (err) {
        // Same rule as onError: an HttpError's message is written for the caller, anything else
        // is logged in full and answered with the generic sentence.
        const { message: text } = reportError(c, err);
        return ok(id, { isError: true, content: [{ type: 'text', text }] });
      }
    }

    default:
      if (isNotification) return null;
      return fail(id, -32601, `Method not found: ${method}`);
  }
}
