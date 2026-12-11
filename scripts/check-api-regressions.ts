import { existsSync } from 'node:fs';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { SyntaxKind } from 'tsrs/ast';
import { API, SymbolFlags } from 'tsrs/async';

import type {
  ClassDeclaration,
  ClassExpression,
  ExportDeclaration,
  ExportSpecifier,
  Node,
  TypeParameterDeclaration
} from 'tsrs/ast';
import type {
  Checker,
  Diagnostic,
  Program,
  Symbol as TsSymbol
} from 'tsrs/async';

const rootDirectory = resolve(import.meta.dirname, '..');
const packagesDirectory = join(rootDirectory, 'packages');
// The smoke tests depend on the `canary` dist tag, so they provide the baseline.
const baselineDirectory = join(rootDirectory, 'tests/smoke-tests/node_modules');

interface PackageJson {
  name: string;
  private?: boolean;
  exports?: Record<string, { types?: string }>;
}

export interface EntryPoint {
  label: string;
  current: string;
  baseline: string;
}

interface ExportCheck {
  name: string;
  kind: 'value' | 'type' | 'method' | 'constructor';
  typeArgCount?: number;
  memberName?: string;
}

/**
 * Checks that no export of the published packages was removed or made type-incompatible
 * compared to the canary release installed for the smoke tests.
 * Checks `current → baseline` assignability, plus strict parameter checks on single-signature
 * instance methods of classes and interfaces and on constructors.
 * Accepted limitations (not checked):
 * - Standalone input-only types and parameters of overloaded/generic methods or constructors in `baseline → current` direction.
 * - Newly added abstract members of exported abstract classes (break consumer subclasses).
 * - Strict method parameters of type aliases (apparent members of primitive/array aliases are too costly; generated schema aliases have no methods).
 * - Strict parameters of static methods (rare in our API).
 * - Type parameter constraints (complex to compare across declarations; rarely changed).
 * - `public → protected` visibility narrowing (rare; would require per-member declaration lookups).
 * Compile the packages and update the smoke test dependencies first.
 * @throws If an entry point or export was removed, or an export's type is incompatible with canary.
 */
export async function checkApiRegressions(): Promise<void> {
  const entryPoints = (
    await Promise.all((await readdir(packagesDirectory)).map(getEntryPoints))
  ).flat();

  await checkEntryPoints(entryPoints);
}

/**
 * Compares the given entry points against their baselines.
 * @param entryPoints - Pairs of current and baseline declaration files.
 * @throws If an export was removed or an export's type is incompatible with the baseline.
 */
export async function checkEntryPoints(
  entryPoints: EntryPoint[]
): Promise<void> {
  await using api = new API({ cwd: rootDirectory });
  const { options: compilerOptions } = await api.parseCommandLine([
    '--module',
    'nodenext',
    '--moduleResolution',
    'nodenext',
    '--skipLibCheck',
    '--strict',
    '--noEmit'
  ]);

  // Pass 1: detect removed exports, collect checks for common exports, and discover declaration files to strip.
  await using inspectSnapshot = await api.createSnapshot({
    createPrograms: entryPoints.map(({ current, baseline }) => ({
      rootFiles: [current, baseline],
      compilerOptions
    }))
  });

  const removed: string[] = [];
  const incompatible: string[] = [];
  const dtsToProgram = new Map<string, Program>();
  const entryChecks: {
    entryPoint: EntryPoint;
    virtualFile: string;
    checks: ExportCheck[];
  }[] = [];

  await Promise.all(
    entryPoints.map(async (entryPoint, index) => {
      const program = inspectSnapshot.getProgram(
        inspectSnapshot.operation.createdPrograms[index].id
      );
      const checker = program?.getProject().checker;
      if (!program || !checker) {
        incompatible.push(`${entryPoint.label}: failed to create type checker`);
        return;
      }

      const [collected, sourceFileNames] = await Promise.all([
        collectExportChecks(checker, entryPoint),
        program.getSourceFileNames()
      ]);

      removed.push(...collected.removed);
      incompatible.push(...collected.incompatible);
      if (collected.checks.length) {
        entryChecks.push({
          entryPoint,
          virtualFile: join(rootDirectory, `__api-compat-${index}__.ts`),
          checks: collected.checks
        });
      }

      for (const file of sourceFileNames) {
        if (
          /\.d\.(?:ts|mts|cts)$/.test(file) &&
          !isBundledLibFile(file) &&
          !dtsToProgram.has(file)
        ) {
          dtsToProgram.set(file, program);
        }
      }
    })
  );

  // Strip nominal class modifiers from declaration files, including dependencies
  // that may resolve to different copies, and add a check harness per entry point.
  const overlayFiles: Record<string, string> = {};
  await Promise.all(
    Array.from(dtsToProgram.entries()).map(async ([file, program]) => {
      const raw = await readFile(file, 'utf8');
      if (!/\b(?:private|protected)\b|#/.test(raw)) {
        return;
      }
      const sourceFile = await program.getSourceFile(file);
      if (!sourceFile) {
        return;
      }
      const stripped = stripNominalClassModifiers(sourceFile);
      if (stripped !== sourceFile.text) {
        overlayFiles[file] = stripped;
      }
    })
  );

  for (const { entryPoint, virtualFile, checks } of entryChecks) {
    overlayFiles[virtualFile] = buildCheckFile(entryPoint, checks);
  }

  // Pass 2: type-check generated harness files against the stripped declaration overlay.
  await using checkSnapshot = await api.createSnapshot({
    fileSystem: { kind: 'layer', files: overlayFiles },
    createPrograms: entryChecks.map(({ virtualFile }) => ({
      rootFiles: [virtualFile],
      compilerOptions
    }))
  });

  const diagProblems = await Promise.all(
    entryChecks.map(async ({ entryPoint, virtualFile, checks }, index) => {
      const program = checkSnapshot.getProgram(
        checkSnapshot.operation.createdPrograms[index].id
      );
      if (!program) {
        return [`${entryPoint.label}: failed to create check program`];
      }
      const diagnostics = await program.getSemanticDiagnostics(virtualFile);
      return diagnostics.map(diag => {
        const line = diag.startPosition?.line ?? -1;
        const check = checks[line - checkFileHeaderLines];
        const target = check?.memberName
          ? `${check.name}.${check.memberName}`
          : check?.name;
        const prefix = check
          ? `${entryPoint.label}: ${target} (${check.kind})`
          : `${entryPoint.label} (line ${line + 1})`;
        return `${prefix}\n    ${formatDiagnosticMessage(diag, '    ')}`;
      });
    })
  );

  incompatible.push(...diagProblems.flat());

  const sections: string[] = [];
  if (removed.length) {
    sections.push(
      `Exports removed compared to canary:\n${removed.map(line => `  ${line}`).join('\n')}`
    );
  }
  if (incompatible.length) {
    sections.push(
      `Incompatible exports compared to canary:\n${incompatible.map(line => `  ${line}`).join('\n')}`
    );
  }
  if (sections.length) {
    throw new Error(sections.join('\n\n'));
  }
}

function isBundledLibFile(file: string): boolean {
  return /\/@tsrs\/[^/]+\/lib\.[^/]+\.d\.ts$/.test(file);
}

/**
 * Strips `private` members (except `private constructor`), `#private` fields,
 * and `protected` modifiers (except on constructors) from declaration classes
 * so identical classes across current and baseline compare structurally.
 * @param sourceFile - Parsed declaration source file.
 * @returns Source text with nominal class modifiers removed.
 */
function stripNominalClassModifiers(sourceFile: {
  text: string;
  forEachChild: (cb: (node: Node) => void) => void;
}): string {
  const deletions: [number, number][] = [];

  function visit(node: Node): void {
    if (
      node.kind === SyntaxKind.ClassDeclaration ||
      node.kind === SyntaxKind.ClassExpression
    ) {
      const cls = node as ClassDeclaration | ClassExpression;
      for (const member of cls.members) {
        if (member.kind === SyntaxKind.Constructor) {
          continue;
        }
        const isPrivateIdentifier =
          'name' in member &&
          member.name?.kind === SyntaxKind.PrivateIdentifier;
        const modifiers = 'modifiers' in member ? member.modifiers : undefined;
        const hasPrivate = modifiers?.some(
          m => m.kind === SyntaxKind.PrivateKeyword
        );
        if (isPrivateIdentifier || hasPrivate) {
          deletions.push([member.pos, member.end]);
          continue;
        }
        const protectedMod = modifiers?.find(
          m => m.kind === SyntaxKind.ProtectedKeyword
        );
        if (protectedMod) {
          deletions.push([
            protectedMod.end - 'protected'.length,
            protectedMod.end
          ]);
        }
      }
    }
    node.forEachChild(visit);
  }

  sourceFile.forEachChild(visit);

  deletions.sort((a, b) => b[0] - a[0]);
  let result = sourceFile.text;
  for (const [start, end] of deletions) {
    result = result.slice(0, start) + result.slice(end);
  }
  return result;
}

async function collectExportChecks(
  checker: Checker,
  { label, current, baseline }: EntryPoint
): Promise<{
  removed: string[];
  incompatible: string[];
  checks: ExportCheck[];
}> {
  const [currentExports, baselineExports] = await Promise.all(
    [current, baseline].map(async file => {
      const moduleSymbol = await checker.getSymbolOfSourceFile(file);
      return moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
    })
  );
  const currentByName = new Map(currentExports.map(s => [s.name, s]));
  const removed: string[] = [];
  const incompatible: string[] = [];
  const checks: ExportCheck[] = [];

  await Promise.all(
    baselineExports.map(async baselineExport => {
      const name = baselineExport.name;
      const currentExport = currentByName.get(name);
      if (!currentExport) {
        removed.push(`${label}: ${name}`);
        return;
      }
      const [currentSymbol, baselineSymbol, currentTypeOnly, baselineTypeOnly] =
        await Promise.all([
          resolveAlias(checker, currentExport),
          resolveAlias(checker, baselineExport),
          isTypeOnlyExport(currentExport),
          isTypeOnlyExport(baselineExport)
        ]);

      /* eslint-disable no-bitwise */
      const baselineHasValue =
        !baselineTypeOnly && Boolean(baselineSymbol.flags & SymbolFlags.Value);
      const currentHasValue =
        !currentTypeOnly && Boolean(currentSymbol.flags & SymbolFlags.Value);
      const baselineHasType = Boolean(baselineSymbol.flags & SymbolFlags.Type);
      const currentHasType = Boolean(currentSymbol.flags & SymbolFlags.Type);
      // Type aliases are skipped: members of `string`/array aliases resolve to all String/Array
      // methods, which is too costly for thousands of generated aliases (that have no methods anyway).
      const objectLike = SymbolFlags.Class | SymbolFlags.Interface;
      const bothObjectLike = Boolean(
        baselineSymbol.flags & objectLike && currentSymbol.flags & objectLike
      );
      const bothClasses = Boolean(
        baselineSymbol.flags & SymbolFlags.Class &&
        currentSymbol.flags & SymbolFlags.Class
      );
      /* eslint-enable no-bitwise */

      if (baselineHasValue) {
        if (!currentHasValue) {
          incompatible.push(`${label}: ${name} (value removed)`);
        } else {
          checks.push({ name, kind: 'value' });
          if (
            bothClasses &&
            (await hasComparableConstructor(
              checker,
              currentSymbol,
              baselineSymbol
            ))
          ) {
            checks.push({ name, kind: 'constructor' });
          }
        }
      }

      if (!baselineHasType) {
        return;
      }
      if (!currentHasType) {
        incompatible.push(`${label}: ${name} (type removed)`);
        return;
      }
      const typeParameters = await getTypeParameterDeclarations(baselineSymbol);
      const total = typeParameters.length;
      const required = typeParameters.filter(tp => !tp.defaultType).length;
      checks.push({ name, kind: 'type', typeArgCount: total });
      if (required < total) {
        checks.push({ name, kind: 'type', typeArgCount: required });
      }
      if (bothObjectLike) {
        checks.push(
          ...(await collectMethodChecks(
            checker,
            name,
            currentSymbol,
            baselineSymbol,
            total
          ))
        );
      }
    })
  );

  return { removed, incompatible, checks };
}

/**
 * Collects strict parameter checks for instance methods, because TypeScript checks methods
 * bivariantly even under `--strictFunctionTypes`.
 * Static methods are not checked (rare in our API, not worth the extra lookups).
 * @param checker - Type checker.
 * @param name - Name of the export.
 * @param currentSymbol - Export symbol of the current version.
 * @param baselineSymbol - Export symbol of the baseline version.
 * @param typeArgCount - Number of type parameters of the export.
 * @returns Method checks.
 */
async function collectMethodChecks(
  checker: Checker,
  name: string,
  currentSymbol: TsSymbol,
  baselineSymbol: TsSymbol,
  typeArgCount: number
): Promise<ExportCheck[]> {
  const [cType, bType] = await Promise.all([
    checker.getDeclaredTypeOfSymbol(currentSymbol),
    checker.getDeclaredTypeOfSymbol(baselineSymbol)
  ]);
  const [cProps, bProps] = await Promise.all([
    cType.getProperties(),
    bType.getProperties()
  ]);
  const cPropsByName = new Map(cProps.map(p => [p.name, p]));

  const comparable = await Promise.all(
    bProps.map(async bProp => {
      const cProp = cPropsByName.get(bProp.name);
      return cProp && (await hasComparableSignature(checker, cProp, bProp));
    })
  );
  return bProps
    .filter((_, index) => comparable[index])
    .map(bProp => ({
      name,
      kind: 'method',
      typeArgCount,
      memberName: bProp.name
    }));
}

/**
 * Checks whether the baseline is a method and both members have exactly one non-generic call signature.
 * Optional members are included, as they remain callable after a presence check.
 * Private members never match, as declaration files emit them without a signature.
 * @param checker - Type checker.
 * @param currentSymbol - Member symbol of the current version.
 * @param baselineSymbol - Member symbol of the baseline version.
 * @returns Whether the members can be compared with a strict signature check.
 */
async function hasComparableSignature(
  checker: Checker,
  currentSymbol: TsSymbol,
  baselineSymbol: TsSymbol
): Promise<boolean> {
  if (
    // oxlint-disable-next-line no-bitwise -- Symbol flags are a bit set.
    !(baselineSymbol.flags & SymbolFlags.Method) ||
    baselineSymbol.name.startsWith('__@')
  ) {
    return false;
  }
  const types = await checker.getTypeOfSymbol([currentSymbol, baselineSymbol]);
  const [cSigs, bSigs] = await Promise.all(
    types.map(async type =>
      (await type.getNonNullableType()).getCallSignatures()
    )
  );
  return (
    bSigs.length === 1 &&
    cSigs.length === 1 &&
    !bSigs[0].typeParameters?.length &&
    !cSigs[0].typeParameters?.length
  );
}

/**
 * Checks whether both classes have exactly one public, non-abstract, non-generic constructor,
 * because TypeScript checks constructor parameters bivariantly.
 * @param checker - Type checker.
 * @param currentSymbol - Class symbol of the current version.
 * @param baselineSymbol - Class symbol of the baseline version.
 * @returns Whether the constructors can be compared with a strict parameter check.
 */
async function hasComparableConstructor(
  checker: Checker,
  currentSymbol: TsSymbol,
  baselineSymbol: TsSymbol
): Promise<boolean> {
  const types = await checker.getTypeOfSymbol([currentSymbol, baselineSymbol]);
  const signatures = await Promise.all(
    types.map(type => type.getConstructSignatures())
  );
  const comparable = await Promise.all(
    signatures.map(
      async sigs =>
        sigs.length === 1 &&
        !sigs[0].isAbstract &&
        !sigs[0].typeParameters?.length &&
        !(await isNonPublicDeclaration(sigs[0].declaration))
    )
  );
  return comparable.every(Boolean);
}

async function isTypeOnlyExport(symbol: TsSymbol): Promise<boolean> {
  const decls = await Promise.all(symbol.declarations.map(d => d.resolve()));
  return decls.some(decl => {
    if (decl?.kind !== SyntaxKind.ExportSpecifier) {
      return false;
    }
    const exportDeclaration = decl.parent.parent;
    return (
      (decl as ExportSpecifier).isTypeOnly ||
      (exportDeclaration.kind === SyntaxKind.ExportDeclaration &&
        (exportDeclaration as ExportDeclaration).isTypeOnly)
    );
  });
}

async function isNonPublicDeclaration(
  declHandle: { resolve(): Promise<Node | undefined> } | undefined
): Promise<boolean> {
  const decl = await declHandle?.resolve();
  return Boolean(
    decl &&
    'modifiers' in decl &&
    Array.isArray(decl.modifiers) &&
    decl.modifiers.some(
      m =>
        m.kind === SyntaxKind.PrivateKeyword ||
        m.kind === SyntaxKind.ProtectedKeyword
    )
  );
}

async function getTypeParameterDeclarations(
  symbol: TsSymbol
): Promise<readonly TypeParameterDeclaration[]> {
  const decls = await Promise.all(symbol.declarations.map(d => d.resolve()));
  for (const decl of decls) {
    if (
      decl &&
      'typeParameters' in decl &&
      Array.isArray(decl.typeParameters) &&
      decl.typeParameters.length > 0
    ) {
      return decl.typeParameters as readonly TypeParameterDeclaration[];
    }
  }
  return [];
}

// Number of header lines `buildCheckFile` emits before the first check declaration.
const checkFileHeaderLines = 3;

// Type arguments are filled with `any`, so type parameter constraints are not checked.
function buildCheckFile(
  { current, baseline }: EntryPoint,
  checks: ExportCheck[]
): string {
  // Keep in sync with `checkFileHeaderLines`, which maps diagnostic lines back to checks.
  const lines = [
    `import type * as C from ${JSON.stringify(current)};`,
    `import type * as B from ${JSON.stringify(baseline)};`,
    'declare const _v: unknown;'
  ];
  checks.forEach(({ name, kind, typeArgCount, memberName }, index) => {
    const args = typeArgCount
      ? `<${Array(typeArgCount).fill('any').join(', ')}>`
      : '';
    switch (kind) {
      case 'value':
        lines.push(
          `const _${index}: typeof B.${name} = _v as typeof C.${name};`
        );
        break;
      case 'constructor':
        lines.push(
          `const _${index}: (...args: ConstructorParameters<typeof B.${name}>) => unknown = _v as (...args: ConstructorParameters<typeof C.${name}>) => unknown;`
        );
        break;
      case 'method': {
        const b = `NonNullable<B.${name}${args}[${JSON.stringify(memberName)}]>`;
        const c = `NonNullable<C.${name}${args}[${JSON.stringify(memberName)}]>`;
        lines.push(
          `const _${index}: (...args: Parameters<${b}>) => ReturnType<${b}> = _v as (...args: Parameters<${c}>) => ReturnType<${c}>;`
        );
        break;
      }
      case 'type':
        lines.push(
          `const _${index}: B.${name}${args} = _v as C.${name}${args};`
        );
        break;
    }
  });
  return `${lines.join('\n')}\n`;
}

function formatDiagnosticMessage(diag: Diagnostic, indent = '  '): string {
  if (!diag.messageChain?.length) {
    return diag.text;
  }
  const chain = diag.messageChain
    .map(
      child => `\n${indent}  ${formatDiagnosticMessage(child, `${indent}  `)}`
    )
    .join('');
  return `${diag.text}${chain}`;
}

async function resolveAlias(
  checker: Checker,
  symbol: TsSymbol
): Promise<TsSymbol> {
  // oxlint-disable-next-line no-bitwise -- Symbol flags are a bit set.
  return symbol.flags & SymbolFlags.Alias
    ? checker.getAliasedSymbol(symbol)
    : symbol;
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
  const entries = Object.entries(baselineExports ?? {}).flatMap(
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

  return Promise.all(
    entries.map(async entry => ({
      ...entry,
      current: await realpath(entry.current),
      baseline: await realpath(entry.baseline)
    }))
  );
}
