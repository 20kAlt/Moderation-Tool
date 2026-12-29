import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';

export const SUGGESTION_STATUSES = {
  pending: { label: 'Pending', color: 0xE0A23B },
  planned: { label: 'Planned', color: 0x5865F2 },
  progress: { label: 'In Progress', color: 0x3498DB },
  complete: { label: 'Complete', color: 0x3BA55D },
  rejected: { label: 'Rejected', color: 0xED4245 },
};

export function createSuggestionStatusRow(status = 'pending') {
  const options = [
    ['pending', 'Pending', ButtonStyle.Secondary],
    ['planned', 'Planned', ButtonStyle.Primary],
    ['progress', 'In Progress', ButtonStyle.Primary],
    ['complete', 'Complete', ButtonStyle.Success],
    ['rejected', 'Rejected', ButtonStyle.Danger],
  ];
  return new ActionRowBuilder().addComponents(
    options.map(([value, label, style]) =>
      new ButtonBuilder()
        .setCustomId(`botsuggestion_status:${value}`)
        .setLabel(label)
        .setStyle(style)
        .setDisabled(status === value)),
  );
}

export function updateSuggestionStatusEmbed(sourceEmbed, status) {
  const embed = EmbedBuilder.from(sourceEmbed);
  const fields = embed.data.fields ?? [];
  const statusField = { name: 'Status', value: SUGGESTION_STATUSES[status].label, inline: true };
  const index = fields.findIndex((field) => field.name === 'Status');
  if (index === -1) fields.unshift(statusField);
  else fields[index] = statusField;
  return embed.setFields(fields).setColor(SUGGESTION_STATUSES[status].color);
}
