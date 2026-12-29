import {
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { normalizeReportCategories } from '../../../services/reportCategoryService.js';
import { getReportConversation, saveReportConversation } from '../../../services/reportConversationService.js';

export default {
  name: 'report_close',
  async execute(interaction, client, args) {
    const reportId = args[0];
    const conversation = await getReportConversation(interaction.guildId, reportId);
    if (!conversation) {
      return InteractionHelper.safeReply(interaction, {
        content: 'Report data could not be found.',
        ephemeral: true,
      });
    }

    const config = await getGuildConfig(client, interaction.guildId);
    const categories = normalizeReportCategories(config.reportCategories);
    const category = categories.find((entry) => entry.label === conversation.category);
    const hasCategoryRole = category?.staffRoleIds?.some((roleId) =>
      interaction.member?.roles?.cache?.has(roleId));
    const canClose = interaction.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild)
      || interaction.member?.permissions?.has?.(PermissionFlagsBits.ModerateMembers)
      || hasCategoryRole;
    if (!canClose) {
      return InteractionHelper.safeReply(interaction, {
        content: 'You do not have permission to close this report.',
        ephemeral: true,
      });
    }

    const actionInput = new TextInputBuilder()
      .setCustomId('action')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setPlaceholder('resolved')
      .setValue('resolved');
    const notesInput = new TextInputBuilder()
      .setCustomId('notes')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setPlaceholder('Final decision and staff notes');
    const modal = new ModalBuilder()
      .setCustomId(`report_close_modal:${reportId}`)
      .setTitle('Close Report')
      .addLabelComponents(
        new LabelBuilder().setLabel('Outcome (resolved or dismissed)').setTextInputComponent(actionInput),
        new LabelBuilder().setLabel('Staff Notes').setTextInputComponent(notesInput),
      );

    await interaction.showModal(modal);
    const submitted = await interaction.awaitModalSubmit({
      time: 120000,
      filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
        && modalInteraction.customId === `report_close_modal:${reportId}`,
    }).catch(() => null);
    if (!submitted) return;

    const outcome = submitted.fields.getTextInputValue('action').trim().toLowerCase();
    const notes = submitted.fields.getTextInputValue('notes').trim();
    if (!['resolved', 'dismissed'].includes(outcome)) {
      await submitted.reply({ content: 'Use `resolved` or `dismissed`.', ephemeral: true });
      return;
    }

    const channel = await interaction.guild.channels.fetch(conversation.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      await channel.setName(`closed-report-${reportId}`).catch(() => {});
      await channel.permissionOverwrites.edit(conversation.userId, {
        ViewChannel: false,
      }).catch(() => {});
      await channel.send({
        embeds: [new EmbedBuilder()
          .setTitle('Report Closed')
          .setDescription([
            `**Outcome:** ${outcome}`,
            `**Closed by:** ${interaction.user}`,
            `**Staff Notes:** ${notes}`,
          ].join('\n'))
          .setColor(outcome === 'resolved' ? 0x3BA55D : 0xED4245)],
      }).catch(() => {});
    }

    await saveReportConversation(interaction.guildId, reportId, {
      ...conversation,
      status: outcome,
      closedBy: interaction.user.id,
      closedAt: new Date().toISOString(),
      staffNotes: notes,
    });

    const reporter = await interaction.client.users.fetch(conversation.userId).catch(() => null);
    await reporter?.send({
      content: `Your report **${reportId}** was marked **${outcome}** by staff. Staff notes: ${notes}`,
    }).catch(() => {});
    await submitted.reply({
      content: `Report **${reportId}** was closed as **${outcome}**.`,
      ephemeral: true,
    });
  },
};
