import {
  LabelBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { setAutoModEnabled } from '../../../services/autoModService.js';
import { setLogChannel } from '../../../services/loggingService.js';
import { patchGuildConfig } from '../../../services/config/guildConfig.js';
import { buildModerationDashboard } from '../../../commands/Moderation/modules/mod_dashboard.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

function extractChannelId(value) {
  const mention = String(value).match(/<#(\d+)>/);
  if (mention) return mention[1];
  const id = String(value).trim();
  return /^\d{17,20}$/.test(id) ? id : null;
}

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
      }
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

      const channelInput = new TextInputBuilder()
        .setCustomId('channel_id')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setPlaceholder('Channel ID or #channel mention');

      const modal = new ModalBuilder()
        .setCustomId(`mod_dash_modal:${destination}`)
        .setTitle(destination === 'reports' ? 'Set Report Channel' : 'Set Appeal Channel')
        .addLabelComponents(
          new LabelBuilder()
            .setLabel('Channel')
            .setTextInputComponent(channelInput),
        );

      await interaction.showModal(modal);
      const submitted = await interaction.awaitModalSubmit({
        time: 120000,
        filter: (modalInteraction) => modalInteraction.user.id === interaction.user.id
          && modalInteraction.customId === `mod_dash_modal:${destination}`,
      }).catch(() => null);
      if (!submitted) return;

      const channelId = extractChannelId(submitted.fields.getTextInputValue('channel_id'));
      if (!channelId) {
        await submitted.reply({ content: 'Please provide a valid channel ID or #channel mention.', ephemeral: true });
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
        await patchGuildConfig(client, interaction.guildId, { appeals: { channelId } });
      }

      await submitted.deferUpdate();
      await refresh(submitted, client);
    },
  },
];
