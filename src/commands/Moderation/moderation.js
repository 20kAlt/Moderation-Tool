import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import dashboard from './modules/mod_dashboard.js';

export default {
  data: new SlashCommandBuilder()
    .setName('moderation')
    .setDescription('Open moderation setup and configuration tools')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('dashboard')
        .setDescription('Open the moderation setup dashboard')),
  category: 'Moderation',

  async execute(interaction, config, client) {
    await dashboard.execute(interaction, config, client);
  },
};
