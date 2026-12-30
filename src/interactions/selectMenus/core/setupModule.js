import { InteractionHelper } from '../../../utils/interactionHelper.js';

const MODULE_COMMANDS = {
  automod: '/automod status',
  reports: '/report dashboard',
  appeals: '/appeal setchannel',
  tickets: '/ticket dashboard',
  logging: '/logging dashboard',
  welcome: '/welcome dashboard',
  verification: '/verification dashboard',
  leveling: '/level dashboard',
  economy: '/economy dashboard',
  reactionroles: '/reactroles dashboard',
};

export default {
  name: 'setup_module',
  async execute(interaction) {
    const module = interaction.values[0];
    const command = MODULE_COMMANDS[module];
    if (!command) {
      return InteractionHelper.safeReply(interaction, {
        content: 'That setup module is not available.',
        ephemeral: true,
      });
    }
    await InteractionHelper.safeReply(interaction, {
      content: `Run ${command} to configure this module.`,
      ephemeral: true,
    });
  },
};
