import { existsSync } from 'node:fs';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { SyntaxKind } from 'tsrs/ast';
import { API, SymbolFlags, TypeFlags } from 'tsrs/async';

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
  Symbol as TsSymbol,
  TypeParameter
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
  kind: 'value' | 'type' | 'method' | 'staticMethod' | 'constructor';
  typeArgCount?: number;
  memberName?: string;
}

/**
 * Checks that no export of the published packages was removed or made type-incompatible
 * compared to the canary release installed for the smoke tests.
 * Checks `current → baseline` assignability (plus strict parameter checks on single-signature
 * methods, static methods and constructors, `public → protected` visibility checks on class members,
 * and type parameter constraint checks).
 * Accepted limitation: standalone input-only types and parameters of overloaded/generic
 * methods or constructors are not checked in `baseline → current` direction, and newly added
 * abstract members of exported abstract classes (which break consumer subclasses) are not detected.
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

  // Pass 1: detect removed exports, collect checks for common exports, and discover .d.ts files to strip.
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
    genericExports: string[];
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
          checks: collected.checks,
          genericExports: collected.genericExports
        });
      }

      for (const file of sourceFileNames) {
        if (
          file.endsWith('.d.ts') &&
          !isBundledLibFile(file) &&
          !dtsToProgram.has(file)
        ) {
          dtsToProgram.set(file, program);
        }
      }
    })
  );

  // Build an in-memory layer with nominal class modifiers stripped from all .d.ts files
  // (including dependencies, which may resolve to different copies for current and baseline) plus one generated check harness per entry point.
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

  // Pass 2: type-check generated harness files against the stripped .d.ts overlay.
  await using checkSnapshot = await api.createSnapshot({
    fileSystem: { kind: 'layer', files: overlayFiles },
    createPrograms: entryChecks.map(({ virtualFile }) => ({
      rootFiles: [virtualFile],
      compilerOptions
    }))
  });

  const diagProblems = await Promise.all(
    entryChecks.map(
      async ({ entryPoint, virtualFile, checks, genericExports }, index) => {
        const program = checkSnapshot.getProgram(
          checkSnapshot.operation.createdPrograms[index].id
        );
        const checker = program?.getProject().checker;
        if (!program || !checker) {
          return [`${entryPoint.label}: failed to create check program`];
        }
        // Constraints are compared here, because the overlay makes identical nominal classes comparable.
        const [diagnostics, constraintProblems] = await Promise.all([
          program.getSemanticDiagnostics(virtualFile),
          findConstraintProblems(checker, entryPoint, genericExports)
        ]);
        return [
          ...constraintProblems,
          ...diagnostics.map(diag => {
            const line = diag.startPosition?.line ?? -1;
            const check = checks[line - checkFileHeaderLines];
            const target = check?.memberName
              ? `${check.name}.${check.memberName}`
              : check?.name;
            const prefix = check
              ? `${entryPoint.label}: ${target} (${check.kind})`
              : `${entryPoint.label} (line ${line + 1})`;
            return `${prefix}\n    ${formatDiagnosticMessage(diag, '    ')}`;
          })
        ];
      }
    )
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
 * and `protected` modifiers (except on constructors) from classes in `.d.ts` files
 * so identical classes across current and baseline compare structurally.
 * @param sourceFile - Parsed `.d.ts` source file.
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
  if (!deletions.length) {
    return sourceFile.text;
  }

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
  genericExports: string[];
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
  const genericExports: string[] = [];

  await Promise.all(
    baselineExports.map(async baselineExport => {
      const currentExport = currentByName.get(baselineExport.name);
      if (!currentExport) {
        removed.push(`${label}: ${baselineExport.name}`);
        return;
      }
      const [currentSymbol, baselineSymbol, currentTypeOnly, baselineTypeOnly] =
        await Promise.all([
          resolveAlias(checker, currentExport),
          resolveAlias(checker, baselineExport),
          isTypeOnlyExport(currentExport),
          isTypeOnlyExport(baselineExport)
        ]);
      const name = baselineExport.name;

      /* eslint-disable no-bitwise */
      const baselineHasValue =
        !baselineTypeOnly && Boolean(baselineSymbol.flags & SymbolFlags.Value);
      const currentHasValue =
        !currentTypeOnly && Boolean(currentSymbol.flags & SymbolFlags.Value);
      const baselineHasType = Boolean(baselineSymbol.flags & SymbolFlags.Type);
      const currentHasType = Boolean(currentSymbol.flags & SymbolFlags.Type);
      /* eslint-enable no-bitwise */

      if (baselineHasValue) {
        if (!currentHasValue) {
          incompatible.push(`${label}: ${name} (value removed)`);
        } else {
          checks.push({ name, kind: 'value' });
        }
      }

      if (baselineHasType) {
        if (!currentHasType) {
          incompatible.push(`${label}: ${name} (type removed)`);
        } else {
          const typeParameterDeclarations =
            await getTypeParameterDeclarations(baselineSymbol);
          const total = typeParameterDeclarations.length;
          const required = typeParameterDeclarations.filter(
            tp => !tp.defaultType
          ).length;
          if (total > 0) {
            genericExports.push(name);
          }
          checks.push({ name, kind: 'type', typeArgCount: total });
          if (required < total) {
            checks.push({ name, kind: 'type', typeArgCount: required });
          }
          // TypeScript checks class/interface methods and constructors bivariantly even under --strictFunctionTypes,
          // and stripping `protected` in Pass 2 would hide `public → protected` visibility narrowing.
          /* eslint-disable no-bitwise */
          if (
            baselineSymbol.flags &
              (SymbolFlags.Class | SymbolFlags.Interface) &&
            currentSymbol.flags & (SymbolFlags.Class | SymbolFlags.Interface)
          ) {
            const memberResults = await inspectClassOrInterfaceMembers(
              checker,
              label,
              name,
              currentSymbol,
              baselineSymbol,
              total,
              baselineHasValue && currentHasValue
            );
            checks.push(...memberResults.checks);
            incompatible.push(...memberResults.incompatible);
          }
          /* eslint-enable no-bitwise */
        }
      }
    })
  );

  return { removed, incompatible, checks, genericExports };
}

async function inspectClassOrInterfaceMembers(
  checker: Checker,
  label: string,
  name: string,
  currentSymbol: TsSymbol,
  baselineSymbol: TsSymbol,
  typeArgCount: number,
  hasRuntimeValue: boolean
): Promise<{ checks: ExportCheck[]; incompatible: string[] }> {
  const memberChecks: ExportCheck[] = [];
  const incompatible: string[] = [];

  /* eslint-disable no-bitwise */
  const isClass = Boolean(
    baselineSymbol.flags & SymbolFlags.Class &&
    currentSymbol.flags & SymbolFlags.Class
  );

  if (isClass && hasRuntimeValue) {
    const [cValType, bValType] = await checker.getTypeOfSymbol([
      currentSymbol,
      baselineSymbol
    ]);
    const [cCtors, bCtors, cStatics, bStatics] = await Promise.all([
      cValType.getConstructSignatures(),
      bValType.getConstructSignatures(),
      cValType.getProperties(),
      bValType.getProperties()
    ]);
    if (
      bCtors.length === 1 &&
      cCtors.length === 1 &&
      !bCtors[0].isAbstract &&
      !cCtors[0].isAbstract &&
      !bCtors[0].typeParameters?.length &&
      !cCtors[0].typeParameters?.length &&
      !(await isNonPublicDeclaration(bCtors[0].declaration)) &&
      !(await isNonPublicDeclaration(cCtors[0].declaration))
    ) {
      memberChecks.push({ name, kind: 'constructor' });
    }
    const cStaticsByName = new Map(cStatics.map(p => [p.name, p]));
    await Promise.all(
      bStatics.map(async bStatic => {
        if (bStatic.name === 'prototype') {
          return;
        }
        const cStatic = cStaticsByName.get(bStatic.name);
        if (!cStatic) {
          return;
        }
        const [bVis, cVis] = await Promise.all([
          getMemberVisibility(bStatic),
          getMemberVisibility(cStatic)
        ]);
        if (bVis === 'public' && cVis === 'protected') {
          incompatible.push(
            `${label}: ${name}.${bStatic.name} (visibility narrowed from public to protected)`
          );
        }
        if (
          bVis !== 'private' &&
          cVis !== 'private' &&
          (await hasStrictlyComparableSignature(checker, cStatic, bStatic))
        ) {
          memberChecks.push({
            name,
            kind: 'staticMethod',
            memberName: bStatic.name
          });
        }
      })
    );
  }

  const [cType, bType] = await Promise.all([
    checker.getDeclaredTypeOfSymbol(currentSymbol),
    checker.getDeclaredTypeOfSymbol(baselineSymbol)
  ]);
  const [cProps, bProps] = await Promise.all([
    cType.getProperties(),
    bType.getProperties()
  ]);
  const cPropsByName = new Map(cProps.map(p => [p.name, p]));

  await Promise.all(
    bProps.map(async bProp => {
      const cProp = cPropsByName.get(bProp.name);
      if (!cProp) {
        return;
      }
      const [bVis, cVis] = await Promise.all([
        getMemberVisibility(bProp),
        getMemberVisibility(cProp)
      ]);
      if (isClass && bVis === 'public' && cVis === 'protected') {
        incompatible.push(
          `${label}: ${name}.${bProp.name} (visibility narrowed from public to protected)`
        );
      }
      if (
        bVis !== 'private' &&
        cVis !== 'private' &&
        (await hasStrictlyComparableSignature(checker, cProp, bProp))
      ) {
        memberChecks.push({
          name,
          kind: 'method',
          typeArgCount,
          memberName: bProp.name
        });
      }
    })
  );
  /* eslint-enable no-bitwise */

  return { checks: memberChecks, incompatible };
}

/**
 * Checks whether both symbols are methods with exactly one non-generic call signature.
 * Optional methods are included, as they remain callable after a presence check.
 * @param checker - Type checker.
 * @param currentSymbol - Member symbol of the current version.
 * @param baselineSymbol - Member symbol of the baseline version.
 * @returns Whether the methods can be compared with a strict signature check.
 */
async function hasStrictlyComparableSignature(
  checker: Checker,
  currentSymbol: TsSymbol,
  baselineSymbol: TsSymbol
): Promise<boolean> {
  /* eslint-disable no-bitwise */
  if (
    !(baselineSymbol.flags & SymbolFlags.Method) ||
    !(currentSymbol.flags & SymbolFlags.Method) ||
    baselineSymbol.name.startsWith('__@')
  ) {
    return false;
  }
  /* eslint-enable no-bitwise */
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

async function getMemberVisibility(
  symbol: TsSymbol
): Promise<'private' | 'protected' | 'public'> {
  const decls = await Promise.all(symbol.declarations.map(d => d.resolve()));
  let hasProtected = false;
  for (const decl of decls) {
    if (!decl) {
      continue;
    }
    if ('name' in decl && decl.name?.kind === SyntaxKind.PrivateIdentifier) {
      return 'private';
    }
    if ('modifiers' in decl && Array.isArray(decl.modifiers)) {
      if (decl.modifiers.some(m => m.kind === SyntaxKind.PrivateKeyword)) {
        return 'private';
      }
      if (decl.modifiers.some(m => m.kind === SyntaxKind.ProtectedKeyword)) {
        hasProtected = true;
      }
    }
  }
  return hasProtected ? 'protected' : 'public';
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

/**
 * Checks that the constraint of each type parameter accepts everything the baseline constraint accepted.
 * Constraints that reference other type parameters are skipped, because they cannot be compared across declarations.
 * @param checker - Type checker of a program that includes the overlay.
 * @param entryPoint - Entry point the exports belong to.
 * @param names - Names of the generic exports to check.
 * @returns Descriptions of narrowed type parameter constraints.
 */
async function findConstraintProblems(
  checker: Checker,
  entryPoint: EntryPoint,
  names: string[]
): Promise<string[]> {
  const { label, current, baseline } = entryPoint;
  if (!names.length) {
    return [];
  }
  const [currentExports, baselineExports] = await Promise.all(
    [current, baseline].map(async file => {
      const moduleSymbol = await checker.getSymbolOfSourceFile(file);
      return new Map(
        (moduleSymbol
          ? await checker.getExportsOfModule(moduleSymbol)
          : []
        ).map(symbol => [symbol.name, symbol])
      );
    })
  );
  const problems = await Promise.all(
    names.map(async name => {
      const currentExport = currentExports.get(name);
      const baselineExport = baselineExports.get(name);
      if (!currentExport || !baselineExport) {
        return [];
      }
      const [currentSymbol, baselineSymbol] = await Promise.all([
        resolveAlias(checker, currentExport),
        resolveAlias(checker, baselineExport)
      ]);
      return findTypeParameterConstraintProblems(
        checker,
        `${label}: ${name}`,
        currentSymbol,
        baselineSymbol
      );
    })
  );
  return problems.flat();
}

async function findTypeParameterConstraintProblems(
  checker: Checker,
  target: string,
  currentSymbol: TsSymbol,
  baselineSymbol: TsSymbol
): Promise<string[]> {
  const [currentDeclarations, baselineDeclarations] = await Promise.all([
    getTypeParameterDeclarations(currentSymbol),
    getTypeParameterDeclarations(baselineSymbol)
  ]);
  const [currentParameters, baselineParameters] = await Promise.all([
    checker.getTypeAtLocation([...currentDeclarations]),
    checker.getTypeAtLocation([...baselineDeclarations])
  ]);
  const baselineNames = await Promise.all(
    baselineParameters.map(type => checker.typeToString(type))
  );
  const referencesTypeParameter = (text: string): boolean =>
    baselineNames.some(name => new RegExp(`\\b${name}\\b`).test(text));

  const problems = await Promise.all(
    baselineParameters.map(async (baselineParameter, index) => {
      const currentParameter = currentParameters[index];
      if (!currentParameter) {
        return [];
      }
      const [baselineConstraint, currentConstraint] = await Promise.all([
        checker.getConstraintOfTypeParameter(
          baselineParameter as TypeParameter
        ),
        checker.getConstraintOfTypeParameter(currentParameter as TypeParameter)
      ]);
      if (
        !currentConstraint ||
        // oxlint-disable-next-line no-bitwise -- Type flags are a bit set.
        currentConstraint.flags & TypeFlags.AnyOrUnknown
      ) {
        return [];
      }
      const [baselineText, currentText] = await Promise.all([
        baselineConstraint
          ? checker.typeToString(baselineConstraint)
          : 'unconstrained',
        checker.typeToString(currentConstraint)
      ]);
      if (
        referencesTypeParameter(baselineText) ||
        referencesTypeParameter(currentText)
      ) {
        return [];
      }
      const accepted =
        baselineConstraint &&
        (await checker.isTypeAssignableTo(
          baselineConstraint,
          currentConstraint
        ));
      return accepted
        ? []
        : [
            `${target}<${baselineNames[index]}> (type parameter constraint narrowed from ${baselineText} to ${currentText})`
          ];
    })
  );
  return problems.flat();
}

// Number of header lines `buildCheckFile` emits before the first check declaration.
const checkFileHeaderLines = 3;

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
  checks.forEach((check, index) => {
    const args = check.typeArgCount
      ? `<${Array(check.typeArgCount).fill('any').join(', ')}>`
      : '';
    if (check.kind === 'value') {
      lines.push(
        `const _${index}: typeof B.${check.name} = _v as typeof C.${check.name};`
      );
    } else if (check.kind === 'constructor') {
      lines.push(
        `const _${index}: (...args: ConstructorParameters<typeof B.${check.name}>) => unknown = _v as (...args: ConstructorParameters<typeof C.${check.name}>) => unknown;`
      );
    } else if (
      (check.kind === 'method' || check.kind === 'staticMethod') &&
      check.memberName
    ) {
      const key = JSON.stringify(check.memberName);
      const member = (namespace: 'B' | 'C'): string =>
        `NonNullable<${check.kind === 'staticMethod' ? `(typeof ${namespace}.${check.name})` : `${namespace}.${check.name}${args}`}[${key}]>`;
      lines.push(
        `const _${index}: (...args: Parameters<${member('B')}>) => ReturnType<${member('B')}> = _v as (...args: Parameters<${member('C')}>) => ReturnType<${member('C')}>;`
      );
    } else {
      lines.push(
        `const _${index}: B.${check.name}${args} = _v as C.${check.name}${args};`
      );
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
