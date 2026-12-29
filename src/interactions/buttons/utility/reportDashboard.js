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
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
} from 'discord.js';
import { setLogChannel } from '../../../services/loggingService.js';
import { patchGuildConfig } from '../../../services/config/guildConfig.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { buildReportDashboard, buildReportCategoryMenu } from '../../../commands/Utility/modules/report_dashboard.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import report from '../../../commands/Utility/modules/report.js';

async function refresh(interaction, client) {
  const view = await buildReportDashboard(interaction, client);
  await interaction.editReply({ embeds: [view.embed], components: view.components });
}

async function buildReportPanel(client, guildId, config) {
  const rawCategories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
  const categories = rawCategories.map((entry) => typeof entry === 'string'
    ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry }
    : entry);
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

export default [
  {
    name: 'report_panel',
    async execute(interaction, client, args) {
      const categoryId = args[0];
      const config = await getGuildConfig(client, interaction.guildId);
      const rawCategories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
      const categories = rawCategories.map((entry) => typeof entry === 'string'
        ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry }
        : entry);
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
      submitted.options = {
        getUser: () => targetUser,
        getString: (name) => name === 'reason' ? reason : name === 'category' ? category.label : null,
      };
      await report.execute(submitted, config, client);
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
      const config = await getGuildConfig(client, interaction.guildId);
      const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
      if (channel?.isTextBased()) {
        const panel = await buildReportPanel(client, interaction.guildId, config);
        await channel.send({ embeds: [panel.embed], components: panel.components }).catch(() => {});
      }
      await submitted.deferUpdate();
      await refresh(submitted, client);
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
      const rawCategories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
      const categories = rawCategories.map((entry) => typeof entry === 'string'
        ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry, staffRoleIds: [] }
        : entry);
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
      const rawCategories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
      const categories = rawCategories.map((entry) => typeof entry === 'string'
        ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry, staffRoleIds: [] }
        : entry);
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
