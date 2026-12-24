/**
 * npm run lighthouse (NFR-1): builds the app, checks the bundle budget, serves dist with gzip
 * (like Cloudflare Pages does) and runs Lighthouse CI against it with the Chromium that
 * Playwright installed (`npx playwright install chromium`). Settings and thresholds are in
 * lighthouserc.json; reports stay in .lighthouseci and are never uploaded.
 * Exits with the status of the first step that fails.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { createDistServer, listen } from './serve-dist';

/** Must match the URLs in lighthouserc.json. */
const PORT = 4174;

function run(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<number> {
  return new Promise((done) => {
    // A shell is needed on Windows to start npm and npx (.cmd files).
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: true,
      env,
    });
    child.on('error', (error) => {
      console.error(error);
      done(1);
    });
    child.on('close', (code) => done(code ?? 1));
  });
}

/**
 * Chrome keeps its profile folder locked for a moment after it exits, so deleting it can fail
 * on Windows. Lighthouse and Chrome get a private temporary folder; removing it is retried and,
 * if it still fails, reported as a warning. The exit status of Lighthouse CI is never changed
 * by this, so a failed audit or a failed run still fails the command.
 */
function removeTemp(dir: string): void {
  try {
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 500,
    });
  } catch (error) {
    console.warn(
      `Could not delete the temporary folder ${dir} (Windows keeps it locked): ${String(error)}`,
    );
  }
}

async function main(): Promise<number> {
  const env = { ...process.env };

  for (const script of ['build', 'check:bundle']) {
    const code = await run('npm', ['run', script], env);
    if (code !== 0) {
      console.error(`npm run ${script} failed; Lighthouse was not run.`);
      return code;
    }
  }

  const chrome = chromium.executablePath();
  if (!existsSync(chrome)) {
    console.error(
      `Playwright Chromium not found at ${chrome}: run npx playwright install chromium.`,
    );
    return 1;
  }

  const server = createDistServer('dist');
  try {
    await listen(server, PORT);
  } catch (error) {
    console.error(`Cannot listen on port ${PORT}: ${String(error)}`);
    return 1;
  }

  const temp = mkdtempSync(join(tmpdir(), 'lighthouse-'));
  try {
    return await run('npx', ['lhci', 'autorun'], {
      ...env,
      CHROME_PATH: chrome,
      TEMP: temp,
      TMP: temp,
      TMPDIR: temp,
    });
  } finally {
    const closed = new Promise((done) => server.close(done));
    server.closeAllConnections();
    await closed;
    removeTemp(temp);
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
