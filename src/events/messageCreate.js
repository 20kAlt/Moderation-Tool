import { Events, PermissionFlagsBits } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getLevelingConfig, getUserLevelData } from '../services/leveling/leveling.js';
import { addXp } from '../services/leveling/xpSystem.js';
import { checkRateLimit } from '../utils/rateLimiter.js';
import { parsePrefixCommand } from '../utils/prefixParser.js';
import { supportsPrefixExecution, executePrefixCommand, resolvePrefixAccessKey } from '../utils/messageAdapter.js';
import { resolveCommandAlias, resolveSubcommandAlias } from '../config/commands/commandAliases.js';
import { getPrefixRestriction } from '../config/commands/prefixRestrictions.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getCommandPrefix, getBotMessage, isBotOwner, isCommandCategoryEnabled, isMaintenanceMode } from '../config/bot.js';
import { enforceAbuseProtection, formatCooldownDuration } from '../utils/abuseProtection.js';
import { createEmbed } from '../utils/embeds.js';
import { isCommandEnabled } from '../services/commandAccessService.js';
import {
  clearAfkStatus,
  getAfkStatus,
  restoreAfkNickname,
} from '../services/afkService.js';
import { cacheMessageSnapshot } from '../services/messageSnapshotService.js';
import {
  getCountingGameConfig,
  saveCountingGameConfig,
  isValidCountingMessage,
  recordCorrectCount,
} from '../services/countingGameService.js';
import { findBlockedWord, getBlockedWordConfig } from '../services/wordBlockerService.js';
import {
  checkAutoMod,
  completeAutoModTimeout,
  getAutoModConfig,
  recordAutoModWarning,
} from '../services/autoModService.js';
import { WarningService } from '../services/moderation/warningService.js';
import { logModerationAction } from '../utils/moderation.js';

const MESSAGE_XP_RATE_LIMIT_ATTEMPTS = 12;
const MESSAGE_XP_RATE_LIMIT_WINDOW_MS = 10000;
export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message.guild) {
        return;
      }

      cacheMessageSnapshot(message);

      if (message.author.bot) return;

      logger.debug(`Message received from ${message.author.tag}: ${message.content}`);

      await handleAfkStatuses(message);

      const countingProcessed = await handleCountingGame(message, client);
      if (countingProcessed) {
        return;
      }

      const autoModDetected = await handleAutoMod(message, client);
      if (autoModDetected) {
        return;
      }

      const blockedWordDetected = await handleBlockedWords(message, client);
      if (blockedWordDetected) {
        return;
      }

      await handlePrefixCommand(message, client);

      await handleLeveling(message, client);
    } catch (error) {
      logger.error('Error in messageCreate event:', error);
    }
  }
};

async function handleAutoMod(message, client) {
  try {
    const config = await getAutoModConfig(client, message.guild.id);
    if (!config.enabled) {
      return false;
    }

    const botPermissions = message.channel.permissionsFor(message.guild.members.me);
    if (!botPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      logger.warn(`Auto-mod cannot delete messages in guild ${message.guild.id}; Manage Messages is missing`);
      return false;
    }
    const detected = checkAutoMod({
      guildId: message.guild.id,
      authorId: message.author.id,
      content: message.content,
      mentionCount: message.mentions.users.size + message.mentions.roles.size,
    }, config);

    if (!detected) {
      return false;
    }

    const warningState = await recordAutoModWarning(
      message.guild.id,
      message.author.id,
      detected.rule,
    );
    const reason = `Auto-mod ${detected.rule} warning`;
    const warning = await WarningService.addWarning({
      guildId: message.guild.id,
      userId: message.author.id,
      moderatorId: message.guild.members.me.id,
      reason,
      timestamp: Date.now(),
    });
    await logModerationAction({
      client,
      guild: message.guild,
      event: {
        action: 'User Warned',
        target: `${message.author.tag} (${message.author.id})`,
        executor: `${message.guild.members.me.user.tag} (${message.guild.members.me.id})`,
        reason,
        metadata: {
          userId: message.author.id,
          moderatorId: message.guild.members.me.id,
          totalWarns: warning.totalCount,
          warningNumber: warning.totalCount,
          warningId: warning.id,
          autoModRule: detected.rule,
          ruleWarningNumber: warningState.warningNumber,
        },
      },
    });

    const deleted = await message.delete().then(() => true).catch((error) => {
      logger.warn(`Auto-mod could not delete message in guild ${message.guild.id}:`, error);
      return false;
    });
    if (!deleted) {
      return false;
    }

    const canPostPublicWarning = botPermissions.has([
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
    ]);
    if (!canPostPublicWarning) {
      logger.warn(`Auto-mod cannot post a public warning in guild ${message.guild.id}; Send Messages or Embed Links is missing`);
    }

    let timeoutApplied = false;
    if (
      warningState.shouldTimeout
      && botPermissions.has(PermissionFlagsBits.ModerateMembers)
      && message.member?.timeout
    ) {
      const timeoutMs = warningState.timeoutMinutes * 60 * 1000;
      const currentUntil = message.member.communicationDisabledUntilTimestamp ?? 0;
      const stackedTimeoutMs = currentUntil > Date.now()
        ? timeoutMs + (currentUntil - Date.now())
        : timeoutMs;
      const timedOut = await message.member.timeout(
        stackedTimeoutMs,
        `Auto-mod ${detected.rule}: 3 warnings`,
      ).then(() => true).catch((error) => {
        logger.warn(`Auto-mod timeout failed for ${message.author.tag}:`, error);
        return false;
      });
      if (timedOut) {
        timeoutApplied = true;
        await completeAutoModTimeout(message.guild.id, message.author.id, detected.rule);
      }
    }

    const publicStatus = warningState.shouldTimeout
      ? timeoutApplied
        ? `Timeout applied: ${warningState.timeoutMinutes} minutes.`
        : 'Timeout could not be applied.'
      : 'Three warnings for this rule trigger a timeout.';
    const publicEmbed = createEmbed({
      title: 'Auto-mod Detection',
      description: [
        'Your message was removed by auto-mod.',
        `**Rule:** ${detected.rule}`,
        `**Warning:** ${warningState.warningNumber}/3`,
        `**Status:** ${publicStatus}`,
        'Warnings stack per rule. Timeout durations escalate 5m → 10m → 15m and can stack.',
      ].join('\n'),
      color: 'warning',
    });
    if (canPostPublicWarning) {
      await message.channel.send({
        content: `<@${message.author.id}>`,
        embeds: [publicEmbed],
        allowedMentions: {
          parse: ['users'],
          users: [message.author.id],
          repliedUser: false,
        },
      }).catch((error) => {
        logger.warn(`Auto-mod public warning could not be sent in guild ${message.guild.id}:`, error);
      });
    }

    logger.warn(`Auto-mod ${detected.rule} action triggered for ${message.author.tag} in guild ${message.guild.id}`);
    return true;
  } catch (error) {
    logger.error('Error checking advanced auto-mod:', error);
    return false;
  }
}

async function handleAfkStatuses(message) {
  try {
    const notices = [];
    const pingUserIds = new Set();
    const returningStatus = await clearAfkStatus(message.guild.id, message.author.id);

    if (returningStatus) {
      notices.push(`Welcome back, <@${message.author.id}>. Your AFK status has been cleared.`);
      pingUserIds.add(message.author.id);

      const member = message.member;
      try {
        await restoreAfkNickname(member, returningStatus);
      } catch (error) {
        logger.warn(`Could not restore nickname for returning member ${message.author.id} in guild ${message.guild.id}:`, error);
      }
    }

    const mentionedUsers = new Map(message.mentions.users.map(user => [user.id, user]));
    if (message.mentions.repliedUser) {
      mentionedUsers.set(message.mentions.repliedUser.id, message.mentions.repliedUser);
    }

    for (const user of mentionedUsers.values()) {
      if (user.id === message.author.id || notices.length >= 10) continue;

      const status = await getAfkStatus(message.guild.id, user.id);
      if (!status) continue;

      const reason = status.reason ? `\n> ${status.reason}` : '';
      const since = Number.isFinite(status.since)
        ? ` <t:${Math.floor(status.since / 1000)}:R>`
        : '';
      notices.push(`<@${user.id}> is currently away${since}.${reason}`);
      pingUserIds.add(user.id);
    }

    if (notices.length > 0) {
      await message.reply({
        embeds: [createEmbed({
          title: 'AFK Status',
          description: notices.join('\n\n'),
          color: 'info',
        })],
        allowedMentions: {
          parse: [],
          users: [...pingUserIds],
          repliedUser: false,
        },
      });
    }
  } catch (error) {
    logger.error('Error handling AFK statuses:', error);
  }
}

async function handleBlockedWords(message, client) {
  try {
    const { enabled, words } = await getBlockedWordConfig(client, message.guild.id);
    if (!enabled || !Array.isArray(words) || words.length === 0) {
      return false;
    }

    const detectedWord = findBlockedWord(message.content, words);
    if (!detectedWord) {
      return false;
    }

    logger.warn(`Blocked word detected for user ${message.author.tag} in guild ${message.guild.id}: ${detectedWord}`);

    const warningEmbed = createEmbed({
      title: 'Restricted Content Detected',
      description: 'Your message was not sent because it contains a restricted term. Please remove the flagged word and try again.',
      color: 'warning',
    });

    await message.reply({
      embeds: [warningEmbed],
      allowedMentions: { parse: [], repliedUser: false },
    }).catch(() => {});

    await message.delete().catch(() => {});
    return true;
  } catch (error) {
    logger.error('Error checking blocked words:', error);
    return false;
  }
}

async function handlePrefixCommand(message, client) {
  try {
    const guildConfig = await getGuildConfig(client, message.guild.id);
    const prefix = getCommandPrefix();
    const parsed = parsePrefixCommand(message.content, prefix);
    
    if (!parsed) {
      return; 
    }

    let { commandName, args } = parsed;
    const musicPrefixShortcut = commandName.toLowerCase();
    const MUSIC_PREFIX_SHORTCUTS = new Set(['leave', 'pause', 'resume', 'skip', 'stop', 'volume']);
    if (MUSIC_PREFIX_SHORTCUTS.has(musicPrefixShortcut)) {
      commandName = 'music';
      args = [musicPrefixShortcut, ...args];
    }

    logger.info(`Prefix command detected: ${commandName}, args: ${args.join(', ')}`);

    const resolvedCommandName = resolveCommandAlias(commandName);
    logger.info(`Resolved command name: ${resolvedCommandName}`);
    const command = client.commands.get(resolvedCommandName);

    if (!command) {
      logger.warn(`Command not found: ${resolvedCommandName}`);
      return; 
    }

    if (isMaintenanceMode() && !isBotOwner(message.author.id)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Maintenance Mode',
          description: getBotMessage('maintenanceMode'),
          color: 'warning',
        })],
      }).catch(() => {});
      return;
    }

    if (!isCommandCategoryEnabled(command.category)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Feature Disabled',
          description: getBotMessage('commandDisabled'),
          color: 'error',
        })],
      }).catch(() => {});
      return;
    }

    const restriction = getPrefixRestriction(command, args, resolveSubcommandAlias);
    if (!supportsPrefixExecution(command) || restriction.blocked) {
      if (restriction.blocked && restriction.reason) {
        const embed = createEmbed({
          title: 'Slash Command Only',
          description: `${restriction.reason}\nUse \`/${resolvedCommandName}\` instead.`,
          color: 'info',
        });
        await message.channel.send({ embeds: [embed] }).catch(() => {});
      }
      return;
    }

    if (!(await isCommandEnabled(client, message.guild.id, resolvePrefixAccessKey(command.data, args), command.category))) {
      const embed = createEmbed({
        title: 'Command Disabled',
        description: 'This command has been disabled for this server.',
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    const mockInteractionForProtection = {
      guildId: message.guild.id,
      user: message.author,
    };
    const abuseProtection = await enforceAbuseProtection(
      mockInteractionForProtection,
      command,
      resolvedCommandName,
    );
    if (!abuseProtection.allowed) {
      const formattedCooldown = formatCooldownDuration(abuseProtection.remainingMs);
      const embed = createEmbed({
        title: 'Command Cooldown',
        description: `This command is on cooldown. Please wait ${formattedCooldown} before trying again.`,
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    logger.info(`Executing prefix command: ${prefix}${commandName} (resolved to ${resolvedCommandName}) by ${message.author.tag}`);
    
    await executePrefixCommand(command, message, args, client, prefix, guildConfig);
  } catch (error) {
    logger.error('Error handling prefix command:', error);
  }
}

export async function handleCountingGame(message, client) {
  try {
    const config = await getCountingGameConfig(client, message.guild.id);
    if (!config.enabled || !config.channelId || message.channel.id !== config.channelId) {
      return false;
    }

    const content = message.content.trim();
    const validCount = isValidCountingMessage(content, config);
    const invalidAttempt = !validCount || message.author.id === config.lastUserId;

    if (invalidAttempt) {
      await message.delete().catch(() => {});
      await saveCountingGameConfig(client, message.guild.id, {
        ...config,
        nextNumber: 1,
        lastUserId: null,
        currentStreak: 0,
      });

      const failureMessage = await message.channel.send(`❌ Count broken by <@${message.author.id}>. The sequence has been reset to **1**.`);
      setTimeout(() => {
        failureMessage.delete().catch(() => {});
      }, 10000);

      return true;
    }

    await recordCorrectCount(client, message.guild.id, message.author.id);
    await message.react('🔥');
    return true;
  } catch (error) {
    logger.error('Error handling counting game:', error);
    return false;
  }
}

async function handleLeveling(message, client) {
  try {
    const rateLimitKey = `xp-event:${message.guild.id}:${message.author.id}`;
    const canProcess = await checkRateLimit(rateLimitKey, MESSAGE_XP_RATE_LIMIT_ATTEMPTS, MESSAGE_XP_RATE_LIMIT_WINDOW_MS);
    if (!canProcess) {
      return;
    }

    const levelingConfig = await getLevelingConfig(client, message.guild.id);
    
    if (!levelingConfig?.enabled) {
      return;
    }

    if (levelingConfig.ignoredChannels?.includes(message.channel.id)) {
      return;
    }

    if (levelingConfig.ignoredRoles?.length > 0) {
      const member = await message.guild.members.fetch(message.author.id).catch(() => {
        return null;
      });
      if (member && member.roles.cache.some(role => levelingConfig.ignoredRoles.includes(role.id))) {
        return;
      }
    }

    if (levelingConfig.blacklistedUsers?.includes(message.author.id)) {
      return;
    }

    if (!message.content || message.content.trim().length === 0) {
      return;
    }

    const userData = await getUserLevelData(client, message.guild.id, message.author.id);

    const cooldownTime = levelingConfig.xpCooldown || 60;
    const now = Date.now();
    const timeSinceLastMessage = now - (userData.lastMessage || 0);

    if (timeSinceLastMessage < cooldownTime * 1000) {
      return;
    }

    const minXP = levelingConfig.xpRange?.min || levelingConfig.xpPerMessage?.min || 15;
    const maxXP = levelingConfig.xpRange?.max || levelingConfig.xpPerMessage?.max || 25;

    const safeMinXP = Math.max(1, minXP);
    const safeMaxXP = Math.max(safeMinXP, maxXP);

    const xpToGive = Math.floor(Math.random() * (safeMaxXP - safeMinXP + 1)) + safeMinXP;

    let finalXP = xpToGive;
    if (levelingConfig.xpMultiplier && levelingConfig.xpMultiplier > 1) {
      finalXP = Math.floor(finalXP * levelingConfig.xpMultiplier);
    }

    const result = await addXp(client, message.guild, message.member, finalXP);

    if (result?.leveledUp) {
      logger.info(
        `${message.author.tag} leveled up to level ${result.level} in ${message.guild.name}`
      );
    }
  } catch (error) {
    logger.error('Error handling leveling for message:', error);
  }
}