import { existsSync } from 'node:fs';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { SourceMap } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { error as emitActionError } from '@actions/core';
import { SyntaxKind } from 'tsrs/ast';
import { API, SymbolFlags } from 'tsrs/async';

import type { SourceMapPayload } from 'node:module';
import type {
  ClassDeclaration,
  ClassElement,
  ClassExpression,
  ExportDeclaration,
  ExportSpecifier,
  Node,
  SourceFile,
  TypeParameterDeclaration
} from 'tsrs/ast';
import type {
  Checker,
  Diagnostic,
  NodeHandle,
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

export interface SourceLocation {
  file: string;
  startLine?: number;
  startColumn?: number;
}

export interface RegressionAnnotation extends Partial<SourceLocation> {
  title: string;
  message: string;
}

export type AnnotateFn = (annotation: RegressionAnnotation) => void;

export interface CheckEntryPointsOptions {
  annotate?: AnnotateFn;
}

interface ExportCheck {
  name: string;
  kind: 'value' | 'type' | 'method' | 'constructor';
  typeArgCount?: number;
  memberName?: string;
  locationHandles?: (NodeHandle | undefined)[];
}

interface EntryCheck {
  entryPoint: EntryPoint;
  virtualFile: string;
  checks: ExportCheck[];
}

interface Regression {
  category: 'removed' | 'incompatible';
  summary: string;
  title: string;
  message: string;
  locationHandles?: (NodeHandle | undefined)[];
  fallbackFile?: string;
}

interface ExportInspection {
  regressions: Regression[];
  checks: ExportCheck[];
}

interface ResolvedExport {
  name: string;
  currentExport: TsSymbol;
  currentSymbol: TsSymbol;
  baselineSymbol: TsSymbol;
  currentTypeOnly: boolean;
  baselineTypeOnly: boolean;
}

interface ComparableConstructor {
  declaration?: NodeHandle;
}

interface CachedSourceMap {
  map: SourceMap;
  sourceRoot: string;
  sources: readonly (string | null)[];
}

interface SourcePosition {
  line: number;
  column: number;
}

type SourceMapCache = Map<string, CachedSourceMap | undefined>;
type TextRange = [start: number, end: number];

/**
 * Checks that no public export of the published packages was removed or made type-incompatible
 * compared to the canary release installed for the smoke tests.
 * Internal entry points (`./internal`, `./internal.js`, `./*\/internal.js`) are skipped.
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
  const annotate =
    process.env.GITHUB_ACTIONS === 'true' ? emitGithubAnnotation : undefined;
  const entryPoints = (
    await Promise.all(
      (await readdir(packagesDirectory)).map(dir =>
        getEntryPoints(dir, annotate)
      )
    )
  ).flat();

  await checkEntryPoints(entryPoints, { annotate });
}

/**
 * Compares the given entry points against their baselines.
 * @param entryPoints - Pairs of current and baseline declaration files.
 * @param options - Optional annotation callback for reporting individual regressions.
 * @throws If an export was removed or an export's type is incompatible with the baseline.
 */
export async function checkEntryPoints(
  entryPoints: EntryPoint[],
  options: CheckEntryPointsOptions = {}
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

  const regressions: Regression[] = [];
  const dtsToProgram = new Map<string, Program>();
  const entryChecks: EntryCheck[] = [];

  await Promise.all(
    entryPoints.map(async (entryPoint, index) => {
      const program = inspectSnapshot.getProgram(
        inspectSnapshot.operation.createdPrograms[index].id
      );
      const checker = program?.getProject().checker;
      if (!program || !checker) {
        regressions.push(
          createToolErrorRegression(entryPoint, 'failed to create type checker')
        );
        return;
      }

      const [collected, sourceFileNames] = await Promise.all([
        collectExportChecks(checker, entryPoint),
        program.getSourceFileNames()
      ]);

      regressions.push(...collected.regressions);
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

  const diagRegressions = await Promise.all(
    entryChecks.map(async ({ entryPoint, virtualFile, checks }, index) => {
      const program = checkSnapshot.getProgram(
        checkSnapshot.operation.createdPrograms[index].id
      );
      if (!program) {
        return [
          createToolErrorRegression(
            entryPoint,
            'failed to create check program'
          )
        ];
      }
      const diagnostics = await program.getSemanticDiagnostics(virtualFile);
      return diagnostics.map(diag =>
        createDiagnosticRegression(entryPoint, checks, diag)
      );
    })
  );

  regressions.push(...diagRegressions.flat());

  if (options.annotate && regressions.length) {
    await emitAnnotations(regressions, options.annotate);
  }

  const removed = regressions
    .filter(r => r.category === 'removed')
    .map(r => r.summary);
  const incompatible = regressions
    .filter(r => r.category === 'incompatible')
    .map(r => r.summary);

  const sections: string[] = [];
  if (removed.length) {
    sections.push(
      formatSection('Exports removed compared to canary:', removed)
    );
  }
  if (incompatible.length) {
    sections.push(
      formatSection('Incompatible exports compared to canary:', incompatible)
    );
  }
  if (sections.length) {
    throw new Error(sections.join('\n\n'));
  }
}

function createToolErrorRegression(
  entryPoint: EntryPoint,
  reason: string
): Regression {
  return {
    category: 'incompatible',
    summary: `${entryPoint.label}: ${reason}`,
    title: `API regression check (${entryPoint.label})`,
    message: reason,
    fallbackFile: entryPoint.current
  };
}

function createDiagnosticRegression(
  entryPoint: EntryPoint,
  checks: ExportCheck[],
  diag: Diagnostic
): Regression {
  const line = diag.startPosition?.line ?? -1;
  const check = checks[line - checkFileHeaderLines];
  const target = check?.memberName
    ? `${check.name}.${check.memberName}`
    : check?.name;
  const prefix = check
    ? `${entryPoint.label}: ${target} (${check.kind})`
    : `${entryPoint.label} (line ${line + 1})`;
  const title = check
    ? `API regression (${entryPoint.label}): ${target} (${check.kind})`
    : `API regression (${entryPoint.label})`;
  return {
    category: 'incompatible',
    summary: `${prefix}\n    ${formatDiagnosticMessage(diag, '    ')}`,
    title,
    message: formatDiagnosticMessage(diag, ''),
    locationHandles: check?.locationHandles,
    fallbackFile: entryPoint.current
  };
}

function formatSection(header: string, lines: string[]): string {
  const body = lines.map(line => `  ${line}`).join('\n');
  return `${header}\n${body}`;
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
function stripNominalClassModifiers(sourceFile: SourceFile): string {
  const deletions: TextRange[] = [];
  sourceFile.forEachChild(node => collectNominalDeletions(node, deletions));

  deletions.sort((a, b) => b[0] - a[0]);
  let result = sourceFile.text;
  for (const [start, end] of deletions) {
    result = result.slice(0, start) + result.slice(end);
  }
  return result;
}

function collectNominalDeletions(node: Node, deletions: TextRange[]): void {
  if (
    node.kind === SyntaxKind.ClassDeclaration ||
    node.kind === SyntaxKind.ClassExpression
  ) {
    const cls = node as ClassDeclaration | ClassExpression;
    for (const member of cls.members) {
      const deletion = getNominalMemberDeletion(member);
      if (deletion) {
        deletions.push(deletion);
      }
    }
  }
  node.forEachChild(child => collectNominalDeletions(child, deletions));
}

function getNominalMemberDeletion(member: ClassElement): TextRange | undefined {
  if (member.kind === SyntaxKind.Constructor) {
    return undefined;
  }
  const modifiers = 'modifiers' in member ? member.modifiers : undefined;
  const isPrivate =
    ('name' in member && member.name?.kind === SyntaxKind.PrivateIdentifier) ||
    modifiers?.some(m => m.kind === SyntaxKind.PrivateKeyword);
  if (isPrivate) {
    return [member.pos, member.end];
  }
  const protectedMod = modifiers?.find(
    m => m.kind === SyntaxKind.ProtectedKeyword
  );
  return protectedMod
    ? [protectedMod.end - 'protected'.length, protectedMod.end]
    : undefined;
}

async function collectExportChecks(
  checker: Checker,
  entryPoint: EntryPoint
): Promise<ExportInspection> {
  const [currentExports, baselineExports] = await Promise.all(
    [entryPoint.current, entryPoint.baseline].map(async file => {
      const moduleSymbol = await checker.getSymbolOfSourceFile(file);
      return moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
    })
  );
  const currentByName = new Map(currentExports.map(s => [s.name, s]));
  const results = await Promise.all(
    baselineExports.map(baselineExport =>
      inspectExport(
        checker,
        entryPoint,
        baselineExport,
        currentByName.get(baselineExport.name)
      )
    )
  );

  return {
    regressions: results.flatMap(result => result.regressions),
    checks: results.flatMap(result => result.checks)
  };
}

async function inspectExport(
  checker: Checker,
  entryPoint: EntryPoint,
  baselineExport: TsSymbol,
  currentExport: TsSymbol | undefined
): Promise<ExportInspection> {
  const { label, current } = entryPoint;
  const name = baselineExport.name;
  if (!currentExport) {
    return {
      regressions: [
        {
          category: 'removed',
          summary: `${label}: ${name}`,
          title: `API regression (${label}): ${name} removed`,
          message: `Export '${name}' was removed from ${label} compared to canary.`,
          fallbackFile: current
        }
      ],
      checks: []
    };
  }
  const [currentSymbol, baselineSymbol, currentTypeOnly, baselineTypeOnly] =
    await Promise.all([
      resolveAlias(checker, currentExport),
      resolveAlias(checker, baselineExport),
      isTypeOnlyExport(currentExport),
      isTypeOnlyExport(baselineExport)
    ]);

  const resolved: ResolvedExport = {
    name,
    currentExport,
    currentSymbol,
    baselineSymbol,
    currentTypeOnly,
    baselineTypeOnly
  };
  const [valueResult, typeResult] = await Promise.all([
    collectValueExportChecks(checker, entryPoint, resolved),
    collectTypeExportChecks(checker, entryPoint, resolved)
  ]);

  return {
    regressions: [...valueResult.regressions, ...typeResult.regressions],
    checks: [...valueResult.checks, ...typeResult.checks]
  };
}

async function collectValueExportChecks(
  checker: Checker,
  { label, current }: EntryPoint,
  {
    name,
    currentExport,
    currentSymbol,
    baselineSymbol,
    currentTypeOnly,
    baselineTypeOnly
  }: ResolvedExport
): Promise<ExportInspection> {
  /* eslint-disable no-bitwise */
  const baselineHasValue =
    !baselineTypeOnly && Boolean(baselineSymbol.flags & SymbolFlags.Value);
  const currentHasValue =
    !currentTypeOnly && Boolean(currentSymbol.flags & SymbolFlags.Value);
  const bothClasses = Boolean(
    baselineSymbol.flags & SymbolFlags.Class &&
    currentSymbol.flags & SymbolFlags.Class
  );
  /* eslint-enable no-bitwise */

  if (!baselineHasValue) {
    return { regressions: [], checks: [] };
  }
  const valueHandles = [
    currentSymbol.valueDeclaration,
    currentSymbol.declarations[0],
    currentExport.declarations[0]
  ];
  if (!currentHasValue) {
    const locationHandles = currentTypeOnly
      ? [currentExport.declarations[0], currentSymbol.declarations[0]]
      : valueHandles;
    return {
      regressions: [
        {
          category: 'incompatible',
          summary: `${label}: ${name} (value removed)`,
          title: `API regression (${label}): ${name} (value removed)`,
          message: `Runtime value of export '${name}' was removed compared to canary.`,
          locationHandles,
          fallbackFile: current
        }
      ],
      checks: []
    };
  }
  const checks: ExportCheck[] = [
    { name, kind: 'value', locationHandles: valueHandles }
  ];
  if (bothClasses) {
    const ctor = await getComparableConstructor(
      checker,
      currentSymbol,
      baselineSymbol
    );
    if (ctor) {
      checks.push({
        name,
        kind: 'constructor',
        locationHandles: [ctor.declaration, ...valueHandles]
      });
    }
  }
  return { regressions: [], checks };
}

async function collectTypeExportChecks(
  checker: Checker,
  { label, current }: EntryPoint,
  resolved: ResolvedExport
): Promise<ExportInspection> {
  const { name, currentExport, currentSymbol, baselineSymbol } = resolved;
  /* eslint-disable no-bitwise */
  const baselineHasType = Boolean(baselineSymbol.flags & SymbolFlags.Type);
  const currentHasType = Boolean(currentSymbol.flags & SymbolFlags.Type);
  // Type aliases are skipped: members of `string`/array aliases resolve to all String/Array
  // methods, which is too costly for thousands of generated aliases (that have no methods anyway).
  const objectLike = SymbolFlags.Class | SymbolFlags.Interface;
  const bothObjectLike = Boolean(
    baselineSymbol.flags & objectLike && currentSymbol.flags & objectLike
  );
  /* eslint-enable no-bitwise */

  if (!baselineHasType) {
    return { regressions: [], checks: [] };
  }
  const typeHandles = [
    currentSymbol.declarations[0],
    currentExport.declarations[0]
  ];
  if (!currentHasType) {
    return {
      regressions: [
        {
          category: 'incompatible',
          summary: `${label}: ${name} (type removed)`,
          title: `API regression (${label}): ${name} (type removed)`,
          message: `Type of export '${name}' was removed compared to canary.`,
          locationHandles: typeHandles,
          fallbackFile: current
        }
      ],
      checks: []
    };
  }
  const typeParameters = await getTypeParameterDeclarations(baselineSymbol);
  const total = typeParameters.length;
  const required = typeParameters.filter(tp => !tp.defaultType).length;
  const checks: ExportCheck[] = [
    { name, kind: 'type', typeArgCount: total, locationHandles: typeHandles }
  ];
  if (required < total) {
    checks.push({
      name,
      kind: 'type',
      typeArgCount: required,
      locationHandles: typeHandles
    });
  }
  if (bothObjectLike) {
    checks.push(...(await collectMethodChecks(checker, resolved, total)));
  }
  return { regressions: [], checks };
}

/**
 * Collects strict parameter checks for instance methods, because TypeScript checks methods
 * bivariantly even under `--strictFunctionTypes`.
 * Static methods are not checked (rare in our API, not worth the extra lookups).
 * @param checker - Type checker.
 * @param resolved - Resolved current and baseline export symbols.
 * @param typeArgCount - Number of type parameters of the export.
 * @returns Method checks.
 */
async function collectMethodChecks(
  checker: Checker,
  resolved: ResolvedExport,
  typeArgCount: number
): Promise<ExportCheck[]> {
  const { name, currentExport, currentSymbol, baselineSymbol } = resolved;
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
      memberName: bProp.name,
      locationHandles: [
        cPropsByName.get(bProp.name)?.declarations[0],
        currentSymbol.declarations[0],
        currentExport.declarations[0]
      ]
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
async function getComparableConstructor(
  checker: Checker,
  currentSymbol: TsSymbol,
  baselineSymbol: TsSymbol
): Promise<ComparableConstructor | undefined> {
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
  return comparable.every(Boolean)
    ? { declaration: signatures[0][0].declaration }
    : undefined;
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
  declHandle: NodeHandle | undefined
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
      ? `<${Array.from({ length: typeArgCount }, () => 'any').join(', ')}>`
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
      default:
        throw new Error('Unsupported export check kind.');
    }
  });
  return `${lines.join('\n')}\n`;
}

function formatDiagnosticMessage(diag: Diagnostic, indent = '  '): string {
  if (!diag.messageChain?.length) {
    return diag.text;
  }
  const childIndent = `${indent}  `;
  const chain = diag.messageChain
    .map(
      child => `\n${childIndent}${formatDiagnosticMessage(child, childIndent)}`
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

function emitGithubAnnotation(annotation: RegressionAnnotation): void {
  emitActionError(annotation.message, {
    title: annotation.title,
    file: annotation.file,
    startLine: annotation.startLine,
    startColumn: annotation.startColumn
  });
}

async function emitAnnotations(
  regressions: Regression[],
  annotate: AnnotateFn
): Promise<void> {
  const sourceMapCache: SourceMapCache = new Map();
  const locations = await Promise.all(
    regressions.map(regression =>
      resolveRegressionLocation(regression, sourceMapCache)
    )
  );
  regressions.forEach((regression, index) => {
    annotate({
      title: regression.title,
      message: regression.message,
      ...locations[index]
    });
  });
}

async function resolveRegressionLocation(
  regression: Regression,
  sourceMapCache: SourceMapCache
): Promise<SourceLocation | undefined> {
  for (const handle of regression.locationHandles ?? []) {
    if (!handle) {
      continue;
    }
    const location = await resolveHandleLocation(handle, sourceMapCache);
    if (location) {
      return location;
    }
  }
  return regression.fallbackFile
    ? resolveFallbackLocation(regression.fallbackFile, sourceMapCache)
    : undefined;
}

async function resolveHandleLocation(
  handle: NodeHandle,
  sourceMapCache: SourceMapCache
): Promise<SourceLocation | undefined> {
  const node = await handle.resolve();
  if (!node) {
    return undefined;
  }
  const sourceFile = node.getSourceFile();
  if (isNodeModulesPath(sourceFile.fileName)) {
    return undefined;
  }
  const anchor = 'name' in node && node.name ? (node.name as Node) : node;
  const position = getLineAndColumn(sourceFile.text, anchor.getStart());
  return mapDtsPosition(sourceFile.fileName, position, sourceMapCache);
}

async function resolveFallbackLocation(
  fallbackFile: string,
  sourceMapCache: SourceMapCache
): Promise<SourceLocation> {
  const cached = await loadSourceMap(fallbackFile, sourceMapCache);
  const source = cached?.sources[0];
  const target = source
    ? resolve(dirname(fallbackFile), cached.sourceRoot, source)
    : fallbackFile;
  return { file: toAnnotationFile(target) };
}

async function mapDtsPosition(
  dtsFile: string,
  { line, column }: SourcePosition,
  sourceMapCache: SourceMapCache
): Promise<SourceLocation> {
  const cached = await loadSourceMap(dtsFile, sourceMapCache);
  const entry = cached?.map.findEntry(line, column);
  if (cached && entry?.originalSource) {
    const originalFile = resolve(
      dirname(dtsFile),
      cached.sourceRoot,
      entry.originalSource
    );
    return {
      file: toAnnotationFile(originalFile),
      startLine: entry.originalLine + 1,
      startColumn: entry.originalColumn + 1
    };
  }
  return {
    file: toAnnotationFile(dtsFile),
    startLine: line + 1,
    startColumn: column + 1
  };
}

async function loadSourceMap(
  dtsFile: string,
  cache: SourceMapCache
): Promise<CachedSourceMap | undefined> {
  if (cache.has(dtsFile)) {
    return cache.get(dtsFile);
  }
  try {
    const raw = await readFile(`${dtsFile}.map`, 'utf8');
    const payload = JSON.parse(raw) as SourceMapPayload;
    const cached: CachedSourceMap = {
      map: new SourceMap(payload),
      sourceRoot: payload.sourceRoot ?? '',
      sources: payload.sources ?? []
    };
    cache.set(dtsFile, cached);
    return cached;
  } catch {
    cache.set(dtsFile, undefined);
    return undefined;
  }
}

function getLineAndColumn(text: string, offset: number): SourcePosition {
  const lines = text.slice(0, offset).split('\n');
  return {
    line: lines.length - 1,
    column: (lines.at(-1) ?? '').length
  };
}

function isNodeModulesPath(filePath: string): boolean {
  return /(?:^|[\\/])node_modules(?:[\\/]|$)/.test(filePath);
}

function toAnnotationFile(filePath: string): string {
  const rel = relative(rootDirectory, filePath).split(sep).join('/');
  return rel.startsWith('..') ? filePath.split(sep).join('/') : rel;
}

/**
 * Checks whether an export subpath points to an internal entry point.
 * @param subpath - Subpath key from `package.json#exports`.
 * @returns Whether the subpath is an internal entry point.
 */
export function isInternalSubpath(subpath: string): boolean {
  return /(?:^|\/)internal(?:\.[cm]?js)?$/.test(subpath);
}

async function getEntryPoints(
  directory: string,
  annotate?: AnnotateFn
): Promise<EntryPoint[]> {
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
      if (!baselineTypes || isInternalSubpath(subpath)) {
        return [];
      }
      const label = `${name}${subpath.slice(1)}`;
      const currentTypes = exports?.[subpath]?.types;
      if (!currentTypes) {
        const message = `Entry point removed compared to canary: ${label}`;
        annotate?.({
          title: `API regression (${label}): entry point removed`,
          message,
          file: toAnnotationFile(packageJsonPath)
        });
        throw new Error(message);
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
