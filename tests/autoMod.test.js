import test from 'node:test';
import assert from 'node:assert/strict';

import {
  checkAutoMod,
  containsInvite,
  detectCaps,
  normalizeAutoModConfig,
  normalizeRepeatedContent,
  REQUIRED_AUTO_MOD_IMMUNITY_USER_ID,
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
  assert.equal(containsInvite('join discord dot gg / example'), true);
  assert.equal(containsInvite('join discord[.]gg/example'), true);
  assert.equal(containsInvite('this is a normal message'), false);
});

test('strict defaults migrate old default thresholds', () => {
  const config = normalizeAutoModConfig({
    enabled: true,
    spam: { maxMessages: 5, windowSeconds: 8 },
    repeated: { maxRepeats: 3, windowSeconds: 15 },
    mentions: { maxMentions: 5 },
    caps: { maxPercent: 70 },
  });
  assert.equal(config.spam.maxMessages, 3);
  assert.equal(config.repeated.maxRepeats, 2);
  assert.equal(config.mentions.maxMentions, 3);
  assert.equal(config.caps.maxPercent, 60);
  assert.equal(config.strictnessVersion, 1);
});

test('caps detection requires excessive uppercase letters', () => {
  assert.equal(detectCaps('HELLO WORLD', 70), true);
  assert.equal(detectCaps('Hello World', 70), false);
});

test('repeated content uses normalized whitespace and casing', () => {
  assert.equal(normalizeRepeatedContent('  HELLO   World '), 'hello world');
});

test('required immune user is never auto-modded', () => {
  const config = normalizeAutoModConfig({ enabled: true });
  const message = {
    guildId: 'guild-test',
    authorId: REQUIRED_AUTO_MOD_IMMUNITY_USER_ID,
    content: 'spam',
    mentionCount: 0,
  };
  assert.equal(checkAutoMod(message, config, 1000), null);
  assert.ok(config.immuneUserIds.includes(REQUIRED_AUTO_MOD_IMMUNITY_USER_ID));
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
