import { defineConfig } from 'oxlint';

export default defineConfig({
  plugins: ['typescript', 'unicorn', 'vitest', 'oxc', 'node', 'promise'],
  categories: {
    correctness: 'error',
    suspicious: 'error'
  },
  env: {
    builtin: true
  },
  settings: {
    jsdoc: {
      ignoreInternal: true
    }
  },
  options: {
    typeAware: true
  },
  jsPlugins: [
    {
      name: 'local',
      specifier: './oxlint-plugins/no-uppercase-internal-tag.js'
    }
  ],
  ignorePatterns: [
    '**/*.d.ts',
    '**/dist/**/*',
    '**/dist-cjs/**/*',
    '**/coverage/**/*',
    'packages/**/client/**/*',
    'packages/prompt-registry/src/zod/**/*'
  ],
  rules: {
    'no-case-declarations': 'error',
    'no-empty': 'error',
    'no-fallthrough': 'error',
    'no-prototype-builtins': 'error',
    'no-redeclare': 'error',
    'no-regex-spaces': 'error',
    'no-array-constructor': 'error',
    'typescript/ban-ts-comment': 'error',
    'typescript/no-empty-object-type': 'error',
    'typescript/no-explicit-any': 'error',
    'typescript/no-namespace': 'error',
    'typescript/no-require-imports': 'error',
    'typescript/no-unsafe-function-type': 'error',
    'unicorn/prefer-node-protocol': 'error',
    'no-underscore-dangle': 'off',
    'typescript/no-unsafe-type-assertion': 'off'
  },
  overrides: [
    {
      files: [
        'packages/langchain/src/openai/chat.ts',
        'packages/langchain/src/orchestration/client.ts'
      ],
      rules: {
        // Recursive LangChain types cause this rule to recurse without bound.
        'typescript/no-unsafe-class-instance-assignment': 'off'
      }
    },
    {
      files: ['**/*.ts'],
      rules: {
        'constructor-super': 'off',
        'no-class-assign': 'off',
        'no-const-assign': 'off',
        'no-dupe-class-members': 'off',
        'no-dupe-keys': 'off',
        'no-func-assign': 'off',
        'no-import-assign': 'off',
        'no-new-native-nonconstructor': 'off',
        'no-obj-calls': 'off',
        'no-setter-return': 'off',
        'no-this-before-super': 'off',
        'no-unreachable': 'off',
        'no-unsafe-negation': 'off',
        'no-var': 'error',
        'no-with': 'off',
        'prefer-const': 'error',
        'prefer-rest-params': 'error',
        'prefer-spread': 'error',
        'local/no-uppercase-internal-tag': 'error',
        'arrow-body-style': 'error',
        curly: 'error',
        eqeqeq: ['error', 'smart'],
        'max-classes-per-file': ['error', 1],
        'no-bitwise': 'error',
        'no-console': 'error',
        'no-else-return': [
          'error',
          {
            allowElseIf: false
          }
        ],
        'no-new-func': 'error',
        'no-new-wrappers': 'error',
        'no-prototype-builtins': 'off',
        'no-restricted-imports': [
          'error',
          {
            paths: ['..', '../..', '.'],
            patterns: [
              {
                regex: String.raw`^\.{1,2}/.*\.(?:[cm]?js|jsx)$`,
                message:
                  'Use the TypeScript source extension for relative imports in TypeScript files.'
              },
              '**/index'
            ]
          }
        ],
        'no-sequences': 'error',
        'no-template-curly-in-string': 'error',
        'no-throw-literal': 'error',
        'default-case': 'error',
        'object-shorthand': 'error',
        'prefer-object-spread': 'error',
        // pedantic rule; checkArguments:false so intentional explicit `undefined` arguments
        // aren't flagged (its autofix would delete a required `T | undefined` arg into TS2554).
        // Return-position exceptions use line-level disables.
        'unicorn/no-useless-undefined': ['error', { checkArguments: false }],
        'unicorn/prefer-array-find': 'error',
        'unicorn/prefer-set-has': 'error',
        'jsdoc/check-tag-names': [
          'error',
          {
            definedTags: [
              'defaultValue',
              'experimental',
              'packageDocumentation',
              'remarks',
              'typeParam'
            ]
          }
        ],
        'jsdoc/require-param-description': 'error',
        'jsdoc/require-param-name': 'error',
        'jsdoc/require-param': 'error',
        'jsdoc/require-returns-description': 'error',
        'jsdoc/require-returns': 'error',
        'no-redeclare': ['error'],
        'no-shadow': [
          'error',
          {
            hoist: 'all'
          }
        ],
        'no-unused-vars': [
          'error',
          {
            argsIgnorePattern: '^_',
            varsIgnorePattern: '^_',
            destructuredArrayIgnorePattern: '^_'
          }
        ],
        'import/no-absolute-path': 'error',
        'import/no-dynamic-require': 'error',
        'import/no-cycle': 'error',
        'import/no-duplicates': 'error',
        'typescript/array-type': 'error',
        'typescript/consistent-type-assertions': 'error',
        'typescript/consistent-type-definitions': 'error',
        'typescript/consistent-type-imports': 'error',
        'typescript/explicit-module-boundary-types': [
          'error',
          {
            allowArgumentsExplicitlyTypedAsAny: true
          }
        ],
        'typescript/no-explicit-any': 'off',
        'typescript/no-namespace': 'off',
        'typescript/no-var-requires': 'error',
        'typescript/prefer-for-of': 'error',
        'typescript/prefer-function-type': 'error',
        'typescript/unified-signatures': 'error',
        'typescript/no-misused-promises': 'error',
        'typescript/use-unknown-in-catch-callback-variable': 'error',
        'typescript/no-import-type-side-effects': 'error',
        'typescript/no-invalid-void-type': [
          'error',
          {
            allowAsThisParameter: true
          }
        ],
        'typescript/no-unsafe-argument': 'off',
        'typescript/no-unsafe-assignment': 'off',
        'typescript/no-unsafe-call': 'off',
        'typescript/no-unsafe-member-access': 'off',
        'typescript/no-unsafe-return': 'off'
      },
      plugins: ['import', 'jsdoc']
    },
    {
      files: ['**/test/**/*', '**/*.test.ts', '**/*.spec.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: ['..', '../..', '.'],
            patterns: [
              {
                regex: String.raw`^\.{1,2}/.*\.(?:[cm]?js|jsx)$`,
                message:
                  'Use the TypeScript source extension for relative imports in TypeScript files.'
              },
              '**/index',
              {
                group: ['node:assert', 'node:assert/*', 'assert', 'assert/*'],
                message:
                  'Use expect.assert() from Vitest instead of Node.js assert in tests.'
              }
            ]
          }
        ],
        'vitest/expect-expect': [
          'error',
          {
            assertFunctionNames: [
              'assertCacheControlAt',
              'assertContent',
              'expect',
              'verifyPredictions'
            ]
          }
        ],
        'vitest/no-standalone-expect': [
          'error',
          { additionalTestBlockFunctions: ['itCfOnly'] }
        ]
      }
    },
    {
      files: [
        '**/test/**/*',
        '**/test-util/**/*',
        '**/*.test.ts',
        '**/*.spec.ts',
        '**/dist-cjs/**/*',
        '**/scripts/*'
      ],
      rules: {
        'no-unused-expressions': 'off',
        'typescript/explicit-module-boundary-types': 'off'
      }
    },
    {
      files: ['sample-code/src/support-bot/**/*'],
      rules: {
        'no-console': 'off'
      }
    },
    {
      files: ['sample-code/**/*.ts'],
      rules: {
        'unicorn/consistent-function-scoping': 'off',
        // The sample Express server (server.ts) wires async route handlers on purpose; this rule targets production endpoint handlers, not demo code.
        'oxc/no-async-endpoint-handlers': 'off'
      }
    }
  ]
});
