import test from 'node:test';
import assert from 'node:assert/strict';

import {
  checkAutoMod,
  containsInvite,
  detectCaps,
  normalizeAutoModConfig,
  normalizeRepeatedContent,
} from '../src/services/autoModService.js';

test('auto-mod normalizes thresholds and defaults', () => {
  const config = normalizeAutoModConfig({ spam: { maxMessages: 100 }, caps: { maxPercent: 5 } });
  assert.equal(config.spam.maxMessages, 20);
  assert.equal(config.caps.maxPercent, 10);
  assert.equal(config.enabled, false);
});

test('invite detection recognizes common Discord invite formats', () => {
  assert.equal(containsInvite('join us at discord.gg/example'), true);
  assert.equal(containsInvite('https://discord.com/invite/example'), true);
  assert.equal(containsInvite('this is a normal message'), false);
});

test('caps detection requires excessive uppercase letters', () => {
  assert.equal(detectCaps('HELLO WORLD', 70), true);
  assert.equal(detectCaps('Hello World', 70), false);
});

test('repeated content uses normalized whitespace and casing', () => {
  assert.equal(normalizeRepeatedContent('  HELLO   World '), 'hello world');
});

test('spam detection triggers within its configured window', () => {
  const config = normalizeAutoModConfig({
    enabled: true,
    spam: { enabled: true, maxMessages: 3, windowSeconds: 10, action: 'delete' },
    repeated: { enabled: false },
  });
  const message = { guildId: 'guild-test', authorId: 'user-test', content: 'hello', mentionCount: 0 };

  assert.equal(checkAutoMod(message, config, 1000), null);
  assert.equal(checkAutoMod(message, config, 2000), null);
  assert.deepEqual(checkAutoMod(message, config, 3000), { rule: 'spam', action: 'delete' });
});
