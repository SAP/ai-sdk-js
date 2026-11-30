import path from 'node:path';

/**
 * @internal
 */
export const loadEnv = (): void => {
  // Pick .env file from e2e root directory
  const envFile =  path.resolve(import.meta.dirname, '../../.env');
  process.loadEnvFile(envFile);
};
