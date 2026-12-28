import {
  ChannelSelectMenuBuilder,
  ChannelType,
  LabelBuilder,
  ModalBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import { setAutoModEnabled } from '../../../services/autoModService.js';
import { setLogChannel } from '../../../services/loggingService.js';
import { patchGuildConfig } from '../../../services/config/guildConfig.js';
import { buildModerationDashboard } from '../../../commands/Moderation/modules/mod_dashboard.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

async function refresh(interaction, client) {
  const view = await buildModerationDashboard(interaction, client);
  await interaction.editReply({
    embeds: [view.embed],
    components: view.components,
  });
}

export default [
  {
    name: 'mod_dash_toggle',
    async execute(interaction, client, args) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, {
          content: 'You need Manage Server permission.',
          ephemeral: true,
        });
      }
      if (args[0] === 'automod') {
        await interaction.deferUpdate();
        const guildConfig = await import('../../../services/config/guildConfig.js')
          .then((module) => module.getGuildConfig(client, interaction.guildId));
        await setAutoModEnabled(client, interaction.guildId, guildConfig.autoMod?.enabled !== true);
        await refresh(interaction, client);
        return;
      }
      if (args[0] === 'appeals') {
        await interaction.deferUpdate();
        const guildConfig = await import('../../../services/config/guildConfig.js')
          .then((module) => module.getGuildConfig(client, interaction.guildId));
        await patchGuildConfig(client, interaction.guildId, {
          appeals: { enabled: guildConfig.appeals?.enabled === false },
        });
        await refresh(interaction, client);
      }
    },
  },
  {
    name: 'mod_dash_refresh',
    async execute(interaction, client) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, {
          content: 'You need Manage Server permission.',
          ephemeral: true,
        });
      }
      await interaction.deferUpdate();
      await refresh(interaction, client);
    },
  },
  {
    name: 'mod_dash_channel',
    async execute(interaction, client, args) {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return InteractionHelper.safeReply(interaction, {
          content: 'You need Manage Server permission.',
          ephemeral: true,
        });
      }

      const destination = args[0];
      if (!['reports', 'appeals'].includes(destination)) return;

      const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId('channel')
        .setPlaceholder('Select a text channel')
        .setMinValues(1)
        .setMaxValues(1)
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);

      const modal = new ModalBuilder()
        .setCustomId(`mod_dash_modal:${destination}`)
        .setTitle(destination === 'reports' ? 'Set Report Channel' : 'Set Appeal Channel')
        .addLabelComponents(
          new LabelBuilder()
            .setLabel('Channel')
            .setChannelSelectMenuComponent(channelSelect),
        );

      await interaction.showModal(modal);
      const submitted = await interaction.awaitModalSubmit({
        time: 120000,
        filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
          && modalInteraction.customId === `mod_dash_modal:${destination}`,
      }).catch(() => null);
      if (!submitted) return;

      const channelId = submitted.fields.getSelectedChannels('channel').first()?.id;
      if (!channelId) {
        await submitted.reply({ content: 'Please select a text channel.', ephemeral: true });
        return;
      }

      const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) {
        await submitted.reply({ content: 'That channel could not be found or is not text-based.', ephemeral: true });
        return;
      }

      if (destination === 'reports') {
        await setLogChannel(client, interaction.guildId, 'reports', channelId);
      } else {
        await patchGuildConfig(client, interaction.guildId, {
          appeals: { enabled: true, channelId },
        });
      }

      await submitted.deferUpdate();
      await refresh(submitted, client);
    },
  },
];
