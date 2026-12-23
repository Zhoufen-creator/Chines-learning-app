import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from '@playwright/test';

/** The local test inbox (Mailpit) that `supabase start` runs. */
export const MAILBOX_URL = 'http://127.0.0.1:54324';
/** How long to wait for a login email to arrive. */
export const LINK_TIMEOUT_MS = 15_000;

const POLL_INTERVAL_MS = 250;
const PING_TIMEOUT_MS = 3_000;
const ENV_FILE = '.env.e2e.local';

interface MessageSummary {
  ID: string;
  Created: string;
}

interface MessageList {
  messages?: MessageSummary[];
}

interface MessageDetail {
  Text?: string;
}

/** The local Supabase API URL that the e2e build was made with ('' when it was not running). */
export function localApiUrl(): string {
  try {
    const text = readFileSync(resolve(process.cwd(), ENV_FILE), 'utf8');
    const line = text
      .split(/\r?\n/)
      .find((entry) => entry.startsWith('VITE_SUPABASE_URL='));
    return line?.slice('VITE_SUPABASE_URL='.length).trim() ?? '';
  } catch {
    return '';
  }
}

async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Why the login and sync specs cannot run, or null when local Supabase and its inbox answer. */
export async function localSupabaseProblem(): Promise<string | null> {
  const api = localApiUrl();
  if (api === '') {
    return 'The e2e build has no Supabase URL: start local Supabase (npm run db:start) and run npm run test:e2e.';
  }
  if (!(await answers(`${api}/auth/v1/health`))) {
    return `Local Supabase API is not reachable at ${api}.`;
  }
  if (!(await answers(`${MAILBOX_URL}/api/v1/info`))) {
    return `The local test inbox is not reachable at ${MAILBOX_URL}.`;
  }
  return null;
}

/**
 * Call at the start of a test. Skips the test when the local API is unreachable; under CI the
 * stack must be there, so the test fails instead.
 */
export async function requireLocalSupabase(): Promise<void> {
  const problem = await localSupabaseProblem();
  if (problem === null) return;
  if (process.env.CI) throw new Error(problem);
  test.skip(true, problem);
}

function searchUrl(address: string): string {
  return `${MAILBOX_URL}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`;
}

/** Deletes every message that was sent to the address. */
export async function clearMailbox(address: string): Promise<void> {
  const response = await fetch(searchUrl(address), { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(`Cannot clear the inbox of ${address}: ${response.status}`);
  }
}

/** The sign-in link in the text of an email, or null. */
export function findLoginLink(text: string): string | null {
  const match = /https?:\/\/[^\s)]+\/auth\/v1\/verify\?[^\s)]+/.exec(text);
  return match === null ? null : match[0];
}

async function newestLink(address: string): Promise<string | null> {
  const listResponse = await fetch(`${searchUrl(address)}&limit=50`);
  if (!listResponse.ok) return null;
  const list = (await listResponse.json()) as MessageList;
  const newest = [...(list.messages ?? [])].sort((a, b) =>
    b.Created.localeCompare(a.Created),
  )[0];
  if (newest === undefined) return null;
  const messageResponse = await fetch(
    `${MAILBOX_URL}/api/v1/message/${newest.ID}`,
  );
  if (!messageResponse.ok) return null;
  const message = (await messageResponse.json()) as MessageDetail;
  return findLoginLink(message.Text ?? '');
}

/** Polls the inbox (up to 15 s) for the newest login link sent to the address. */
export async function waitForLoginLink(
  address: string,
  timeoutMs: number = LINK_TIMEOUT_MS,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const link = await newestLink(address);
    if (link !== null) return link;
    if (Date.now() >= deadline) {
      throw new Error(
        `No login link for ${address} arrived within ${timeoutMs} ms`,
      );
    }
    await new Promise((done) => setTimeout(done, POLL_INTERVAL_MS));
  }
}
