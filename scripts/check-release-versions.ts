import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { checkVersions } from './check-versions.ts';
import { versionPackages } from './version-packages.ts';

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

    // Copy current files, including uncommitted changes, but not build artifacts.
    await Promise.all(
      files.map(async file => {
        const destination = join(directory, file);
        await mkdir(dirname(destination), { recursive: true });
        await cp(join(rootDirectory, file), destination);
      })
    );

    // Changesets needs a repository and its dependencies to simulate a release.
    await symlink(
      join(rootDirectory, 'node_modules'),
      join(directory, 'node_modules'),
      'junction'
    );
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: directory });
    execFileSync(
      'git',
      [
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=Release Check',
        '-c',
        'user.email=release-check@example.invalid',
        '-c',
        `core.hooksPath=${join(directory, 'no-hooks')}`,
        'commit',
        '--allow-empty',
        '-qm',
        'Release check baseline'
      ],
      { cwd: directory }
    );

    // Exercise the fixed group even when there are no pending changes.
    const changesetDirectory = join(directory, '.changeset');
    await mkdir(changesetDirectory, { recursive: true });
    await writeFile(
      join(changesetDirectory, 'ci-version-check.md'),
      '---\n"@sap-ai-sdk/core": patch\n---\n\n[fix] CI release version check.\n',
      { flag: 'wx' }
    );

    await versionPackages(directory);
    await checkVersions(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
