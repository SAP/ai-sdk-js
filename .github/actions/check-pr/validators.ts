/* eslint-disable jsdoc/require-jsdoc */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { getInput, setFailed, info } from '@actions/core';

import { messageTypes } from './changeset-types.ts';

const validCommitTypes = ['feat', 'fix', 'chore'];
const allAllowedChangeTypes = new Set(
  messageTypes.flatMap(({ name, alternatives }) => [name, ...alternatives])
);

// Expected format: preamble(topic)!: Title text
export async function validateTitle(title: string | undefined): Promise<void> {
  if (!title || !title.includes(':')) {
    setFailed(
      'PR title does not adhere to conventional commit guidelines. No preamble found.'
    );
    return;
  }
  const [preamble, postamble] = title.split(':');

  await validatePreamble(preamble);
  validatePostamble(postamble);
}

async function validatePreamble(preamble: string): Promise<void> {
  const { commitType, isBreaking } =
    preamble.match(/(?<commitType>\w+)?(\((?<topic>\w+)\))?(?<isBreaking>!)?/)
      ?.groups ?? {};

  validateCommitType(commitType);
  validateChangesets(
    preamble,
    commitType,
    !!isBreaking,
    await extractChangesetFileContents()
  );
}

function validateCommitType(commitType: string): void {
  if (!commitType || !validCommitTypes.includes(commitType)) {
    setFailed(
      `PR title does not adhere to conventional commit guidelines. Commit type found: ${commitType}. Must be one of ${validCommitTypes.join(
        ', '
      )}.`
    );
    return;
  }
  info('✓ Commit type: OK');
}

function validatePostamble(title: string | undefined): void {
  if (!title || !title.trim().length) {
    setFailed(
      'PR title does not have a title after conventional commit preamble.'
    );
    return;
  }

  if (title[0] !== ' ') {
    setFailed('Space missing after conventional commit preamble.');
    return;
  }

  info('✓ Title: OK');
}

function getAllowedBumps(preamble: string, isBreaking: boolean): string[] {
  if (isBreaking) {
    return ['major'];
  }
  if (preamble === 'feat') {
    return ['minor'];
  }
  if (preamble === 'fix') {
    return ['minor', 'patch'];
  }
  return [];
}

function hasMatchingChangeset(
  allowedBumps: string[],
  changedFileContents: string[]
): boolean {
  if (allowedBumps.length) {
    return changedFileContents.some(fileContent =>
      allowedBumps.some(bump =>
        new RegExp(`("|')(@sap-cloud-sdk|@sap-ai-sdk)/.*("|'): ${bump}`).test(
          fileContent
        )
      )
    );
  }

  return true;
}

async function extractChangesetFileContents(): Promise<string[]> {
  const changeSetFilesStr = getInput('changed-files').trim();
  const changeSetFiles = changeSetFilesStr ? changeSetFilesStr.split(' ') : [];
  const changesetMarkdownFiles = changeSetFiles.filter(file =>
    /^\.changeset\/(pre\/)?[^/]+\.md$/.test(file)
  );
  const fileContents = await Promise.all(
    changesetMarkdownFiles.map(file => readFile(file, 'utf-8'))
  );
  return fileContents;
}

function validateChangesets(
  preamble: string,
  commitType: string,
  isBreaking: boolean,
  fileContents: string[]
): void {
  const allowedBumps = getAllowedBumps(commitType, isBreaking);

  if (!hasMatchingChangeset(allowedBumps, fileContents)) {
    setFailed(
      `Preamble '${preamble}' requires a changeset file with bump ${allowedBumps
        .map(bump => `'${bump}'`)
        .join(' or ')}.`
    );
    return;
  }

  const changeTypes = fileContents.flatMap(content => {
    const matches = content.match(/\[([^\]]+)\](?!\([^\]]*\))/g);
    return matches ? matches.map(match => match.slice(1, -1)) : [];
  });

  if (!preamble.startsWith('chore') && !changeTypes.length) {
    setFailed('Missing change type in changeset.');
    return;
  }

  const allChangeTypesMatch = changeTypes.every(type =>
    allAllowedChangeTypes.has(type.toLowerCase())
  );

  if (!allChangeTypesMatch) {
    setFailed(
      `All change types must be one of: ${messageTypes.map(({ name }) => `'${name}'`).join(', ')} (or their aliases).`
    );
    return;
  }

  info('✓ Changesets: OK');
}

export async function validateBody(body: string | undefined): Promise<void> {
  const template = await readFile(
    resolve('.github', 'PULL_REQUEST_TEMPLATE.md'),
    'utf-8'
  );

  if (!body || body === template) {
    setFailed('PR must have a description.');
    return;
  }
  if (body.includes(template)) {
    setFailed('PR template must not be ignored.');
    return;
  }
  info('✓ Body: OK');
}
