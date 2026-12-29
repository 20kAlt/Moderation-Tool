import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from 'discord.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { getReportConversation } from '../../../services/reportConversationService.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';

const ACTION_LABELS = {
  claim: 'Claimed',
  resolve: 'Resolved',
  dismiss: 'Dismissed',
};

function replaceStatus(embed, status) {
  if (!embed) return null;
  const copy = { ...embed };
  if (typeof copy.description === 'string') {
    copy.description = copy.description.replace(
      /> \*\*Status:\*\*[^\n]*(?=\n|$)/,
      `> **Status:** ${status}`,
    );
  }
  return copy;
}

export default {
  name: 'report_review',
  async execute(interaction, client, args) {
    const [action, reportId] = args;
    if (!ACTION_LABELS[action] || !reportId) {
      return InteractionHelper.safeReply(interaction, {
        content: 'This report action is invalid.',
        ephemeral: true,
      });
    }

    const member = interaction.member;
    const config = await getGuildConfig(client, interaction.guildId);
    const rawCategories = config.reportCategories ?? ['Cheating', 'Harassment', 'Spam', 'Other'];
    const categories = rawCategories.map((entry) => typeof entry === 'string'
      ? { id: entry.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: entry, staffRoleIds: [] }
      : entry);
    const categoryLabel = interaction.message.embeds[0]?.description?.match(/\*\*Category:\*\* ([^\n]+)/)?.[1];
    const category = categories.find((entry) => entry.label === categoryLabel);
    const hasCategoryRole = category?.staffRoleIds?.some((roleId) =>
      member?.roles?.cache?.has(roleId));
    const canReview = member?.permissions?.has?.(PermissionFlagsBits.ManageGuild)
      || member?.permissions?.has?.(PermissionFlagsBits.ModerateMembers)
      || hasCategoryRole;
    if (!canReview) {
      return InteractionHelper.safeReply(interaction, {
        content: 'You need Manage Server or Moderate Members permission to review reports.',
        ephemeral: true,
      });
    }

    await interaction.deferUpdate();
    const conversation = await getReportConversation(interaction.guildId, reportId);

    const status = action === 'claim'
      ? `Claimed by ${interaction.user}`
      : `${ACTION_LABELS[action]} by ${interaction.user}`;
    const embed = replaceStatus(interaction.message.embeds[0]?.toJSON(), status);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`report_review:claim:${reportId}`)
        .setLabel(action === 'claim' ? 'Claimed' : 'Claim')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(action !== 'claim'),
      new ButtonBuilder()
        .setCustomId(`report_review:resolve:${reportId}`)
        .setLabel('Resolve')
        .setStyle(ButtonStyle.Success)
        .setDisabled(action !== 'resolve'),
      new ButtonBuilder()
        .setCustomId(`report_review:dismiss:${reportId}`)
        .setLabel('Dismiss')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(action !== 'dismiss'),
    );

    await interaction.editReply({
      embeds: embed ? [embed] : interaction.message.embeds,
      components: [row],
    });

    if (conversation?.userId) {
      const user = await interaction.client.users.fetch(conversation.userId).catch(() => null);
      await user?.send({
        content: `Your report **${reportId}** was ${status.toLowerCase()} by a staff member.`,
      }).catch(() => {});
    }
  },
};
