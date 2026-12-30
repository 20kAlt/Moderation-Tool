import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';
import { getCommandPrefix } from '../config/bot.js';
import { isCommandEnabled } from './commandAccessService.js';
import { formatCategoryName, getCategoryIcon } from '../config/commands/commandCategories.js';
import { createBugReportButton } from './bugReportService.js';

function commandJson(command) {
  const raw = command?.data;
  return typeof raw?.toJSON === 'function' ? raw.toJSON() : raw;
}

function commandEntries(client) {
  return [...client.commands.values()]
    .map((command) => {
      const data = commandJson(command);
      if (!data?.name) return null;
      return {
        command,
        name: data.name,
        description: data.description || 'No description',
        category: command.category || 'Core',
        defaultMemberPermissions: data.default_member_permissions ?? null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function buildHelpHome(client, guildId) {
  const entries = commandEntries(client);
  const categories = new Map();
  for (const entry of entries) {
    const key = formatCategoryName(entry.category);
    categories.set(key, (categories.get(key) ?? 0) + 1);
  }
  const select = new StringSelectMenuBuilder()
    .setCustomId('help-category-select')
    .setPlaceholder('Choose a command category')
    .addOptions([
      new StringSelectMenuOptionBuilder()
        .setLabel('All Commands')
        .setDescription(`${entries.length} commands`)
        .setValue('help-all-commands')
        .setEmoji('📋'),
      ...[...categories.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) =>
      new StringSelectMenuOptionBuilder()
        .setLabel(name)
        .setDescription(`${count} command${count === 1 ? '' : 's'}`)
        .setValue(name)
        .setEmoji(getCategoryIcon(name)),
      ),
    ]);

  const embed = new EmbedBuilder()
    .setTitle(`📖 ${client?.user?.username || 'Bot'} Help`)
    .setDescription(
      `Browse **${entries.length}** commands. Prefix: \`${getCommandPrefix()}\` · Slash: \`/\``,
    )
    .setColor(0x5865F2)
    .addFields(
      {
        name: 'Finding Commands',
        value: [
          'Choose a category below, or select **All Commands**.',
          'Select a command to see usage, permissions, and subcommands.',
          'Use **Search** to find a command by name or description.',
        ].join('\n'),
        inline: false,
      },
      {
        name: 'Quick Start',
        value: '`/setup dashboard` · `/permissions check` · `/help command:<name>`',
        inline: false,
      },
    )
    .setTimestamp();

  const publicRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('help-quick-start').setLabel('Quick Start').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('help-search').setLabel('Search').setStyle(ButtonStyle.Primary),
    createBugReportButton(),
  );
  const adminRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('help-server-settings').setLabel('Server Settings').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('help-command-access').setLabel('Command Access').setStyle(ButtonStyle.Secondary),
  );
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(select),
      publicRow,
      adminRow,
    ],
  };
}

export async function buildHelpCategory(client, guildId, categoryName) {
  const entries = commandEntries(client).filter((entry) =>
    formatCategoryName(entry.category) === categoryName);
  const prefix = getCommandPrefix();
  const options = await Promise.all(entries.slice(0, 25).map(async (entry) => {
    const enabled = guildId ? await isCommandEnabled(client, guildId, entry.name) : true;
    return new StringSelectMenuOptionBuilder()
      .setLabel(entry.name)
      .setDescription(`${enabled ? '' : '[Disabled] '}${entry.description}`.slice(0, 100))
      .setValue(entry.name);
  }));
  const select = new StringSelectMenuBuilder()
    .setCustomId('help-command-select')
    .setPlaceholder('Choose a command for details')
    .addOptions(options.length ? options : [
      new StringSelectMenuOptionBuilder().setLabel('No commands').setValue('none'),
    ]);

  const embed = new EmbedBuilder()
    .setTitle(`${getCategoryIcon(categoryName)} ${categoryName} Commands`)
    .setDescription(`${entries.length} command${entries.length === 1 ? '' : 's'} in this category.`)
    .setColor(0x5865F2)
    .addFields({
      name: 'Commands',
      value: entries.slice(0, 25).map((entry) => `/${entry.name} · ${entry.description}`).join('\n').slice(0, 1024)
        || 'No commands found.',
      inline: false,
    })
    .setFooter({ text: `${prefix}prefix commands · /slash commands · Disabled commands are marked` });

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(select),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('help-back-to-main').setLabel('Categories').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('help-search').setLabel('Search').setStyle(ButtonStyle.Primary),
      ),
    ],
  };
}

export function buildHelpCommand(client, commandName) {
  const entry = commandEntries(client).find((item) => item.name === commandName);
  if (!entry) return null;
  const data = commandJson(entry.command);
  const options = data?.options ?? [];
  const usage = options.length
    ? options.map((option) => `<${option.name}>`).join(' ')
    : '';
  const subcommands = options
    .filter((option) => option.type === 1 || option.type === 2)
    .map((option) => option.name);
  const embed = new EmbedBuilder()
    .setTitle(`/${entry.name}`)
    .setDescription(entry.description)
    .setColor(0x5865F2)
    .addFields(
      { name: 'Category', value: formatCategoryName(entry.category), inline: true },
      { name: 'Slash Usage', value: `/${entry.name}${usage ? ` ${usage}` : ''}`, inline: false },
      { name: 'Prefix Usage', value: `${getCommandPrefix()}${entry.name}${usage ? ` ${usage}` : ''}`, inline: false },
      { name: 'Subcommands', value: subcommands.length ? subcommands.join(', ') : 'None', inline: false },
    )
    .setFooter({ text: `Category: ${formatCategoryName(entry.category)} · Use /setup dashboard for server configuration.` });
  return { embed, category: formatCategoryName(entry.category) };
}
