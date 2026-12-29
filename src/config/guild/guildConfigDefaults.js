import { BotConfig, getCommandPrefix } from '../bot.js';
import { DEFAULT_GUILD_CONFIG } from '../../utils/constants.js';

/**
 * Single source of truth for guild config default values.
 * Used by the guild config service and database read path.
 */
export const GUILD_CONFIG_DEFAULTS = {
    ...DEFAULT_GUILD_CONFIG,
    prefix: getCommandPrefix(),
    welcomeMessage: BotConfig.welcome?.defaultWelcomeMessage || 'Welcome {user} to {server}!',
    dmOnClose: true,
    disabledCommands: {},
    disabledCategories: {},
    wordBlocker: {
        enabled: true,
        words: [],
    },
    ticketTypes: [],
    autoMod: {
        enabled: false,
        strictnessVersion: 1,
        immuneUserIds: ['1500364510412673114'],
        spam: { enabled: true, maxMessages: 5, windowSeconds: 8, action: 'delete' },
        repeated: { enabled: true, maxRepeats: 3, windowSeconds: 15, action: 'delete' },
        mentions: { enabled: true, maxMentions: 5, action: 'delete' },
        caps: { enabled: true, minCharacters: 12, maxPercent: 70, action: 'delete' },
        invites: { enabled: true, action: 'delete' },
    },
    appeals: {
        enabled: true,
        channelId: null,
    },
    reportCategories: [
        { id: 'cheating', label: 'Cheating', staffRoleIds: [] },
        { id: 'harassment', label: 'Harassment', staffRoleIds: [] },
        { id: 'spam', label: 'Spam', staffRoleIds: [] },
        { id: 'other', label: 'Other', staffRoleIds: [] },
    ],
    sessionBoard: {
        enabled: false,
        apiKey: null,
        token: null,
        boardId: null,
        channelId: null,
        autoUpdate: false,
        messageId: null,
    },
};
