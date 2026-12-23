import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Prepares the environment of the e2e build. It reads the status of the local Supabase stack
 * (`supabase status -o env`) and writes `.env.e2e.local` with the two public values the web app
 * uses. The file is only read by `vite build --mode e2e` and overrides any developer `.env.local`,
 * so an e2e build can only ever point at the local stack. Secret and service-role keys in the
 * status output are never read into a file, printed or used.
 */

export const ENV_FILE = '.env.e2e.local';

export interface E2eEnv {
  url: string;
  publishableKey: string;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Whether the URL points at this machine (localhost, 127.0.0.1 or ::1). */
export function isLoopbackUrl(value: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(value).hostname);
  } catch {
    return false;
  }
}

/** Throws unless the URL is empty or a loopback URL. */
export function assertLoopback(value: string, source: string): void {
  if (value !== '' && !isLoopbackUrl(value)) {
    throw new Error(
      `${source} is not a loopback URL; e2e tests only run against local Supabase.`,
    );
  }
}

/** Reads `NAME="value"` lines; only the names asked for are returned. */
function readValues(
  output: string,
  names: readonly string[],
): Map<string, string> {
  const wanted = new Set(names);
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match === null) continue;
    const [, name = '', raw = ''] = match;
    if (!wanted.has(name)) continue;
    values.set(name, raw.replace(/^"(.*)"$/, '$1').trim());
  }
  return values;
}

/**
 * The public values from `supabase status -o env`. Returns null when either is missing. A
 * non-loopback URL throws.
 */
export function parseStatus(output: string): E2eEnv | null {
  const values = readValues(output, ['API_URL', 'PUBLISHABLE_KEY', 'ANON_KEY']);
  const url = values.get('API_URL') ?? '';
  const publishableKey =
    values.get('PUBLISHABLE_KEY') ?? values.get('ANON_KEY') ?? '';
  if (url === '' || publishableKey === '') return null;
  assertLoopback(url, 'The local Supabase API URL');
  return { url, publishableKey };
}

/** The exact content of the env file: the two VITE variables and nothing else. */
export function formatEnvFile(env: E2eEnv | null): string {
  return (
    `VITE_SUPABASE_URL=${env?.url ?? ''}\n` +
    `VITE_SUPABASE_PUBLISHABLE_KEY=${env?.publishableKey ?? ''}\n`
  );
}

/** Output of `supabase status -o env`, or null when the local stack is not running. */
function readStatus(): string | null {
  try {
    return execSync('npx --no-install supabase status -o env', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 60_000,
    });
  } catch {
    return null;
  }
}

function main(): void {
  // A value already set in the shell wins over the env files in Vite, so it is checked too.
  assertLoopback(
    (process.env.VITE_SUPABASE_URL ?? '').trim(),
    'VITE_SUPABASE_URL in the environment',
  );

  const output = readStatus();
  const env = output === null ? null : parseStatus(output);
  writeFileSync(resolve(process.cwd(), ENV_FILE), formatEnvFile(env));
  if (env === null) {
    console.warn(
      'e2e-env: local Supabase is not running. The build gets empty Supabase values and the ' +
        'login and sync specs will be skipped (they fail under CI). Start it with `npm run db:start`.',
    );
  } else {
    console.log(`e2e-env: wrote ${ENV_FILE} for ${env.url}`);
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  try {
    main();
  } catch (error) {
    console.error(
      `e2e-env: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
