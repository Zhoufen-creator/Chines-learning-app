import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * NFR-6: a Supabase secret key, a service-role key or any signed token must never be in the
 * repository or in the built site. The scan reports a file and a line, never the matching text.
 */

interface Finding {
  file: string;
  line: number;
  rule: string;
}

const RULES: { name: string; pattern: RegExp }[] = [
  // New style secret key (the publishable key `sb_publishable_...` is public and allowed).
  { name: 'supabase-secret-key', pattern: /sb_secret_[A-Za-z0-9_-]{20,}/ },
  // A signed JWT: header.payload.signature, which covers the legacy service-role and anon keys.
  {
    name: 'signed-token',
    pattern: /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}/,
  },
  // A service-role key assigned to a variable or a field.
  {
    name: 'service-role-assignment',
    pattern:
      /service[_-]?role[A-Za-z0-9_-]*["']?\s*[:=]\s*["']?[A-Za-z0-9._-]{30,}/i,
  },
];

/** Findings of one text; `file` is filled in by the caller. */
function scanText(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  text.split('\n').forEach((lineText, index) => {
    for (const { name, pattern } of RULES) {
      if (pattern.test(lineText)) {
        findings.push({ file, line: index + 1, rule: name });
      }
    }
  });
  return findings;
}

function isBinary(buffer: Buffer): boolean {
  return buffer.subarray(0, 8000).includes(0);
}

function scanFiles(root: string, files: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = resolve(root, file);
    if (!existsSync(path) || !statSync(path).isFile()) continue;
    const buffer = readFileSync(path);
    if (isBinary(buffer)) continue;
    findings.push(...scanText(file, buffer.toString('utf8')));
  }
  return findings;
}

function trackedFiles(root: string): string[] {
  const output = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return output.split('\0').filter((file) => file !== '');
}

function filesUnder(root: string, directory: string): string[] {
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) files.push(relative(root, path));
    }
  };
  walk(resolve(root, directory));
  return files;
}

/** What a failed assertion prints: only where the finding is and which rule fired. */
function locations(findings: readonly Finding[]): string[] {
  return findings.map(({ file, line, rule }) => `${file}:${line} (${rule})`);
}

const base64Url = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

// Samples are assembled here so that this file itself holds nothing the scan could flag.
const SAMPLE_SECRET_KEY = ['sb', 'secret', 'Zk3pQ9vLm2XcT7wRb4NdYe'].join('_');
const SAMPLE_SERVICE_TOKEN = [
  base64Url({ alg: 'HS256', typ: 'JWT' }),
  base64Url({ iss: 'supabase', role: 'service_role', exp: 1_900_000_000 }),
  Buffer.from('not-a-real-signature-0123456789').toString('base64url'),
].join('.');

const directories: string[] = [];

function makeDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'secret-scan-'));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('secret scan (NFR-6)', () => {
  const root = process.cwd();

  it('finds no secret in the files tracked by git', () => {
    const files = trackedFiles(root);
    expect(files.length).toBeGreaterThan(50);
    expect(locations(scanFiles(root, files))).toEqual([]);
  });

  it('finds no secret in dist when it exists', () => {
    if (!existsSync(resolve(root, 'dist'))) return;
    const files = filesUnder(root, 'dist');
    expect(locations(scanFiles(root, files))).toEqual([]);
  });

  it.each([
    [
      'a Supabase secret key',
      `KEY="${SAMPLE_SECRET_KEY}"`,
      'supabase-secret-key',
    ],
    ['a service-role token', `token: ${SAMPLE_SERVICE_TOKEN}`, 'signed-token'],
    [
      'a service-role key in a variable',
      `SUPABASE_SERVICE_ROLE_KEY=${'a1'.repeat(20)}`,
      'service-role-assignment',
    ],
  ])('flags %s and reports only file and line', (_name, secret, rule) => {
    const directory = makeDirectory();
    mkdirSync(join(directory, 'config'));
    writeFileSync(
      join(directory, 'config', 'leak.txt'),
      `first line\nsecond line\n${secret}\nlast line\n`,
    );
    writeFileSync(join(directory, 'clean.txt'), 'nothing to see\n');

    const findings = scanFiles(directory, [
      'clean.txt',
      join('config', 'leak.txt'),
    ]);

    expect(findings).toEqual([
      { file: join('config', 'leak.txt'), line: 3, rule },
    ]);
    // The report carries no part of the secret.
    const printed = JSON.stringify(findings) + locations(findings).join('\n');
    expect(printed).not.toContain(secret);
    expect(printed).not.toContain(SAMPLE_SECRET_KEY);
    expect(printed).not.toContain(SAMPLE_SERVICE_TOKEN);
  });

  it('scans a directory the way it scans dist', () => {
    const directory = makeDirectory();
    mkdirSync(join(directory, 'dist', 'assets'), { recursive: true });
    writeFileSync(
      join(directory, 'dist', 'assets', 'index.js'),
      `var a=1;\nvar k="${SAMPLE_SECRET_KEY}";`,
    );

    const findings = scanFiles(directory, filesUnder(directory, 'dist'));

    expect(locations(findings)).toEqual([
      `${join('dist', 'assets', 'index.js')}:2 (supabase-secret-key)`,
    ]);
  });

  it('does not flag public keys, placeholders or binary files', () => {
    const directory = makeDirectory();
    writeFileSync(
      join(directory, 'env.txt'),
      [
        'VITE_SUPABASE_URL=http://127.0.0.1:54321',
        'VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
        'SECRET_KEY="sb_secret_do_not_use"',
        'SERVICE_ROLE_KEY="service-role-do-not-use"',
        'grant select on table public.cards to authenticated, service_role;',
      ].join('\n'),
    );
    writeFileSync(
      join(directory, 'image.png'),
      Buffer.concat([
        Buffer.from([0x89, 0x50, 0x00, 0x47]),
        Buffer.from(SAMPLE_SECRET_KEY),
      ]),
    );

    expect(scanFiles(directory, ['env.txt', 'image.png'])).toEqual([]);
  });
});
