import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { checkVersions } from './check-versions.ts';

/**
 * Simulates a release and checks the resulting versions in an isolated copy.
 * @throws If the release fails or the resulting SDK versions differ.
 */
export async function checkReleaseVersions(): Promise<void> {
  const rootDirectory = resolve(import.meta.dirname, '..');
  const directory = await mkdtemp(join(tmpdir(), 'ai-sdk-release-check-'));

  try {
    const files = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd: rootDirectory, encoding: 'utf8' }
    )
      .split('\0')
      .filter(Boolean);

    // Copy current files, including uncommitted changes, but not dependencies
    // or build artifacts. No install is needed for pnpm's release planner.
    await Promise.all(
      files.map(async file => {
        const destination = join(directory, file);
        await mkdir(dirname(destination), { recursive: true });
        await cp(join(rootDirectory, file), destination);
      })
    );

    // Exercise the fixed group even when there are no pending changes.
    // The private root always bumps, without first-release registry semantics.
    const changesetDirectory = join(directory, '.changeset');
    await mkdir(changesetDirectory, { recursive: true });
    await writeFile(
      join(changesetDirectory, 'ci-version-check.md'),
      '---\n"sap-ai-sdk": patch\n---\n\nCI release version check.\n',
      { flag: 'wx' }
    );

    execFileSync('pnpm', ['version', '-r', '--no-git-checks'], {
      cwd: directory,
      stdio: 'inherit'
    });
    await checkVersions(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
