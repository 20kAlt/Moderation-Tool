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
  const rawCategories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
  const categories = rawCategories.map((entry) => typeof entry === 'string'
    ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry, staffRoleIds: [] }
    : entry);
  const embed = new EmbedBuilder()
    .setTitle('Player Report Dashboard')
    .setDescription(`Configure Discord player/user reports for **${interaction.guild.name}**.`)
    .setColor(0xED4245)
    .addFields(
      { name: 'Report Channel', value: await formatChannel(interaction.guild, channelId), inline: false },
      { name: 'Report Categories', value: categories.map((category) =>
        `• ${category.label} · ${category.staffRoleIds.length ? category.staffRoleIds.map((id) => `<@&${id}>`).join(', ') : '`No staff role`'}`)
        .join('\n') || '`None`', inline: false },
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
    new ButtonBuilder()
      .setCustomId('report_dash_send')
      .setLabel('Send to Channel')
      .setStyle(ButtonStyle.Success),
  );
  return { embed, components: [row] };
}

export async function buildReportCategoryMenu(interaction, client) {
  const config = await getGuildConfig(client, interaction.guildId);
  const rawCategories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
  const categories = rawCategories.map((entry) => typeof entry === 'string'
    ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry, staffRoleIds: [] }
    : entry);
  const embed = new EmbedBuilder()
    .setTitle('Report Category Configuration')
    .setDescription('Add up to 5 categories. Each category has its own staff roles.')
    .setColor(0xED4245)
    .addFields(
      {
        name: 'Categories',
        value: categories.map((category, index) =>
          `${index + 1}. ${category.label} · ${category.staffRoleIds.length
            ? category.staffRoleIds.map((id) => `<@&${id}>`).join(', ')
            : '`No staff role`'}`)
          .join('\n') || '`No categories`',
        inline: false,
      },
    )
    .setTimestamp();

  const rows = [];
  const categoryRow = new ActionRowBuilder();
  categories.forEach((category) => {
    categoryRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`report_cat_edit:${category.id}`)
        .setLabel(category.label.slice(0, 80))
        .setStyle(ButtonStyle.Primary),
    );
  });
  if (categoryRow.components.length) rows.push(categoryRow);
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('report_cat_add')
      .setLabel('Add Category')
      .setStyle(ButtonStyle.Success)
      .setDisabled(categories.length >= 5),
    new ButtonBuilder()
      .setCustomId('report_cat_back')
      .setLabel('Back')
      .setStyle(ButtonStyle.Secondary),
  ));
  return { embed, components: rows };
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
