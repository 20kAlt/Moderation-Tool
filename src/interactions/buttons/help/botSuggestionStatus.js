import { MessageFlags } from 'discord.js';
import { isBotOwner } from '../../../config/bot.js';
import { createSuggestionStatusRow, SUGGESTION_STATUSES, updateSuggestionStatusEmbed } from '../../../services/suggestionService.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { BUG_REPORT_CHANNEL_ID } from '../../modals/help/bugReport.js';

function isAuthorizedBotOwner(interaction, client) {
  const applicationOwner = client.application?.owner;
  return isBotOwner(interaction.user.id)
    || applicationOwner?.id === interaction.user.id
    || applicationOwner?.ownerId === interaction.user.id;
}

export default {
  name: 'botsuggestion_status',
  async execute(interaction, client, args) {
    const status = args[0];
    if (!SUGGESTION_STATUSES[status]) {
      return InteractionHelper.safeReply(interaction, { content: 'Invalid suggestion status.', flags: MessageFlags.Ephemeral });
    }
    if (!isAuthorizedBotOwner(interaction, client)) {
      return InteractionHelper.safeReply(interaction, { content: 'Only the bot owner can update suggestion status.', flags: MessageFlags.Ephemeral });
    }
    if (interaction.channelId !== BUG_REPORT_CHANNEL_ID) {
      return InteractionHelper.safeReply(interaction, { content: 'Suggestions can only be updated in the bot-owner review channel.', flags: MessageFlags.Ephemeral });
    }
    const sourceEmbed = interaction.message.embeds[0];
    if (sourceEmbed?.title !== 'Bot Suggestion') {
      return InteractionHelper.safeReply(interaction, { content: 'This message is not a bot suggestion.', flags: MessageFlags.Ephemeral });
    }

    const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    if (!deferred) return;
    await interaction.message.edit({
      embeds: [updateSuggestionStatusEmbed(sourceEmbed, status)],
      components: [createSuggestionStatusRow(status)],
    });

    const suggestedBy = sourceEmbed.fields?.find((field) => field.name === 'Suggested by')?.value ?? '';
    const submitterId = suggestedBy.match(/<@!?(\d+)>/)?.[1];
    if (submitterId && ['complete', 'rejected'].includes(status)) {
      const submitter = await client.users.fetch(submitterId).catch(() => null);
      await submitter?.send({
        content: `Your bot suggestion was marked **${SUGGESTION_STATUSES[status].label}** by the bot owner.`,
      }).catch(() => {});
    }
    await InteractionHelper.safeEditReply(interaction, {
      content: `Suggestion marked **${SUGGESTION_STATUSES[status].label}**.`,
    });
  },
};
