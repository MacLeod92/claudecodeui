import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildClaudeDenyMessage, buildClaudePermissionContext, readCheckerVerdictReason } from '@/modules/providers/list/claude/claude-runtime.provider.js';

// The card shows why Claude Code asked, so the SDK's reason is passed on, trimmed.
test('passes the decision reason on', () => {
  assert.deepEqual(buildClaudePermissionContext({ decisionReason: '  Glimmer checker DENY: leaks a key ' }), {
    decisionReason: 'Glimmer checker DENY: leaks a key',
  });
});

// A hook's ask is not settled by a saved rule, so the card must not offer one.
test('passes suppressAlwaysAllowRule on only when it is true', () => {
  assert.deepEqual(buildClaudePermissionContext({ suppressAlwaysAllowRule: true }), { suppressAlwaysAllowRule: true });
  assert.equal(buildClaudePermissionContext({ suppressAlwaysAllowRule: false }), undefined);
});

// Nothing to show: no context at all, so older requests look as before.
test('returns undefined when there is nothing to show', () => {
  assert.equal(buildClaudePermissionContext(undefined), undefined);
  assert.equal(buildClaudePermissionContext({ decisionReason: '   ' }), undefined);
  assert.equal(buildClaudePermissionContext({ decisionReason: 42 }), undefined);
});

// Claude Code drops the checker's ask reason when it already asks, so the
// checker's saved reason replaces the generic one.
test('prefers the checker reason over a generic reason', () => {
  assert.deepEqual(
    buildClaudePermissionContext({ decisionReason: 'This command requires approval' }, 'Glimmer checker DENY: wide chmod'),
    { decisionReason: 'Glimmer checker DENY: wide chmod' },
  );
  assert.deepEqual(buildClaudePermissionContext(undefined, ' Glimmer checker TEST: forced '), {
    decisionReason: 'Glimmer checker TEST: forced',
  });
});

// A hook's own reason is the real one, so it stays.
test('keeps a hook reason over the checker reason', () => {
  assert.deepEqual(
    buildClaudePermissionContext({ decisionReason: 'Other hook: no', decisionReasonType: 'hook' }, 'Glimmer checker DENY: x'),
    { decisionReason: 'Other hook: no' },
  );
});

// An empty checker reason does not hide the SDK reason.
test('falls back to the SDK reason when the checker reason is blank', () => {
  assert.deepEqual(buildClaudePermissionContext({ decisionReason: 'Rule asks' }, '  '), { decisionReason: 'Rule asks' });
});

async function withVerdictFile(content: string | null, run: (file: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'checker-verdicts-'));
  const file = path.join(dir, 'verdicts.json');
  if (content !== null) await writeFile(file, content);
  try {
    await run(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// The card finds the checker's verdict by the SDK's tool call id.
test('reads the saved reason by tool call id', async () => {
  const verdicts = JSON.stringify({
    toolu_1: { reason: ' Glimmer checker DENY: leaks a key ', verdict: 'DENY', at: 1 },
    toolu_2: { reason: 7 },
  });
  await withVerdictFile(verdicts, async (file) => {
    assert.equal(await readCheckerVerdictReason('toolu_1', file), 'Glimmer checker DENY: leaks a key');
    assert.equal(await readCheckerVerdictReason('toolu_2', file), undefined);
    assert.equal(await readCheckerVerdictReason('toolu_3', file), undefined);
    assert.equal(await readCheckerVerdictReason(undefined, file), undefined);
  });
});

// A missing or bad file must never break the card.
test('gives undefined for a missing or bad file', async () => {
  await withVerdictFile(null, async (file) => {
    assert.equal(await readCheckerVerdictReason('toolu_1', file), undefined);
  });
  for (const bad of ['not json', '[]', 'null', '{"toolu_1": "text"}']) {
    await withVerdictFile(bad, async (file) => {
      assert.equal(await readCheckerVerdictReason('toolu_1', file), undefined);
    });
  }
});

// A deny after a card with a reason tells the model that reason, so it can
// try a narrower way instead of guessing.
test('adds the card reason to the deny message', () => {
  assert.equal(
    buildClaudeDenyMessage('User denied tool use', { decisionReason: 'Glimmer checker DENY: only the port is needed' }),
    'User denied tool use. The approval card showed this reason: Glimmer checker DENY: only the port is needed',
  );
  assert.equal(
    buildClaudeDenyMessage('User denied tool use.', { decisionReason: 'Path is outside allowed working directories' }),
    'User denied tool use. The approval card showed this reason: Path is outside allowed working directories',
  );
});

// With no reason on the card, the deny message is as before.
test('keeps the plain deny message when there is no reason', () => {
  assert.equal(buildClaudeDenyMessage('User denied tool use', undefined), 'User denied tool use');
  assert.equal(buildClaudeDenyMessage(undefined, {}), 'User denied tool use');
  assert.equal(buildClaudeDenyMessage('   ', undefined), 'User denied tool use');
});
