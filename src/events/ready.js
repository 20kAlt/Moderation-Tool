import { Events } from "discord.js";
import { logger, startupLog } from "../utils/logger.js";
import config from "../config/application.js";
import { reconcileReactionRoleMessages } from "../services/reactionRoleService.js";
import { reconcileTicketPanels, reconcileVerificationPanels, reconcileReactionRolePanelHealth } from "../services/panelHealthService.js";
import { reconcileLevelRoles } from "../services/leveling/levelRoleSyncService.js";
import { initRiffyAfterReady } from "../services/music/riffySetup.js";
import { resumePolls } from "../services/pollService.js";
import { restoreAutoModEnabled } from "../services/autoModService.js";
import { reconcileReportPanel } from "../services/reportPanelService.js";
import { getGuildConfig } from "../services/config/guildConfig.js";

export default {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    try {
      client.user.setPresence(config.bot.presence);

      startupLog(`Ready! Logged in as ${client.user.tag}`);
      startupLog(`Serving ${client.guilds.cache.size} guild(s)`);
      startupLog(`Loaded ${client.commands.size} commands`);

      if (client.config?.features?.music) {
        initRiffyAfterReady(client);
      }

      await resumePolls(client);

      let guildConfigsRestored = 0;
      for (const guild of client.guilds.cache.values()) {
        try {
          await getGuildConfig(client, guild.id);
          guildConfigsRestored += 1;
        } catch (error) {
          logger.error(`Failed to restore guild configuration for guild ${guild.id}:`, error);
        }
      }
      startupLog(`Guild configuration restored for ${guildConfigsRestored} guild(s)`);

      let autoModRestored = 0;
      for (const guild of client.guilds.cache.values()) {
        try {
          await restoreAutoModEnabled(client, guild.id);
          autoModRestored += 1;
        } catch (error) {
          logger.error(`Failed to restore auto-mod state for guild ${guild.id}:`, error);
        }
      }
      startupLog(`Auto-mod state restored for ${autoModRestored} guild(s)`);

      let reportPanelsRestored = 0;
      for (const guild of client.guilds.cache.values()) {
        const result = await reconcileReportPanel(client, guild);
        if (result.status === 'healthy' || result.status === 'reposted') {
          reportPanelsRestored += 1;
        }
      }
      startupLog(`Report panels restored for ${reportPanelsRestored} guild(s)`);

      const reconciliationSummary = await reconcileReactionRoleMessages(client);
      startupLog(
        `Reaction role reconciliation: scanned ${reconciliationSummary.scannedMessages}, removed ${reconciliationSummary.removedMessages}, errors ${reconciliationSummary.errors}`
      );

      const ticketPanelSummary = await reconcileTicketPanels(client);
      startupLog(
        `Ticket panel health: scanned ${ticketPanelSummary.scannedGuilds} guilds, healthy ${ticketPanelSummary.healthyPanels}, deleted ${ticketPanelSummary.deletedPanels}, missing channel ${ticketPanelSummary.missingChannels}, recovered ${ticketPanelSummary.recoveredIds}, errors ${ticketPanelSummary.errors}`
      );

      const verificationPanelSummary = await reconcileVerificationPanels(client);
      startupLog(
        `Verification panel health: scanned ${verificationPanelSummary.scannedGuilds} guilds, healthy ${verificationPanelSummary.healthyPanels}, deleted ${verificationPanelSummary.deletedPanels}, missing channel ${verificationPanelSummary.missingChannels}, recovered ${verificationPanelSummary.recoveredIds}, errors ${verificationPanelSummary.errors}`
      );

      const reactionRolePanelSummary = await reconcileReactionRolePanelHealth(client);
      startupLog(
        `Reaction role panel health: scanned ${reactionRolePanelSummary.scannedPanels} panels, healthy ${reactionRolePanelSummary.healthyPanels}, deleted ${reactionRolePanelSummary.deletedPanels}, missing channel ${reactionRolePanelSummary.missingChannels}, recovered ${reactionRolePanelSummary.recoveredIds}, errors ${reactionRolePanelSummary.errors}`
      );

      const levelRoleSummary = await reconcileLevelRoles(client);
      startupLog(
        `Level role sync: scanned ${levelRoleSummary.scannedGuilds} guilds, pruned ${levelRoleSummary.prunedRewardEntries} stale rewards, re-awarded ${levelRoleSummary.rolesReAwarded} roles, errors ${levelRoleSummary.errors}`
      );
    } catch (error) {
      logger.error("Error in ready event:", error);
    }
  },
};