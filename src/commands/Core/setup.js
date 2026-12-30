import {
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ActionRowBuilder,
  EmbedBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { restoreAutoModEnabled } from '../../services/autoModService.js';
import { reconcileReportPanel } from '../../services/reportPanelService.js';
import { reconcileTicketPanels, reconcileVerificationPanels, reconcileReactionRolePanelHealth } from '../../services/panelHealthService.js';
import { reconcileLevelRoles } from '../../services/leveling/levelRoleSyncService.js';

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

function permissionEmbed(guild) {
  const me = guild.members.me;
  const channel = guild.channels.cache.find((entry) => entry.isTextBased?.());
  const channelPermissions = channel?.permissionsFor?.(me);
  const checks = [
    ['View Channel', me?.permissions?.has(PermissionFlagsBits.ViewChannel)],
    ['Send Messages', channelPermissions?.has(PermissionFlagsBits.SendMessages)],
    ['Embed Links', channelPermissions?.has(PermissionFlagsBits.EmbedLinks)],
    ['Manage Messages', channelPermissions?.has(PermissionFlagsBits.ManageMessages)],
    ['Moderate Members', me?.permissions?.has(PermissionFlagsBits.ModerateMembers)],
    ['Manage Channels', me?.permissions?.has(PermissionFlagsBits.ManageChannels)],
    ['Manage Roles', me?.permissions?.has(PermissionFlagsBits.ManageRoles)],
    ['Move Members', me?.permissions?.has(PermissionFlagsBits.MoveMembers)],
  ];
  return new EmbedBuilder()
    .setTitle('Bot Permission Health')
    .setDescription(`Permission check for **${guild.name}**.`)
    .setColor(checks.every(([, ok]) => ok) ? 0x57F287 : 0xED4245)
    .addFields({
      name: 'Results',
      value: checks.map(([name, ok]) => `${ok ? '✅' : '❌'} ${name}`).join('\n'),
      inline: false,
    })
    .setFooter({ text: 'Channel-specific deny overrides can still block a permission.' });
}

export default {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Open the server setup hub and permission/restore tools')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand.setName('dashboard').setDescription('Open the setup hub'))
    .addSubcommand((subcommand) =>
      subcommand.setName('permissions').setDescription('Check bot permissions'))
    .addSubcommand((subcommand) =>
      subcommand.setName('restore').setDescription('Restore saved guild configuration and panels')),
  category: 'Core',

  async execute(interaction, config, client) {
    const subcommand = interaction.options.getSubcommand();
    if (!await InteractionHelper.safeDefer(interaction, { ephemeral: true })) return;

    if (subcommand === 'permissions') {
      await InteractionHelper.safeEditReply(interaction, {
        embeds: [permissionEmbed(interaction.guild)],
      });
      return;
    }

    if (subcommand === 'restore') {
      await getGuildConfig(client, interaction.guildId);
      await restoreAutoModEnabled(client, interaction.guildId);
      await reconcileReportPanel(client, interaction.guild);
      await reconcileTicketPanels(client);
      await reconcileVerificationPanels(client);
      await reconcileReactionRolePanelHealth(client);
      await reconcileLevelRoles(client);
      await InteractionHelper.safeEditReply(interaction, {
        embeds: [new EmbedBuilder()
          .setTitle('Guild Configuration Restored')
          .setDescription('Saved guild configuration was loaded and panels/roles were reconciled.')
          .setColor(0x57F287)],
      });
      return;
    }

    const guildConfig = await getGuildConfig(client, interaction.guildId);
    const moduleStatus = [
      ['Auto-mod', guildConfig.autoMod?.enabled ? 'Enabled' : 'Disabled'],
      ['Reports', guildConfig.logging?.channels?.reports ? 'Configured' : 'Not configured'],
      ['Appeals', guildConfig.appeals?.channelId ? 'Configured' : 'Not configured'],
      ['Tickets', guildConfig.ticketPanelChannelId ? 'Configured' : 'Not configured'],
      ['Welcome', guildConfig.welcomeChannel ? 'Configured' : 'Not configured'],
      ['Verification', guildConfig.verification?.enabled ? 'Enabled' : 'Disabled'],
      ['Leveling', guildConfig.leveling?.enabled ? 'Enabled' : 'Disabled'],
    ];
    const select = new StringSelectMenuBuilder()
      .setCustomId('setup_module')
      .setPlaceholder('Select a module to configure...')
      .addOptions(
        Object.entries(MODULE_COMMANDS).map(([value, command]) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(value.charAt(0).toUpperCase() + value.slice(1))
            .setDescription(`Open ${command}`)
            .setValue(value)),
      );
    await InteractionHelper.safeEditReply(interaction, {
      embeds: [new EmbedBuilder()
        .setTitle('Server Setup Hub')
        .setDescription('Select a module to open its existing dashboard/configuration command.')
        .addFields({ name: 'Current Status', value: moduleStatus.map(([name, status]) => `**${name}:** ${status}`).join('\n') })
        .setColor(0x5865F2)],
      components: [new ActionRowBuilder().addComponents(select)],
    });
  },
};
