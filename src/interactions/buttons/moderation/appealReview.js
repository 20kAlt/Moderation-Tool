import { PermissionFlagsBits } from 'discord.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { getFromDb, setInDb } from '../../../utils/database.js';
import { logger } from '../../../utils/logger.js';

const appealKey = (guildId) => `moderation_appeals_${guildId}`;

async function reverseAcceptedPunishment(interaction, appeal, punishment) {
  if (punishment.action === 'Member Banned') {
    try {
      await interaction.guild.members.unban(
        appeal.userId,
        `Appeal ${appeal.id} accepted by ${interaction.user.tag}`,
      );
      return { status: 'reversed', label: 'Ban removed' };
    } catch (error) {
      if (error?.code === 10026) {
        return { status: 'already_reversed', label: 'User was not currently banned' };
      }
      throw error;
    }
  }

  if (punishment.action === 'Member Timed Out') {
    const member = await interaction.guild.members.fetch(appeal.userId).catch(() => null);
    if (!member) {
      return { status: 'not_applicable', label: 'Member is not currently in the server' };
    }
    if (!member.isCommunicationDisabled()) {
      return { status: 'already_reversed', label: 'Timeout was not currently active' };
    }
    await member.timeout(null, `Appeal ${appeal.id} accepted by ${interaction.user.tag}`);
    return { status: 'reversed', label: 'Timeout removed' };
  }

  return { status: 'not_applicable', label: 'This punishment does not have an automatic reversal' };
}

export default {
  name: 'appeal_review',
  async execute(interaction, client, args) {
    const [action, appealId] = args;
    if (!['accept', 'deny'].includes(action) || !appealId) {
      return InteractionHelper.safeReply(interaction, {
        content: 'This appeal action is invalid.',
        ephemeral: true,
      });
    }

    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)
      && !interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return InteractionHelper.safeReply(interaction, {
        content: 'You need Manage Server or Moderate Members permission to review appeals.',
        ephemeral: true,
      });
    }

    await interaction.deferUpdate();
    const appeals = await getFromDb(appealKey(interaction.guildId), []);
    const appeal = appeals.find((entry) => entry.id === appealId);
    if (!appeal) {
      await interaction.followUp({ content: 'That appeal could not be found.', ephemeral: true });
      return;
    }
    if (appeal.status !== 'open') {
      await interaction.followUp({ content: 'That appeal has already been reviewed.', ephemeral: true });
      return;
    }

    const status = action === 'accept' ? 'accepted' : 'denied';
    let reversal = null;
    if (action === 'accept') {
      const cases = await getFromDb(`moderation_cases_list_${interaction.guildId}`, []);
      const punishment = cases.find((entry) => Number(entry.caseId) === Number(appeal.caseId)
        && entry.targetUserId === appeal.userId);
      if (punishment) {
        try {
          reversal = await reverseAcceptedPunishment(interaction, appeal, punishment);
        } catch (error) {
          reversal = { status: 'failed', label: 'Automatic reversal failed', error: error.message };
          logger.error(`Failed to reverse punishment for accepted appeal ${appeal.id}:`, error);
        }
      } else {
        reversal = { status: 'failed', label: 'Original moderation case could not be found' };
      }
    }

    const storedStatus = reversal?.status === 'failed' ? 'accepted (reversal failed)' : status;
    const updated = appeals.map((entry) => entry.id === appealId
      ? {
        ...entry,
        status: storedStatus,
        reversal,
        reviewedBy: interaction.user.id,
        reviewedAt: new Date().toISOString(),
      }
      : entry);
    await setInDb(appealKey(interaction.guildId), updated);

    const embed = interaction.message.embeds[0]?.toJSON();
    if (embed) {
      embed.description = embed.description.replace(
        /\*\*Status:\*\*[^\n]*/,
        `**Status:** ${storedStatus} by ${interaction.user}`,
      );
      if (reversal) {
        embed.description += `\n**Reversal:** ${reversal.label}`;
        if (reversal.error) {
          embed.description += `\n**Error:** ${reversal.error}`;
        }
      }
    }

    await interaction.editReply({
      embeds: embed ? [embed] : interaction.message.embeds,
      components: [],
    });

    const member = await interaction.guild.members.fetch(appeal.userId).catch(() => null);
    if (member) {
      await member.send({
        content: `Your appeal for case #${appeal.caseId} in **${interaction.guild.name}** was ${storedStatus} by a staff member.${reversal ? ` Reversal: ${reversal.label}.` : ''}`,
      }).catch(() => {});
    } else if (action === 'accept') {
      const user = await interaction.client.users.fetch(appeal.userId).catch(() => null);
      await user?.send({
        content: `Your appeal for case #${appeal.caseId} in **${interaction.guild.name}** was ${storedStatus} by a staff member.${reversal ? ` Reversal: ${reversal.label}.` : ''}`,
      }).catch(() => {});
    }
  },
};
