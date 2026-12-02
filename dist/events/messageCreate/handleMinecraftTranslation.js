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
const translateMinecraftMessage_1 = require("../../utils/LLMUtils/translateMinecraftMessage");
const minecraftBridgeUtils_1 = require("../../utils/minecraftBridgeUtils");
const execute = (client, message) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    try {
        const guild = message.guild;
        const channel = message.channel;
        const guildId = (_a = message.guildId) !== null && _a !== void 0 ? _a : guild === null || guild === void 0 ? void 0 : guild.id;
        if (!guildId ||
            (message.guildId && (guild === null || guild === void 0 ? void 0 : guild.id) && message.guildId !== guild.id) ||
            !channel ||
            channel.type !== discord_js_1.ChannelType.GuildText)
            return;
        // Never process Seraphina's own messages
        if (client.user && message.author.id === client.user.id)
            return;
        // Minecraft-only: ignore all normal Discord human users before config lookup
        if (!message.author.bot && !message.webhookId)
            return;
        // Fast path: skip bridge messages that cannot contain a tl! command
        if (!message.content || !/tl!/i.test(message.content))
            return;
        const guildConfig = yield (0, configCache_1.getCachedGuildConfig)(guildId);
        if (!guildConfig)
            return;
        const mcConfig = (0, minecraft_1.resolveMinecraftConfig)(guildConfig.minecraftConfig);
        const resolved = (0, minecraftBridgeUtils_1.resolveMinecraftTranslationMessage)(message, mcConfig, (_b = client.user) === null || _b === void 0 ? void 0 : _b.id, (_c = client.user) === null || _c === void 0 ? void 0 : _c.username, guildConfig.serverID);
        if (!resolved)
            return;
        if (!resolved.valid) {
            yield channel.send({
                content: resolved.usageMessage,
                allowedMentions: { parse: [] },
            });
            return;
        }
        const translated = yield (0, translateMinecraftMessage_1.translateMinecraftMessage)(resolved.targetLanguageCode, resolved.sourceText);
        yield channel.send({
            content: translated,
            allowedMentions: { parse: [] },
        });
    }
    catch (err) {
        console.error("Error in Minecraft translation handler:", err);
    }
});
exports.default = execute;
