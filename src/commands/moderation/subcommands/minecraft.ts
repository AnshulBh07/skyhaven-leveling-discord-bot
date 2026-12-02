import {
  ActionRowBuilder,
  ApplicationCommandOptionType,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from "discord.js";
import Config from "../../../models/configSchema";
import { getThumbnail } from "../../../utils/commonUtils";
import { getCachedGuildConfig } from "../../../utils/configCache";
import { IMinecraftConfig, ISubcommand } from "../../../utils/interfaces";

const SNOWFLAKE_REGEX = /^\d{17,20}$/;
const PANEL_TIMEOUT_MS = 5 * 60 * 1000;
const MODAL_TIMEOUT_MS = 2 * 60 * 1000;

export const DEFAULT_MINECRAFT_CONFIG: IMinecraftConfig = {
  enabled: false,
  channelID: "",
  webhookID: "",
  bridgeBotID: "",
  achievementCommentaryEnabled: false,
  achievementCommentaryProbability: 0.25,
  globalCooldownSeconds: 120,
  perPlayerCooldownSeconds: 600,
};

export interface ValidationResult<T> {
  valid: boolean;
  value?: T;
  error?: string;
}

export const resolveMinecraftConfig = (
  raw?: Partial<IMinecraftConfig> | null
): IMinecraftConfig => {
  if (!raw) {
    return { ...DEFAULT_MINECRAFT_CONFIG };
  }

  return {
    enabled:
      typeof raw.enabled === "boolean"
        ? raw.enabled
        : DEFAULT_MINECRAFT_CONFIG.enabled,
    channelID:
      typeof raw.channelID === "string"
        ? raw.channelID
        : DEFAULT_MINECRAFT_CONFIG.channelID,
    webhookID:
      typeof raw.webhookID === "string"
        ? raw.webhookID
        : DEFAULT_MINECRAFT_CONFIG.webhookID,
    bridgeBotID:
      typeof raw.bridgeBotID === "string"
        ? raw.bridgeBotID
        : DEFAULT_MINECRAFT_CONFIG.bridgeBotID,
    achievementCommentaryEnabled:
      typeof raw.achievementCommentaryEnabled === "boolean"
        ? raw.achievementCommentaryEnabled
        : DEFAULT_MINECRAFT_CONFIG.achievementCommentaryEnabled,
    achievementCommentaryProbability:
      typeof raw.achievementCommentaryProbability === "number" &&
      Number.isFinite(raw.achievementCommentaryProbability) &&
      raw.achievementCommentaryProbability >= 0 &&
      raw.achievementCommentaryProbability <= 1
        ? raw.achievementCommentaryProbability
        : DEFAULT_MINECRAFT_CONFIG.achievementCommentaryProbability,
    globalCooldownSeconds:
      typeof raw.globalCooldownSeconds === "number" &&
      Number.isFinite(raw.globalCooldownSeconds) &&
      raw.globalCooldownSeconds >= 0
        ? raw.globalCooldownSeconds
        : DEFAULT_MINECRAFT_CONFIG.globalCooldownSeconds,
    perPlayerCooldownSeconds:
      typeof raw.perPlayerCooldownSeconds === "number" &&
      Number.isFinite(raw.perPlayerCooldownSeconds) &&
      raw.perPlayerCooldownSeconds >= 0
        ? raw.perPlayerCooldownSeconds
        : DEFAULT_MINECRAFT_CONFIG.perPlayerCooldownSeconds,
  };
};

export const isBotAdmin = (
  guildConfig:
    | { moderationConfig?: { botAdminIDs?: string[] } }
    | null
    | undefined,
  userId: string
): boolean => {
  return Boolean(guildConfig?.moderationConfig?.botAdminIDs?.includes(userId));
};

export const isValidDiscordSnowflake = (value: string): boolean => {
  return typeof value === "string" && SNOWFLAKE_REGEX.test(value.trim());
};

export const validateMinecraftChannel = (
  channel: { id?: string; type?: ChannelType } | null | undefined
): ValidationResult<string> => {
  if (!channel || !channel.id || !isValidDiscordSnowflake(channel.id)) {
    return {
      valid: false,
      error: "Invalid Discord channel selected.",
    };
  }

  if (channel.type !== ChannelType.GuildText) {
    return {
      valid: false,
      error: "Minecraft channel must be a Discord guild text channel.",
    };
  }

  return { valid: true, value: channel.id };
};

export const validateMinecraftWebhookId = (
  raw: string
): ValidationResult<string> => {
  const trimmed = typeof raw === "string" ? raw.trim() : "";

  if (!trimmed.length) {
    return { valid: true, value: "" };
  }

  if (!isValidDiscordSnowflake(trimmed)) {
    return {
      valid: false,
      error:
        "Webhook ID must be a valid Discord Snowflake (17–20 digits). Do not paste a webhook URL or token.",
    };
  }

  return { valid: true, value: trimmed };
};

export const validateMinecraftBridgeBot = (
  user: { id?: string; bot?: boolean } | null | undefined,
  selfBotId?: string
): ValidationResult<string> => {
  if (!user || !user.id || !isValidDiscordSnowflake(user.id)) {
    return {
      valid: false,
      error: "Bridge bot ID must be a valid Discord Snowflake.",
    };
  }

  if (selfBotId && user.id === selfBotId) {
    return {
      valid: false,
      error: "Seraphina cannot be set as the Minecraft bridge bot.",
    };
  }

  if (!user.bot) {
    return {
      valid: false,
      error: "The selected bridge bot must be a Discord bot user.",
    };
  }

  return { valid: true, value: user.id };
};

export const validateMinecraftProbability = (
  raw: string | number
): ValidationResult<number> => {
  const str = typeof raw === "number" ? String(raw) : raw.trim();

  if (!str.length) {
    return {
      valid: false,
      error: "Commentary probability is required (number between 0 and 1).",
    };
  }

  const parsed = Number(str);

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    return {
      valid: false,
      error: "Commentary probability must be a number between 0 and 1.",
    };
  }

  return { valid: true, value: parsed };
};

export const validateCooldownSeconds = (
  raw: string | number,
  label = "Cooldown"
): ValidationResult<number> => {
  const str = typeof raw === "number" ? String(raw) : raw.trim();

  if (!str.length) {
    return {
      valid: false,
      error: `${label} is required (non-negative number of seconds).`,
    };
  }

  const parsed = Number(str);

  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      valid: false,
      error: `${label} must be a non-negative number of seconds.`,
    };
  }

  return { valid: true, value: parsed };
};

export const validateMinecraftSettingsInput = (input: {
  webhookID: string;
  probability: string | number;
  globalCooldownSeconds: string | number;
  perPlayerCooldownSeconds: string | number;
}): ValidationResult<{
  webhookID: string;
  achievementCommentaryProbability: number;
  globalCooldownSeconds: number;
  perPlayerCooldownSeconds: number;
}> => {
  const webhookRes = validateMinecraftWebhookId(input.webhookID);
  if (!webhookRes.valid) return { valid: false, error: webhookRes.error };

  const probRes = validateMinecraftProbability(input.probability);
  if (!probRes.valid) return { valid: false, error: probRes.error };

  const globalCdRes = validateCooldownSeconds(
    input.globalCooldownSeconds,
    "Global cooldown"
  );
  if (!globalCdRes.valid) return { valid: false, error: globalCdRes.error };

  const playerCdRes = validateCooldownSeconds(
    input.perPlayerCooldownSeconds,
    "Per-player cooldown"
  );
  if (!playerCdRes.valid) return { valid: false, error: playerCdRes.error };

  return {
    valid: true,
    value: {
      webhookID: webhookRes.value!,
      achievementCommentaryProbability: probRes.value!,
      globalCooldownSeconds: globalCdRes.value!,
      perPlayerCooldownSeconds: playerCdRes.value!,
    },
  };
};

export const updateMinecraftConfig = async (
  serverID: string,
  updates: Partial<IMinecraftConfig>
) => {
  const setFields: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(updates)) {
    if (value !== undefined) {
      setFields[`minecraftConfig.${key}`] = value;
    }
  }

  return await Config.findOneAndUpdate(
    { serverID: serverID },
    { $set: setFields },
    { new: true }
  );
};

const buildMinecraftEmbed = (guildName: string, mc: IMinecraftConfig) => {
  const pct = Math.round(mc.achievementCommentaryProbability * 10000) / 100;

  return new EmbedBuilder()
    .setTitle("🛠️ Minecraft Integration Configuration")
    .setColor(mc.enabled ? "Green" : "Orange")
    .setDescription(
      "Use the controls below to configure Seraphina's Minecraft channel integration. Only the numeric Webhook ID is stored — never paste webhook tokens."
    )
    .addFields(
      {
        name: "Integration Status",
        value: mc.enabled ? "✅ Enabled" : "❌ Disabled",
        inline: true,
      },
      {
        name: "Minecraft Channel",
        value: mc.channelID ? `<#${mc.channelID}>` : "Not set",
        inline: true,
      },
      {
        name: "Achievement Commentary",
        value: mc.achievementCommentaryEnabled ? "✅ Enabled" : "❌ Disabled",
        inline: true,
      },
      {
        name: "Chat Webhook ID",
        value: mc.webhookID ? `\`${mc.webhookID}\`` : "Not set",
        inline: true,
      },
      {
        name: "Bridge Bot User",
        value: mc.bridgeBotID
          ? `<@${mc.bridgeBotID}> (\`${mc.bridgeBotID}\`)`
          : "Not set",
        inline: true,
      },
      {
        name: "Commentary Probability",
        value: `${pct}% (\`${mc.achievementCommentaryProbability}\`)`,
        inline: true,
      },
      {
        name: "Global Cooldown",
        value: `${mc.globalCooldownSeconds}s`,
        inline: true,
      },
      {
        name: "Per-Player Cooldown",
        value: `${mc.perPlayerCooldownSeconds}s`,
        inline: true,
      }
    )
    .setFooter({
      text: `${guildName} Configuration`,
      iconURL: "attachment://thumbnail.png",
    })
    .setTimestamp();
};

const buildMinecraftComponents = (
  mc: IMinecraftConfig,
  disabled = false
) => {
  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId("mod_mc_channel")
    .setPlaceholder("Select Minecraft text channel")
    .setChannelTypes(ChannelType.GuildText)
    .setMinValues(1)
    .setMaxValues(1)
    .setDisabled(disabled);

  const botSelect = new UserSelectMenuBuilder()
    .setCustomId("mod_mc_bridge_bot")
    .setPlaceholder("Select Minecraft bridge bot user")
    .setMinValues(1)
    .setMaxValues(1)
    .setDisabled(disabled);

  const toggleEnabledBtn = new ButtonBuilder()
    .setCustomId("mod_mc_toggle_enabled")
    .setLabel(mc.enabled ? "Disable Integration" : "Enable Integration")
    .setStyle(mc.enabled ? ButtonStyle.Danger : ButtonStyle.Success)
    .setDisabled(disabled);

  const toggleAchievementsBtn = new ButtonBuilder()
    .setCustomId("mod_mc_toggle_achievements")
    .setLabel(
      mc.achievementCommentaryEnabled
        ? "Disable Achievements"
        : "Enable Achievements"
    )
    .setStyle(
      mc.achievementCommentaryEnabled
        ? ButtonStyle.Secondary
        : ButtonStyle.Success
    )
    .setDisabled(disabled);

  const editSettingsBtn = new ButtonBuilder()
    .setCustomId("mod_mc_edit_settings")
    .setLabel("Webhook & Limits")
    .setStyle(ButtonStyle.Primary)
    .setDisabled(disabled);

  const refreshBtn = new ButtonBuilder()
    .setCustomId("mod_mc_refresh")
    .setLabel("Refresh")
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(disabled);

  const channelRow =
    new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
      channelSelect
    );
  const botRow = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
    botSelect
  );
  const buttonRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    toggleEnabledBtn,
    toggleAchievementsBtn,
    editSettingsBtn,
    refreshBtn
  );

  return [channelRow, botRow, buttonRow];
};

const buildSettingsModal = (modalCustomId: string, mc: IMinecraftConfig) => {
  const modal = new ModalBuilder()
    .setCustomId(modalCustomId)
    .setTitle("Minecraft Webhook & Commentary Limits");

  const webhookInput = new TextInputBuilder()
    .setCustomId("webhook_id")
    .setLabel("Chat Webhook ID (leave blank to clear)")
    .setPlaceholder("123456789012345678")
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(30)
    .setValue(mc.webhookID || "");

  const probInput = new TextInputBuilder()
    .setCustomId("probability")
    .setLabel("Achievement Probability (0 to 1)")
    .setPlaceholder("0.25")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(10)
    .setValue(String(mc.achievementCommentaryProbability));

  const globalCooldownInput = new TextInputBuilder()
    .setCustomId("global_cooldown")
    .setLabel("Global Cooldown (seconds, >= 0)")
    .setPlaceholder("120")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(10)
    .setValue(String(mc.globalCooldownSeconds));

  const playerCooldownInput = new TextInputBuilder()
    .setCustomId("player_cooldown")
    .setLabel("Per-Player Cooldown (seconds, >= 0)")
    .setPlaceholder("600")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(10)
    .setValue(String(mc.perPlayerCooldownSeconds));

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(webhookInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(probInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(globalCooldownInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(playerCooldownInput)
  );

  return modal;
};

const init = async (): Promise<ISubcommand | undefined> => {
  try {
    return {
      isSubCommand: true,
      data: {
        name: "minecraft",
        description: "Configure Minecraft channel integration and commentary settings",
        type: ApplicationCommandOptionType.Subcommand,
        options: [],
      },

      callback: async (client, interaction) => {
        try {
          const guild = interaction.guild;

          if (!guild) {
            await interaction.editReply({
              content:
                "⚠️ Invalid command. Please check your input and try again.",
            });
            return;
          }

          const config = await Config.findOne({ serverID: guild.id });

          if (!config) {
            await interaction.editReply(
              "🔍 This server could not be identified. Check if the bot has access."
            );
            return;
          }

          if (!isBotAdmin(config, interaction.user.id)) {
            await interaction.editReply({
              content: "You don't have the permission to run this command",
            });
            return;
          }

          let currentMc = resolveMinecraftConfig(
            config.minecraftConfig as Partial<IMinecraftConfig> | undefined
          );
          const thumbnail = getThumbnail();

          const reply = await interaction.editReply({
            embeds: [buildMinecraftEmbed(guild.name, currentMc)],
            components: buildMinecraftComponents(currentMc),
            files: [thumbnail],
          });

          const collector = reply.createMessageComponentCollector({
            filter: (compInt) => compInt.user.id === interaction.user.id,
            time: PANEL_TIMEOUT_MS,
          });

          collector.on("collect", async (compInt) => {
            try {
              if (
                compInt.isButton() &&
                compInt.customId === "mod_mc_edit_settings"
              ) {
                const cachedConfig = await getCachedGuildConfig(guild.id);

                if (!cachedConfig || !isBotAdmin(cachedConfig, compInt.user.id)) {
                  if (compInt.isRepliable() && !compInt.replied && !compInt.deferred) {
                    await compInt.reply({
                      content: "❌ You don't have the permission to run this command.",
                      flags: "Ephemeral",
                    });
                  }
                  return;
                }

                currentMc = resolveMinecraftConfig(cachedConfig.minecraftConfig);

                const modalId = `mod_mc_settings_modal_${compInt.id}`;
                const modal = buildSettingsModal(modalId, currentMc);
                await compInt.showModal(modal);

                let modalSubmit;
                try {
                  modalSubmit = await compInt.awaitModalSubmit({
                    filter: (m) =>
                      m.customId === modalId && m.user.id === interaction.user.id,
                    time: MODAL_TIMEOUT_MS,
                  });
                } catch {
                  // Admin dismissed or modal timed out
                  return;
                }

                await modalSubmit.deferReply({ flags: "Ephemeral" });

                const latestConfig = await Config.findOne({
                  serverID: guild.id,
                });
                if (!latestConfig || !isBotAdmin(latestConfig, modalSubmit.user.id)) {
                  await modalSubmit.editReply({
                    content:
                      "❌ You don't have the permission to update this configuration.",
                  });
                  return;
                }

                const validation = validateMinecraftSettingsInput({
                  webhookID: modalSubmit.fields.getTextInputValue("webhook_id"),
                  probability:
                    modalSubmit.fields.getTextInputValue("probability"),
                  globalCooldownSeconds:
                    modalSubmit.fields.getTextInputValue("global_cooldown"),
                  perPlayerCooldownSeconds:
                    modalSubmit.fields.getTextInputValue("player_cooldown"),
                });

                if (!validation.valid || !validation.value) {
                  await modalSubmit.editReply({
                    content: `⚠️ ${validation.error}`,
                  });
                  return;
                }

                const updated = await updateMinecraftConfig(
                  guild.id,
                  validation.value
                );

                if (!updated) {
                  await modalSubmit.editReply({
                    content:
                      "🔍 This server could not be identified. Check if the bot has access.",
                  });
                  return;
                }

                currentMc = resolveMinecraftConfig(
                  updated.minecraftConfig as
                    | Partial<IMinecraftConfig>
                    | undefined
                );

                await interaction.editReply({
                  embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                  components: buildMinecraftComponents(currentMc),
                });

                await modalSubmit.editReply({
                  content:
                    "✅ Minecraft webhook ID and commentary limits have been updated.",
                });
                return;
              }

              const freshConfig = await Config.findOne({ serverID: guild.id });

              if (!freshConfig || !isBotAdmin(freshConfig, compInt.user.id)) {
                if (compInt.isRepliable() && !compInt.replied && !compInt.deferred) {
                  await compInt.reply({
                    content: "❌ You don't have the permission to run this command.",
                    flags: "Ephemeral",
                  });
                }
                return;
              }

              currentMc = resolveMinecraftConfig(
                freshConfig.minecraftConfig as
                  | Partial<IMinecraftConfig>
                  | undefined
              );

              await compInt.deferUpdate();

              if (
                compInt.isChannelSelectMenu() &&
                compInt.customId === "mod_mc_channel"
              ) {
                const selectedChannel = compInt.channels.first();
                const channelCheck = validateMinecraftChannel(selectedChannel);

                if (!channelCheck.valid || !channelCheck.value) {
                  await compInt.followUp({
                    content: `⚠️ ${channelCheck.error}`,
                    flags: "Ephemeral",
                  });
                  return;
                }

                const updated = await updateMinecraftConfig(guild.id, {
                  channelID: channelCheck.value,
                });

                if (!updated) {
                  await compInt.followUp({
                    content:
                      "🔍 This server could not be identified. Check if the bot has access.",
                    flags: "Ephemeral",
                  });
                  return;
                }

                currentMc = resolveMinecraftConfig(
                  updated.minecraftConfig as
                    | Partial<IMinecraftConfig>
                    | undefined
                );

                await interaction.editReply({
                  embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                  components: buildMinecraftComponents(currentMc),
                });

                await compInt.followUp({
                  content: `✅ Minecraft channel has been set to <#${channelCheck.value}>.`,
                  flags: "Ephemeral",
                });
                return;
              }

              if (
                compInt.isUserSelectMenu() &&
                compInt.customId === "mod_mc_bridge_bot"
              ) {
                const selectedUser = compInt.users.first();
                const botCheck = validateMinecraftBridgeBot(
                  selectedUser,
                  client.user?.id
                );

                if (!botCheck.valid || !botCheck.value) {
                  await compInt.followUp({
                    content: `⚠️ ${botCheck.error}`,
                    flags: "Ephemeral",
                  });
                  return;
                }

                const updated = await updateMinecraftConfig(guild.id, {
                  bridgeBotID: botCheck.value,
                });

                if (!updated) {
                  await compInt.followUp({
                    content:
                      "🔍 This server could not be identified. Check if the bot has access.",
                    flags: "Ephemeral",
                  });
                  return;
                }

                currentMc = resolveMinecraftConfig(
                  updated.minecraftConfig as
                    | Partial<IMinecraftConfig>
                    | undefined
                );

                await interaction.editReply({
                  embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                  components: buildMinecraftComponents(currentMc),
                });

                await compInt.followUp({
                  content: `✅ Minecraft bridge bot has been set to <@${botCheck.value}>.`,
                  flags: "Ephemeral",
                });
                return;
              }

              if (
                compInt.isButton() &&
                compInt.customId === "mod_mc_toggle_enabled"
              ) {
                const nextEnabled = !currentMc.enabled;
                const updated = await updateMinecraftConfig(guild.id, {
                  enabled: nextEnabled,
                });

                if (!updated) {
                  await compInt.followUp({
                    content:
                      "🔍 This server could not be identified. Check if the bot has access.",
                    flags: "Ephemeral",
                  });
                  return;
                }

                currentMc = resolveMinecraftConfig(
                  updated.minecraftConfig as
                    | Partial<IMinecraftConfig>
                    | undefined
                );

                await interaction.editReply({
                  embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                  components: buildMinecraftComponents(currentMc),
                });

                await compInt.followUp({
                  content: nextEnabled
                    ? "✅ Minecraft integration has been enabled."
                    : "✅ Minecraft integration has been disabled.",
                  flags: "Ephemeral",
                });
                return;
              }

              if (
                compInt.isButton() &&
                compInt.customId === "mod_mc_toggle_achievements"
              ) {
                const nextAchievements = !currentMc.achievementCommentaryEnabled;
                const updated = await updateMinecraftConfig(guild.id, {
                  achievementCommentaryEnabled: nextAchievements,
                });

                if (!updated) {
                  await compInt.followUp({
                    content:
                      "🔍 This server could not be identified. Check if the bot has access.",
                    flags: "Ephemeral",
                  });
                  return;
                }

                currentMc = resolveMinecraftConfig(
                  updated.minecraftConfig as
                    | Partial<IMinecraftConfig>
                    | undefined
                );

                await interaction.editReply({
                  embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                  components: buildMinecraftComponents(currentMc),
                });

                await compInt.followUp({
                  content: nextAchievements
                    ? "✅ Achievement commentary has been enabled."
                    : "✅ Achievement commentary has been disabled.",
                  flags: "Ephemeral",
                });
                return;
              }

              if (
                compInt.isButton() &&
                compInt.customId === "mod_mc_refresh"
              ) {
                await interaction.editReply({
                  embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                  components: buildMinecraftComponents(currentMc),
                });
              }
            } catch (err) {
              console.error(
                "Error in minecraft configuration component handler : ",
                err
              );
            }
          });

          collector.on("end", async () => {
            try {
              await interaction.editReply({
                embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                components: buildMinecraftComponents(currentMc, true),
              });
            } catch {
              // Ignore expired ephemeral interaction token on timeout
            }
          });
        } catch (err) {
          console.error("Error in minecraft subcommand callback : ", err);
        }
      },
    };
  } catch (err) {
    console.error("Error in minecraft subcommand : ", err);
    return undefined;
  }
};

export default init;
