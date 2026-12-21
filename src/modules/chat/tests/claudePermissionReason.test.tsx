import assert from 'node:assert/strict';

import { render } from '@testing-library/react';
import { test } from 'vitest';

import '@/modules/i18n';
import type { PendingPermissionRequest } from '@/shared/types';
import PermissionRequestsBanner from '@/modules/chat/composer/PermissionRequestsBanner';

/**
 * Claude Code says why it asked (`decisionReason`), for example a hook's
 * safety verdict. The card shows that reason. When the ask says a saved rule
 * would grant more than this call (`suppressAlwaysAllowRule`), the card offers
 * no "Allow & remember", so a click cannot save a rule that skips the hook.
 */

const renderBanner = (request: PendingPermissionRequest) =>
  render(
    <PermissionRequestsBanner
      pendingPermissionRequests={[request]}
      handlePermissionDecision={() => {}}
      handleGrantToolPermission={() => ({ success: true })}
    />,
  );

const bashRequest = (context?: unknown): PendingPermissionRequest => ({
  requestId: 'req_1',
  toolName: 'Bash',
  input: { command: 'chmod -R 777 /tmp/x' },
  context,
});

test('shows the reason Claude Code gave for the ask', () => {
  const view = renderBanner(bashRequest({ decisionReason: 'Glimmer checker DENY: world-writable files' }));
  assert.equal(view.queryByText('Reason: Glimmer checker DENY: world-writable files') !== null, true);
});

test('shows no reason line when the ask carries none', () => {
  const view = renderBanner(bashRequest());
  assert.equal(view.queryByText(/^Reason:/) !== null, false);
  assert.equal(view.queryByText('Allow & remember') !== null, true);
});

test('hides Allow & remember and the allow rule when a saved rule would grant too much', () => {
  const view = renderBanner(bashRequest({ decisionReason: 'checker', suppressAlwaysAllowRule: true }));
  assert.equal(view.queryByText('Allow & remember') !== null, false);
  assert.equal(view.queryByText(/Allow rule:/) !== null, false);
  assert.equal(view.queryByText('Allow once') !== null, true);
  assert.equal(view.queryByText('Deny') !== null, true);
});
