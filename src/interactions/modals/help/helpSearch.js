import {
  ActionRowBuilder,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';

function commandJson(command) {
  const raw = command?.data;
  return typeof raw?.toJSON === 'function' ? raw.toJSON() : raw;
}

export default {
  name: 'help_search_modal',
  async execute(interaction, client) {
    const query = interaction.fields.getTextInputValue('query').trim().toLowerCase();
    const matches = [...client.commands.values()]
      .map((command) => {
        const data = commandJson(command);
        return data?.name ? {
          name: data.name,
          description: data.description || '',
          category: command.category || 'Core',
        } : null;
      })
      .filter(Boolean)
      .filter((entry) =>
        entry.name.toLowerCase().includes(query)
        || entry.description.toLowerCase().includes(query)
        || entry.category.toLowerCase().includes(query))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 25);

    if (!matches.length) {
      await InteractionHelper.safeReply(interaction, {
        content: `No commands matched **${query}**.`,
        ephemeral: true,
      });
      return;
    }

    const select = new StringSelectMenuBuilder()
      .setCustomId('help-command-select')
      .setPlaceholder('Choose a command for details')
      .addOptions(matches.map((entry) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(entry.name)
          .setDescription(entry.description.slice(0, 100))
          .setValue(entry.name)));
    await InteractionHelper.safeReply(interaction, {
      embeds: [new EmbedBuilder()
        .setTitle('Command Search Results')
        .setDescription(`${matches.length} match${matches.length === 1 ? '' : 'es'} for **${query}**.`)
        .setColor(0x5865F2)],
      components: [new ActionRowBuilder().addComponents(select)],
      ephemeral: true,
    });
  },
};
