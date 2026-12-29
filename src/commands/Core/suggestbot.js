import { EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createSuggestionStatusRow } from '../../services/suggestionService.js';
import { BUG_REPORT_CHANNEL_ID } from '../../interactions/modals/help/bugReport.js';

export default {
  data: new SlashCommandBuilder()
    .setName('suggestbot')
    .setDescription('Suggest a new feature or improvement for the bot')
    .setDMPermission(false)
    .addStringOption((option) =>
      option
        .setName('category')
        .setDescription('Suggestion category')
        .setRequired(true)
        .addChoices(
          { name: 'New Feature', value: 'New Feature' },
          { name: 'Improvement', value: 'Improvement' },
          { name: 'Fun/Community', value: 'Fun/Community' },
          { name: 'Moderation', value: 'Moderation' },
          { name: 'Other', value: 'Other' },
        ))
    .addStringOption((option) =>
      option
        .setName('suggestion')
        .setDescription('Describe your suggestion')
        .setRequired(true)
        .setMaxLength(1800))
    .addStringOption((option) =>
      option
        .setName('proof')
        .setDescription('Optional link or example')
        .setRequired(false)
        .setMaxLength(1000)),
  category: 'Core',

  async execute(interaction, config, client) {
    if (!await InteractionHelper.safeDefer(interaction, { ephemeral: true })) return;
    const suggestion = interaction.options.getString('suggestion').trim();
    const category = interaction.options.getString('category');
    const proof = interaction.options.getString('proof')?.trim() || 'Not provided';
    const channel = await client.channels.fetch(BUG_REPORT_CHANNEL_ID).catch(() => null);
    if (!channel?.isTextBased()) {
      await InteractionHelper.safeEditReply(interaction, {
        content: 'The bot suggestion review channel is unavailable. Please try again later.',
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setTitle('Bot Suggestion')
      .setDescription(suggestion)
      .setColor(0xE0A23B)
      .addFields(
        { name: 'Status', value: 'Pending', inline: true },
        { name: 'Category', value: category, inline: true },
        { name: 'Server', value: `${interaction.guild.name}\n\`${interaction.guildId}\``, inline: true },
        { name: 'Suggested by', value: `<@${interaction.user.id}> (\`${interaction.user.id}\`)`, inline: true },
        { name: 'Proof/Example', value: proof, inline: false },
      )
      .setTimestamp();

    await channel.send({
      embeds: [embed],
      components: [createSuggestionStatusRow()],
      allowedMentions: { parse: [] },
    });
    await InteractionHelper.safeEditReply(interaction, {
      content: 'Your bot suggestion was sent to the bot owner for review. Thank you!',
    });
  },
};
