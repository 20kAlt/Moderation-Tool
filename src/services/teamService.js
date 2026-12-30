import { EmbedBuilder } from 'discord.js';
import { readFile } from 'node:fs/promises';

export const BOT_OWNER_USER_ID = '1334250269231550588';

export const TEAM_MEMBERS = [
  {
    id: BOT_OWNER_USER_ID,
    role: 'Bot Owner & Lead Developer',
    contribution: 'Created and maintains Moderation Tool, including its architecture, moderation systems, dashboards, and releases.',
    primary: true,
  },
];

export const TEAM_CONFIG_FILE = new URL('../../credits.json', import.meta.url);

async function loadConfiguredTeam() {
  try {
    const raw = JSON.parse(await readFile(TEAM_CONFIG_FILE, 'utf8'));
    if (Array.isArray(raw.contributors)) {
      for (const entry of raw.contributors) {
        if (entry?.id && !TEAM_MEMBERS.some((member) => member.id === String(entry.id))) {
          TEAM_MEMBERS.push({
            id: String(entry.id),
            role: String(entry.role ?? 'Contributor').slice(0, 80),
            contribution: String(entry.contribution ?? 'Contributed to Moderation Tool.').slice(0, 300),
            primary: false,
          });
        }
      }
    }
  } catch {
    return;
  }
}

export function addTeamMember({ id, role, contribution }) {
  const normalizedId = String(id ?? '').trim();
  if (!/^\d{17,20}$/.test(normalizedId)) {
    throw new Error('A valid Discord user ID is required.');
  }
  if (TEAM_MEMBERS.some((member) => member.id === normalizedId)) {
    throw new Error('That Discord user is already on the team.');
  }
  TEAM_MEMBERS.push({
    id: normalizedId,
    role: String(role ?? 'Contributor').trim().slice(0, 80),
    contribution: String(contribution ?? 'Contributed to Moderation Tool.').trim().slice(0, 300),
    primary: false,
  });
}

async function resolveMember(client, member) {
  const user = await client.users.fetch(member.id).catch(() => null);
  if (!user) {
    return {
      ...member,
      displayName: `Unknown User (${member.id})`,
      username: 'unknown',
      avatarURL: null,
    };
  }
  return {
    ...member,
    displayName: user.globalName || user.displayName || user.username,
    username: user.username,
    avatarURL: user.displayAvatarURL({ dynamic: true, size: 256 }),
  };
}

export async function buildTeamEmbeds(client) {
  await loadConfiguredTeam();
  const resolved = await Promise.all(TEAM_MEMBERS.map((member) => resolveMember(client, member)));
  const owner = resolved.find((member) => member.primary) ?? resolved[0];
  const contributors = resolved.filter((member) => !member.primary);

  const ownerEmbed = new EmbedBuilder()
    .setTitle('Meet the Team')
    .setDescription('The people behind Moderation Tool.')
    .setColor(0x5865F2)
    .addFields(
      { name: 'Bot Owner', value: `**${owner.displayName}**\n<@${owner.id}>`, inline: true },
      { name: 'Role', value: owner.role, inline: true },
      { name: 'Contribution', value: owner.contribution, inline: false },
    )
    .setTimestamp();
  if (owner.avatarURL) ownerEmbed.setThumbnail(owner.avatarURL);

  const contributorEmbed = new EmbedBuilder()
    .setTitle('Contributors & Friends')
    .setDescription(contributors.length
      ? contributors.map((member) =>
        `**${member.displayName}** — ${member.role}\n<@${member.id}>\n${member.contribution}`)
        .join('\n\n')
      : 'No additional contributors have been added yet.')
    .setColor(0x57F287)
    .setTimestamp();

  const rightsEmbed = new EmbedBuilder()
    .setTitle('Credits & Rights')
    .setDescription(
      'All rights reserved. This bot is owned by the bot owner shown above. '
      + 'Unauthorized copying, redistribution, or use of this bot’s original assets may result in a DMCA takedown notice and legal action, where applicable. '
      + 'Third-party assets remain the property of their respective owners and are subject to their applicable licenses.',
    )
    .setColor(0xED4245);

  return [ownerEmbed, contributorEmbed, rightsEmbed];
}
