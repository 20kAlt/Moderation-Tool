import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import { getColor } from '../../../config/bot.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { getAutoModConfig } from '../../../services/autoModService.js';
import { resolveLogChannel } from '../../../services/loggingService.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';

async function formatChannel(guild, channelId) {
  if (!channelId) return '`Not configured`';
  const channel = guild.channels.cache.get(channelId)
    ?? await guild.channels.fetch(channelId).catch(() => null);
  return channel ? channel.toString() : `⚠️ Missing (${channelId})`;
}

export async function buildModerationDashboard(interaction, client) {
  const guildConfig = await getGuildConfig(client, interaction.guildId);
  const autoMod = await getAutoModConfig(client, interaction.guildId);
  const reportChannelId = resolveLogChannel(guildConfig, 'reports');
  const appealChannelId = guildConfig?.appeals?.channelId;
  const appealsEnabled = guildConfig?.appeals?.enabled !== false;

  const embed = new EmbedBuilder()
    .setTitle('Moderation Setup Dashboard')
    .setDescription(`Configure moderation tools for **${interaction.guild.name}**.`)
    .setColor(getColor(autoMod.enabled ? 'success' : 'warning'))
    .addFields(
      {
        name: 'Advanced Auto-mod',
        value: autoMod.enabled ? '✅ Enabled' : '❌ Disabled',
        inline: true,
      },
      {
        name: 'Reports',
        value: await formatChannel(interaction.guild, reportChannelId),
        inline: true,
      },
      {
        name: 'Appeals',
        value: `${appealsEnabled ? '✅ Enabled' : '❌ Disabled'} · ${await formatChannel(interaction.guild, appealChannelId)}`,
        inline: true,
      },
    )
    .setFooter({ text: 'Use the buttons below to update this server' })
    .setTimestamp();

  const firstRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('mod_dash_toggle:automod')
      .setLabel(autoMod.enabled ? 'Disable Auto-mod' : 'Enable Auto-mod')
      .setStyle(autoMod.enabled ? ButtonStyle.Secondary : ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('mod_dash_toggle:appeals')
      .setLabel(appealsEnabled ? 'Disable Appeals' : 'Enable Appeals')
      .setStyle(appealsEnabled ? ButtonStyle.Secondary : ButtonStyle.Success),
  );

  const secondRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('mod_dash_channel:reports')
      .setLabel('Set Report Channel')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('mod_dash_channel:appeals')
      .setLabel('Set Appeal Channel')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('mod_dash_refresh')
      .setLabel('Refresh')
      .setStyle(ButtonStyle.Secondary),
  );

  return { embed, components: [firstRow, secondRow] };
}

export default {
  async execute(interaction, config, client) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'You need **Manage Server** permissions to use the moderation dashboard.',
      });
    }

    if (!await InteractionHelper.safeDefer(interaction, { ephemeral: true })) return;
    const view = await buildModerationDashboard(interaction, client);
    await InteractionHelper.safeEditReply(interaction, {
      embeds: [view.embed],
      components: view.components,
    });
  },
};
