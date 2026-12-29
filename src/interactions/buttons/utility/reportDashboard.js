import {
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { setLogChannel } from '../../../services/loggingService.js';
import { patchGuildConfig } from '../../../services/config/guildConfig.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { buildReportDashboard, buildReportCategoryMenu } from '../../../commands/Utility/modules/report_dashboard.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import report from '../../../commands/Utility/modules/report.js';
import { sendReportPanel } from '../../../services/reportPanelService.js';
import { createPrivateReportChannel } from '../../../services/privateReportService.js';
import { normalizeReportCategories } from '../../../services/reportCategoryService.js';
import { randomUUID } from 'crypto';
import { getReportConversation, saveReportConversation } from '../../../services/reportConversationService.js';

async function refresh(interaction, client) {
  const view = await buildReportDashboard(interaction, client);
  await interaction.editReply({ embeds: [view.embed], components: view.components });
}


export default [
  {
    name: 'report_close',
    async execute(interaction, client, args) {
      const reportId = args[0];
      const conversation = await getReportConversation(interaction.guildId, reportId);
      if (!conversation) {
        return InteractionHelper.safeReply(interaction, { content: 'Report data could not be found.', ephemeral: true });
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
        return InteractionHelper.safeReply(interaction, { content: 'You do not have permission to close this report.', ephemeral: true });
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

      if (conversation.reportChannelId && conversation.reportMessageId) {
        const reportChannel = await interaction.guild.channels.fetch(conversation.reportChannelId).catch(() => null);
        const reportMessage = await reportChannel?.messages?.fetch(conversation.reportMessageId).catch(() => null);
        if (reportMessage?.embeds?.[0]) {
          const embed = reportMessage.embeds[0].toJSON();
          embed.description = embed.description?.replace(
            /> \*\*Status:\*\*[^\n]*(?=\n|$)/,
            `> **Status:** ${outcome} by ${interaction.user}`,
          ) ?? embed.description;
          await reportMessage.edit({ embeds: [embed] }).catch(() => {});
        }
      }

      const reporter = await interaction.client.users.fetch(conversation.userId).catch(() => null);
      await reporter?.send({
        content: `Your report **${reportId}** was marked **${outcome}** by staff. Staff notes: ${notes}`,
      }).catch(() => {});
      await submitted.reply({ content: `Report **${reportId}** was closed as **${outcome}**.`, ephemeral: true });
    },
  },
  {
    name: 'report_panel',
    async execute(interaction, client, args) {
      const categoryId = args[0];
      const config = await getGuildConfig(client, interaction.guildId);
      const categories = normalizeReportCategories(config.reportCategories);
      const category = categories.find((entry) => entry.id === categoryId);
      if (!category) {
        return InteractionHelper.safeReply(interaction, { content: 'That report category is no longer available.', ephemeral: true });
      }

      const userInput = new TextInputBuilder()
        .setCustomId('user_id')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setPlaceholder('Discord user ID');
      const reasonInput = new TextInputBuilder()
        .setCustomId('reason')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
        .setPlaceholder('Describe what happened')
        .setMaxLength(500);
      const modal = new ModalBuilder()
        .setCustomId(`report_panel_modal:${categoryId}`)
        .setTitle(`Report ${category.label.slice(0, 35)}`)
        .addLabelComponents(
          new LabelBuilder().setLabel('User ID').setTextInputComponent(userInput),
          new LabelBuilder().setLabel('Reason').setTextInputComponent(reasonInput),
        );
      await interaction.showModal(modal);
      const submitted = await interaction.awaitModalSubmit({
        time: 120000,
        filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
          && modalInteraction.customId === `report_panel_modal:${categoryId}`,
      }).catch(() => null);
      if (!submitted) return;
      const userId = submitted.fields.getTextInputValue('user_id').trim();
      const reason = submitted.fields.getTextInputValue('reason').trim();
      const targetUser = await client.users.fetch(userId).catch(() => null);
      if (!targetUser) {
        await submitted.reply({ content: 'That Discord user ID could not be found.', ephemeral: true });
        return;
      }
      const reportId = randomUUID().slice(0, 8);
      const privateChannel = await createPrivateReportChannel({
        guild: interaction.guild,
        reporter: interaction.user,
        targetUser,
        category,
        reason,
        reportId,
      }).catch((error) => {
        InteractionHelper.safeReply(submitted, { content: error.message, ephemeral: true });
        return null;
      });
      if (!privateChannel) return;
      await submitted.deferUpdate();
      submitted.options = {
        getUser: () => targetUser,
        getString: (name) => name === 'reason' ? reason : name === 'category' ? category.label : null,
      };
      await report.execute(submitted, config, client, {
        reportId,
        privateChannel,
        skipDM: true,
        alreadyDeferred: true,
      });
    },
  },
  {
    name: 'report_dash_refresh',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      await interaction.deferUpdate();
      await refresh(interaction, client);
    },
  },
  {
    name: 'report_dash_channel',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('channel')
        .setPlaceholder('Select the report channel')
        .setMinValues(1)
        .setMaxValues(1)
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
      const modal = new ModalBuilder()
        .setCustomId('report_dash_channel_modal')
        .setTitle('Set Report Channel')
        .addLabelComponents(new LabelBuilder().setLabel('Channel').setChannelSelectMenuComponent(channelSelect));
      await interaction.showModal(modal);
      const submitted = await interaction.awaitModalSubmit({
        time: 120000,
        filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
          && modalInteraction.customId === 'report_dash_channel_modal',
      }).catch(() => null);
      if (!submitted) return;
      const channelId = submitted.fields.getSelectedChannels('channel').first()?.id;
      if (!channelId) {
        await submitted.reply({ content: 'Select a text channel.', ephemeral: true });
        return;
      }
      await setLogChannel(client, interaction.guildId, 'reports', channelId);
      await submitted.deferUpdate();
      await refresh(submitted, client);
    },
  },
  {
    name: 'report_dash_send',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      await interaction.deferUpdate();
      const config = await getGuildConfig(client, interaction.guildId);
      try {
        await sendReportPanel(client, interaction.guild, config);
        await interaction.followUp({ content: 'The player-report panel was sent to the configured report channel.', ephemeral: true });
      } catch (error) {
        await interaction.followUp({ content: error.message, ephemeral: true });
      }
      await refresh(interaction, client);
    },
  },
  {
    name: 'report_dash_category',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      await interaction.deferUpdate();
      const view = await buildReportCategoryMenu(interaction, client);
      await interaction.editReply({ embeds: [view.embed], components: view.components });
    },
  },
  {
    name: 'report_cat_back',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      await interaction.deferUpdate();
      await refresh(interaction, client);
    },
  },
  {
    name: 'report_cat_add',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      const categoryInput = new TextInputBuilder()
        .setCustomId('category')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setPlaceholder('Cheating');
      const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId('staff_roles')
        .setPlaceholder('Select staff roles')
        .setMinValues(1)
        .setMaxValues(10);
      const modal = new ModalBuilder()
        .setCustomId('report_dash_category_modal:add')
        .setTitle('Add Report Category')
        .addLabelComponents(
          new LabelBuilder().setLabel('Category').setTextInputComponent(categoryInput),
          new LabelBuilder().setLabel('Staff Roles').setRoleSelectMenuComponent(roleSelect),
        );
      await interaction.showModal(modal);
      const submitted = await interaction.awaitModalSubmit({
        time: 120000,
        filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
          && modalInteraction.customId === 'report_dash_category_modal:add',
      }).catch(() => null);
      if (!submitted) return;
      const category = submitted.fields.getTextInputValue('category').trim().slice(0, 40);
      const staffRoleIds = [...submitted.fields.getSelectedRoles('staff_roles').values()].map((role) => role.id);
      if (!category || staffRoleIds.length === 0) {
        await submitted.reply({ content: 'Provide a category and select at least one staff role.', ephemeral: true });
        return;
      }
      const config = await getGuildConfig(client, interaction.guildId);
      const categories = normalizeReportCategories(config.reportCategories);
      if (categories.length >= 5) {
        await submitted.reply({ content: 'A maximum of 5 report categories is supported.', ephemeral: true });
        return;
      }
      const id = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `category-${Date.now()}`;
      await patchGuildConfig(client, interaction.guildId, {
        reportCategories: [...categories, { id, label: category, staffRoleIds }],
      });
      await submitted.deferUpdate();
      const view = await buildReportCategoryMenu(submitted, client);
      await submitted.editReply({ embeds: [view.embed], components: view.components });
    },
  },
  {
    name: 'report_cat_edit',
    async execute(interaction, client, args) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      const categoryId = args[0];
      const config = await getGuildConfig(client, interaction.guildId);
      const categories = normalizeReportCategories(config.reportCategories);
      const current = categories.find((entry) => entry.id === categoryId);
      if (!current) return;

      const actionInput = new TextInputBuilder()
        .setCustomId('action')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setPlaceholder('edit')
        .setValue('edit');
      const categoryInput = new TextInputBuilder()
        .setCustomId('category')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setValue(current.label);
      const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId('staff_roles')
        .setPlaceholder('Select staff roles')
        .setMinValues(1)
        .setMaxValues(10);
      const modal = new ModalBuilder()
        .setCustomId(`report_dash_category_modal:edit:${categoryId}`)
        .setTitle('Edit Report Category')
        .addLabelComponents(
          new LabelBuilder().setLabel('Action (edit or remove)').setTextInputComponent(actionInput),
          new LabelBuilder().setLabel('Category Label').setTextInputComponent(categoryInput),
          new LabelBuilder().setLabel('Staff Roles').setRoleSelectMenuComponent(roleSelect),
        );
      await interaction.showModal(modal);
      const submitted = await interaction.awaitModalSubmit({
        time: 120000,
        filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
          && modalInteraction.customId === `report_dash_category_modal:edit:${categoryId}`,
      }).catch(() => null);
      if (!submitted) return;
      const action = submitted.fields.getTextInputValue('action').trim().toLowerCase();
      const label = submitted.fields.getTextInputValue('category').trim().slice(0, 40);
      const staffRoleIds = [...submitted.fields.getSelectedRoles('staff_roles').values()].map((role) => role.id);
      if (!['edit', 'remove'].includes(action)) {
        await submitted.reply({ content: 'Use `edit` or `remove`.', ephemeral: true });
        return;
      }
      let next = categories;
      if (action === 'remove') {
        next = categories.filter((entry) => entry.id !== categoryId);
      } else {
        if (!label || staffRoleIds.length === 0) {
          await submitted.reply({ content: 'Provide a label and select at least one staff role.', ephemeral: true });
          return;
        }
        next = categories.map((entry) => entry.id === categoryId
          ? { ...entry, label, staffRoleIds }
          : entry);
      }
      await patchGuildConfig(client, interaction.guildId, { reportCategories: next });
      await submitted.deferUpdate();
      const view = await buildReportCategoryMenu(submitted, client);
      await submitted.editReply({ embeds: [view.embed], components: view.components });
    },
  },
];
