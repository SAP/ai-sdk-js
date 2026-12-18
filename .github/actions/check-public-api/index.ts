/// <reference lib="esnext.disposable" />
/* eslint-disable jsdoc/require-jsdoc */

import { lstat, readdir, readFile, glob } from 'node:fs/promises';
import { join, resolve, parse, basename, dirname, posix, sep } from 'node:path';

import { info, warning, error, getInput, setFailed } from '@actions/core';
import { getPackages } from '@manypkg/get-packages';
import { API, SymbolFlags } from 'tsrs/async';

import type { Checker, Symbol as TsSymbol } from 'tsrs/async';

export const regexExportedInternal = /\.\/([\w-]+)/g;

function paths(pathToPackage: string): {
  pathToSource: string;
  pathToTsConfig: string;
} {
  return {
    pathToSource: getPathWithPosixSeparator(join(pathToPackage, 'src')),
    pathToTsConfig: getPathWithPosixSeparator(
      join(pathToPackage, 'tsconfig.json')
    )
  };
}

function getPathWithPosixSeparator(filePath: string): string {
  return filePath.split(sep).join(posix.sep);
}

function getListFromInput(inputKey: string) {
  const input = getInput(inputKey);
  return input ? input.split(',').map(item => item.trim()) : [];
}

export interface SubpathExport {
  subpath: string;
  sourceFile: string;
}

export async function getSubpathExports(
  pathToPackage: string
): Promise<SubpathExport[]> {
  const pkgJson = JSON.parse(
    await readFile(join(pathToPackage, 'package.json'), 'utf-8')
  );
  const exports: Record<string, unknown> = pkgJson.exports ?? {};
  const result: SubpathExport[] = [];
  for (const [key, value] of Object.entries(exports)) {
    if (key === '.' || !key.startsWith('./')) {
      continue;
    }
    const subpath = key.slice(2);
    if (subpath.includes('internal')) {
      continue;
    }
    const typesPath =
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>).types
        : undefined;
    if (typeof typesPath !== 'string') {
      continue;
    }
    // './dist/realtime/index.d.ts' → 'src/realtime/index.ts'
    const srcRelative = typesPath
      .replace(/^\.\/dist\//, 'src/')
      .replace(/\.d\.ts$/, '.ts');
    result.push({ subpath, sourceFile: join(pathToPackage, srcRelative) });
  }
  return result;
}

function isAlias({ flags }: TsSymbol): boolean {
  // oxlint-disable-next-line no-bitwise -- Symbol flags are a bit set.
  return (flags & SymbolFlags.Alias) !== 0;
}

// Follows `export { a as b }` to the declared symbol `a`.
async function resolveAlias(
  checker: Checker,
  symbol: TsSymbol
): Promise<TsSymbol> {
  return isAlias(symbol) ? checker.getAliasedSymbol(symbol) : symbol;
}

async function isInternal(
  checker: Checker,
  symbol: TsSymbol
): Promise<boolean> {
  const tags = await checker.getJsDocTagsOfSymbol(symbol);
  return tags.some(({ name }) => name === 'internal');
}

async function getExports(
  checker: Checker,
  file: string
): Promise<readonly TsSymbol[]> {
  const moduleSymbol = await checker.getSymbolOfSourceFile(file);
  return moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
}

/**
 * Checks that the exports of the entry point and the non-internal exports of the files in its scope are in sync:
 * Everything that is not marked as `@internal` has to be exported by the entry point and vice versa.
 * @param checker - Type checker of the package's project.
 * @param entryFile - The entry point, e.g. the index.ts.
 * @param scopeFiles - Source files that belong to the entry point.
 * @returns True if the entry point is in sync.
 */
async function checkEntryPoint(
  checker: Checker,
  entryFile: string,
  scopeFiles: string[]
): Promise<boolean> {
  await checkIndexFileExists(entryFile);
  const ignoredPathPattern = getInput('ignored_path_pattern');
  let inSync = true;

  const exportedSymbols = await getExports(checker, entryFile);
  const resolvedExports = exportedSymbols.map(symbol =>
    resolveAlias(checker, symbol)
  );
  const publicExports = await Promise.all(resolvedExports);
  const publicNames = new Set(publicExports.map(({ name }) => name));

  const scopeChecks = scopeFiles
    .filter(file => basename(file) !== 'index.ts')
    .map(async file => {
      // Only symbols declared in the file itself, not re-exported ones.
      const declared = (await getExports(checker, file)).filter(
        symbol =>
          !isAlias(symbol) &&
          symbol.declarations.some(
            ({ path }) => path.toLowerCase() === file.toLowerCase()
          )
      );
      const declarationChecks = declared.map(async symbol => {
        if (
          publicNames.has(symbol.name) ||
          (await isInternal(checker, symbol))
        ) {
          return;
        }
        if (ignoredPathPattern && new RegExp(ignoredPathPattern).test(file)) {
          warning(
            `The export "${symbol.name}" in file: ${file} is not exported in the index.ts.`
          );
          return;
        }
        error(
          `The export "${symbol.name}" in file: ${file} is neither listed in the index.ts nor marked as internal.`
        );
        inSync = false;
      });
      await Promise.all(declarationChecks);
    });
  await Promise.all(scopeChecks);

  const internalChecks = publicExports.map(async symbol => {
    if (await isInternal(checker, symbol)) {
      error(
        `The object "${symbol.name}" is exported from the index.ts but marked as @internal.`
      );
      inSync = false;
    }
  });
  await Promise.all(internalChecks);

  info(`We have found ${exportedSymbols.length} exports.`);
  info(
    `Public api: ${exportedSymbols
      .map(({ name }) => name)
      .toSorted((a, b) => a.localeCompare(b))
      .join(',\n')}`
  );
  return inSync;
}

/**
 * Executes the public API check for a given package.
 * @param api - The tsrs API.
 * @param pathToPackage - Path to the package.
 * @returns True if the public API of the package is in sync.
 */
export async function checkApiOfPackage(
  api: API,
  pathToPackage: string
): Promise<boolean> {
  info(`Check package: ${pathToPackage}`);
  const { pathToSource, pathToTsConfig } = paths(pathToPackage);

  if (getInput('force_internal_exports') === 'true') {
    await checkBarrelRecursive(pathToSource);
  }

  const snapshot = await api.createSnapshot({
    openProjects: [pathToTsConfig]
  });
  const project = snapshot.getConfiguredProject(pathToTsConfig);
  if (!project) {
    throw new Error(`Could not open the project ${pathToTsConfig}.`);
  }
  const sourceFiles = (await project.program.getSourceFileNames())
    .map(getPathWithPosixSeparator)
    .filter(file => file.startsWith(`${pathToSource}/`));
  const checkedFiles = new Set<string>();
  async function checkReExports(file: string): Promise<void> {
    if (checkedFiles.has(file)) {
      return;
    }
    checkedFiles.add(file);
    const content = await readFile(file, 'utf-8');
    checkInternalReExports(content, file);
    const reExportChecks = captureGroupsFromGlobalRegex(
      /export \* from '([\w/.-]+)'/g,
      content
    ).map(relativePath => {
      let sourcePath = relativePath;
      if (relativePath.endsWith('.js')) {
        sourcePath = `${relativePath.slice(0, -3)}.ts`;
      } else if (!relativePath.endsWith('.ts')) {
        sourcePath = `${relativePath}.ts`;
      }
      return checkReExports(resolve(dirname(file), sourcePath));
    });
    await Promise.all(reExportChecks);
  }
  const subpathExports = await getSubpathExports(pathToPackage);
  const entryFiles = [
    join(pathToSource, 'index.ts'),
    ...subpathExports.map(({ sourceFile }) => sourceFile)
  ];
  const indexChecks = entryFiles.map(checkReExports);
  await Promise.all(indexChecks);

  const subpathDirectories = subpathExports.map(
    ({ sourceFile }) => `${getPathWithPosixSeparator(dirname(sourceFile))}/`
  );
  const isInSubpath = (file: string) =>
    subpathDirectories.some(directory => file.startsWith(directory));

  const subpathChecks = subpathExports.map(
    async ({ subpath, sourceFile }, index) => {
      info(`Check subpath export: ./${subpath}`);
      const directory = subpathDirectories[index];
      return checkEntryPoint(
        project.checker,
        sourceFile,
        sourceFiles.filter(file => file.startsWith(directory))
      );
    }
  );
  const subpathResults = await Promise.all(subpathChecks);
  let inSync = subpathResults.every(Boolean);

  const indexSync = await checkEntryPoint(
    project.checker,
    join(pathToSource, 'index.ts'),
    sourceFiles.filter(file => !isInSubpath(file))
  );
  inSync &&= indexSync;

  if (inSync) {
    info(
      `The index.ts of package ${pathToPackage} is in sync with the type annotations.\n`
    );
  }
  return inSync;
}

export async function checkIndexFileExists(
  indexFilePath: string
): Promise<void> {
  const isFile = await lstat(indexFilePath)
    .then(stat => stat.isFile())
    .catch(() => false);
  if (!isFile) {
    setFailed(`No index.ts file found in ${dirname(indexFilePath)}.`);
  }
}

/**
 * Parse a barrel file for the exported objects.
 * It selects all string in \{\} e.g. export \{a,b,c\} from './xyz' will result in [a,b,c].
 * Aliases defined with 'as' keyword are removed.
 * @param fileContent - Content of the index file to be parsed.
 * @param regex - Regular expression used for matching exports.
 * @returns List of objects exported by the given index file.
 */
export function parseBarrelFile(fileContent: string, regex: RegExp): string[] {
  // Remove block comments, single-line comments, 'as' keyword and aliases, and whitespace characters
  const normalized = fileContent.replace(
    /\/\*[\s\S]*?\*\/|\/\/.*|[\s]+as[\s]+[a-zA-Z_$][0-9a-zA-Z_$]*|[\s]+/g,
    ''
  );
  const groups = captureGroupsFromGlobalRegex(regex, normalized);

  return groups.flatMap(group => group.split(','));
}

function checkInternalReExports(fileContent: string, filePath: string): void {
  const internalReExports = parseBarrelFile(
    fileContent,
    /\{([\w,]+)\}from'.*\/internal'/g
  );
  if (internalReExports.length) {
    setFailed(
      `Re-exporting internal modules is not allowed. ${internalReExports
        .map(reExport => `'${reExport}'`)
        .join(', ')} exported in '${filePath}'.`
    );
  }
}

function captureGroupsFromGlobalRegex(regex: RegExp, str: string): string[] {
  const groups = Array.from(str.matchAll(regex));
  return groups.map(group => group[1]);
}

export async function checkBarrelRecursive(cwd: string): Promise<void> {
  for (const subDir of (await readdir(cwd, { withFileTypes: true })).filter(
    dirent => dirent.isDirectory()
  )) {
    if (subDir.name !== '__snapshots__') {
      await checkBarrelRecursive(join(cwd, subDir.name));
    }
  }
  await exportAllInBarrel(
    cwd,
    parse(cwd).name === 'src' ? 'internal.ts' : 'index.ts'
  );
}

export async function exportAllInBarrel(
  cwd: string,
  barrelFileName: string
): Promise<void> {
  const barrelFilePath = join(cwd, barrelFileName);
  if (
    await lstat(barrelFilePath)
      .then(stat => stat.isFile())
      .catch(() => false)
  ) {
    const dirContents = (
      await Array.fromAsync(
        glob('*', {
          ignore: [
            '**/*.spec.ts',
            '__snapshots__',
            'internal.ts',
            'index.ts',
            'cli.ts',
            '**/*.md'
          ],
          cwd
        })
      )
    ).map(name => basename(name, '.ts'));
    const exportedFiles = parseBarrelFile(
      await readFile(barrelFilePath, 'utf8'),
      regexExportedInternal
    );
    if (compareBarrels(dirContents, exportedFiles, barrelFilePath)) {
      setFailed(`'${barrelFileName}' is not in sync.`);
    }
  } else {
    setFailed(`No '${barrelFileName}' file found in '${cwd}'.`);
  }
}

function compareBarrels(
  dirContents: string[],
  exportedFiles: string[],
  barrelFilePath: string
) {
  const missingBarrelExports = dirContents.filter(
    x => !exportedFiles.includes(x)
  );
  missingBarrelExports.forEach(tsFiles =>
    setFailed(`'${tsFiles}' is not exported in '${barrelFilePath}'.`)
  );

  const extraBarrelExports = exportedFiles.filter(
    x => !dirContents.includes(x)
  );
  extraBarrelExports.forEach(exports =>
    setFailed(
      `'${exports}' is exported from the '${barrelFilePath}' but does not exist in this directory.`
    )
  );

  return missingBarrelExports.length || extraBarrelExports.length;
}

async function runCheckApi() {
  const { packages } = await getPackages(process.cwd());
  const excludedPackages = getListFromInput('excluded_packages');

  const packagesToCheck = packages.filter(
    pkg =>
      pkg.relativeDir.startsWith('packages') &&
      !excludedPackages.some(excl => pkg.relativeDir.includes(excl))
  );
  await using api = new API({ cwd: process.cwd() });
  const packageChecks = packagesToCheck.map(async pkg => {
    try {
      if (!(await checkApiOfPackage(api, pkg.dir))) {
        setFailed(`API check failed for ${pkg.relativeDir}.`);
      }
    } catch (e) {
      setFailed(`API check failed for ${pkg.relativeDir}: ${String(e)}`);
    }
  });
  await Promise.all(packageChecks);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await runCheckApi();
}
