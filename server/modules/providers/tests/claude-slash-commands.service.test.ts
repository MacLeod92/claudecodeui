import assert from 'node:assert/strict';
import test from 'node:test';

import { createClaudeSlashCommandsService } from '@/modules/providers/services/claude-slash-commands.service.js';

/**
 * A live session's slash commands (a mod's `/checker`, for example) have no
 * file, so the service keeps the last list each project's session reported.
 */

const createService = () => {
  const store = new Map<string, string>();
  const service = createClaudeSlashCommandsService({
    readValue: (key) => store.get(key) ?? null,
    writeValue: (key, value) => { store.set(key, value); },
  });
  return { service, store };
};

test('keeps only commands CloudCLI cannot list another way, with a leading slash', () => {
  const { service } = createService();
  service.record('/work/muse', [
    { name: 'checker', description: 'Safety checker: on | off | status', argumentHint: '' },
    { name: 'compact', description: 'Claude Code built-in', argumentHint: '', builtin: true },
    { name: 'Home Assistant MCP:Prompt (MCP)', description: 'Has spaces', argumentHint: '' },
    { name: '/review', description: 'Already slashed', argumentHint: '<file>' },
    { name: 'checker', description: 'Duplicate row', argumentHint: '' },
    { description: 'No name' },
    null,
  ]);

  assert.deepEqual(service.list('/work/muse'), [
    { name: '/checker', description: 'Safety checker: on | off | status', argumentHint: '' },
    { name: '/review', description: 'Already slashed', argumentHint: '<file>' },
  ]);
});

test('a new report replaces the old list, per project, and paths are resolved', () => {
  const { service } = createService();
  service.record('/work/muse', [{ name: 'checker', description: '', argumentHint: '' }]);
  service.record('/work/other', [{ name: 'deploy', description: '', argumentHint: '' }]);
  service.record('/work/muse/', [{ name: 'audit', description: '', argumentHint: '' }]);

  assert.deepEqual(service.list('/work/muse').map((command) => command.name), ['/audit']);
  assert.deepEqual(service.list('/work/other').map((command) => command.name), ['/deploy']);
  assert.deepEqual(service.list('/work/none'), []);
});

test('bad stored data and a failing store do not throw', () => {
  const { service, store } = createService();
  store.set('claude_sdk_slash_commands:/work/muse', '{not json');
  assert.deepEqual(service.list('/work/muse'), []);

  const failing = createClaudeSlashCommandsService({
    readValue: () => null,
    writeValue: () => { throw new Error('database is locked'); },
  });
  const originalWarn = console.warn;
  console.warn = () => undefined;
  try {
    assert.doesNotThrow(() => failing.record('/work/muse', [{ name: 'checker' }]));
  } finally {
    console.warn = originalWarn;
  }
});
