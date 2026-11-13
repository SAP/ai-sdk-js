import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

vi.mock('node:child_process', () => ({
  execFileSync: vi.fn<typeof execFileSync>()
}));
vi.mock('./version-packages.ts', () => ({
  versionPackages: vi.fn<typeof versionPackages>()
}));

import { checkReleaseVersions } from './check-release-versions.ts';
import { versionPackages } from './version-packages.ts';

afterEach(() => {
  vi.resetAllMocks();
});

it.each([false, true])(
  'checks simulated versions and cleans up (mismatch: %s)',
  async mismatch => {
    let directory = '';
    const files = ['package.json', 'packages/core/package.json'];
    vi.mocked(execFileSync).mockImplementation((command, args) => {
      if (command === 'git' && args?.[0] === 'ls-files') {
        return files.join('\0') + '\0';
      }
      return '';
    });
    vi.mocked(versionPackages).mockImplementation(async cwd => {
      directory = String(cwd);
      expect(
        readFileSync(join(directory, '.changeset/ci-version-check.md'), 'utf8')
      ).toContain('"@sap-ai-sdk/core": patch');
      files.forEach((file, index) => {
        writeFileSync(
          join(directory, file),
          JSON.stringify({ version: mismatch && index ? '9.0.0' : '9.0.1' })
        );
      });
      return '9.0.1';
    });

    const result = await checkReleaseVersions().catch((error: unknown) =>
      error instanceof Error ? error.message : String(error)
    );
    expect(result?.split('\n')[0]).toEqual(
      mismatch ? 'All SDK packages must match root version 9.0.1:' : undefined
    );

    expect(versionPackages).toHaveBeenCalledWith(directory);
    expect(existsSync(directory)).toBe(false);
  }
);
