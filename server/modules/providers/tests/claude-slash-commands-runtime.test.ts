import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { closeConnection, initializeDatabase } from '@/modules/database/index.js';
import { CLAUDE_PREDEFINED_MODELS } from '@/modules/providers/list/claude/claude-models.provider.js';
import { queryClaudeSDK } from '@/modules/providers/list/claude/claude-runtime.provider.js';
import { ClaudeSessionsProvider } from '@/modules/providers/list/claude/claude-sessions.provider.js';
import { claudeSlashCommandsService } from '@/modules/providers/services/claude-slash-commands.service.js';
import type { ProviderRuntimeContext } from '@/shared/types.js';

/**
 * A mod registers its slash command while the session runs, so no file names
 * it. The runtime asks each turn's session for its commands at `init`, and
 * takes the full list from a `commands_changed` push, and stores them for the
 * project so the composer's `/` menu can offer them.
 */

const NATIVE_ID = 'native-slash-session';

test('the runtime records the session commands at init and replaces them on commands_changed', async () => {
  const tempDirectory = await mkdtemp(path.join(os.tmpdir(), 'claude-slash-commands-'));
  const previousDatabasePath = process.env.DATABASE_PATH;
  const databasePath = path.join(tempDirectory, 'auth.db');
  closeConnection();
  process.env.DATABASE_PATH = databasePath;
  await writeFile(databasePath, '');
  await initializeDatabase();

  const cwd = path.join(tempDirectory, 'project');
  let supportedCommandsCalls = 0;
  let resolveRead!: () => void;
  const commandsRead = new Promise<void>((resolve) => { resolveRead = resolve; });

  const createQuery: NonNullable<ProviderRuntimeContext['createQuery']> = ({ prompt }) => {
    void (async () => { for await (const _message of prompt) { /* the CLI reads its stdin */ } })();
    const iterator = (async function* () {
      yield { type: 'system', subtype: 'init', session_id: NATIVE_ID };
      // Let the fire-and-forget `supportedCommands()` record land first.
      await commandsRead;
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.deepEqual(claudeSlashCommandsService.list(cwd).map((command) => command.name), ['/checker']);
      yield {
        type: 'system', subtype: 'commands_changed', session_id: NATIVE_ID,
        commands: [{ name: 'audit', description: 'Audit', argumentHint: '' }],
      };
      yield { type: 'result', subtype: 'success', session_id: NATIVE_ID, is_error: false };
    })();
    return Object.assign(iterator, {
      interrupt: async () => {},
      supportedCommands: async () => {
        supportedCommandsCalls += 1;
        queueMicrotask(resolveRead);
        return [
          { name: 'checker', description: 'Safety checker', argumentHint: '' },
          { name: 'compact', description: 'Built-in', argumentHint: '', builtin: true },
        ];
      },
    });
  };

  const sessions = new ClaudeSessionsProvider({ getLiveRunStartTime: () => null });
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => null,
    resolveResumeModel: async () => undefined,
    getProviderModels: async () => CLAUDE_PREDEFINED_MODELS as never,
    normalizeMessage: (raw, sessionId) => sessions.normalizeMessage(raw, sessionId),
    isProviderInstalled: async () => true,
    createQuery,
  };
  const writer = { send: () => undefined, userId: null };

  try {
    await queryClaudeSDK('hello', { sessionId: 'app-slash-session', cwd }, writer as never, context);
    assert.equal(supportedCommandsCalls, 1);
    assert.deepEqual(claudeSlashCommandsService.list(cwd), [{ name: '/audit', description: 'Audit', argumentHint: '' }]);
  } finally {
    closeConnection();
    if (previousDatabasePath === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = previousDatabasePath;
    await rm(tempDirectory, { recursive: true, force: true });
  }
});
