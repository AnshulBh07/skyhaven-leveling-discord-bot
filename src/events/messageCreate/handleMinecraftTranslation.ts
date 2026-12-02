import { ChannelType, Client, Message } from "discord.js";
import { resolveMinecraftConfig } from "../../commands/moderation/subcommands/minecraft";
import { getCachedGuildConfig } from "../../utils/configCache";
import { translateMinecraftMessage } from "../../utils/LLMUtils/translateMinecraftMessage";
import { resolveMinecraftTranslationMessage } from "../../utils/minecraftBridgeUtils";

const execute = async (client: Client, message: Message) => {
  try {
    const guild = message.guild;
    const channel = message.channel;
    const guildId = message.guildId ?? guild?.id;

    if (
      !guildId ||
      (message.guildId && guild?.id && message.guildId !== guild.id) ||
      !channel ||
      channel.type !== ChannelType.GuildText
    )
      return;

    // Never process Seraphina's own messages
    if (client.user && message.author.id === client.user.id) return;

    // Minecraft-only: ignore all normal Discord human users before config lookup
    if (!message.author.bot && !message.webhookId) return;

    // Fast path: skip bridge messages that cannot contain a tl! command
    if (!message.content || !/tl!/i.test(message.content)) return;

    const guildConfig = await getCachedGuildConfig(guildId);
    if (!guildConfig) return;

    const mcConfig = resolveMinecraftConfig(guildConfig.minecraftConfig);

    const resolved = resolveMinecraftTranslationMessage(
      message,
      mcConfig,
      client.user?.id,
      client.user?.username,
      guildConfig.serverID
    );

    if (!resolved) return;

    if (!resolved.valid) {
      await channel.send({
        content: resolved.usageMessage,
        allowedMentions: { parse: [] },
      });
      return;
    }

    const translated = await translateMinecraftMessage(
      resolved.targetLanguageCode,
      resolved.sourceText
    );

    await channel.send({
      content: translated,
      allowedMentions: { parse: [] },
    });
  } catch (err) {
    console.error("Error in Minecraft translation handler:", err);
  }
};

export default execute;
