import assert from "assert";
import { ChannelType } from "discord.js";
import initModCommand from "../commands/moderation/index";
import initMinecraftSubcommand, {
  DEFAULT_MINECRAFT_CONFIG,
  isBotAdmin,
  isValidDiscordSnowflake,
  resolveMinecraftConfig,
  updateMinecraftConfig,
  validateCooldownSeconds,
  validateMinecraftBridgeBot,
  validateMinecraftChannel,
  validateMinecraftProbability,
  validateMinecraftSettingsInput,
  validateMinecraftWebhookId,
} from "../commands/moderation/subcommands/minecraft";
import Config from "../models/configSchema";
import {
  getCachedGuildConfig,
  invalidateGuildConfigCache,
  setCachedGuildConfig,
} from "../utils/configCache";

const makeBaseGuildDoc = (overrides: Record<string, any> = {}) => ({
  serverID: "940123225831120947",
  botID: "111111111111111111",
  levelConfig: {},
  moderationConfig: {
    botAdminIDs: ["419373088614907904"],
  },
  giveawayConfig: {},
  gquestMazeConfig: {},
  raidConfig: {},
  communitySupportConfig: {},
  moodConfig: {
    seraphinaMood: "serene",
  },
  ...overrides,
});

const runTests = async () => {
  console.log("Starting Minecraft Integration Phase 1 Configuration Tests...\n");

  // ============================================================
  // 1. Default Minecraft configuration & Mongoose schema validation
  // ============================================================
  {
    assert.deepStrictEqual(DEFAULT_MINECRAFT_CONFIG, {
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
    const legacyDoc = new Config(makeBaseGuildDoc());
    const legacyErr = legacyDoc.validateSync();
    assert.strictEqual(
      legacyErr,
      undefined,
      "Config document without minecraftConfig must validate cleanly"
    );
    assert.strictEqual(legacyDoc.minecraftConfig?.enabled, false);
    assert.strictEqual(legacyDoc.minecraftConfig?.channelID, "");
    assert.strictEqual(legacyDoc.minecraftConfig?.webhookID, "");
    assert.strictEqual(legacyDoc.minecraftConfig?.bridgeBotID, "");
    assert.strictEqual(
      legacyDoc.minecraftConfig?.achievementCommentaryEnabled,
      false
    );
    assert.strictEqual(
      legacyDoc.minecraftConfig?.achievementCommentaryProbability,
      0.25
    );
    assert.strictEqual(legacyDoc.minecraftConfig?.globalCooldownSeconds, 120);
    assert.strictEqual(
      legacyDoc.minecraftConfig?.perPlayerCooldownSeconds,
      600
    );

    // Schema-level bounds validation
    const badProbHigh = new Config(
      makeBaseGuildDoc({
        minecraftConfig: { achievementCommentaryProbability: 1.5 },
      })
    );
    assert.ok(
      badProbHigh.validateSync()?.errors[
        "minecraftConfig.achievementCommentaryProbability"
      ],
      "Schema must reject probability > 1"
    );

    const badProbLow = new Config(
      makeBaseGuildDoc({
        minecraftConfig: { achievementCommentaryProbability: -0.1 },
      })
    );
    assert.ok(
      badProbLow.validateSync()?.errors[
        "minecraftConfig.achievementCommentaryProbability"
      ],
      "Schema must reject probability < 0"
    );

    const badCooldown = new Config(
      makeBaseGuildDoc({
        minecraftConfig: {
          globalCooldownSeconds: -1,
          perPlayerCooldownSeconds: -5,
        },
      })
    );
    const cdErrors = badCooldown.validateSync()?.errors;
    assert.ok(
      cdErrors?.["minecraftConfig.globalCooldownSeconds"],
      "Schema must reject negative globalCooldownSeconds"
    );
    assert.ok(
      cdErrors?.["minecraftConfig.perPlayerCooldownSeconds"],
      "Schema must reject negative perPlayerCooldownSeconds"
    );

    console.log(
      "✓ Test 1 passed: Default configuration and Mongoose schema bounds verified."
    );
  }

  // ============================================================
  // 2. Existing guild documents without minecraftConfig (safe defaults)
  // ============================================================
  {
    const fromUndefined = resolveMinecraftConfig(undefined);
    const fromNull = resolveMinecraftConfig(null);
    const fromEmpty = resolveMinecraftConfig({});

    assert.deepStrictEqual(fromUndefined, DEFAULT_MINECRAFT_CONFIG);
    assert.deepStrictEqual(fromNull, DEFAULT_MINECRAFT_CONFIG);
    assert.deepStrictEqual(fromEmpty, DEFAULT_MINECRAFT_CONFIG);
    assert.notStrictEqual(
      fromUndefined,
      DEFAULT_MINECRAFT_CONFIG,
      "resolveMinecraftConfig must return a fresh object copy"
    );

    // Partial legacy config merges safely with defaults
    const partial = resolveMinecraftConfig({
      enabled: true,
      channelID: "123456789012345678",
    });
    assert.strictEqual(partial.enabled, true);
    assert.strictEqual(partial.channelID, "123456789012345678");
    assert.strictEqual(partial.webhookID, "");
    assert.strictEqual(partial.achievementCommentaryProbability, 0.25);
    assert.strictEqual(partial.globalCooldownSeconds, 120);
    assert.strictEqual(partial.perPlayerCooldownSeconds, 600);

    // Invalid raw numeric values fall back safely
    const corrupt = resolveMinecraftConfig({
      achievementCommentaryProbability: 5,
      globalCooldownSeconds: -10,
      perPlayerCooldownSeconds: NaN,
    });
    assert.strictEqual(corrupt.achievementCommentaryProbability, 0.25);
    assert.strictEqual(corrupt.globalCooldownSeconds, 120);
    assert.strictEqual(corrupt.perPlayerCooldownSeconds, 600);

    console.log(
      "✓ Test 2 passed: Existing guild documents without minecraftConfig resolve safely to defaults."
    );
  }

  // ============================================================
  // 3. Probability validation boundaries
  // ============================================================
  {
    assert.deepStrictEqual(validateMinecraftProbability(0), {
      valid: true,
      value: 0,
    });
    assert.deepStrictEqual(validateMinecraftProbability(1), {
      valid: true,
      value: 1,
    });
    assert.deepStrictEqual(validateMinecraftProbability("0.25"), {
      valid: true,
      value: 0.25,
    });
    assert.deepStrictEqual(validateMinecraftProbability(" 0.75 "), {
      valid: true,
      value: 0.75,
    });

    assert.strictEqual(validateMinecraftProbability(-0.001).valid, false);
    assert.strictEqual(validateMinecraftProbability(1.001).valid, false);
    assert.strictEqual(validateMinecraftProbability("").valid, false);
    assert.strictEqual(validateMinecraftProbability("   ").valid, false);
    assert.strictEqual(validateMinecraftProbability("abc").valid, false);
    assert.strictEqual(validateMinecraftProbability(NaN).valid, false);
    assert.strictEqual(validateMinecraftProbability(Infinity).valid, false);

    console.log("✓ Test 3 passed: Probability validation boundaries verified.");
  }

  // ============================================================
  // 4. Cooldown validation
  // ============================================================
  {
    assert.deepStrictEqual(validateCooldownSeconds(0), {
      valid: true,
      value: 0,
    });
    assert.deepStrictEqual(validateCooldownSeconds("120"), {
      valid: true,
      value: 120,
    });
    assert.deepStrictEqual(validateCooldownSeconds(" 600 "), {
      valid: true,
      value: 600,
    });

    assert.strictEqual(validateCooldownSeconds(-1).valid, false);
    assert.strictEqual(validateCooldownSeconds("-0.5").valid, false);
    assert.strictEqual(validateCooldownSeconds("").valid, false);
    assert.strictEqual(validateCooldownSeconds("abc").valid, false);
    assert.strictEqual(validateCooldownSeconds(NaN).valid, false);
    assert.strictEqual(validateCooldownSeconds(Infinity).valid, false);

    console.log("✓ Test 4 passed: Cooldown validation verified.");
  }

  // ============================================================
  // 5. Channel, Webhook ID, and Bridge Bot Snowflake validation
  // ============================================================
  {
    assert.strictEqual(isValidDiscordSnowflake("12345678901234567"), true);
    assert.strictEqual(isValidDiscordSnowflake("12345678901234567890"), true);
    assert.strictEqual(isValidDiscordSnowflake("12345"), false);
    assert.strictEqual(isValidDiscordSnowflake("123456789012345678901"), false);
    assert.strictEqual(isValidDiscordSnowflake("abc123456789012345"), false);

    // Channel validation: GuildText only
    assert.deepStrictEqual(
      validateMinecraftChannel({
        id: "123456789012345678",
        type: ChannelType.GuildText,
      }),
      { valid: true, value: "123456789012345678" }
    );
    assert.strictEqual(
      validateMinecraftChannel({
        id: "123456789012345678",
        type: ChannelType.GuildVoice,
      }).valid,
      false
    );
    assert.strictEqual(
      validateMinecraftChannel({
        id: "123456789012345678",
        type: ChannelType.PublicThread,
      }).valid,
      false
    );
    assert.strictEqual(
      validateMinecraftChannel({
        id: "not_a_snowflake",
        type: ChannelType.GuildText,
      }).valid,
      false
    );
    assert.strictEqual(validateMinecraftChannel(null).valid, false);

    // Webhook ID validation: empty (clear) or valid Snowflake; never URL/token
    assert.deepStrictEqual(validateMinecraftWebhookId(""), {
      valid: true,
      value: "",
    });
    assert.deepStrictEqual(
      validateMinecraftWebhookId(" 987654321098765432 "),
      { valid: true, value: "987654321098765432" }
    );
    assert.strictEqual(
      validateMinecraftWebhookId(
        "https://discord.com/api/webhooks/987654321098765432/secretToken"
      ).valid,
      false
    );
    assert.strictEqual(
      validateMinecraftWebhookId("987654321098765432/secretToken").valid,
      false
    );

    // Bridge bot validation: Snowflake + bot user + not Seraphina herself
    assert.deepStrictEqual(
      validateMinecraftBridgeBot(
        { id: "222222222222222222", bot: true },
        "111111111111111111"
      ),
      { valid: true, value: "222222222222222222" }
    );
    assert.strictEqual(
      validateMinecraftBridgeBot(
        { id: "222222222222222222", bot: false },
        "111111111111111111"
      ).valid,
      false
    );
    assert.strictEqual(
      validateMinecraftBridgeBot(
        { id: "111111111111111111", bot: true },
        "111111111111111111"
      ).valid,
      false
    );
    assert.strictEqual(
      validateMinecraftBridgeBot(
        { id: "invalid_id", bot: true },
        "111111111111111111"
      ).valid,
      false
    );

    // Combined modal validator
    const combinedValid = validateMinecraftSettingsInput({
      webhookID: "987654321098765432",
      probability: "0.4",
      globalCooldownSeconds: "90",
      perPlayerCooldownSeconds: "300",
    });
    assert.deepStrictEqual(combinedValid, {
      valid: true,
      value: {
        webhookID: "987654321098765432",
        achievementCommentaryProbability: 0.4,
        globalCooldownSeconds: 90,
        perPlayerCooldownSeconds: 300,
      },
    });
    assert.strictEqual(
      validateMinecraftSettingsInput({
        webhookID: "bad-webhook",
        probability: "0.4",
        globalCooldownSeconds: "90",
        perPlayerCooldownSeconds: "300",
      }).valid,
      false
    );

    console.log(
      "✓ Test 5 passed: Channel, webhook ID, and bridge bot Snowflake validations verified."
    );
  }

  // ============================================================
  // 6. Administrator permission enforcement & /mod minecraft registration
  // ============================================================
  const origFindOne = Config.findOne;
  const origFindOneAndUpdate = Config.findOneAndUpdate;

  try {
    const guildId = "guild_mc_perm_test";
    assert.strictEqual(
      isBotAdmin(
        { moderationConfig: { botAdminIDs: ["admin_1"] } },
        "admin_1"
      ),
      true
    );
    assert.strictEqual(
      isBotAdmin(
        { moderationConfig: { botAdminIDs: ["admin_1"] } },
        "regular_user"
      ),
      false
    );
    assert.strictEqual(isBotAdmin(null, "admin_1"), false);

    // Verify /mod command dynamically registers minecraft subcommand
    const modCmd = await initModCommand();
    assert.ok(modCmd, "/mod command must initialize");
    assert.ok(
      modCmd.options?.some((opt) => opt.name === "minecraft"),
      "/mod command must include the minecraft subcommand"
    );

    // Verify /mod rejects non-admin user before opening minecraft panel
    let replyContent = "";
    let updateCalls = 0;

    (Config as any).findOne = async () =>
      makeBaseGuildDoc({
        serverID: guildId,
        moderationConfig: { botAdminIDs: ["admin_1"] },
      });
    (Config as any).findOneAndUpdate = async () => {
      updateCalls++;
      return null;
    };

    const nonAdminInteraction: any = {
      guild: { id: guildId, name: "Skyhaven" },
      user: { id: "non_admin_user" },
      options: {
        getSubcommand: () => "minecraft",
      },
      editReply: async (payload: any) => {
        replyContent =
          typeof payload === "string" ? payload : payload?.content || "";
      },
    };

    await modCmd.callback({ user: { id: "bot_1" } } as any, nonAdminInteraction);
    assert.ok(
      replyContent.includes("don't have the permission"),
      "/mod must reject non-admin user"
    );
    assert.strictEqual(updateCalls, 0);

    // Direct minecraft subcommand callback also enforces botAdminIDs
    const mcSub = await initMinecraftSubcommand();
    assert.ok(mcSub, "minecraft subcommand must initialize");
    replyContent = "";
    await mcSub.callback({ user: { id: "bot_1" } } as any, nonAdminInteraction);
    assert.ok(
      replyContent.includes("don't have the permission"),
      "minecraft subcommand must independently enforce botAdminIDs"
    );

    console.log(
      "✓ Test 6 passed: /mod minecraft registration and administrator permission enforcement verified."
    );

    // ============================================================
    // 7. Configuration persistence & cache invalidation
    // ============================================================
    const capturedUpdates: Array<{ filter: any; update: any; options: any }> = [];

    (Config as any).findOneAndUpdate = async (
      filter: any,
      update: any,
      options: any
    ) => {
      capturedUpdates.push({ filter, update, options });
      // Simulate ConfigSchema.post("findOneAndUpdate") cache invalidation hook
      if (filter?.serverID) {
        invalidateGuildConfigCache(filter.serverID);
      }
      return makeBaseGuildDoc({
        serverID: filter.serverID,
        minecraftConfig: {
          ...DEFAULT_MINECRAFT_CONFIG,
          enabled: true,
          channelID: "123456789012345678",
          webhookID: "987654321098765432",
        },
      });
    };

    // Prime guild config cache with stale disabled config
    setCachedGuildConfig(
      guildId,
      makeBaseGuildDoc({
        serverID: guildId,
        minecraftConfig: { ...DEFAULT_MINECRAFT_CONFIG, enabled: false },
      }) as any
    );

    let dbFetchAfterInvalidation = 0;
    (Config as any).findOne = () => ({
      lean: async () => {
        dbFetchAfterInvalidation++;
        return makeBaseGuildDoc({
          serverID: guildId,
          minecraftConfig: {
            ...DEFAULT_MINECRAFT_CONFIG,
            enabled: true,
            channelID: "123456789012345678",
            webhookID: "987654321098765432",
          },
        });
      },
    });

    // Cached read before update hits cache (0 DB reads)
    const beforeCached = await getCachedGuildConfig(guildId);
    assert.strictEqual(beforeCached?.minecraftConfig?.enabled, false);
    assert.strictEqual(dbFetchAfterInvalidation, 0);

    // Persist update via updateMinecraftConfig (dot-notation $set)
    const updatedDoc = await updateMinecraftConfig(guildId, {
      enabled: true,
      channelID: "123456789012345678",
      webhookID: "987654321098765432",
    });
    assert.ok(updatedDoc);
    assert.strictEqual(capturedUpdates.length, 1);
    assert.deepStrictEqual(capturedUpdates[0].filter, { serverID: guildId });
    assert.deepStrictEqual(capturedUpdates[0].update, {
      $set: {
        "minecraftConfig.enabled": true,
        "minecraftConfig.channelID": "123456789012345678",
        "minecraftConfig.webhookID": "987654321098765432",
      },
    });
    assert.deepStrictEqual(capturedUpdates[0].options, { new: true });

    // Confirm ConfigSchema actually registers post hooks for findOneAndUpdate
    const postHooks = (Config.schema as any).s?.hooks?._posts;
    assert.ok(
      postHooks?.has("findOneAndUpdate"),
      "ConfigSchema must register findOneAndUpdate post hook for cache invalidation"
    );

    // Subsequent cached lookup must miss cache and re-fetch fresh config from DB
    const afterCached = await getCachedGuildConfig(guildId);
    assert.strictEqual(dbFetchAfterInvalidation, 1);
    assert.strictEqual(afterCached?.minecraftConfig?.enabled, true);
    assert.strictEqual(
      afterCached?.minecraftConfig?.channelID,
      "123456789012345678"
    );
    assert.strictEqual(
      afterCached?.minecraftConfig?.webhookID,
      "987654321098765432"
    );

    invalidateGuildConfigCache(guildId);
    console.log(
      "✓ Test 7 passed: Configuration persistence and guild config cache invalidation verified."
    );
  } finally {
    (Config as any).findOne = origFindOne;
    (Config as any).findOneAndUpdate = origFindOneAndUpdate;
  }

  console.log(
    "\nAll Minecraft Integration Phase 1 Configuration Tests Passed Successfully!"
  );
};

runTests().catch((err) => {
  console.error("Minecraft Phase 1 configuration tests failed:", err);
  process.exit(1);
});
