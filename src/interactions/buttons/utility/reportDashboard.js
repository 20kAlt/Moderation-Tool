import {
  ChannelSelectMenuBuilder,
  ChannelType,
  LabelBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { setLogChannel } from '../../../services/loggingService.js';
import { patchGuildConfig } from '../../../services/config/guildConfig.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { buildReportDashboard } from '../../../commands/Utility/modules/report_dashboard.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

async function refresh(interaction, client) {
  const view = await buildReportDashboard(interaction, client);
  await interaction.editReply({ embeds: [view.embed], components: view.components });
}

export default [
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
    name: 'report_dash_category',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, { content: 'Manage Server permission required.', ephemeral: true });
      }
      const actionInput = new TextInputBuilder().setCustomId('action').setLabel('Action: add or remove').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('add');
      const categoryInput = new TextInputBuilder().setCustomId('category').setLabel('Category').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('Cheating');
      const modal = new ModalBuilder()
        .setCustomId('report_dash_category_modal')
        .setTitle('Manage Report Categories')
        .addLabelComponents(
          new LabelBuilder().setLabel('Action').setTextInputComponent(actionInput),
          new LabelBuilder().setLabel('Category').setTextInputComponent(categoryInput),
        );
      await interaction.showModal(modal);
      const submitted = await interaction.awaitModalSubmit({
        time: 120000,
        filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
          && modalInteraction.customId === 'report_dash_category_modal',
      }).catch(() => null);
      if (!submitted) return;
      const action = submitted.fields.getTextInputValue('action').trim().toLowerCase();
      const category = submitted.fields.getTextInputValue('category').trim().slice(0, 40);
      if (!['add', 'remove'].includes(action) || !category) {
        await submitted.reply({ content: 'Use action `add` or `remove` and provide a category.', ephemeral: true });
        return;
      }
      const config = await getGuildConfig(client, interaction.guildId);
      const categories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
      const next = action === 'add'
        ? [...new Set([...categories, category])]
        : categories.filter((entry) => entry.toLowerCase() !== category.toLowerCase());
      await patchGuildConfig(client, interaction.guildId, { reportCategories: next });
      await submitted.deferUpdate();
      await refresh(submitted, client);
    },
  },
];
