// schemas.js

import { z } from 'zod';
import { createError, ErrorTypes } from './errorHandler.js';

export const LogIgnoreSchema = z
  .object({
    users: z.array(z.string()).default([]),
    channels: z.array(z.string()).default([])
  })
  .default({ users: [], channels: [] });

export const LoggingChannelsSchema = z
  .object({
    audit: z.string().nullable().optional(),
    applications: z.string().nullable().optional(),
    reports: z.string().nullable().optional(),
  })
  .default({ audit: null, applications: null, reports: null });

export const LoggingConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    channels: LoggingChannelsSchema.optional(),
    ignore: LogIgnoreSchema.optional(),
    enabledEvents: z.record(z.boolean()).default({}),
    // legacy flat fields — accepted on parse, stripped on normalize
    channelId: z.string().nullable().optional(),
  })
  .default({ enabled: false, enabledEvents: {} });

const AnnouncementConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    channelId: z.string().nullable().default(null),
  })
  .default({ enabled: false, channelId: null });

const TicketLoggingSchema = z
  .object({
    lifecycleChannelId: z.string().nullable().optional(),
    transcriptChannelId: z.string().nullable().optional()
  })
  .optional();

const AutoVerifyConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    criteria: z.enum(['account_age', 'server_size', 'none']).default('none'),
    accountAgeDays: z.number().int().min(1).max(365).nullable().optional(),
    roleId: z.string().nullable().optional()
  })
  .optional();

const VerificationConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    channelId: z.string().nullable().optional(),
    messageId: z.string().nullable().optional(),
    roleId: z.string().optional(),
    unverifiedRoleId: z.string().nullable().optional(),
    mode: z.enum(['standard', 'roblox']).default('standard'),
    title: z.string().max(256).optional(),
    message: z.string().optional(),
    buttonText: z.string().default('Verify'),
    imageUrl: z.string().nullable().optional(),
    robloxLinks: z.record(z.object({
      robloxUserId: z.string(),
      username: z.string(),
      displayName: z.string().optional(),
      linkedAt: z.string(),
    })).default({}),
    autoVerify: AutoVerifyConfigSchema
  })
  .optional();

const ProtectionConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    alertChannelId: z.string().nullable().default(null),
    raid: z.object({
      enabled: z.boolean().default(true),
      joinThreshold: z.number().int().min(2).max(50).default(8),
      windowSeconds: z.number().int().min(5).max(60).default(10),
    }).default({}),
    antiNuke: z.object({
      enabled: z.boolean().default(false),
      actionThreshold: z.number().int().min(2).max(20).default(3),
      windowSeconds: z.number().int().min(5).max(60).default(10),
      timeoutMinutes: z.number().int().min(1).max(60).default(30),
      trustedUserIds: z.array(z.string()).max(100).default([]),
    }).default({}),
  })
  .default({});

const WordBlockerConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    words: z.array(z.string().trim().min(1).max(64)).max(500).default([]),
  })
  .default({ enabled: true, words: [] });

const AutoModRuleSchema = z.object({
  enabled: z.boolean().default(true),
  action: z.enum(['delete', 'warn', 'timeout']).default('delete'),
}).passthrough();

const AutoModConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    strictnessVersion: z.number().int().min(0).max(1).default(0),
    immuneUserIds: z.array(z.string().regex(/^\d+$/)).max(100).default(['1500364510412673114']),
    spam: AutoModRuleSchema.extend({
      maxMessages: z.number().int().min(2).max(20).default(5),
      windowSeconds: z.number().int().min(2).max(120).default(8),
    }).default({ enabled: true, maxMessages: 5, windowSeconds: 8, action: 'delete' }),
    repeated: AutoModRuleSchema.extend({
      maxRepeats: z.number().int().min(2).max(10).default(3),
      windowSeconds: z.number().int().min(2).max(120).default(15),
    }).default({ enabled: true, maxRepeats: 3, windowSeconds: 15, action: 'delete' }),
    mentions: AutoModRuleSchema.extend({
      maxMentions: z.number().int().min(2).max(50).default(5),
    }).default({ enabled: true, maxMentions: 5, action: 'delete' }),
    caps: AutoModRuleSchema.extend({
      minCharacters: z.number().int().min(4).max(500).default(12),
      maxPercent: z.number().int().min(10).max(100).default(70),
    }).default({ enabled: true, minCharacters: 12, maxPercent: 70, action: 'delete' }),
    invites: AutoModRuleSchema.default({ enabled: true, action: 'delete' }),
  })
  .default({
    enabled: false,
    strictnessVersion: 0,
    immuneUserIds: ['1500364510412673114'],
    spam: { enabled: true, maxMessages: 5, windowSeconds: 8, action: 'delete' },
    repeated: { enabled: true, maxRepeats: 3, windowSeconds: 15, action: 'delete' },
    mentions: { enabled: true, maxMentions: 5, action: 'delete' },
    caps: { enabled: true, minCharacters: 12, maxPercent: 70, action: 'delete' },
    invites: { enabled: true, action: 'delete' },
  });

export const GuildConfigSchema = z
  .object({
    prefix: z.string().optional(),
    modRole: z.string().nullable().optional(),
    adminRole: z.string().nullable().optional(),
    logChannelId: z.string().nullable().optional(),
    welcomeChannel: z.string().nullable().optional(),
    welcomeMessage: z.string().optional(),
    autoRole: z.string().nullable().optional(),
    dmOnClose: z.boolean().optional(),
    reportChannelId: z.string().nullable().optional(),
    birthdayChannelId: z.string().nullable().optional(),
    premiumRoleId: z.string().nullable().optional(),
    logIgnore: LogIgnoreSchema.optional(),
    disabledCommands: z.record(z.boolean()).optional(),
    disabledCategories: z.record(z.boolean()).optional(),
    wordBlocker: WordBlockerConfigSchema.optional(),
    ticketTypes: z.array(z.object({
      id: z.string().regex(/^[a-z0-9_-]{1,30}$/),
      label: z.string().trim().min(1).max(80),
      emoji: z.string().max(32).nullable().optional(),
    })).max(2).optional(),
    autoMod: AutoModConfigSchema.optional(),
    appeals: z.object({
      enabled: z.boolean().default(true),
      channelId: z.string().nullable().default(null),
    }).optional(),
    reportCategories: z.array(z.union([
      z.string().trim().min(1).max(40),
      z.object({
        id: z.string().regex(/^[a-z0-9_-]{1,30}$/),
        label: z.string().trim().min(1).max(40),
        staffRoleIds: z.array(z.string()).max(10).default([]),
      }),
    ])).max(5).optional(),
    reportCategoryId: z.string().nullable().optional(),
    logging: LoggingConfigSchema.optional(),
    announcements: AnnouncementConfigSchema.optional(),
    ticketLogging: TicketLoggingSchema.optional(),
    enableLogging: z.boolean().optional(),
    verification: VerificationConfigSchema,
    protection: ProtectionConfigSchema,
  })
  .passthrough();

export const EconomyDataSchema = z
  .object({
    wallet: z.number().nonnegative().default(0),
    bank: z.number().nonnegative().default(0),
    bankLevel: z.number().int().nonnegative().default(0),
    dailyStreak: z.number().int().nonnegative().default(0),
    lastDaily: z.number().int().nonnegative().default(0),
    lastWeekly: z.number().int().nonnegative().default(0),
    lastWork: z.number().int().nonnegative().default(0),
    lastCrime: z.number().int().nonnegative().default(0),
    lastRob: z.number().int().nonnegative().default(0),
    lastDeposit: z.number().int().nonnegative().default(0),
    lastWithdraw: z.number().int().nonnegative().default(0),
    xp: z.number().int().nonnegative().default(0),
    level: z.number().int().nonnegative().default(1),
    inventory: z.record(z.any()).default({}),
    cooldowns: z.record(z.number().int().nonnegative()).default({})
  })
  .passthrough();

const DEFAULT_LOGGING = {
  enabled: false,
  channels: { audit: null, applications: null, reports: null },
  ignore: { users: [], channels: [] },
  enabledEvents: {},
};

function migrateLoggingConfig(raw = {}, legacy = {}) {
  const base = typeof raw === 'object' && raw !== null ? raw : {};
  const {
    logChannelId,
    reportChannelId,
    enableLogging,
    logIgnore,
  } = legacy;

  const auditChannel =
    base.channels?.audit ??
    base.channelId ??
    logChannelId ??
    null;

  const applicationsChannel = base.channels?.applications ?? null;

  const reportsChannel =
    base.channels?.reports ??
    reportChannelId ??
    null;

  const ignore = {
    users: base.ignore?.users ?? logIgnore?.users ?? [],
    channels: base.ignore?.channels ?? logIgnore?.channels ?? [],
  };

  let enabled;
  if (base.enabled !== undefined) {
    enabled = Boolean(base.enabled);
  } else if (enableLogging !== undefined) {
    enabled = Boolean(enableLogging);
  } else if (auditChannel || applicationsChannel || reportsChannel) {
    enabled = true;
  } else {
    enabled = false;
  }

  const { channelId: _legacyChannelId, ignore: _ignore, channels: _channels, ...rest } = base;

  return {
    ...DEFAULT_LOGGING,
    ...rest,
    enabled,
    channels: {
      audit: auditChannel,
      applications: applicationsChannel,
      reports: reportsChannel,
    },
    ignore,
    enabledEvents: base.enabledEvents ?? {},
  };
}

export function stripLegacyLoggingFields(config) {
  if (!config || typeof config !== 'object') {
    return config;
  }

  const {
    logChannelId: _logChannelId,
    enableLogging: _enableLogging,
    reportChannelId: _reportChannelId,
    logIgnore: _logIgnore,
    ...rest
  } = config;

  if (rest.logging && typeof rest.logging === 'object') {
    const { channelId: _channelId, ...loggingRest } = rest.logging;
    rest.logging = loggingRest;
  }

  return rest;
}

export function normalizeGuildConfig(raw, defaults = {}) {
  const base = typeof raw === 'object' && raw !== null ? raw : {};
  const merged = { ...defaults, ...base };

  if (
    base.verification?.enabled === undefined &&
    base.verification?.channelId &&
    base.verification?.roleId
  ) {
    merged.verification = {
      ...merged.verification,
      ...base.verification,
      enabled: true,
    };
  }

  merged.logging = migrateLoggingConfig(merged.logging, {
    logChannelId: merged.logChannelId,
    reportChannelId: merged.reportChannelId,
    enableLogging: merged.enableLogging,
    logIgnore: merged.logIgnore,
  });

  const parsed = GuildConfigSchema.safeParse(merged);
  const normalized = parsed.success ? parsed.data : { ...defaults, ...merged };

  normalized.logging = migrateLoggingConfig(normalized.logging, {
    logChannelId: normalized.logChannelId,
    reportChannelId: normalized.reportChannelId,
    enableLogging: normalized.enableLogging,
    logIgnore: normalized.logIgnore,
  });

  return stripLegacyLoggingFields(normalized);
}

export function normalizeEconomyData(raw, defaults = {}) {
  const base = typeof raw === 'object' && raw !== null ? raw : {};
  const merged = { ...defaults, ...base };
  const parsed = EconomyDataSchema.safeParse(merged);
  return parsed.success ? parsed.data : { ...defaults, ...base };
}

export function validateGuildConfigOrThrow(rawConfig, context = {}) {
  const normalized = normalizeGuildConfig(rawConfig);
  const parsed = GuildConfigSchema.safeParse(normalized);

  if (parsed.success) {
    return stripLegacyLoggingFields({
      ...normalized,
      logging: migrateLoggingConfig(normalized.logging, {}),
    });
  }

  throw createError(
    'Invalid guild configuration payload',
    ErrorTypes.VALIDATION,
    'Configuration payload is invalid. Please review provided values and try again.',
    {
      ...context,
      errorCode: 'VALIDATION_FAILED',
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code
      }))
    }
  );
}
