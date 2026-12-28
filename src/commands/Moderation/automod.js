import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import {
  getAutoModConfig,
  patchAutoModConfig,
  setAutoModEnabled,
  REQUIRED_AUTO_MOD_IMMUNITY_USER_ID,
} from '../../services/autoModService.js';

export default {
  data: new SlashCommandBuilder()
    .setName('automod')
    .setDescription('Configure advanced automatic message moderation')
    .addSubcommand((subcommand) =>
      subcommand
        .setName('status')
        .setDescription('Show the current auto-mod configuration'))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('enable')
        .setDescription('Enable advanced auto-mod'))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('disable')
        .setDescription('Disable advanced auto-mod'))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('immunity')
        .setDescription('Manage auto-mod immune users')
        .addStringOption((option) =>
          option
            .setName('action')
            .setDescription('Add or remove immunity')
            .setRequired(true)
            .addChoices(
              { name: 'Add', value: 'add' },
              { name: 'Remove', value: 'remove' },
            ))
        .addUserOption((option) =>
          option.setName('user').setDescription('User to update').setRequired(true)))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('set')
        .setDescription('Change auto-mod thresholds')
        .addIntegerOption((option) =>
          option.setName('spam_messages').setDescription('Messages in the spam window').setMinValue(2).setMaxValue(20))
        .addIntegerOption((option) =>
          option.setName('spam_seconds').setDescription('Spam tracking window in seconds').setMinValue(2).setMaxValue(120))
        .addIntegerOption((option) =>
          option.setName('repeat_messages').setDescription('Repeated identical messages to trigger').setMinValue(2).setMaxValue(10))
        .addIntegerOption((option) =>
          option.setName('mentions').setDescription('Mentions in one message to trigger').setMinValue(2).setMaxValue(50))
        .addIntegerOption((option) =>
          option.setName('caps_percent').setDescription('Maximum allowed uppercase percentage').setMinValue(10).setMaxValue(100)))
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  category: 'Moderation',

  async execute(interaction, config, client) {
    if (!await InteractionHelper.safeDefer(interaction, { ephemeral: true })) {
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'enable' || subcommand === 'disable') {
      const enabled = subcommand === 'enable';
      await setAutoModEnabled(client, interaction.guildId, enabled);
      await InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Auto-mod Updated', `Advanced auto-mod has been **${enabled ? 'enabled' : 'disabled'}**.`)],
      });
      return;
    }

    if (subcommand === 'immunity') {
      const action = interaction.options.getString('action');
      const user = interaction.options.getUser('user');
      const current = await getAutoModConfig(client, interaction.guildId);
      const immuneUserIds = new Set(current.immuneUserIds);

      if (action === 'remove' && user.id === REQUIRED_AUTO_MOD_IMMUNITY_USER_ID) {
        await InteractionHelper.safeEditReply(interaction, {
          embeds: [successEmbed('Immunity Protected', `<@${REQUIRED_AUTO_MOD_IMMUNITY_USER_ID}> cannot lose required auto-mod immunity.`)],
        });
        return;
      }

      if (action === 'add') {
        immuneUserIds.add(user.id);
      } else {
        immuneUserIds.delete(user.id);
      }

      await patchAutoModConfig(client, interaction.guildId, { immuneUserIds: [...immuneUserIds] });
      await InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
          'Auto-mod Immunity Updated',
          `${user} ${action === 'add' ? 'is now immune to' : 'is no longer immune to'} advanced auto-mod.`,
        )],
      });
      return;
    }

    if (subcommand === 'set') {
      const patch = {};
      const spamMessages = interaction.options.getInteger('spam_messages');
      const spamSeconds = interaction.options.getInteger('spam_seconds');
      const repeatMessages = interaction.options.getInteger('repeat_messages');
      const mentions = interaction.options.getInteger('mentions');
      const capsPercent = interaction.options.getInteger('caps_percent');

      if (spamMessages !== null || spamSeconds !== null) {
        patch.spam = {};
        if (spamMessages !== null) patch.spam.maxMessages = spamMessages;
        if (spamSeconds !== null) patch.spam.windowSeconds = spamSeconds;
      }
      if (repeatMessages !== null) patch.repeated = { maxRepeats: repeatMessages };
      if (mentions !== null) patch.mentions = { maxMentions: mentions };
      if (capsPercent !== null) patch.caps = { maxPercent: capsPercent };

      await patchAutoModConfig(client, interaction.guildId, patch);
      await InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Auto-mod Updated', 'The requested advanced auto-mod thresholds have been saved.')],
      });
      return;
    }

    const current = await getAutoModConfig(client, interaction.guildId);
    await InteractionHelper.safeEditReply(interaction, {
      embeds: [createEmbed({
        title: 'Advanced Auto-mod Status',
        description: [
          `**Enabled:** ${current.enabled ? 'Yes' : 'No'}`,
          `**Spam:** ${current.spam.enabled ? `${current.spam.maxMessages} messages/${current.spam.windowSeconds}s` : 'Off'}`,
          `**Repeated:** ${current.repeated.enabled ? `${current.repeated.maxRepeats} repeats/${current.repeated.windowSeconds}s` : 'Off'}`,
          `**Mentions:** ${current.mentions.enabled ? `${current.mentions.maxMentions} per message` : 'Off'}`,
          `**Caps:** ${current.caps.enabled ? `${current.caps.maxPercent}% over ${current.caps.minCharacters} characters` : 'Off'}`,
          `**Invites:** ${current.invites.enabled ? 'On' : 'Off'}`,
          `**Immune Users:** ${current.immuneUserIds.map((id) => `<@${id}>`).join(', ') || 'None'}`,
        ].join('\n'),
        color: current.enabled ? 'success' : 'primary',
      })],
    });
  },
};
