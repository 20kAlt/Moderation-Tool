import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { getFromDb, setInDb } from '../utils/database.js';
import { getGuildConfig } from './config/guildConfig.js';
import { resolveLogChannel } from './loggingService.js';
import { logger } from '../utils/logger.js';

const PANEL_STATE_KEY = (guildId) => `report_panel_state_${guildId}`;

function normalizeCategories(rawCategories) {
  return (rawCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other']).map((entry) => (
    typeof entry === 'string'
      ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry }
      : entry
  ));
}

export function buildReportPanel(config) {
  const categories = normalizeCategories(config.reportCategories);
  const embed = new EmbedBuilder()
    .setTitle('Player Report')
    .setDescription('Select a category to report a player/user. The bot will DM you to collect evidence and details.')
    .setColor(0xED4245)
    .setTimestamp();
  const row = new ActionRowBuilder();
  categories.slice(0, 5).forEach((category) => {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`report_panel:${category.id}`)
        .setLabel(category.label.slice(0, 80))
        .setStyle(ButtonStyle.Danger),
    );
  });
  return { embed, components: row.components.length ? [row] : [] };
}

export async function saveReportPanelState(guildId, state) {
  await setInDb(PANEL_STATE_KEY(guildId), {
    ...state,
    updatedAt: new Date().toISOString(),
  });
}

export async function getReportPanelState(guildId) {
  return await getFromDb(PANEL_STATE_KEY(guildId), null);
}

export async function sendReportPanel(client, guild, config) {
  const channelId = resolveLogChannel(config, 'reports');
  if (!channelId) {
    throw new Error('No report channel is configured.');
  }
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) {
    throw new Error('The configured report channel is unavailable.');
  }
  const panel = buildReportPanel(config);
  const message = await channel.send({
    embeds: [panel.embed],
    components: panel.components,
  });
  await saveReportPanelState(guild.id, {
    channelId,
    messageId: message.id,
  });
  return message;
}

export async function reconcileReportPanel(client, guild) {
  try {
    const config = await getGuildConfig(client, guild.id);
    const channelId = resolveLogChannel(config, 'reports');
    if (!channelId) return { status: 'missing_channel' };
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) return { status: 'missing_channel' };

    const state = await getReportPanelState(guild.id);
    if (state?.messageId) {
      const existing = await channel.messages.fetch(state.messageId).catch(() => null);
      if (existing) return { status: 'healthy', messageId: existing.id };
    }

    const message = await sendReportPanel(client, guild, config);
    return { status: 'reposted', messageId: message.id };
  } catch (error) {
    logger.error(`Failed to reconcile report panel for guild ${guild.id}:`, error);
    return { status: 'error', error: error.message };
  }
}
