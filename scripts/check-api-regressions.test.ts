import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  checkEntryPoints,
  isInternalSubpath
} from './check-api-regressions.ts';

import type { RegressionAnnotation } from './check-api-regressions.ts';

let fixtureRoot: string;
let fixtureCount = 0;

interface CompareResult {
  message?: string;
  annotations: RegressionAnnotation[];
}

async function compareWithAnnotations(
  baseline: string,
  current: string,
  extraFiles: Record<string, string> = {}
): Promise<CompareResult> {
  const caseDirectory = join(fixtureRoot, `case-${fixtureCount++}`);
  const directory = join(caseDirectory, '@sap-ai-sdk');
  await mkdir(directory, { recursive: true });
  await Promise.all(
    Object.entries(extraFiles).map(async ([file, content]) => {
      await mkdir(dirname(join(caseDirectory, file)), { recursive: true });
      await writeFile(join(caseDirectory, file), content);
    })
  );
  const baselineFile = join(directory, 'baseline.d.ts');
  const currentFile = join(directory, 'current.d.ts');
  await Promise.all([
    writeFile(baselineFile, baseline),
    writeFile(currentFile, current)
  ]);

  const annotations: RegressionAnnotation[] = [];
  try {
    await checkEntryPoints(
      [{ label: 'fixture', current: currentFile, baseline: baselineFile }],
      { annotate: annotation => annotations.push(annotation) }
    );
  } catch (error) {
    return { message: (error as Error).message, annotations };
  }
  return { annotations };
}

/**
 * Writes the baseline and current declarations to disk and compares them.
 * The files are placed in an `@sap-ai-sdk` directory, so they are treated like SDK declarations.
 * @param baseline - Declarations of the canary release.
 * @param current - Declarations of the workspace.
 * @param extraFiles - Additional files to write, keyed by path relative to the case directory.
 * @returns The error message of the check, or `undefined` if it passed.
 */
async function compare(
  baseline: string,
  current: string,
  extraFiles: Record<string, string> = {}
): Promise<string | undefined> {
  return (await compareWithAnnotations(baseline, current, extraFiles)).message;
}

describe('check api regressions', () => {
  beforeAll(async () => {
    fixtureRoot = await mkdtemp(join(tmpdir(), 'api-regressions-'));
  });

  afterAll(async () => {
    await rm(fixtureRoot, { recursive: true, force: true });
  });

  describe('compatible changes', () => {
    it('accepts identical declarations', async () => {
      const declarations = `
        export declare const answer: number;
        export declare function run(input: string): Promise<void>;
        export interface Options { name: string; retries?: number }
        export declare class Client { constructor(options: Options); send(text: string): void }
        export type Mode = 'a' | 'b';
      `;

      expect(await compare(declarations, declarations)).toBeUndefined();
    });

    it('accepts new exports', async () => {
      expect(
        await compare(
          'export declare const a: number;',
          `
            export declare const a: number;
            export declare const b: string;
            export interface Added { x: string }
          `
        )
      ).toBeUndefined();
    });

    it('accepts new members, optional properties and widened output types', async () => {
      expect(
        await compare(
          `
            export interface Response { id: string; status: 'ok' }
            export declare class Client { send(text: string): string }
          `,
          `
            export interface Response { id: string; status: 'ok'; extra?: number }
            export declare class Client {
              send(text: string): string;
              close(): void;
            }
          `
        )
      ).toBeUndefined();
    });

    it('accepts widened parameters of functions, methods, static methods and constructors', async () => {
      expect(
        await compare(
          `
            export declare function run(input: string): void;
            export declare class Client {
              constructor(options: string);
              static create(options: string): Client;
              send(text: string): void;
            }
          `,
          `
            export declare function run(input: string | number): void;
            export declare class Client {
              constructor(options: string | number);
              static create(options: string | number): Client;
              send(text: string | number): void;
            }
          `
        )
      ).toBeUndefined();
    });

    it('accepts method-to-property conversions with widened parameters', async () => {
      expect(
        await compare(
          `export declare class Client {
            static create(value: string): void;
            send(value: string): void;
          }
          export interface Hooks { onDone?(value: string): void }`,
          `export declare class Client {
            static create: (value: string | number) => void;
            send: (value: string | number) => void;
          }
          export interface Hooks { onDone?: (value: string | number) => void }`
        )
      ).toBeUndefined();
    });

    it('accepts widened parameters of optional methods', async () => {
      expect(
        await compare(
          'export interface Hooks { onDone?(value: string): void }',
          'export interface Hooks { onDone?(value: string | number): void }'
        )
      ).toBeUndefined();
    });

    it('accepts optional type parameters with defaults', async () => {
      expect(
        await compare(
          'export interface Box<T> { value: T }',
          'export interface Box<T, U = string> { value: T; other?: U }'
        )
      ).toBeUndefined();
    });

    it('accepts changes to private and #private members', async () => {
      expect(
        await compare(
          `
            export declare class Client {
              private token;
              #secret;
              private helper;
              send(): void;
            }
          `,
          `
            export declare class Client {
              private token2;
              private helper2;
              send(): void;
            }
          `
        )
      ).toBeUndefined();
    });

    it('accepts nominal classes of dependencies resolving to different copies', async () => {
      const dependency =
        'export declare class Client { #private; private x; get(): string }';

      expect(
        await compare(
          "import { Client } from '../dep/v1/index.js'; export declare function f(): Client;",
          "import { Client } from '../dep/v2/index.js'; export declare function f(): Client;",
          {
            'dep/v1/index.d.ts': dependency,
            'dep/v2/index.d.ts': dependency
          }
        )
      ).toBeUndefined();
    });

    it('accepts nominal classes from different .d.mts dependency copies', async () => {
      const dependency =
        'export declare class Client { #private; private x; get(): string }';

      expect(
        await compare(
          "import { Client } from '../dep/v1/index.mjs'; export declare function f(): Client;",
          "import { Client } from '../dep/v2/index.mjs'; export declare function f(): Client;",
          {
            'dep/v1/index.d.mts': dependency,
            'dep/v2/index.d.mts': dependency
          }
        )
      ).toBeUndefined();

      const incompatible = await compare(
        "import { Client } from '../dep/v1/index.mjs'; export declare function f(): Client;",
        "import { Client } from '../dep/v2/index.mjs'; export declare function f(): Client;",
        {
          'dep/v1/index.d.mts': dependency,
          'dep/v2/index.d.mts': dependency.replace(
            'get(): string',
            'get(): number'
          )
        }
      );
      expect(incompatible).toContain('fixture: f');
    });

    it('accepts changes to protected members that stay protected', async () => {
      expect(
        await compare(
          `
            export declare class Base {
              protected hook(value: string): void;
              run(): void;
            }
          `,
          `
            export declare class Base {
              protected hook(value: string | number): void;
              protected extra(): void;
              run(): void;
            }
          `
        )
      ).toBeUndefined();
    });

    it('accepts members changing from protected to public', async () => {
      expect(
        await compare(
          'export declare class Base { protected hook(): void }',
          'export declare class Base { hook(): void }'
        )
      ).toBeUndefined();
    });

    it('accepts type-only exports staying type-only', async () => {
      const declarations = `
        declare class Client { send(): void }
        export type { Client };
      `;

      expect(await compare(declarations, declarations)).toBeUndefined();
    });

    it('accepts type-only exports becoming runtime exports', async () => {
      expect(
        await compare(
          'declare class Client { send(): void }\nexport type { Client };',
          'declare class Client { send(): void }\nexport { Client };'
        )
      ).toBeUndefined();
    });

    it('accepts newly required properties on types consumers construct (accepted limitation)', async () => {
      expect(
        await compare(
          'export interface Input { name: string }',
          'export interface Input { name: string; mandatory?: string }'
        )
      ).toBeUndefined();
    });

    it('accepts narrowed input unions (accepted limitation)', async () => {
      expect(
        await compare("export type Mode = 'a' | 'b'", "export type Mode = 'a'")
      ).toBeUndefined();
    });

    it('does not check parameters of overloaded methods strictly (accepted limitation)', async () => {
      expect(
        await compare(
          `
            export declare class Client {
              send(text: string | number): void;
              send(text: boolean): void;
            }
          `,
          `
            export declare class Client {
              send(text: string): void;
              send(text: boolean): void;
            }
          `
        )
      ).toBeUndefined();
    });

    it('does not check type parameter constraints (accepted limitation)', async () => {
      expect(
        await compare(
          'export interface Foo<T extends string> { v: T }',
          'export interface Foo<T extends number> { v: T }'
        )
      ).toBeUndefined();
    });

    it('does not check method parameters of type aliases strictly (accepted limitation)', async () => {
      expect(
        await compare(
          'export type Client = { send(text: string | number): void }',
          'export type Client = { send(text: string): void }'
        )
      ).toBeUndefined();
    });
  });

  describe('removed exports', () => {
    it('reports removed exports', async () => {
      const message = await compare(
        `
          export declare const kept: number;
          export declare const gone: number;
          export interface GoneType { x: string }
        `,
        'export declare const kept: number;'
      );

      expect(message).toContain('Exports removed compared to canary:');
      expect(message).toContain('fixture: gone');
      expect(message).toContain('fixture: GoneType');
      expect(message).not.toContain('fixture: kept');
    });

    it('reports a value that became type-only', async () => {
      const message = await compare(
        'export declare class Client { send(): void }',
        'export interface Client { send(): void }'
      );

      expect(message).toContain('fixture: Client (value removed)');
    });

    it('reports a runtime re-export that became type-only', async () => {
      const message = await compare(
        'declare class Client { send(): void }\nexport { Client };',
        'declare class Client { send(): void }\nexport type { Client };'
      );

      expect(message).toContain('fixture: Client (value removed)');
    });

    it('reports a runtime re-export that became inline type-only', async () => {
      const message = await compare(
        'declare class Client { send(): void }\nexport { Client };',
        'declare class Client { send(): void }\nexport { type Client };'
      );

      expect(message).toContain('fixture: Client (value removed)');
    });

    it('reports a type that became value-only', async () => {
      const message = await compare(
        'export interface Config { x: string }\nexport declare const Config: { create(): Config };',
        'export declare const Config: { create(): { x: string } };'
      );

      expect(message).toContain('fixture: Config (type removed)');
    });
  });

  describe('incompatible types', () => {
    it('reports changed property types', async () => {
      const message = await compare(
        'export interface Response { id: string }',
        'export interface Response { id: number }'
      );

      expect(message).toContain('Incompatible exports compared to canary:');
      expect(message).toContain('fixture: Response (type)');
    });

    it('reports required properties becoming optional', async () => {
      const message = await compare(
        'export interface Response { id: string }',
        'export interface Response { id?: string }'
      );

      expect(message).toContain('fixture: Response (type)');
    });

    it('reports removed properties', async () => {
      const message = await compare(
        'export interface Response { id: string; name: string }',
        'export interface Response { id: string }'
      );

      expect(message).toContain('fixture: Response (type)');
    });

    it('reports widened output unions', async () => {
      const message = await compare(
        "export type Mode = 'a'",
        "export type Mode = 'a' | 'b'"
      );

      expect(message).toContain('fixture: Mode (type)');
    });

    it('reports changed value types', async () => {
      const message = await compare(
        'export declare const answer: number;',
        'export declare const answer: string;'
      );

      expect(message).toContain('fixture: answer (value)');
    });

    it('reports changed function return types', async () => {
      const message = await compare(
        'export declare function run(): string;',
        'export declare function run(): number;'
      );

      expect(message).toContain('fixture: run (value)');
    });

    it('reports narrowed function parameters', async () => {
      const message = await compare(
        'export declare function run(input: string | number): void;',
        'export declare function run(input: string): void;'
      );

      expect(message).toContain('fixture: run (value)');
    });

    it('reports new required function parameters', async () => {
      const message = await compare(
        'export declare function run(input: string): void;',
        'export declare function run(input: string, extra: number): void;'
      );

      expect(message).toContain('fixture: run (value)');
    });

    it('reports removed type parameters', async () => {
      const message = await compare(
        'export interface Box<T, U> { value: T; other: U }',
        'export interface Box<T> { value: T }'
      );

      expect(message).toContain('fixture: Box (type)');
    });

    it('reports new required type parameters', async () => {
      const message = await compare(
        'export interface Box<T> { value: T }',
        'export interface Box<T, U> { value: T; other: U }'
      );

      expect(message).toContain('fixture: Box (type)');
    });
  });

  describe('class members', () => {
    it('reports narrowed method parameters', async () => {
      const message = await compare(
        'export declare class Client { send(text: string | number): void }',
        'export declare class Client { send(text: string): void }'
      );

      expect(message).toContain('fixture: Client.send (method)');
      expect(message).toContain(
        "Type 'number' is not assignable to type 'string'"
      );
    });

    it.each([
      [
        'class',
        'export declare class Client { send(text: string | number): void }',
        'export declare class Client { send: (text: string) => void }',
        'fixture: Client.send (method)'
      ],
      [
        'interface',
        'export interface Client { send(text: string | number): void }',
        'export interface Client { send: (text: string) => void }',
        'fixture: Client.send (method)'
      ],
      [
        'optional method',
        'export interface Client { send?(text: string | number): void }',
        'export interface Client { send?: (text: string) => void }',
        'fixture: Client.send (method)'
      ]
    ])(
      'reports narrowed parameters when a %s becomes a property',
      async (_kind, baseline, current, expected) => {
        const message = await compare(baseline, current);

        expect(message).toContain(expected);
        expect(message).toContain(
          "Type 'number' is not assignable to type 'string'"
        );
      }
    );

    it('reports narrowed method parameters on interfaces', async () => {
      const message = await compare(
        'export interface Client { send(text: string | number): void }',
        'export interface Client { send(text: string): void }'
      );

      expect(message).toContain('fixture: Client.send (method)');
    });

    it('reports narrowed method parameters of generic classes', async () => {
      const message = await compare(
        'export declare class Client<T> { send(text: string | number, value: T): void }',
        'export declare class Client<T> { send(text: string, value: T): void }'
      );

      expect(message).toContain('fixture: Client.send (method)');
    });

    it('reports narrowed parameters of optional methods', async () => {
      const message = await compare(
        'export interface Hooks { onDone?(value: string | number): void }',
        'export interface Hooks { onDone?(value: string): void }'
      );

      expect(message).toContain('fixture: Hooks.onDone (method)');
    });

    it('reports narrowed constructor parameters', async () => {
      const message = await compare(
        'export declare class Client { constructor(options: string | number) }',
        'export declare class Client { constructor(options: string) }'
      );

      expect(message).toContain('fixture: Client (constructor)');
    });

    it('reports new required constructor parameters', async () => {
      const message = await compare(
        'export declare class Client { constructor(options: string) }',
        'export declare class Client { constructor(options: string, extra: number) }'
      );

      expect(message).toContain('fixture: Client (constructor)');
    });

    it('reports changed method return types', async () => {
      const message = await compare(
        'export declare class Client { send(): string }',
        'export declare class Client { send(): number }'
      );

      expect(message).toContain('fixture: Client (type)');
    });

    it('reports removed methods', async () => {
      const message = await compare(
        'export declare class Client { send(): void; close(): void }',
        'export declare class Client { send(): void }'
      );

      expect(message).toContain('fixture: Client (type)');
    });

    it('reports removed static methods', async () => {
      const message = await compare(
        'export declare class Client { static create(): Client }',
        'export declare class Client {}'
      );

      expect(message).toContain('fixture: Client (value)');
    });
  });

  it('reports removed and incompatible exports together', async () => {
    const message = await compare(
      `
        export declare const gone: number;
        export declare const changed: number;
      `,
      'export declare const changed: string;'
    );

    expect(message).toContain('Exports removed compared to canary:');
    expect(message).toContain('Incompatible exports compared to canary:');
    expect(message).toMatch(/removed[\s\S]*fixture: gone[\s\S]*Incompatible/);
  });

  it('reports every incompatible export', async () => {
    const message = await compare(
      `
        export declare const a: number;
        export declare const b: number;
        export declare const c: number;
      `,
      `
        export declare const a: string;
        export declare const b: number;
        export declare const c: boolean;
      `
    );

    expect(message).toContain('fixture: a (value)');
    expect(message).not.toContain('fixture: b (value)');
    expect(message).toContain('fixture: c (value)');
  });

  describe('internal subpath filtering', () => {
    it.each([
      ['./internal', true],
      ['./internal.js', true],
      ['./realtime/internal.js', true],
      ['./realtime/internal', true],
      ['.', false],
      ['./realtime', false],
      ['./orchestration/prompt-caching-middleware', false],
      ['./internal-utils', false]
    ])('classifies %s as internal=%s', (subpath, expected) => {
      expect(isInternalSubpath(subpath)).toBe(expected);
    });
  });

  describe('annotations', () => {
    it('emits line and column locations for incompatible methods, constructors, and removed exports', async () => {
      const { annotations } = await compareWithAnnotations(
        [
          'export declare const gone: number;',
          'export declare class Client {',
          '  constructor(options: string | number);',
          '  send(text: string | number): void;',
          '}'
        ].join('\n'),
        [
          'export declare class Client {',
          '  constructor(options: string);',
          '  send(text: string): void;',
          '}'
        ].join('\n')
      );

      const removed = annotations.find(a => a.title.includes('gone removed'));
      expect(removed).toMatchObject({
        title: 'API regression (fixture): gone removed'
      });
      expect(removed?.file).toMatch(/current\.d\.ts$/);

      const ctor = annotations.find(a =>
        a.title.includes('Client (constructor)')
      );
      expect(ctor).toMatchObject({
        title: 'API regression (fixture): Client (constructor)',
        startLine: 2,
        startColumn: 3
      });

      const method = annotations.find(a =>
        a.title.includes('Client.send (method)')
      );
      expect(method).toMatchObject({
        title: 'API regression (fixture): Client.send (method)',
        startLine: 3,
        startColumn: 3
      });
    });

    it('maps declaration locations back to TypeScript sources via .d.ts.map', async () => {
      const { annotations } = await compareWithAnnotations(
        [
          'export declare const gone: number;',
          'export declare class Client {',
          '  send(text: string | number): void;',
          '}'
        ].join('\n'),
        [
          'export declare class Client {',
          '  send(text: string): void;',
          '}'
        ].join('\n'),
        {
          '@sap-ai-sdk/current.d.ts.map': JSON.stringify({
            version: 3,
            file: 'current.d.ts',
            sourceRoot: '',
            sources: ['../src/client.ts'],
            names: [],
            mappings: 'AAAA;EAIE'
          })
        }
      );

      const removed = annotations.find(a => a.title.includes('gone removed'));
      expect(removed?.file).toMatch(/src\/client\.ts$/);

      const method = annotations.find(a =>
        a.title.includes('Client.send (method)')
      );
      expect(method?.file).toMatch(/src\/client\.ts$/);
      expect(method).toMatchObject({
        startLine: 5,
        startColumn: 3
      });
    });

    it('points value-removed type-only re-exports to the export specifier', async () => {
      const { annotations } = await compareWithAnnotations(
        'declare class Client { send(): void }\nexport { Client };',
        'declare class Client { send(): void }\nexport type { Client };'
      );

      expect(annotations).toHaveLength(1);
      expect(annotations[0]).toMatchObject({
        title: 'API regression (fixture): Client (value removed)',
        startLine: 2,
        startColumn: 15
      });
    });

    it('falls back to the local re-export when a symbol originates in node_modules', async () => {
      const { annotations } = await compareWithAnnotations(
        "export { Foo } from '../node_modules/ext/index.js';",
        "export { Foo } from '../node_modules/ext-v2/index.js';",
        {
          'node_modules/ext/index.d.ts': 'export interface Foo { id: string }',
          'node_modules/ext-v2/index.d.ts':
            'export interface Foo { id: number }'
        }
      );

      expect(annotations).toHaveLength(1);
      expect(annotations[0].file).toMatch(/current\.d\.ts$/);
      expect(annotations[0]).toMatchObject({
        title: 'API regression (fixture): Foo (type)',
        startLine: 1,
        startColumn: 10
      });
    });
  });
});
