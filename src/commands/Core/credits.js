import { SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';
import { buildTeamEmbeds } from '../../services/teamService.js';
import { createEmbed } from '../../utils/embeds.js';

export default {
  data: new SlashCommandBuilder()
    .setName('credits')
    .setDescription('Shows bot ownership and asset rights information'),

  async execute(interaction, config, client) {
    try {
      await InteractionHelper.safeReply(interaction, {
        embeds: await buildTeamEmbeds(client),
      });
    } catch (error) {
      logger.error('Credits command error:', error);
      await InteractionHelper.safeReply(interaction, {
        embeds: [createEmbed({
          title: 'Team Credits Unavailable',
          description: 'Could not load the team profile.',
          color: 'error',
        })],
      }).catch(() => {});
    }
  },
};