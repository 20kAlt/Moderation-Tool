import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { resolveLogChannel } from '../../../services/loggingService.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';

async function formatChannel(guild, channelId) {
  if (!channelId) return '`Not configured`';
  const channel = guild.channels.cache.get(channelId)
    ?? await guild.channels.fetch(channelId).catch(() => null);
  return channel ? channel.toString() : `⚠️ Missing (${channelId})`;
}

export async function buildReportDashboard(interaction, client) {
  const config = await getGuildConfig(client, interaction.guildId);
  const channelId = resolveLogChannel(config, 'reports');
  const categories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
  const embed = new EmbedBuilder()
    .setTitle('Player Report Dashboard')
    .setDescription(`Configure Discord player/user reports for **${interaction.guild.name}**.`)
    .setColor(0xED4245)
    .addFields(
      { name: 'Report Channel', value: await formatChannel(interaction.guild, channelId), inline: false },
      { name: 'Report Categories', value: categories.map((category) => `• ${category}`).join('\n') || '`None`', inline: false },
      { name: 'Staff Review', value: 'Claim, Resolve, and Dismiss buttons are added to each report.', inline: false },
    )
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('report_dash_channel')
      .setLabel('Set Report Channel')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('report_dash_category')
      .setLabel('Manage Categories')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('report_dash_refresh')
      .setLabel('Refresh')
      .setStyle(ButtonStyle.Secondary),
  );
  return { embed, components: [row] };
}

export default {
  async execute(interaction, config, client) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'You need **Manage Server** permission to use the report dashboard.',
      });
    }
    if (!await InteractionHelper.safeDefer(interaction, { ephemeral: true })) return;
    const view = await buildReportDashboard(interaction, client);
    await InteractionHelper.safeEditReply(interaction, {
      embeds: [view.embed],
      components: view.components,
    });
  },
};
