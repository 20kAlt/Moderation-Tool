import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import { getGuildConfig, patchGuildConfig } from '../../services/config/guildConfig.js';
import { getFromDb, setInDb } from '../../utils/database.js';

function appealKey(guildId) {
  return `moderation_appeals_${guildId}`;
}

export default {
  data: new SlashCommandBuilder()
    .setName('appeal')
    .setDescription('Submit or configure punishment appeals')
    .addSubcommand((subcommand) =>
      subcommand
        .setName('submit')
        .setDescription('Submit an appeal')
        .addIntegerOption((option) =>
          option.setName('case').setDescription('Moderation case number').setMinValue(1).setRequired(true))
        .addStringOption((option) =>
          option.setName('reason').setDescription('Why this punishment should be reconsidered').setRequired(true).setMaxLength(1000)))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('setchannel')
        .setDescription('Set the channel where appeals are reviewed')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Appeal review channel')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)))
    .setDMPermission(false),
  category: 'Moderation',

  async execute(interaction, config, client) {
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'setchannel') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, {
          embeds: [warningEmbed('Permission Required', 'Manage Server permission is required.')],
          ephemeral: true,
        });
      }
      const channel = interaction.options.getChannel('channel');
      await patchGuildConfig(client, interaction.guildId, {
        appeals: { enabled: true, channelId: channel.id },
      });
      return InteractionHelper.safeReply(interaction, {
        embeds: [successEmbed('Appeal Channel Set', `Appeals will be sent to ${channel}.`)],
        ephemeral: true,
      });
    }

    if (!await InteractionHelper.safeDefer(interaction, { ephemeral: true })) {
      return;
    }

    const guildConfig = await getGuildConfig(client, interaction.guildId);
    if (guildConfig?.appeals?.enabled === false) {
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [warningEmbed('Appeals Disabled', 'Punishment appeals are currently disabled by server staff.')],
      });
    }
    const channelId = guildConfig?.appeals?.channelId;
    if (!channelId) {
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [warningEmbed('Appeals Not Configured', 'Ask staff to configure `/appeal setchannel`.')],
      });
    }

    const caseId = interaction.options.getInteger('case');
    const reason = interaction.options.getString('reason');
    const cases = await getFromDb(`moderation_cases_list_${interaction.guildId}`, []);
    const punishment = cases.find((entry) => Number(entry.caseId) === caseId
      && entry.targetUserId === interaction.user.id);

    if (!punishment) {
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [warningEmbed('Case Not Found', 'That case number was not found for your account.')],
      });
    }

    const appeals = await getFromDb(appealKey(interaction.guildId), []);
    if (appeals.some((entry) => entry.userId === interaction.user.id
      && entry.caseId === caseId && entry.status === 'open')) {
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [warningEmbed('Appeal Already Submitted', 'You already have an open appeal for this case.')],
      });
    }

    const appealId = `${Date.now().toString(36)}${interaction.user.id.slice(-4)}`;
    const appeal = {
      id: appealId,
      guildId: interaction.guildId,
      userId: interaction.user.id,
      caseId,
      reason,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    await setInDb(appealKey(interaction.guildId), [...appeals, appeal]);

    const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) {
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [warningEmbed('Channel Unavailable', 'The configured appeal channel is unavailable.')],
      });
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`appeal_review:accept:${appealId}`)
        .setLabel('Accept')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`appeal_review:deny:${appealId}`)
        .setLabel('Deny')
        .setStyle(ButtonStyle.Danger),
    );

    await channel.send({
      embeds: [createEmbed({
        title: 'Punishment Appeal',
        description: [
          `**Appeal ID:** \`${appealId}\``,
          `**Case:** #${caseId}`,
          `**Member:** ${interaction.user} (\`${interaction.user.id}\`)`,
          `**Punishment:** ${punishment.action}`,
          `**Reason:** ${punishment.reason || 'No reason provided'}`,
          `**Appeal:** ${reason}`,
          '**Status:** Open',
        ].join('\n'),
        color: 'warning',
      })],
      components: [row],
    });

    await InteractionHelper.safeEditReply(interaction, {
      embeds: [successEmbed('Appeal Submitted', `Your appeal was submitted for review (ID \`${appealId}\`).`)],
    });
  },
};
