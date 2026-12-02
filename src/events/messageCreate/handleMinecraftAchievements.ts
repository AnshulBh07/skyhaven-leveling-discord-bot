import { ChannelType, Client, Message } from "discord.js";
import { resolveMinecraftConfig } from "../../commands/moderation/subcommands/minecraft";
import { getCachedGuildConfig } from "../../utils/configCache";
import { generateSeraphinaAchievementComment } from "../../utils/LLMUtils/generateSeraphinaAchievementComment";
import {
  isDuplicateAchievementMessage,
  parseMinecraftAchievement,
  tryReserveAchievementCooldown,
} from "../../utils/minecraftBridgeUtils";

const execute = async (client: Client, message: Message) => {
  try {
    const guild = message.guild;
    const channel = message.channel;

    if (!guild || !channel || channel.type !== ChannelType.GuildText) return;

    // Never process Seraphina's own messages
    if (client.user && message.author.id === client.user.id) return;

    // Achievements must originate from the configured bridge bot (not humans, not webhooks)
    if (!message.author.bot || message.webhookId) return;

    const guildConfig = await getCachedGuildConfig(guild.id);
    if (!guildConfig) return;

    const mcConfig = resolveMinecraftConfig(guildConfig.minecraftConfig);

    if (!mcConfig.enabled || !mcConfig.achievementCommentaryEnabled) return;
    if (!mcConfig.channelID || channel.id !== mcConfig.channelID) return;
    if (!mcConfig.bridgeBotID || message.author.id !== mcConfig.bridgeBotID)
      return;

    const achievement = parseMinecraftAchievement(
      message,
      client.user?.username
    );
    if (!achievement) return;

    if (isDuplicateAchievementMessage(message.id)) return;

    const reservation = tryReserveAchievementCooldown(
      guild.id,
      achievement.normalizedPlayerName,
      mcConfig.globalCooldownSeconds,
      mcConfig.perPlayerCooldownSeconds,
      mcConfig.achievementCommentaryProbability
    );

    if (!reservation.allowed) return;

    const comment = await generateSeraphinaAchievementComment(
      guildConfig.moodConfig.seraphinaMood,
      achievement.playerName,
      achievement.achievementTitle,
      achievement.achievementType
    );

    if (!comment) {
      reservation.rollback();
      return;
    }

    try {
      await channel.send({ content: comment });
    } catch (sendErr) {
      reservation.rollback();
      throw sendErr;
    }
  } catch (err) {
    console.error("Error in Minecraft achievement commentary handler :", err);
  }
};

export default execute;
