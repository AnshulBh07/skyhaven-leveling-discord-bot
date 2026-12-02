"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
const assert_1 = __importDefault(require("assert"));
const discord_js_1 = require("discord.js");
const index_1 = __importDefault(require("../commands/moderation/index"));
const minecraft_1 = __importStar(require("../commands/moderation/subcommands/minecraft"));
const configSchema_1 = __importDefault(require("../models/configSchema"));
const configCache_1 = require("../utils/configCache");
const makeBaseGuildDoc = (overrides = {}) => (Object.assign({ serverID: "940123225831120947", botID: "111111111111111111", levelConfig: {}, moderationConfig: {
        botAdminIDs: ["419373088614907904"],
    }, giveawayConfig: {}, gquestMazeConfig: {}, raidConfig: {}, communitySupportConfig: {}, moodConfig: {
        seraphinaMood: "serene",
    } }, overrides));
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t;
    console.log("Starting Minecraft Integration Phase 1 Configuration Tests...\n");
    // ============================================================
    // 1. Default Minecraft configuration & Mongoose schema validation
    // ============================================================
    {
        assert_1.default.deepStrictEqual(minecraft_1.DEFAULT_MINECRAFT_CONFIG, {
            enabled: false,
            channelID: "",
            webhookID: "",
            bridgeBotID: "",
            achievementCommentaryEnabled: false,
            achievementCommentaryProbability: 0.25,
            globalCooldownSeconds: 120,
            perPlayerCooldownSeconds: 600,
        });
        // Mongoose Config document created without minecraftConfig (backward-compatible)
        const legacyDoc = new configSchema_1.default(makeBaseGuildDoc());
        const legacyErr = legacyDoc.validateSync();
        assert_1.default.strictEqual(legacyErr, undefined, "Config document without minecraftConfig must validate cleanly");
        assert_1.default.strictEqual((_a = legacyDoc.minecraftConfig) === null || _a === void 0 ? void 0 : _a.enabled, false);
        assert_1.default.strictEqual((_b = legacyDoc.minecraftConfig) === null || _b === void 0 ? void 0 : _b.channelID, "");
        assert_1.default.strictEqual((_c = legacyDoc.minecraftConfig) === null || _c === void 0 ? void 0 : _c.webhookID, "");
        assert_1.default.strictEqual((_d = legacyDoc.minecraftConfig) === null || _d === void 0 ? void 0 : _d.bridgeBotID, "");
        assert_1.default.strictEqual((_e = legacyDoc.minecraftConfig) === null || _e === void 0 ? void 0 : _e.achievementCommentaryEnabled, false);
        assert_1.default.strictEqual((_f = legacyDoc.minecraftConfig) === null || _f === void 0 ? void 0 : _f.achievementCommentaryProbability, 0.25);
        assert_1.default.strictEqual((_g = legacyDoc.minecraftConfig) === null || _g === void 0 ? void 0 : _g.globalCooldownSeconds, 120);
        assert_1.default.strictEqual((_h = legacyDoc.minecraftConfig) === null || _h === void 0 ? void 0 : _h.perPlayerCooldownSeconds, 600);
        // Schema-level bounds validation
        const badProbHigh = new configSchema_1.default(makeBaseGuildDoc({
            minecraftConfig: { achievementCommentaryProbability: 1.5 },
        }));
        assert_1.default.ok((_j = badProbHigh.validateSync()) === null || _j === void 0 ? void 0 : _j.errors["minecraftConfig.achievementCommentaryProbability"], "Schema must reject probability > 1");
        const badProbLow = new configSchema_1.default(makeBaseGuildDoc({
            minecraftConfig: { achievementCommentaryProbability: -0.1 },
        }));
        assert_1.default.ok((_k = badProbLow.validateSync()) === null || _k === void 0 ? void 0 : _k.errors["minecraftConfig.achievementCommentaryProbability"], "Schema must reject probability < 0");
        const badCooldown = new configSchema_1.default(makeBaseGuildDoc({
            minecraftConfig: {
                globalCooldownSeconds: -1,
                perPlayerCooldownSeconds: -5,
            },
        }));
        const cdErrors = (_l = badCooldown.validateSync()) === null || _l === void 0 ? void 0 : _l.errors;
        assert_1.default.ok(cdErrors === null || cdErrors === void 0 ? void 0 : cdErrors["minecraftConfig.globalCooldownSeconds"], "Schema must reject negative globalCooldownSeconds");
        assert_1.default.ok(cdErrors === null || cdErrors === void 0 ? void 0 : cdErrors["minecraftConfig.perPlayerCooldownSeconds"], "Schema must reject negative perPlayerCooldownSeconds");
        console.log("✓ Test 1 passed: Default configuration and Mongoose schema bounds verified.");
    }
    // ============================================================
    // 2. Existing guild documents without minecraftConfig (safe defaults)
    // ============================================================
    {
        const fromUndefined = (0, minecraft_1.resolveMinecraftConfig)(undefined);
        const fromNull = (0, minecraft_1.resolveMinecraftConfig)(null);
        const fromEmpty = (0, minecraft_1.resolveMinecraftConfig)({});
        assert_1.default.deepStrictEqual(fromUndefined, minecraft_1.DEFAULT_MINECRAFT_CONFIG);
        assert_1.default.deepStrictEqual(fromNull, minecraft_1.DEFAULT_MINECRAFT_CONFIG);
        assert_1.default.deepStrictEqual(fromEmpty, minecraft_1.DEFAULT_MINECRAFT_CONFIG);
        assert_1.default.notStrictEqual(fromUndefined, minecraft_1.DEFAULT_MINECRAFT_CONFIG, "resolveMinecraftConfig must return a fresh object copy");
        // Partial legacy config merges safely with defaults
        const partial = (0, minecraft_1.resolveMinecraftConfig)({
            enabled: true,
            channelID: "123456789012345678",
        });
        assert_1.default.strictEqual(partial.enabled, true);
        assert_1.default.strictEqual(partial.channelID, "123456789012345678");
        assert_1.default.strictEqual(partial.webhookID, "");
        assert_1.default.strictEqual(partial.achievementCommentaryProbability, 0.25);
        assert_1.default.strictEqual(partial.globalCooldownSeconds, 120);
        assert_1.default.strictEqual(partial.perPlayerCooldownSeconds, 600);
        // Invalid raw numeric values fall back safely
        const corrupt = (0, minecraft_1.resolveMinecraftConfig)({
            achievementCommentaryProbability: 5,
            globalCooldownSeconds: -10,
            perPlayerCooldownSeconds: NaN,
        });
        assert_1.default.strictEqual(corrupt.achievementCommentaryProbability, 0.25);
        assert_1.default.strictEqual(corrupt.globalCooldownSeconds, 120);
        assert_1.default.strictEqual(corrupt.perPlayerCooldownSeconds, 600);
        console.log("✓ Test 2 passed: Existing guild documents without minecraftConfig resolve safely to defaults.");
    }
    // ============================================================
    // 3. Probability validation boundaries
    // ============================================================
    {
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftProbability)(0), {
            valid: true,
            value: 0,
        });
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftProbability)(1), {
            valid: true,
            value: 1,
        });
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftProbability)("0.25"), {
            valid: true,
            value: 0.25,
        });
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftProbability)(" 0.75 "), {
            valid: true,
            value: 0.75,
        });
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftProbability)(-0.001).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftProbability)(1.001).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftProbability)("").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftProbability)("   ").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftProbability)("abc").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftProbability)(NaN).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftProbability)(Infinity).valid, false);
        console.log("✓ Test 3 passed: Probability validation boundaries verified.");
    }
    // ============================================================
    // 4. Cooldown validation
    // ============================================================
    {
        assert_1.default.deepStrictEqual((0, minecraft_1.validateCooldownSeconds)(0), {
            valid: true,
            value: 0,
        });
        assert_1.default.deepStrictEqual((0, minecraft_1.validateCooldownSeconds)("120"), {
            valid: true,
            value: 120,
        });
        assert_1.default.deepStrictEqual((0, minecraft_1.validateCooldownSeconds)(" 600 "), {
            valid: true,
            value: 600,
        });
        assert_1.default.strictEqual((0, minecraft_1.validateCooldownSeconds)(-1).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateCooldownSeconds)("-0.5").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateCooldownSeconds)("").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateCooldownSeconds)("abc").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateCooldownSeconds)(NaN).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateCooldownSeconds)(Infinity).valid, false);
        console.log("✓ Test 4 passed: Cooldown validation verified.");
    }
    // ============================================================
    // 5. Channel, Webhook ID, and Bridge Bot Snowflake validation
    // ============================================================
    {
        assert_1.default.strictEqual((0, minecraft_1.isValidDiscordSnowflake)("12345678901234567"), true);
        assert_1.default.strictEqual((0, minecraft_1.isValidDiscordSnowflake)("12345678901234567890"), true);
        assert_1.default.strictEqual((0, minecraft_1.isValidDiscordSnowflake)("12345"), false);
        assert_1.default.strictEqual((0, minecraft_1.isValidDiscordSnowflake)("123456789012345678901"), false);
        assert_1.default.strictEqual((0, minecraft_1.isValidDiscordSnowflake)("abc123456789012345"), false);
        // Channel validation: GuildText only
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftChannel)({
            id: "123456789012345678",
            type: discord_js_1.ChannelType.GuildText,
        }), { valid: true, value: "123456789012345678" });
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftChannel)({
            id: "123456789012345678",
            type: discord_js_1.ChannelType.GuildVoice,
        }).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftChannel)({
            id: "123456789012345678",
            type: discord_js_1.ChannelType.PublicThread,
        }).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftChannel)({
            id: "not_a_snowflake",
            type: discord_js_1.ChannelType.GuildText,
        }).valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftChannel)(null).valid, false);
        // Webhook ID validation: empty (clear) or valid Snowflake; never URL/token
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftWebhookId)(""), {
            valid: true,
            value: "",
        });
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftWebhookId)(" 987654321098765432 "), { valid: true, value: "987654321098765432" });
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftWebhookId)("https://discord.com/api/webhooks/987654321098765432/secretToken").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftWebhookId)("987654321098765432/secretToken").valid, false);
        // Bridge bot validation: Snowflake + bot user + not Seraphina herself
        assert_1.default.deepStrictEqual((0, minecraft_1.validateMinecraftBridgeBot)({ id: "222222222222222222", bot: true }, "111111111111111111"), { valid: true, value: "222222222222222222" });
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftBridgeBot)({ id: "222222222222222222", bot: false }, "111111111111111111").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftBridgeBot)({ id: "111111111111111111", bot: true }, "111111111111111111").valid, false);
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftBridgeBot)({ id: "invalid_id", bot: true }, "111111111111111111").valid, false);
        // Combined modal validator
        const combinedValid = (0, minecraft_1.validateMinecraftSettingsInput)({
            webhookID: "987654321098765432",
            probability: "0.4",
            globalCooldownSeconds: "90",
            perPlayerCooldownSeconds: "300",
        });
        assert_1.default.deepStrictEqual(combinedValid, {
            valid: true,
            value: {
                webhookID: "987654321098765432",
                achievementCommentaryProbability: 0.4,
                globalCooldownSeconds: 90,
                perPlayerCooldownSeconds: 300,
            },
        });
        assert_1.default.strictEqual((0, minecraft_1.validateMinecraftSettingsInput)({
            webhookID: "bad-webhook",
            probability: "0.4",
            globalCooldownSeconds: "90",
            perPlayerCooldownSeconds: "300",
        }).valid, false);
        console.log("✓ Test 5 passed: Channel, webhook ID, and bridge bot Snowflake validations verified.");
    }
    // ============================================================
    // 6. Administrator permission enforcement & /mod minecraft registration
    // ============================================================
    const origFindOne = configSchema_1.default.findOne;
    const origFindOneAndUpdate = configSchema_1.default.findOneAndUpdate;
    try {
        const guildId = "guild_mc_perm_test";
        assert_1.default.strictEqual((0, minecraft_1.isBotAdmin)({ moderationConfig: { botAdminIDs: ["admin_1"] } }, "admin_1"), true);
        assert_1.default.strictEqual((0, minecraft_1.isBotAdmin)({ moderationConfig: { botAdminIDs: ["admin_1"] } }, "regular_user"), false);
        assert_1.default.strictEqual((0, minecraft_1.isBotAdmin)(null, "admin_1"), false);
        // Verify /mod command dynamically registers minecraft subcommand
        const modCmd = yield (0, index_1.default)();
        assert_1.default.ok(modCmd, "/mod command must initialize");
        assert_1.default.ok((_m = modCmd.options) === null || _m === void 0 ? void 0 : _m.some((opt) => opt.name === "minecraft"), "/mod command must include the minecraft subcommand");
        // Verify /mod rejects non-admin user before opening minecraft panel
        let replyContent = "";
        let updateCalls = 0;
        configSchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
            return makeBaseGuildDoc({
                serverID: guildId,
                moderationConfig: { botAdminIDs: ["admin_1"] },
            });
        });
        configSchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
            updateCalls++;
            return null;
        });
        const nonAdminInteraction = {
            guild: { id: guildId, name: "Skyhaven" },
            user: { id: "non_admin_user" },
            options: {
                getSubcommand: () => "minecraft",
            },
            editReply: (payload) => __awaiter(void 0, void 0, void 0, function* () {
                replyContent =
                    typeof payload === "string" ? payload : (payload === null || payload === void 0 ? void 0 : payload.content) || "";
            }),
        };
        yield modCmd.callback({ user: { id: "bot_1" } }, nonAdminInteraction);
        assert_1.default.ok(replyContent.includes("don't have the permission"), "/mod must reject non-admin user");
        assert_1.default.strictEqual(updateCalls, 0);
        // Direct minecraft subcommand callback also enforces botAdminIDs
        const mcSub = yield (0, minecraft_1.default)();
        assert_1.default.ok(mcSub, "minecraft subcommand must initialize");
        replyContent = "";
        yield mcSub.callback({ user: { id: "bot_1" } }, nonAdminInteraction);
        assert_1.default.ok(replyContent.includes("don't have the permission"), "minecraft subcommand must independently enforce botAdminIDs");
        console.log("✓ Test 6 passed: /mod minecraft registration and administrator permission enforcement verified.");
        // ============================================================
        // 7. Configuration persistence & cache invalidation
        // ============================================================
        const capturedUpdates = [];
        configSchema_1.default.findOneAndUpdate = (filter, update, options) => __awaiter(void 0, void 0, void 0, function* () {
            capturedUpdates.push({ filter, update, options });
            // Simulate ConfigSchema.post("findOneAndUpdate") cache invalidation hook
            if (filter === null || filter === void 0 ? void 0 : filter.serverID) {
                (0, configCache_1.invalidateGuildConfigCache)(filter.serverID);
            }
            return makeBaseGuildDoc({
                serverID: filter.serverID,
                minecraftConfig: Object.assign(Object.assign({}, minecraft_1.DEFAULT_MINECRAFT_CONFIG), { enabled: true, channelID: "123456789012345678", webhookID: "987654321098765432" }),
            });
        });
        // Prime guild config cache with stale disabled config
        (0, configCache_1.setCachedGuildConfig)(guildId, makeBaseGuildDoc({
            serverID: guildId,
            minecraftConfig: Object.assign(Object.assign({}, minecraft_1.DEFAULT_MINECRAFT_CONFIG), { enabled: false }),
        }));
        let dbFetchAfterInvalidation = 0;
        configSchema_1.default.findOne = () => ({
            lean: () => __awaiter(void 0, void 0, void 0, function* () {
                dbFetchAfterInvalidation++;
                return makeBaseGuildDoc({
                    serverID: guildId,
                    minecraftConfig: Object.assign(Object.assign({}, minecraft_1.DEFAULT_MINECRAFT_CONFIG), { enabled: true, channelID: "123456789012345678", webhookID: "987654321098765432" }),
                });
            }),
        });
        // Cached read before update hits cache (0 DB reads)
        const beforeCached = yield (0, configCache_1.getCachedGuildConfig)(guildId);
        assert_1.default.strictEqual((_o = beforeCached === null || beforeCached === void 0 ? void 0 : beforeCached.minecraftConfig) === null || _o === void 0 ? void 0 : _o.enabled, false);
        assert_1.default.strictEqual(dbFetchAfterInvalidation, 0);
        // Persist update via updateMinecraftConfig (dot-notation $set)
        const updatedDoc = yield (0, minecraft_1.updateMinecraftConfig)(guildId, {
            enabled: true,
            channelID: "123456789012345678",
            webhookID: "987654321098765432",
        });
        assert_1.default.ok(updatedDoc);
        assert_1.default.strictEqual(capturedUpdates.length, 1);
        assert_1.default.deepStrictEqual(capturedUpdates[0].filter, { serverID: guildId });
        assert_1.default.deepStrictEqual(capturedUpdates[0].update, {
            $set: {
                "minecraftConfig.enabled": true,
                "minecraftConfig.channelID": "123456789012345678",
                "minecraftConfig.webhookID": "987654321098765432",
            },
        });
        assert_1.default.deepStrictEqual(capturedUpdates[0].options, { new: true });
        // Confirm ConfigSchema actually registers post hooks for findOneAndUpdate
        const postHooks = (_q = (_p = configSchema_1.default.schema.s) === null || _p === void 0 ? void 0 : _p.hooks) === null || _q === void 0 ? void 0 : _q._posts;
        assert_1.default.ok(postHooks === null || postHooks === void 0 ? void 0 : postHooks.has("findOneAndUpdate"), "ConfigSchema must register findOneAndUpdate post hook for cache invalidation");
        // Subsequent cached lookup must miss cache and re-fetch fresh config from DB
        const afterCached = yield (0, configCache_1.getCachedGuildConfig)(guildId);
        assert_1.default.strictEqual(dbFetchAfterInvalidation, 1);
        assert_1.default.strictEqual((_r = afterCached === null || afterCached === void 0 ? void 0 : afterCached.minecraftConfig) === null || _r === void 0 ? void 0 : _r.enabled, true);
        assert_1.default.strictEqual((_s = afterCached === null || afterCached === void 0 ? void 0 : afterCached.minecraftConfig) === null || _s === void 0 ? void 0 : _s.channelID, "123456789012345678");
        assert_1.default.strictEqual((_t = afterCached === null || afterCached === void 0 ? void 0 : afterCached.minecraftConfig) === null || _t === void 0 ? void 0 : _t.webhookID, "987654321098765432");
        (0, configCache_1.invalidateGuildConfigCache)(guildId);
        console.log("✓ Test 7 passed: Configuration persistence and guild config cache invalidation verified.");
    }
    finally {
        configSchema_1.default.findOne = origFindOne;
        configSchema_1.default.findOneAndUpdate = origFindOneAndUpdate;
    }
    console.log("\nAll Minecraft Integration Phase 1 Configuration Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("Minecraft Phase 1 configuration tests failed:", err);
    process.exit(1);
});
