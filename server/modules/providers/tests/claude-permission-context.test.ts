import assert from 'node:assert/strict';
import test from 'node:test';

import { buildClaudePermissionContext } from '@/modules/providers/list/claude/claude-runtime.provider.js';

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
