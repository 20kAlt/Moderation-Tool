import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import { getGuildConfig, patchGuildConfig } from './config/guildConfig.js';

function sanitizeName(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30) || 'user';
}

async function getReportsCategory(guild, config) {
  if (config.reportCategoryId) {
    const configured = await guild.channels.fetch(config.reportCategoryId).catch(() => null);
    if (configured?.type === ChannelType.GuildCategory) return configured;
  }
  const existing = guild.channels.cache.find((channel) =>
    channel.type === ChannelType.GuildCategory && channel.name.toLowerCase() === 'reports');
  if (existing) return existing;
  const created = await guild.channels.create({
    name: 'Reports',
    type: ChannelType.GuildCategory,
    permissionOverwrites: [{
      id: guild.id,
      deny: [PermissionFlagsBits.ViewChannel],
    }],
  });
  await patchGuildConfig(guild.client, guild.id, { reportCategoryId: created.id });
  return created;
}

export async function createPrivateReportChannel({
  guild,
  reporter,
  targetUser,
  category,
  reason,
  reportId,
}) {
  const config = await getGuildConfig(guild.client, guild.id);
  const parent = await getReportsCategory(guild, config);
  const roleIds = category.staffRoleIds ?? [];
  const roleOverwrites = roleIds.map((id) => ({
    id,
    allow: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.AttachFiles,
    ],
  }));
  const channel = await guild.channels.create({
    name: `report-${sanitizeName(category.id)}-${sanitizeName(reporter.username)}-${reportId}`,
    type: ChannelType.GuildText,
    parent: parent.id,
    topic: `Private report ${reportId} · ${category.label}`,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: reporter.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
        ],
      },
      {
        id: guild.members.me.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.ManageMessages,
        ],
      },
      ...roleOverwrites,
    ],
  });

  const staffMentions = roleIds.map((id) => `<@&${id}>`).join(' ');
  const embed = new EmbedBuilder()
    .setTitle('Private Report')
    .setDescription([
      `**Report ID:** \`${reportId}\``,
      `**Category:** ${category.label}`,
      `**Reported User:** ${targetUser.tag} (\`${targetUser.id}\`)`,
      `**Reporter:** ${reporter.tag} (\`${reporter.id}\`)`,
      `**Reason:** ${reason}`,
      '**Status:** Open',
    ].join('\n'))
    .setColor(0xED4245)
    .setTimestamp();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`report_close:${reportId}`)
      .setLabel('Close Report')
      .setStyle(ButtonStyle.Danger),
  );
  await channel.send({
    content: staffMentions || (guild.ownerId ? `<@${guild.ownerId}>` : ''),
    embeds: [embed],
    components: [row],
    allowedMentions: {
      parse: [],
      roles: roleIds,
      users: guild.ownerId && roleIds.length === 0 ? [guild.ownerId] : [],
    },
  });
  return channel;
}
