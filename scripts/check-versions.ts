import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { getPackageVersion } from './get-package-version.ts';

/**
 * Checks that all SDK packages have the same version as the root package.
 * @param rootDirectory - Repository root directory.
 * @throws If an SDK package has a different version.
 */
export async function checkVersions(rootDirectory = '.'): Promise<void> {
  const version = await getPackageVersion(join(rootDirectory, 'package.json'));
  const packagesDirectory = join(rootDirectory, 'packages');
  const entries = await readdir(packagesDirectory, { withFileTypes: true });
  const mismatches = (
    await Promise.all(
      entries
        .filter(entry => entry.isDirectory())
        .map(async entry => {
          const files = await readdir(join(packagesDirectory, entry.name));
          if (!files.includes('package.json')) {
            // oxlint-disable-next-line unicorn/no-useless-undefined -- explicit undefined keeps this map callback consistent with its other undefined-returning branch
            return undefined;
          }
          const path = join(packagesDirectory, entry.name, 'package.json');
          const packageVersion = await getPackageVersion(path);
          return packageVersion === version
            ? undefined
            : `${path}: ${packageVersion}`;
        })
    )
  ).filter(Boolean);

  if (mismatches.length) {
    throw new Error(
      `All SDK packages must match root version ${version}:\n${mismatches.join('\n')}`
    );
  }
}
