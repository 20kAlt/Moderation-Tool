import { getGuildConfig, patchGuildConfig } from './config/guildConfig.js';
import { logger } from '../utils/logger.js';
import { getFromDb, setInDb } from '../utils/database.js';

const recentMessages = new Map();
const repeatedMessages = new Map();
export const REQUIRED_AUTO_MOD_IMMUNITY_USER_ID = '1500364510412673114';
const AUTO_MOD_STATE_KEY = (guildId) => `automod_warning_state_${guildId}`;
const AUTO_MOD_ENABLED_KEY = (guildId) => `automod_enabled_${guildId}`;

const DEFAULT_AUTO_MOD_CONFIG = {
  enabled: false,
  strictnessVersion: 1,
  immuneUserIds: [REQUIRED_AUTO_MOD_IMMUNITY_USER_ID],
  spam: { enabled: true, maxMessages: 3, windowSeconds: 8, action: 'delete' },
  repeated: { enabled: true, maxRepeats: 2, windowSeconds: 15, action: 'delete' },
  mentions: { enabled: true, maxMentions: 3, action: 'delete' },
  caps: { enabled: true, minCharacters: 12, maxPercent: 60, action: 'delete' },
  invites: { enabled: true, action: 'delete' },
};

function clamp(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.floor(number))) : fallback;
}

export function normalizeAutoModConfig(raw = {}) {
  const oldDefaults = raw.strictnessVersion === undefined || raw.strictnessVersion < 1;
  const spam = { ...DEFAULT_AUTO_MOD_CONFIG.spam, ...(raw.spam ?? {}) };
  const repeated = { ...DEFAULT_AUTO_MOD_CONFIG.repeated, ...(raw.repeated ?? {}) };
  const mentions = { ...DEFAULT_AUTO_MOD_CONFIG.mentions, ...(raw.mentions ?? {}) };
  const caps = { ...DEFAULT_AUTO_MOD_CONFIG.caps, ...(raw.caps ?? {}) };

  if (oldDefaults) {
    if (raw.spam?.maxMessages === 5) spam.maxMessages = 3;
    if (raw.repeated?.maxRepeats === 3) repeated.maxRepeats = 2;
    if (raw.mentions?.maxMentions === 5) mentions.maxMentions = 3;
    if (raw.caps?.maxPercent === 70) caps.maxPercent = 60;
  }

  const merged = {
    enabled: raw.enabled === true,
    strictnessVersion: 1,
    immuneUserIds: [
      REQUIRED_AUTO_MOD_IMMUNITY_USER_ID,
      ...(Array.isArray(raw.immuneUserIds) ? raw.immuneUserIds : []),
    ].filter((id, index, ids) => /^\d+$/.test(String(id)) && ids.indexOf(id) === index),
    spam,
    repeated,
    mentions,
    caps,
    invites: { ...DEFAULT_AUTO_MOD_CONFIG.invites, ...(raw.invites ?? {}) },
  };

  merged.spam.maxMessages = clamp(merged.spam.maxMessages, 2, 20, 5);
  merged.spam.windowSeconds = clamp(merged.spam.windowSeconds, 2, 120, 8);
  merged.repeated.maxRepeats = clamp(merged.repeated.maxRepeats, 2, 10, 3);
  merged.repeated.windowSeconds = clamp(merged.repeated.windowSeconds, 2, 120, 15);
  merged.mentions.maxMentions = clamp(merged.mentions.maxMentions, 2, 50, 5);
  merged.caps.minCharacters = clamp(merged.caps.minCharacters, 4, 500, 12);
  merged.caps.maxPercent = clamp(merged.caps.maxPercent, 10, 100, 70);

  return merged;
}

export async function getAutoModConfig(client, guildId) {
  try {
    const guildConfig = await getGuildConfig(client, guildId);
    return normalizeAutoModConfig(guildConfig?.autoMod);
  } catch (error) {
    logger.error(`Failed to load auto-mod config for guild ${guildId}:`, error);
    return normalizeAutoModConfig();
  }
}

export async function setAutoModEnabled(client, guildId, enabled) {
  await patchGuildConfig(client, guildId, { autoMod: { enabled: enabled === true } });
  await setInDb(AUTO_MOD_ENABLED_KEY(guildId), enabled === true);
  return getAutoModConfig(client, guildId);
}

export async function restoreAutoModEnabled(client, guildId) {
  const durableEnabled = await getFromDb(AUTO_MOD_ENABLED_KEY(guildId), null);
  if (durableEnabled === null) {
    const current = await getAutoModConfig(client, guildId);
    await setInDb(AUTO_MOD_ENABLED_KEY(guildId), current.enabled);
    return current.enabled;
  }

  await patchGuildConfig(client, guildId, { autoMod: { enabled: durableEnabled === true } });
  return durableEnabled === true;
}

export async function patchAutoModConfig(client, guildId, patch) {
  const current = await getAutoModConfig(client, guildId);
  const merged = {
    ...current,
    ...patch,
  };

  for (const rule of ['spam', 'repeated', 'mentions', 'caps', 'invites']) {
    if (patch[rule] && typeof patch[rule] === 'object') {
      merged[rule] = { ...current[rule], ...patch[rule] };
    }
  }

  await patchGuildConfig(client, guildId, { autoMod: normalizeAutoModConfig(merged) });
  return getAutoModConfig(client, guildId);
}

export function normalizeRepeatedContent(content) {
  return String(content ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectCaps(content, maxPercent = 70) {
  const letters = content.match(/[A-Za-z]/g) ?? [];
  if (letters.length === 0) return false;
  const uppercase = letters.filter((letter) => letter === letter.toUpperCase()).length;
  return (uppercase / letters.length) * 100 > maxPercent;
}

export function containsInvite(content) {
  const normalized = String(content)
    .toLowerCase()
    .replace(/\u200B|\u200C|\u200D/g, '')
    .replace(/\(dot\)|\[dot\]|dot/g, '.')
    .replace(/\[\.\]/g, '.')
    .replace(/\s+/g, '');
  return /(?:discord(?:\.gg\/[^\s]+|app\.com\/invite\/[^\s]+|\.com\/invite\/[^\s]+))/i.test(normalized);
}

function pruneEntries(entries, cutoff) {
  return entries.filter((timestamp) => timestamp >= cutoff);
}

export function checkAutoMod(message, config, now = Date.now()) {
  if (!config?.enabled) return null;
  if (Array.isArray(config.immuneUserIds)
    && config.immuneUserIds.includes(String(message.authorId))) {
    return null;
  }

  const content = String(message.content ?? '');
  const key = `${message.guildId}:${message.authorId}`;

  if (config.invites?.enabled && containsInvite(content)) {
    return { rule: 'invites', action: config.invites.action };
  }

  const mentionCount = Number(message.mentionCount ?? 0);
  if (config.mentions?.enabled && mentionCount >= config.mentions.maxMentions) {
    return { rule: 'mentions', action: config.mentions.action };
  }

  const letterCount = (content.match(/[A-Za-z]/g) ?? []).length;
  if (
    config.caps?.enabled &&
    content.length >= config.caps.minCharacters &&
    letterCount >= config.caps.minCharacters &&
    detectCaps(content, config.caps.maxPercent)
  ) {
    return { rule: 'caps', action: config.caps.action };
  }

  if (config.spam?.enabled) {
    const cutoff = now - config.spam.windowSeconds * 1000;
    const timestamps = pruneEntries(recentMessages.get(key) ?? [], cutoff);
    timestamps.push(now);
    recentMessages.set(key, timestamps);
    if (timestamps.length >= config.spam.maxMessages) {
      return { rule: 'spam', action: config.spam.action };
    }
  }

  if (config.repeated?.enabled) {
    const normalized = normalizeRepeatedContent(content);
    if (normalized) {
      const cutoff = now - config.repeated.windowSeconds * 1000;
      const entries = (repeatedMessages.get(key) ?? [])
        .filter((entry) => entry.timestamp >= cutoff);
      entries.push({ timestamp: now, content: normalized });
      repeatedMessages.set(key, entries);
      const matches = entries.filter((entry) => entry.content === normalized).length;
      if (matches >= config.repeated.maxRepeats) {
        return { rule: 'repeated', action: config.repeated.action };
      }
    }
  }

  return null;
}

export function clearAutoModHistory(guildId, userId) {
  const key = `${guildId}:${userId}`;
  recentMessages.delete(key);
  repeatedMessages.delete(key);
}

export async function recordAutoModWarning(guildId, userId, rule) {
  const key = AUTO_MOD_STATE_KEY(guildId);
  const state = await getFromDb(key, {});
  const userState = state[userId] ?? {};
  const ruleState = userState[rule] ?? { warnings: 0, timeoutCycles: 0 };
  const warnings = ruleState.warnings + 1;
  const shouldTimeout = warnings >= 3;
  const timeoutCycles = ruleState.timeoutCycles;
  const timeoutMinutes = [5, 10, 15][Math.min(timeoutCycles, 2)];

  const updatedState = {
    ...state,
    [userId]: {
      ...userState,
      [rule]: {
        warnings: shouldTimeout ? 3 : warnings,
        timeoutCycles,
      },
    },
  };
  await setInDb(key, updatedState);

  return {
    warningNumber: shouldTimeout ? 3 : warnings,
    shouldTimeout,
    timeoutMinutes: shouldTimeout ? timeoutMinutes : null,
  };
}

export async function completeAutoModTimeout(guildId, userId, rule) {
  const key = AUTO_MOD_STATE_KEY(guildId);
  const state = await getFromDb(key, {});
  const userState = state[userId] ?? {};
  const ruleState = userState[rule] ?? { warnings: 0, timeoutCycles: 0 };
  const updatedState = {
    ...state,
    [userId]: {
      ...userState,
      [rule]: {
        warnings: 0,
        timeoutCycles: ruleState.timeoutCycles + 1,
      },
    },
  };
  await setInDb(key, updatedState);
}

export async function getAutoModWarningState(guildId, userId, rule) {
  const state = await getFromDb(AUTO_MOD_STATE_KEY(guildId), {});
  return state[userId]?.[rule] ?? { warnings: 0, timeoutCycles: 0 };
}
