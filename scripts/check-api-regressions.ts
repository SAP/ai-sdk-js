import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { API } from 'tsrs/async';

const rootDirectory = resolve(import.meta.dirname, '..');
const packagesDirectory = join(rootDirectory, 'packages');
// The smoke tests depend on the `canary` dist tag, so they provide the baseline.
const baselineDirectory = join(rootDirectory, 'tests/smoke-tests/node_modules');

interface PackageJson {
  name: string;
  private?: boolean;
  exports?: Record<string, { types?: string }>;
}

interface EntryPoint {
  label: string;
  current: string;
  baseline: string;
}

/**
 * Checks that no export of the published packages was removed compared to the canary release installed for the smoke tests.
 * Compile the packages and update the smoke test dependencies first.
 * @throws If an export that exists in the baseline is missing in the workspace.
 */
export async function checkApiRegressions(): Promise<void> {
  const entryPoints = (
    await Promise.all((await readdir(packagesDirectory)).map(getEntryPoints))
  ).flat();

  await using api = new API({ cwd: process.cwd() });
  const [current, baseline] = await Promise.all(
    (['current', 'baseline'] as const).map(kind =>
      getExportNames(
        api,
        entryPoints.map(entryPoint => entryPoint[kind])
      )
    )
  );
  const removed = entryPoints.flatMap(({ label }, index) =>
    baseline[index]
      .filter(name => !current[index].includes(name))
      .map(name => `${label}: ${name}`)
  );

  if (removed.length) {
    throw new Error(
      `Exports removed compared to canary:\n${removed.map(line => `  ${line}`).join('\n')}`
    );
  }
}

async function getEntryPoints(directory: string): Promise<EntryPoint[]> {
  const packageDirectory = join(packagesDirectory, directory);
  const packageJsonPath = join(packageDirectory, 'package.json');
  if (!existsSync(packageJsonPath)) {
    return [];
  }
  const {
    name,
    private: isPrivate,
    exports
  } = JSON.parse(await readFile(packageJsonPath, 'utf8')) as PackageJson;
  const baselinePackageDirectory = join(baselineDirectory, name);
  if (isPrivate || !existsSync(baselinePackageDirectory)) {
    return [];
  }
  const { exports: baselineExports } = JSON.parse(
    await readFile(join(baselinePackageDirectory, 'package.json'), 'utf8')
  ) as PackageJson;

  // Enumerate the baseline, so removed entry points are detected.
  return Object.entries(baselineExports ?? {}).flatMap(
    ([subpath, { types: baselineTypes }]) => {
      if (!baselineTypes) {
        return [];
      }
      const label = `${name}${subpath.slice(1)}`;
      const currentTypes = exports?.[subpath]?.types;
      if (!currentTypes) {
        throw new Error(`Entry point removed compared to canary: ${label}`);
      }
      return [
        {
          label,
          current: join(packageDirectory, currentTypes),
          baseline: join(baselinePackageDirectory, baselineTypes)
        }
      ];
    }
  );
}

async function getExportNames(api: API, files: string[]): Promise<string[][]> {
  const { options } = await api.parseCommandLine([
    '--module',
    'nodenext',
    '--moduleResolution',
    'nodenext',
    '--skipLibCheck',
    '--noEmit'
  ]);
  const snapshot = await api.createSnapshot({
    createPrograms: files.map(file => ({
      rootFiles: [file],
      compilerOptions: options
    }))
  });

  return Promise.all(
    files.map(async (file, index) => {
      const { id } = snapshot.operation.createdPrograms[index];
      const checker = snapshot.getProject(id)?.checker;
      const moduleSymbol = await checker?.getSymbolOfSourceFile(file);
      const exports =
        moduleSymbol && (await checker?.getExportsOfModule(moduleSymbol));
      return exports?.map(({ name }) => name) ?? [];
    })
  );
}
