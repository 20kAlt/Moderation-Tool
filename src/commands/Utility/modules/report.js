import { createEmbed } from '../../../utils/embeds.js';
import { getGuildConfig } from '../../../services/config/guildConfig.js';
import { logEvent, EVENT_TYPES, resolveLogChannel } from '../../../services/loggingService.js';
import { formatLogLine, resolveUserAuthor } from '../../../utils/logging/logEmbeds.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';
import { logger } from '../../../utils/logger.js';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { randomUUID } from 'crypto';
import {
    runReporterChannelConversation,
    runReporterConversation,
    saveReportConversation,
} from '../../../services/reportConversationService.js';

export default {
    async execute(interaction, config, client, options = {}) {
        const deferSuccess = options.alreadyDeferred
            ? true
            : await InteractionHelper.safeDefer(interaction, { ephemeral: true });
        if (!deferSuccess) {
            logger.warn('Report interaction defer failed', { userId: interaction.user.id, guildId: interaction.guildId });
            return;
        }

        const targetUser = interaction.options.getUser('user');
        const reason = interaction.options.getString('reason');
        const category = interaction.options.getString('category')?.trim() || 'Other';
        const guildId = interaction.guildId;

        const guildConfig = await getGuildConfig(client, guildId);
        const reportChannelId = resolveLogChannel(guildConfig, 'reports');

        if (!reportChannelId) {
            return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'The report channel has not been set up. Ask a moderator to use `/logging dashboard` or `/logging channel`.' });
        }

        const ownerMention = interaction.guild.ownerId
            ? `<@${interaction.guild.ownerId}> New report!`
            : 'New report!';

        const reportId = options.reportId ?? randomUUID().slice(0, 8);
        const privateChannel = options.privateChannel ?? null;
        const reviewRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`report_review:claim:${reportId}`)
                .setLabel('Claim')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`report_review:resolve:${reportId}`)
                .setLabel('Resolve')
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`report_review:dismiss:${reportId}`)
                .setLabel('Dismiss')
                .setStyle(ButtonStyle.Secondary),
        );

        const reportMessage = privateChannel
            ? null
            : await logEvent({
                client,
                guildId,
                eventType: EVENT_TYPES.REPORT_FILE,
                content: ownerMention,
                components: [reviewRow],
                data: {
                    title: 'User Report',
                    lines: [
                        formatLogLine('Report ID', `\`${reportId}\``),
                        formatLogLine('Status', 'Open'),
                        formatLogLine('Category', category),
                        formatLogLine('Reported User', `${targetUser.tag} (\`${targetUser.id}\`)`),
                        formatLogLine('Reported By', `${interaction.user.tag} (\`${interaction.user.id}\`)`),
                        formatLogLine('Channel', interaction.channel.toString()),
                    ],
                    blockFields: [{ name: 'Reason', value: reason }],
                    author: await resolveUserAuthor(client, targetUser.id),
                    thumbnail: targetUser.displayAvatarURL(),
                },
            });

        if (privateChannel) {
          await saveReportConversation(guildId, reportId, {
            reportId,
            userId: interaction.user.id,
            targetUserId: targetUser.id,
            category,
            originalReason: reason,
            responses: [],
            completed: false,
            channelId: privateChannel.id,
            reportChannelId: reportMessage?.channelId ?? null,
            reportMessageId: reportMessage?.id ?? null,
          });
        }

        void (async () => {
          const conversation = privateChannel
            ? await runReporterChannelConversation({
              channel: privateChannel,
              user: interaction.user,
              guild: interaction.guild,
              reportId,
              category,
              targetUser,
              reason,
            })
            : await runReporterConversation({
              user: interaction.user,
              guild: interaction.guild,
              reportId,
              category,
              targetUser,
              reason,
            });
          if (!conversation.delivered) {
            await saveReportConversation(guildId, reportId, {
              reportId,
              userId: interaction.user.id,
              targetUserId: targetUser.id,
              category,
              originalReason: reason,
              responses: [],
              completed: false,
              fallback: conversation.fallback,
            });
          }

          if (conversation.delivered && conversation.responses.length > 0) {
            const currentEmbed = reportMessage?.embeds?.[0];
            if (currentEmbed) {
              const responseLines = conversation.responses
                .map((entry) => `**${entry.question}:** ${entry.answer}`)
                .join('\n\n');
              const embed = currentEmbed.toJSON();
              embed.description = `${embed.description ?? ''}\n\n**Channel Conversation:**\n${responseLines}`.slice(0, 4096);
              await reportMessage.edit({ embeds: [embed] }).catch(() => {});
            }
          }

          if (conversation.completed && reportMessage?.channel) {
            await reportMessage.channel.send({
              content: interaction.guild.ownerId
                ? `<@${interaction.guild.ownerId}> Report ${reportId} channel conversation complete.`
                : `Report ${reportId} channel conversation complete.`,
              allowedMentions: {
                parse: [],
                users: interaction.guild.ownerId ? [interaction.guild.ownerId] : [],
              },
            }).catch(() => {});
          }
        })();

        const openReportEmbed = createEmbed({
            title: 'Player Report',
            description: 'Select a category to report a player/user. A private report channel will be created for evidence and details.',
        });
        if (privateChannel && options.alreadyDeferred) {
            await interaction.followUp({
                embeds: [openReportEmbed],
                ephemeral: true,
            }).catch(() => {});
        } else {
            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: 'Report Submitted',
                    description: `Your report against **${targetUser.tag}** was filed. The bot will DM you if available for an automated evidence/details conversation. Otherwise staff will review the original report.`,
                })],
            });
        }

        logger.info('Report submitted', {
            userId: interaction.user.id,
            reportedUserId: targetUser.id,
            guildId,
            reasonLength: reason.length,
        });
    },
};
