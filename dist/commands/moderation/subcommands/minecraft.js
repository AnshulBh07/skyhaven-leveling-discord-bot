"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateMinecraftConfig = exports.validateMinecraftSettingsInput = exports.validateCooldownSeconds = exports.validateMinecraftProbability = exports.validateMinecraftBridgeBot = exports.validateMinecraftWebhookId = exports.validateMinecraftChannel = exports.isValidDiscordSnowflake = exports.isBotAdmin = exports.resolveMinecraftConfig = exports.DEFAULT_MINECRAFT_CONFIG = void 0;
const discord_js_1 = require("discord.js");
const configSchema_1 = __importDefault(require("../../../models/configSchema"));
const commonUtils_1 = require("../../../utils/commonUtils");
const configCache_1 = require("../../../utils/configCache");
const SNOWFLAKE_REGEX = /^\d{17,20}$/;
const PANEL_TIMEOUT_MS = 5 * 60 * 1000;
const MODAL_TIMEOUT_MS = 2 * 60 * 1000;
exports.DEFAULT_MINECRAFT_CONFIG = {
    enabled: false,
    channelID: "",
    webhookID: "",
    bridgeBotID: "",
    achievementCommentaryEnabled: false,
    achievementCommentaryProbability: 0.25,
    globalCooldownSeconds: 120,
    perPlayerCooldownSeconds: 600,
};
const resolveMinecraftConfig = (raw) => {
    if (!raw) {
        return Object.assign({}, exports.DEFAULT_MINECRAFT_CONFIG);
    }
    return {
        enabled: typeof raw.enabled === "boolean"
            ? raw.enabled
            : exports.DEFAULT_MINECRAFT_CONFIG.enabled,
        channelID: typeof raw.channelID === "string"
            ? raw.channelID
            : exports.DEFAULT_MINECRAFT_CONFIG.channelID,
        webhookID: typeof raw.webhookID === "string"
            ? raw.webhookID
            : exports.DEFAULT_MINECRAFT_CONFIG.webhookID,
        bridgeBotID: typeof raw.bridgeBotID === "string"
            ? raw.bridgeBotID
            : exports.DEFAULT_MINECRAFT_CONFIG.bridgeBotID,
        achievementCommentaryEnabled: typeof raw.achievementCommentaryEnabled === "boolean"
            ? raw.achievementCommentaryEnabled
            : exports.DEFAULT_MINECRAFT_CONFIG.achievementCommentaryEnabled,
        achievementCommentaryProbability: typeof raw.achievementCommentaryProbability === "number" &&
            Number.isFinite(raw.achievementCommentaryProbability) &&
            raw.achievementCommentaryProbability >= 0 &&
            raw.achievementCommentaryProbability <= 1
            ? raw.achievementCommentaryProbability
            : exports.DEFAULT_MINECRAFT_CONFIG.achievementCommentaryProbability,
        globalCooldownSeconds: typeof raw.globalCooldownSeconds === "number" &&
            Number.isFinite(raw.globalCooldownSeconds) &&
            raw.globalCooldownSeconds >= 0
            ? raw.globalCooldownSeconds
            : exports.DEFAULT_MINECRAFT_CONFIG.globalCooldownSeconds,
        perPlayerCooldownSeconds: typeof raw.perPlayerCooldownSeconds === "number" &&
            Number.isFinite(raw.perPlayerCooldownSeconds) &&
            raw.perPlayerCooldownSeconds >= 0
            ? raw.perPlayerCooldownSeconds
            : exports.DEFAULT_MINECRAFT_CONFIG.perPlayerCooldownSeconds,
    };
};
exports.resolveMinecraftConfig = resolveMinecraftConfig;
const isBotAdmin = (guildConfig, userId) => {
    var _a, _b;
    return Boolean((_b = (_a = guildConfig === null || guildConfig === void 0 ? void 0 : guildConfig.moderationConfig) === null || _a === void 0 ? void 0 : _a.botAdminIDs) === null || _b === void 0 ? void 0 : _b.includes(userId));
};
exports.isBotAdmin = isBotAdmin;
const isValidDiscordSnowflake = (value) => {
    return typeof value === "string" && SNOWFLAKE_REGEX.test(value.trim());
};
exports.isValidDiscordSnowflake = isValidDiscordSnowflake;
const validateMinecraftChannel = (channel) => {
    if (!channel || !channel.id || !(0, exports.isValidDiscordSnowflake)(channel.id)) {
        return {
            valid: false,
            error: "Invalid Discord channel selected.",
        };
    }
    if (channel.type !== discord_js_1.ChannelType.GuildText) {
        return {
            valid: false,
            error: "Minecraft channel must be a Discord guild text channel.",
        };
    }
    return { valid: true, value: channel.id };
};
exports.validateMinecraftChannel = validateMinecraftChannel;
const validateMinecraftWebhookId = (raw) => {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed.length) {
        return { valid: true, value: "" };
    }
    if (!(0, exports.isValidDiscordSnowflake)(trimmed)) {
        return {
            valid: false,
            error: "Webhook ID must be a valid Discord Snowflake (17–20 digits). Do not paste a webhook URL or token.",
        };
    }
    return { valid: true, value: trimmed };
};
exports.validateMinecraftWebhookId = validateMinecraftWebhookId;
const validateMinecraftBridgeBot = (user, selfBotId) => {
    if (!user || !user.id || !(0, exports.isValidDiscordSnowflake)(user.id)) {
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
exports.validateMinecraftBridgeBot = validateMinecraftBridgeBot;
const validateMinecraftProbability = (raw) => {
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
exports.validateMinecraftProbability = validateMinecraftProbability;
const validateCooldownSeconds = (raw, label = "Cooldown") => {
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
exports.validateCooldownSeconds = validateCooldownSeconds;
const validateMinecraftSettingsInput = (input) => {
    const webhookRes = (0, exports.validateMinecraftWebhookId)(input.webhookID);
    if (!webhookRes.valid)
        return { valid: false, error: webhookRes.error };
    const probRes = (0, exports.validateMinecraftProbability)(input.probability);
    if (!probRes.valid)
        return { valid: false, error: probRes.error };
    const globalCdRes = (0, exports.validateCooldownSeconds)(input.globalCooldownSeconds, "Global cooldown");
    if (!globalCdRes.valid)
        return { valid: false, error: globalCdRes.error };
    const playerCdRes = (0, exports.validateCooldownSeconds)(input.perPlayerCooldownSeconds, "Per-player cooldown");
    if (!playerCdRes.valid)
        return { valid: false, error: playerCdRes.error };
    return {
        valid: true,
        value: {
            webhookID: webhookRes.value,
            achievementCommentaryProbability: probRes.value,
            globalCooldownSeconds: globalCdRes.value,
            perPlayerCooldownSeconds: playerCdRes.value,
        },
    };
};
exports.validateMinecraftSettingsInput = validateMinecraftSettingsInput;
const updateMinecraftConfig = (serverID, updates) => __awaiter(void 0, void 0, void 0, function* () {
    const setFields = {};
    for (const [key, value] of Object.entries(updates)) {
        if (value !== undefined) {
            setFields[`minecraftConfig.${key}`] = value;
        }
    }
    return yield configSchema_1.default.findOneAndUpdate({ serverID: serverID }, { $set: setFields }, { new: true });
});
exports.updateMinecraftConfig = updateMinecraftConfig;
const buildMinecraftEmbed = (guildName, mc) => {
    const pct = Math.round(mc.achievementCommentaryProbability * 10000) / 100;
    return new discord_js_1.EmbedBuilder()
        .setTitle("🛠️ Minecraft Integration Configuration")
        .setColor(mc.enabled ? "Green" : "Orange")
        .setDescription("Use the controls below to configure Seraphina's Minecraft channel integration. Only the numeric Webhook ID is stored — never paste webhook tokens.")
        .addFields({
        name: "Integration Status",
        value: mc.enabled ? "✅ Enabled" : "❌ Disabled",
        inline: true,
    }, {
        name: "Minecraft Channel",
        value: mc.channelID ? `<#${mc.channelID}>` : "Not set",
        inline: true,
    }, {
        name: "Achievement Commentary",
        value: mc.achievementCommentaryEnabled ? "✅ Enabled" : "❌ Disabled",
        inline: true,
    }, {
        name: "Chat Webhook ID",
        value: mc.webhookID ? `\`${mc.webhookID}\`` : "Not set",
        inline: true,
    }, {
        name: "Bridge Bot User",
        value: mc.bridgeBotID
            ? `<@${mc.bridgeBotID}> (\`${mc.bridgeBotID}\`)`
            : "Not set",
        inline: true,
    }, {
        name: "Commentary Probability",
        value: `${pct}% (\`${mc.achievementCommentaryProbability}\`)`,
        inline: true,
    }, {
        name: "Global Cooldown",
        value: `${mc.globalCooldownSeconds}s`,
        inline: true,
    }, {
        name: "Per-Player Cooldown",
        value: `${mc.perPlayerCooldownSeconds}s`,
        inline: true,
    })
        .setFooter({
        text: `${guildName} Configuration`,
        iconURL: "attachment://thumbnail.png",
    })
        .setTimestamp();
};
const buildMinecraftComponents = (mc, disabled = false) => {
    const channelSelect = new discord_js_1.ChannelSelectMenuBuilder()
        .setCustomId("mod_mc_channel")
        .setPlaceholder("Select Minecraft text channel")
        .setChannelTypes(discord_js_1.ChannelType.GuildText)
        .setMinValues(1)
        .setMaxValues(1)
        .setDisabled(disabled);
    const botSelect = new discord_js_1.UserSelectMenuBuilder()
        .setCustomId("mod_mc_bridge_bot")
        .setPlaceholder("Select Minecraft bridge bot user")
        .setMinValues(1)
        .setMaxValues(1)
        .setDisabled(disabled);
    const toggleEnabledBtn = new discord_js_1.ButtonBuilder()
        .setCustomId("mod_mc_toggle_enabled")
        .setLabel(mc.enabled ? "Disable Integration" : "Enable Integration")
        .setStyle(mc.enabled ? discord_js_1.ButtonStyle.Danger : discord_js_1.ButtonStyle.Success)
        .setDisabled(disabled);
    const toggleAchievementsBtn = new discord_js_1.ButtonBuilder()
        .setCustomId("mod_mc_toggle_achievements")
        .setLabel(mc.achievementCommentaryEnabled
        ? "Disable Achievements"
        : "Enable Achievements")
        .setStyle(mc.achievementCommentaryEnabled
        ? discord_js_1.ButtonStyle.Secondary
        : discord_js_1.ButtonStyle.Success)
        .setDisabled(disabled);
    const editSettingsBtn = new discord_js_1.ButtonBuilder()
        .setCustomId("mod_mc_edit_settings")
        .setLabel("Webhook & Limits")
        .setStyle(discord_js_1.ButtonStyle.Primary)
        .setDisabled(disabled);
    const refreshBtn = new discord_js_1.ButtonBuilder()
        .setCustomId("mod_mc_refresh")
        .setLabel("Refresh")
        .setStyle(discord_js_1.ButtonStyle.Secondary)
        .setDisabled(disabled);
    const channelRow = new discord_js_1.ActionRowBuilder().addComponents(channelSelect);
    const botRow = new discord_js_1.ActionRowBuilder().addComponents(botSelect);
    const buttonRow = new discord_js_1.ActionRowBuilder().addComponents(toggleEnabledBtn, toggleAchievementsBtn, editSettingsBtn, refreshBtn);
    return [channelRow, botRow, buttonRow];
};
const buildSettingsModal = (modalCustomId, mc) => {
    const modal = new discord_js_1.ModalBuilder()
        .setCustomId(modalCustomId)
        .setTitle("Minecraft Webhook & Commentary Limits");
    const webhookInput = new discord_js_1.TextInputBuilder()
        .setCustomId("webhook_id")
        .setLabel("Chat Webhook ID (leave blank to clear)")
        .setPlaceholder("123456789012345678")
        .setStyle(discord_js_1.TextInputStyle.Short)
        .setRequired(false)
        .setMaxLength(30)
        .setValue(mc.webhookID || "");
    const probInput = new discord_js_1.TextInputBuilder()
        .setCustomId("probability")
        .setLabel("Achievement Probability (0 to 1)")
        .setPlaceholder("0.25")
        .setStyle(discord_js_1.TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(10)
        .setValue(String(mc.achievementCommentaryProbability));
    const globalCooldownInput = new discord_js_1.TextInputBuilder()
        .setCustomId("global_cooldown")
        .setLabel("Global Cooldown (seconds, >= 0)")
        .setPlaceholder("120")
        .setStyle(discord_js_1.TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(10)
        .setValue(String(mc.globalCooldownSeconds));
    const playerCooldownInput = new discord_js_1.TextInputBuilder()
        .setCustomId("player_cooldown")
        .setLabel("Per-Player Cooldown (seconds, >= 0)")
        .setPlaceholder("600")
        .setStyle(discord_js_1.TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(10)
        .setValue(String(mc.perPlayerCooldownSeconds));
    modal.addComponents(new discord_js_1.ActionRowBuilder().addComponents(webhookInput), new discord_js_1.ActionRowBuilder().addComponents(probInput), new discord_js_1.ActionRowBuilder().addComponents(globalCooldownInput), new discord_js_1.ActionRowBuilder().addComponents(playerCooldownInput));
    return modal;
};
const init = () => __awaiter(void 0, void 0, void 0, function* () {
    try {
        return {
            isSubCommand: true,
            data: {
                name: "minecraft",
                description: "Configure Minecraft channel integration and commentary settings",
                type: discord_js_1.ApplicationCommandOptionType.Subcommand,
                options: [],
            },
            callback: (client, interaction) => __awaiter(void 0, void 0, void 0, function* () {
                try {
                    const guild = interaction.guild;
                    if (!guild) {
                        yield interaction.editReply({
                            content: "⚠️ Invalid command. Please check your input and try again.",
                        });
                        return;
                    }
                    const config = yield configSchema_1.default.findOne({ serverID: guild.id });
                    if (!config) {
                        yield interaction.editReply("🔍 This server could not be identified. Check if the bot has access.");
                        return;
                    }
                    if (!(0, exports.isBotAdmin)(config, interaction.user.id)) {
                        yield interaction.editReply({
                            content: "You don't have the permission to run this command",
                        });
                        return;
                    }
                    let currentMc = (0, exports.resolveMinecraftConfig)(config.minecraftConfig);
                    const thumbnail = (0, commonUtils_1.getThumbnail)();
                    const reply = yield interaction.editReply({
                        embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                        components: buildMinecraftComponents(currentMc),
                        files: [thumbnail],
                    });
                    const collector = reply.createMessageComponentCollector({
                        filter: (compInt) => compInt.user.id === interaction.user.id,
                        time: PANEL_TIMEOUT_MS,
                    });
                    collector.on("collect", (compInt) => __awaiter(void 0, void 0, void 0, function* () {
                        var _a;
                        try {
                            if (compInt.isButton() &&
                                compInt.customId === "mod_mc_edit_settings") {
                                const cachedConfig = yield (0, configCache_1.getCachedGuildConfig)(guild.id);
                                if (!cachedConfig || !(0, exports.isBotAdmin)(cachedConfig, compInt.user.id)) {
                                    if (compInt.isRepliable() && !compInt.replied && !compInt.deferred) {
                                        yield compInt.reply({
                                            content: "❌ You don't have the permission to run this command.",
                                            flags: "Ephemeral",
                                        });
                                    }
                                    return;
                                }
                                currentMc = (0, exports.resolveMinecraftConfig)(cachedConfig.minecraftConfig);
                                const modalId = `mod_mc_settings_modal_${compInt.id}`;
                                const modal = buildSettingsModal(modalId, currentMc);
                                yield compInt.showModal(modal);
                                let modalSubmit;
                                try {
                                    modalSubmit = yield compInt.awaitModalSubmit({
                                        filter: (m) => m.customId === modalId && m.user.id === interaction.user.id,
                                        time: MODAL_TIMEOUT_MS,
                                    });
                                }
                                catch (_b) {
                                    // Admin dismissed or modal timed out
                                    return;
                                }
                                yield modalSubmit.deferReply({ flags: "Ephemeral" });
                                const latestConfig = yield configSchema_1.default.findOne({
                                    serverID: guild.id,
                                });
                                if (!latestConfig || !(0, exports.isBotAdmin)(latestConfig, modalSubmit.user.id)) {
                                    yield modalSubmit.editReply({
                                        content: "❌ You don't have the permission to update this configuration.",
                                    });
                                    return;
                                }
                                const validation = (0, exports.validateMinecraftSettingsInput)({
                                    webhookID: modalSubmit.fields.getTextInputValue("webhook_id"),
                                    probability: modalSubmit.fields.getTextInputValue("probability"),
                                    globalCooldownSeconds: modalSubmit.fields.getTextInputValue("global_cooldown"),
                                    perPlayerCooldownSeconds: modalSubmit.fields.getTextInputValue("player_cooldown"),
                                });
                                if (!validation.valid || !validation.value) {
                                    yield modalSubmit.editReply({
                                        content: `⚠️ ${validation.error}`,
                                    });
                                    return;
                                }
                                const updated = yield (0, exports.updateMinecraftConfig)(guild.id, validation.value);
                                if (!updated) {
                                    yield modalSubmit.editReply({
                                        content: "🔍 This server could not be identified. Check if the bot has access.",
                                    });
                                    return;
                                }
                                currentMc = (0, exports.resolveMinecraftConfig)(updated.minecraftConfig);
                                yield interaction.editReply({
                                    embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                                    components: buildMinecraftComponents(currentMc),
                                });
                                yield modalSubmit.editReply({
                                    content: "✅ Minecraft webhook ID and commentary limits have been updated.",
                                });
                                return;
                            }
                            const freshConfig = yield configSchema_1.default.findOne({ serverID: guild.id });
                            if (!freshConfig || !(0, exports.isBotAdmin)(freshConfig, compInt.user.id)) {
                                if (compInt.isRepliable() && !compInt.replied && !compInt.deferred) {
                                    yield compInt.reply({
                                        content: "❌ You don't have the permission to run this command.",
                                        flags: "Ephemeral",
                                    });
                                }
                                return;
                            }
                            currentMc = (0, exports.resolveMinecraftConfig)(freshConfig.minecraftConfig);
                            yield compInt.deferUpdate();
                            if (compInt.isChannelSelectMenu() &&
                                compInt.customId === "mod_mc_channel") {
                                const selectedChannel = compInt.channels.first();
                                const channelCheck = (0, exports.validateMinecraftChannel)(selectedChannel);
                                if (!channelCheck.valid || !channelCheck.value) {
                                    yield compInt.followUp({
                                        content: `⚠️ ${channelCheck.error}`,
                                        flags: "Ephemeral",
                                    });
                                    return;
                                }
                                const updated = yield (0, exports.updateMinecraftConfig)(guild.id, {
                                    channelID: channelCheck.value,
                                });
                                if (!updated) {
                                    yield compInt.followUp({
                                        content: "🔍 This server could not be identified. Check if the bot has access.",
                                        flags: "Ephemeral",
                                    });
                                    return;
                                }
                                currentMc = (0, exports.resolveMinecraftConfig)(updated.minecraftConfig);
                                yield interaction.editReply({
                                    embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                                    components: buildMinecraftComponents(currentMc),
                                });
                                yield compInt.followUp({
                                    content: `✅ Minecraft channel has been set to <#${channelCheck.value}>.`,
                                    flags: "Ephemeral",
                                });
                                return;
                            }
                            if (compInt.isUserSelectMenu() &&
                                compInt.customId === "mod_mc_bridge_bot") {
                                const selectedUser = compInt.users.first();
                                const botCheck = (0, exports.validateMinecraftBridgeBot)(selectedUser, (_a = client.user) === null || _a === void 0 ? void 0 : _a.id);
                                if (!botCheck.valid || !botCheck.value) {
                                    yield compInt.followUp({
                                        content: `⚠️ ${botCheck.error}`,
                                        flags: "Ephemeral",
                                    });
                                    return;
                                }
                                const updated = yield (0, exports.updateMinecraftConfig)(guild.id, {
                                    bridgeBotID: botCheck.value,
                                });
                                if (!updated) {
                                    yield compInt.followUp({
                                        content: "🔍 This server could not be identified. Check if the bot has access.",
                                        flags: "Ephemeral",
                                    });
                                    return;
                                }
                                currentMc = (0, exports.resolveMinecraftConfig)(updated.minecraftConfig);
                                yield interaction.editReply({
                                    embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                                    components: buildMinecraftComponents(currentMc),
                                });
                                yield compInt.followUp({
                                    content: `✅ Minecraft bridge bot has been set to <@${botCheck.value}>.`,
                                    flags: "Ephemeral",
                                });
                                return;
                            }
                            if (compInt.isButton() &&
                                compInt.customId === "mod_mc_toggle_enabled") {
                                const nextEnabled = !currentMc.enabled;
                                const updated = yield (0, exports.updateMinecraftConfig)(guild.id, {
                                    enabled: nextEnabled,
                                });
                                if (!updated) {
                                    yield compInt.followUp({
                                        content: "🔍 This server could not be identified. Check if the bot has access.",
                                        flags: "Ephemeral",
                                    });
                                    return;
                                }
                                currentMc = (0, exports.resolveMinecraftConfig)(updated.minecraftConfig);
                                yield interaction.editReply({
                                    embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                                    components: buildMinecraftComponents(currentMc),
                                });
                                yield compInt.followUp({
                                    content: nextEnabled
                                        ? "✅ Minecraft integration has been enabled."
                                        : "✅ Minecraft integration has been disabled.",
                                    flags: "Ephemeral",
                                });
                                return;
                            }
                            if (compInt.isButton() &&
                                compInt.customId === "mod_mc_toggle_achievements") {
                                const nextAchievements = !currentMc.achievementCommentaryEnabled;
                                const updated = yield (0, exports.updateMinecraftConfig)(guild.id, {
                                    achievementCommentaryEnabled: nextAchievements,
                                });
                                if (!updated) {
                                    yield compInt.followUp({
                                        content: "🔍 This server could not be identified. Check if the bot has access.",
                                        flags: "Ephemeral",
                                    });
                                    return;
                                }
                                currentMc = (0, exports.resolveMinecraftConfig)(updated.minecraftConfig);
                                yield interaction.editReply({
                                    embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                                    components: buildMinecraftComponents(currentMc),
                                });
                                yield compInt.followUp({
                                    content: nextAchievements
                                        ? "✅ Achievement commentary has been enabled."
                                        : "✅ Achievement commentary has been disabled.",
                                    flags: "Ephemeral",
                                });
                                return;
                            }
                            if (compInt.isButton() &&
                                compInt.customId === "mod_mc_refresh") {
                                yield interaction.editReply({
                                    embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                                    components: buildMinecraftComponents(currentMc),
                                });
                            }
                        }
                        catch (err) {
                            console.error("Error in minecraft configuration component handler : ", err);
                        }
                    }));
                    collector.on("end", () => __awaiter(void 0, void 0, void 0, function* () {
                        try {
                            yield interaction.editReply({
                                embeds: [buildMinecraftEmbed(guild.name, currentMc)],
                                components: buildMinecraftComponents(currentMc, true),
                            });
                        }
                        catch (_a) {
                            // Ignore expired ephemeral interaction token on timeout
                        }
                    }));
                }
                catch (err) {
                    console.error("Error in minecraft subcommand callback : ", err);
                }
            }),
        };
    }
    catch (err) {
        console.error("Error in minecraft subcommand : ", err);
        return undefined;
    }
});
exports.default = init;
