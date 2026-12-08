import { fs, vol } from 'memfs';
import { vi, describe, it, expect, afterEach } from 'vitest';

vi.mock('node:fs/promises', () => fs.promises);

import { checkVersions } from './check-versions.ts';

describe('check package versions', () => {
  afterEach(() => {
    vol.reset();
  });

  it('accepts matching SDK versions and ignores non-SDK packages', async () => {
    vol.fromJSON({
      '/repo/package.json': '{ "version": "1.2.3" }',
      '/repo/packages/core/package.json': '{ "version": "1.2.3" }',
      '/repo/packages/openai/package.json': '{ "version": "1.2.3" }',
      '/repo/packages/README.md': 'SDK packages',
      '/repo/packages/old-package/dist/index.js': 'Leftover build artifact',
      '/repo/sample-code/package.json': '{ "version": "0.0.0" }'
    });

    await expect(checkVersions('/repo')).resolves.toBeUndefined();
  });

  it('reports every mismatched package against the root version', async () => {
    vol.fromJSON({
      '/repo/package.json': '{ "version": "1.2.3" }',
      '/repo/packages/core/package.json': '{ "version": "1.2.2" }',
      '/repo/packages/tabpfn/package.json': '{ "version": "1.1.0" }'
    });

    await expect(checkVersions('/repo')).rejects.toThrow(
      'All SDK packages must match root version 1.2.3:\n' +
        '/repo/packages/core/package.json: 1.2.2\n' +
        '/repo/packages/tabpfn/package.json: 1.1.0'
    );
  });
});
