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
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const minecraft_1 = require("../../commands/moderation/subcommands/minecraft");
const configCache_1 = require("../../utils/configCache");
const generateSeraphinaAchievementComment_1 = require("../../utils/LLMUtils/generateSeraphinaAchievementComment");
const minecraftBridgeUtils_1 = require("../../utils/minecraftBridgeUtils");
const execute = (client, message) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const guild = message.guild;
        const channel = message.channel;
        if (!guild || !channel || channel.type !== discord_js_1.ChannelType.GuildText)
            return;
        // Never process Seraphina's own messages
        if (client.user && message.author.id === client.user.id)
            return;
        // Achievements must originate from the configured bridge bot (not humans, not webhooks)
        if (!message.author.bot || message.webhookId)
            return;
        const guildConfig = yield (0, configCache_1.getCachedGuildConfig)(guild.id);
        if (!guildConfig)
            return;
        const mcConfig = (0, minecraft_1.resolveMinecraftConfig)(guildConfig.minecraftConfig);
        if (!mcConfig.enabled || !mcConfig.achievementCommentaryEnabled)
            return;
        if (!mcConfig.channelID || channel.id !== mcConfig.channelID)
            return;
        if (!mcConfig.bridgeBotID || message.author.id !== mcConfig.bridgeBotID)
            return;
        const achievement = (0, minecraftBridgeUtils_1.parseMinecraftAchievement)(message, (_a = client.user) === null || _a === void 0 ? void 0 : _a.username);
        if (!achievement)
            return;
        if ((0, minecraftBridgeUtils_1.isDuplicateAchievementMessage)(message.id))
            return;
        const reservation = (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(guild.id, achievement.normalizedPlayerName, mcConfig.globalCooldownSeconds, mcConfig.perPlayerCooldownSeconds, mcConfig.achievementCommentaryProbability);
        if (!reservation.allowed)
            return;
        const comment = yield (0, generateSeraphinaAchievementComment_1.generateSeraphinaAchievementComment)(guildConfig.moodConfig.seraphinaMood, achievement.playerName, achievement.achievementTitle, achievement.achievementType);
        if (!comment) {
            reservation.rollback();
            return;
        }
        try {
            yield channel.send({ content: comment });
        }
        catch (sendErr) {
            reservation.rollback();
            throw sendErr;
        }
    }
    catch (err) {
        console.error("Error in Minecraft achievement commentary handler :", err);
    }
});
exports.default = execute;
