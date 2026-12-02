import assert from "assert";
import { ChannelType } from "discord.js";
import fs from "fs";
import { CognitionQueue } from "../cognition/queues.ts/cognitionQueue";
import { openai } from "../cognition/utils/openai";
import { qdrant } from "../cognition/vector/qdrant";
import handleMinecraftAchievements from "../events/messageCreate/handleMinecraftAchievements";
import handleSeraphinaTalk, {
  ChannelMessageLike,
  CurrentMessageLike,
  deduplicateChannelMessages,
  formatChannelContext,
} from "../events/messageCreate/handleSeraphinaTalk";
import handleToramQuery from "../events/messageCreate/handleToramQuery";
import ChatMemory from "../models/chatMemorySchema";
import Config from "../models/configSchema";
import EpisodicMemoryModel from "../models/cognition/episodicMemorySchema";
import ReflectiveMemoryModel from "../models/cognition/reflectiveMemorySchema";
import RelationshipStateModel from "../models/cognition/relationshipStateSchema";
import SemanticMemoryModel from "../models/cognition/semanticMemorySchema";
import {
  invalidateGuildConfigCache,
  setCachedGuildConfig,
} from "../utils/configCache";
import { IMinecraftConfig } from "../utils/interfaces";
import { sanitizeAchievementComment } from "../utils/LLMUtils/generateSeraphinaAchievementComment";
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";
import {
  buildMinecraftIdentity,
  getAchievementRuntimeStateSizes,
  isDuplicateAchievementMessage,
  normalizeMinecraftPlayerName,
  parseMinecraftAchievement,
  parseRelayedPlayerChat,
  resetAchievementRuntimeState,
  resolveMinecraftDirectMessage,
  sanitizeMinecraftDirectReply,
  tryReserveAchievementCooldown,
} from "../utils/minecraftBridgeUtils";

// CommonJS module export handles for handler-level spying without breaking real execution
const convoReplyModule = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const retrieveMemoriesModule = require("../cognition/vector/retrieveMemories");
const generateEmbeddingModule = require("../cognition/vector/generateEmbedding");
const qdrantModule = require("../cognition/vector/qdrant");
const memoryExtractorsModule = require("../cognition/vector/memoryExtractors");

const GUILD_ID = "940123225831120947";
const GUILD_B_ID = "940999999999999999";
const MC_CHANNEL_ID = "111111111111111111";
const GUILD_B_CHANNEL_ID = "111111111111111112";
const OTHER_CHANNEL_ID = "222222222222222222";
const WEBHOOK_ID = "333333333333333333";
const GUILD_B_WEBHOOK_ID = "333333333333333334";
const OTHER_WEBHOOK_ID = "444444444444444444";
const BRIDGE_BOT_ID = "555555555555555555";
const OTHER_BOT_ID = "666666666666666666";
const SERAPHINA_BOT_ID = "777777777777777777";
const HUMAN_USER_ID = "888888888888888888";

const makeMcConfig = (
  overrides: Partial<IMinecraftConfig> = {}
): IMinecraftConfig => ({
  enabled: true,
  channelID: MC_CHANNEL_ID,
  webhookID: WEBHOOK_ID,
  bridgeBotID: BRIDGE_BOT_ID,
  achievementCommentaryEnabled: true,
  achievementCommentaryProbability: 1,
  globalCooldownSeconds: 120,
  perPlayerCooldownSeconds: 600,
  ...overrides,
});

const setGuildMcConfig = (
  overrides: Partial<IMinecraftConfig> = {},
  guildId: string = GUILD_ID
) => {
  setCachedGuildConfig(guildId, {
    serverID: guildId,
    moodConfig: { seraphinaMood: "serene" },
    minecraftConfig: makeMcConfig(overrides),
  } as any);
};

const makeFakeClient = () =>
  ({
    user: { id: SERAPHINA_BOT_ID, username: "Seraphina" },
  }) as any;

const dispatchMessageCreate = async (client: any, message: any) => {
  await Promise.all([
    handleSeraphinaTalk(client, message),
    handleMinecraftAchievements(client, message),
    handleToramQuery(client, message),
  ]);
};

const makeFakeMessage = (
  overrides: {
    id?: string;
    guildId?: string;
    channelId?: string;
    authorId?: string;
    authorBot?: boolean;
    username?: string;
    displayName?: string;
    webhookId?: string | null;
    content?: string;
    embeds?: any[];
    recentMessages?: any[];
    onSend?: (payload: any) => unknown;
  } = {}
) => {
  const recentMap = new Map<string, any>();
  for (const m of [...(overrides.recentMessages || [])].reverse()) {
    recentMap.set(m.id, m);
  }

  return {
    id: overrides.id ?? "msg_test_1",
    content: overrides.content ?? "",
    guild: { id: overrides.guildId ?? GUILD_ID },
    author: {
      id: overrides.authorId ?? HUMAN_USER_ID,
      bot: overrides.authorBot ?? false,
      username: overrides.username ?? "DiscordPlayer",
      displayName: overrides.displayName ?? overrides.username ?? "DiscordPlayer",
    },
    member: overrides.webhookId
      ? null
      : {
          displayName:
            overrides.displayName ?? overrides.username ?? "DiscordPlayer",
        },
    webhookId: overrides.webhookId ?? null,
    attachments: new Map(),
    embeds: overrides.embeds ?? [],
    channel: {
      id: overrides.channelId ?? MC_CHANNEL_ID,
      type: ChannelType.GuildText,
      messages: {
        fetch: async () => recentMap,
      },
      send: async (payload: any) => {
        if (overrides.onSend) {
          await overrides.onSend(payload);
        }
      },
    },
  } as any;
};

const runTests = async () => {
  console.log("Starting Minecraft Integration Phase 2 Bridge & Achievement Tests...\n");

  const origFindOne = ChatMemory.findOne;
  const origFindOneAndUpdate = ChatMemory.findOneAndUpdate;
  const origConfigFindOne = Config.findOne;
  const origEmbedContent = genAI.models.embedContent;
  const origChatsCreate = genAI.chats.create;
  const origGenerateContent = genAI.models.generateContent;
  const origReadFileSync = fs.readFileSync;
  const origMathRandom = Math.random;
  const origDateNow = Date.now;
  const origQueuePush = CognitionQueue.push;
  const origConvoReply = convoReplyModule.generateSeraphinaConvoReply;
  const origRetrieveMemories = retrieveMemoriesModule.retriveRelatedMemories;
  const origGenerateEmbedding = generateEmbeddingModule.generateEmbedding;
  const origSearchVector = qdrantModule.searchVector;
  const origQdrantSearch = qdrant.search;
  const origQdrantUpsert = qdrant.upsert;
  const origQdrantDelete = qdrant.delete;
  const origExtractEpisodic = memoryExtractorsModule.extractEpisodicMemory;
  const origExtractSemantic = memoryExtractorsModule.extractSemanticMemory;
  const origExtractRelationship = memoryExtractorsModule.extractRelationshipMemory;
  const origExtractReflection = memoryExtractorsModule.extractReflectionMemory;
  const origOpenAiParse = openai.responses.parse;
  const origEpiFind = EpisodicMemoryModel.find;
  const origSemFind = SemanticMemoryModel.find;
  const origRelFindOne = RelationshipStateModel.findOne;
  const origRefFind = ReflectiveMemoryModel.find;

  try {
    // ============================================================
    // 1. Identity Normalization, Isolation & Parsing Unit Tests
    // ============================================================
    {
      assert.strictEqual(normalizeMinecraftPlayerName("Steve"), "steve");
      assert.strictEqual(normalizeMinecraftPlayerName("[VIP] Steve"), "steve");
      assert.strictEqual(normalizeMinecraftPlayerName("**[Mod] Alex_99**"), "alex_99");
      assert.strictEqual(normalizeMinecraftPlayerName(".BedrockGuy"), ".bedrockguy");

      // Reject malformed, empty, reserved, and self names
      assert.strictEqual(normalizeMinecraftPlayerName(""), null);
      assert.strictEqual(normalizeMinecraftPlayerName("   "), null);
      assert.strictEqual(normalizeMinecraftPlayerName("Minecraft"), null);
      assert.strictEqual(normalizeMinecraftPlayerName("Server"), null);
      assert.strictEqual(normalizeMinecraftPlayerName("Seraphina", "Seraphina"), null);
      assert.strictEqual(normalizeMinecraftPlayerName("Not A Valid Name!"), null);
      assert.strictEqual(normalizeMinecraftPlayerName("<@123456789012345678>"), null);
      assert.strictEqual(normalizeMinecraftPlayerName("a".repeat(25)), null);

      const idGuildA = buildMinecraftIdentity(GUILD_ID, "steve");
      const idGuildB = buildMinecraftIdentity("999999999999999999", "steve");
      assert.strictEqual(idGuildA, `mc:${GUILD_ID}:name:steve`);
      assert.notStrictEqual(idGuildA, idGuildB, "Identities must be guild-scoped");
      assert.notStrictEqual(idGuildA, WEBHOOK_ID, "Must never equal webhook ID");
      assert.notStrictEqual(idGuildA, HUMAN_USER_ID, "Must never collide with Discord user ID");

      // Relayed player chat parsing
      const angle = parseRelayedPlayerChat("<Steve> s! what is redstone?");
      assert.deepStrictEqual(angle, {
        playerName: "Steve",
        normalizedPlayerName: "steve",
        messageText: "s! what is redstone?",
      });
      const boldColon = parseRelayedPlayerChat("**[VIP] Alex:** s! hi there");
      assert.deepStrictEqual(boldColon, {
        playerName: "Alex",
        normalizedPlayerName: "alex",
        messageText: "s! hi there",
      });
      assert.strictEqual(parseRelayedPlayerChat("s! plain command"), null);
      assert.strictEqual(parseRelayedPlayerChat("<Minecraft> s! hi"), null);

      // Direct message resolver: webhook format 1 (per-player username) & format 2 (shared webhook <Player>)
      const mc = makeMcConfig();
      const format1 = resolveMinecraftDirectMessage(
        makeFakeMessage({
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          username: "Steve",
          content: "s! how do I brew potions?",
        }),
        mc,
        SERAPHINA_BOT_ID,
        "Seraphina"
      );
      assert.strictEqual(format1?.actorId, `mc:${GUILD_ID}:name:steve`);
      assert.strictEqual(format1?.userMsg, "how do I brew potions?");

      const format2 = resolveMinecraftDirectMessage(
        makeFakeMessage({
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          username: "Minecraft",
          content: "<Alex> s! where is the stronghold?",
        }),
        mc,
        SERAPHINA_BOT_ID,
        "Seraphina"
      );
      assert.strictEqual(format2?.actorId, `mc:${GUILD_ID}:name:alex`);
      assert.strictEqual(format2?.userMsg, "where is the stronghold?");

      // Shared webhook without valid player identity must be rejected
      assert.strictEqual(
        resolveMinecraftDirectMessage(
          makeFakeMessage({
            authorId: WEBHOOK_ID,
            authorBot: true,
            webhookId: WEBHOOK_ID,
            username: "Minecraft",
            content: "s! anonymous command",
          }),
          mc,
          SERAPHINA_BOT_ID,
          "Seraphina"
        ),
        null
      );

      console.log("✓ Test 1 passed: Minecraft player identity normalization, isolation, and dual-format parsing verified.");
    }

    // ============================================================
    // 2. Shared-Webhook Deduplication Isolation Tests
    // ============================================================
    {
      const now = Date.now();
      const steveMemory = [
        { role: "user", content: "hello", timeStamp: now - 10_000 },
        { role: "model", content: "Hey Steve!", timeStamp: now - 9_000 },
      ];
      const recentMsgs: ChannelMessageLike[] = [
        {
          id: "m1",
          author: { id: WEBHOOK_ID, bot: true, username: "Steve" },
          webhookId: WEBHOOK_ID,
          content: "s! hello",
          createdTimestamp: now - 10_100,
        },
        {
          id: "m2",
          author: { id: SERAPHINA_BOT_ID, bot: true, username: "Seraphina" },
          content: "Hey Steve!",
          createdTimestamp: now - 8_900,
        },
        {
          id: "m3",
          author: { id: WEBHOOK_ID, bot: true, username: "Alex" },
          webhookId: WEBHOOK_ID,
          content: "s! hello",
          createdTimestamp: now - 5_000,
        },
        {
          id: "m4",
          author: { id: WEBHOOK_ID, bot: true, username: "Steve" },
          webhookId: WEBHOOK_ID,
          content: "s! next question",
          createdTimestamp: now,
        },
      ];
      const currentMsg: CurrentMessageLike = {
        id: "m4",
        author: { id: WEBHOOK_ID, bot: true, username: "Steve" },
        webhookId: WEBHOOK_ID,
        content: "s! next question",
      };

      const deduped = deduplicateChannelMessages(
        recentMsgs,
        currentMsg,
        SERAPHINA_BOT_ID,
        steveMemory
      );
      const formatted = formatChannelContext(deduped, SERAPHINA_BOT_ID);

      assert.strictEqual(
        deduped.length,
        1,
        "Steve's turn must deduplicate against Steve's ChatMemory while preserving Alex's message on the same webhook"
      );
      assert.strictEqual(deduped[0].id, "m3");
      assert.strictEqual(formatted, "Alex : hello");
      console.log("✓ Test 2 passed: Shared-webhook deduplication isolates different Minecraft players.");
    }

    // ============================================================
    // 3. Direct Routing & Memory/Cognition Safety Tests (handleSeraphinaTalk)
    // ============================================================
    {
      const client = makeFakeClient();
      setGuildMcConfig();

      const chatLookups: string[] = [];
      const chatWrites: string[] = [];
      const sentReplies: string[] = [];
      let embedCalls = 0;

      (ChatMemory as any).findOne = async (filter: any) => {
        chatLookups.push(filter.userID);
        return null;
      };
      (ChatMemory as any).findOneAndUpdate = async (filter: any) => {
        chatWrites.push(filter.userID);
        return { userID: filter.userID, messages: [] };
      };
      (genAI.models as any).embedContent = async () => {
        embedCalls++;
        return { embeddings: undefined };
      };
      (genAI.chats as any).create = () => ({
        sendMessage: async () => ({ text: "Diamonds are deep underground!" }),
      });

      // 3A: Normal Discord user in configured MC channel retains full Discord pipeline + cognition
      CognitionQueue.length = 0;
      chatLookups.length = 0;
      chatWrites.length = 0;
      sentReplies.length = 0;
      embedCalls = 0;

      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          id: "human_1",
          channelId: MC_CHANNEL_ID,
          authorId: HUMAN_USER_ID,
          username: "HumanUser",
          content: "s! where do I find diamonds?",
          onSend: (p) => {
            sentReplies.push(p.content);
          },
        })
      );

      assert.deepStrictEqual(chatLookups, [HUMAN_USER_ID]);
      assert.deepStrictEqual(chatWrites, [HUMAN_USER_ID]);
      assert.strictEqual(embedCalls, 1, "Normal Discord user must retain semantic retrieval");
      assert.strictEqual(sentReplies.length, 1);
      assert.strictEqual(
        CognitionQueue.length,
        1,
        "Normal Discord user must still enqueue CognitionQueue"
      );
      assert.strictEqual(CognitionQueue[0].userId, HUMAN_USER_ID);

      // 3B: Configured webhook (per-player username) uses isolated mc ChatMemory & NEVER enqueues cognition/embeddings
      CognitionQueue.length = 0;
      chatLookups.length = 0;
      chatWrites.length = 0;
      sentReplies.length = 0;
      embedCalls = 0;

      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          id: "wh_steve_1",
          channelId: MC_CHANNEL_ID,
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          username: "Steve",
          content: "s! where do I find diamonds?",
          onSend: (p) => {
            sentReplies.push(p.content);
          },
        })
      );

      assert.deepStrictEqual(chatLookups, [`mc:${GUILD_ID}:name:steve`]);
      assert.deepStrictEqual(chatWrites, [`mc:${GUILD_ID}:name:steve`]);
      assert.strictEqual(embedCalls, 0, "Minecraft webhook must NOT invoke long-term retrieval/embeddings");
      assert.strictEqual(sentReplies.length, 1);
      assert.strictEqual(
        CognitionQueue.length,
        0,
        "Minecraft webhook must NEVER enqueue CognitionQueue"
      );

      // 3C: Configured bridge bot with valid relayed player chat works & bypasses cognition
      chatLookups.length = 0;
      chatWrites.length = 0;
      sentReplies.length = 0;
      embedCalls = 0;

      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          id: "bot_alex_1",
          channelId: MC_CHANNEL_ID,
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          webhookId: null,
          username: "MCBridgeBot",
          content: "<Alex> s! any tips for the Nether?",
          onSend: (p) => {
            sentReplies.push(p.content);
          },
        })
      );

      assert.deepStrictEqual(chatLookups, [`mc:${GUILD_ID}:name:alex`]);
      assert.deepStrictEqual(chatWrites, [`mc:${GUILD_ID}:name:alex`]);
      assert.strictEqual(embedCalls, 0);
      assert.strictEqual(sentReplies.length, 1);
      assert.strictEqual(CognitionQueue.length, 0);

      // 3D: Rejections — unconfigured webhook, unconfigured bot, self, wrong channel, arbitrary bridge bot msg, achievement, disabled
      sentReplies.length = 0;
      chatLookups.length = 0;

      // Unconfigured webhook
      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          authorId: OTHER_WEBHOOK_ID,
          authorBot: true,
          webhookId: OTHER_WEBHOOK_ID,
          username: "Steve",
          content: "s! hello",
          onSend: (p) => sentReplies.push(p.content),
        })
      );
      // Unconfigured bot
      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          authorId: OTHER_BOT_ID,
          authorBot: true,
          username: "RandomBot",
          content: "<Steve> s! hello",
          onSend: (p) => sentReplies.push(p.content),
        })
      );
      // Seraphina's own message
      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          authorId: SERAPHINA_BOT_ID,
          authorBot: true,
          username: "Seraphina",
          content: "s! echo loop test",
          onSend: (p) => sentReplies.push(p.content),
        })
      );
      // Configured webhook in wrong channel
      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          channelId: OTHER_CHANNEL_ID,
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          username: "Steve",
          content: "s! wrong channel",
          onSend: (p) => sentReplies.push(p.content),
        })
      );
      // Arbitrary bridge bot message (not relayed player s!)
      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          username: "MCBridgeBot",
          content: "Steve has made the advancement [Stone Age]",
          onSend: (p) => sentReplies.push(p.content),
        })
      );
      // Disabled integration ignores configured webhook
      setGuildMcConfig({ enabled: false });
      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          username: "Steve",
          content: "s! disabled test",
          onSend: (p) => sentReplies.push(p.content),
        })
      );

      assert.strictEqual(sentReplies.length, 0, "All unauthorized/disabled/wrong-channel/self messages must be ignored");
      assert.strictEqual(chatLookups.length, 0);
      assert.strictEqual(CognitionQueue.length, 0);

      console.log("✓ Test 3 passed: Direct routing, rejections, and Minecraft memory/cognition isolation verified.");
    }

    // ============================================================
    // 4. Toram Query Protection (handleToramQuery)
    // ============================================================
    {
      setGuildMcConfig();
      const client = makeFakeClient();
      const toramReplies: string[] = [];
      (fs as any).readFileSync = () => Buffer.from("%PDF-1.4 dummy");
      (genAI.models as any).generateContent = async () => ({
        text: "Mock Toram answer.",
      });

      // Webhook & bot rejected
      await handleToramQuery(
        client,
        makeFakeMessage({
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          content: "t! garyou tensei",
          onSend: (p) => toramReplies.push(p.content),
        })
      );
      await handleToramQuery(
        client,
        makeFakeMessage({
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "t! garyou tensei",
          onSend: (p) => toramReplies.push(p.content),
        })
      );
      assert.strictEqual(toramReplies.length, 0, "Bots and webhooks must not trigger t! Toram queries");

      // Normal human Discord user preserved
      await handleToramQuery(
        client,
        makeFakeMessage({
          authorId: HUMAN_USER_ID,
          authorBot: false,
          content: "t! garyou tensei",
          onSend: (p) => toramReplies.push(p.content),
        })
      );
      assert.strictEqual(toramReplies.length, 1, "Normal Discord users must still trigger t! Toram queries");
      console.log("✓ Test 4 passed: handleToramQuery rejects bots/webhooks while preserving human users.");
    }

    // ============================================================
    // 5. Achievement Parsing, Sanitization & Cooldown Unit Tests
    // ============================================================
    {
      resetAchievementRuntimeState();

      // Supported canonical formats (plain text + embed)
      assert.deepStrictEqual(
        parseMinecraftAchievement({
          content: "Steve has made the advancement [Stone Age]",
        }),
        {
          playerName: "Steve",
          normalizedPlayerName: "steve",
          achievementTitle: "Stone Age",
          achievementType: "advancement",
        }
      );
      assert.deepStrictEqual(
        parseMinecraftAchievement({
          content: "",
          embeds: [{ author: { name: "Alex has completed the challenge [How Did We Get Here?]" } }],
        }),
        {
          playerName: "Alex",
          normalizedPlayerName: "alex",
          achievementTitle: "How Did We Get Here?",
          achievementType: "challenge",
        }
      );
      assert.deepStrictEqual(
        parseMinecraftAchievement({
          content: "🏆 **Alex** has reached the goal [Hired Help]",
        }),
        {
          playerName: "Alex",
          normalizedPlayerName: "alex",
          achievementTitle: "Hired Help",
          achievementType: "goal",
        }
      );
      assert.deepStrictEqual(
        parseMinecraftAchievement({
          content: "Steve has just earned the achievement [Getting Wood]",
        }),
        {
          playerName: "Steve",
          normalizedPlayerName: "steve",
          achievementTitle: "Getting Wood",
          achievementType: "achievement",
        }
      );

      // Unsupported events MUST be ignored
      assert.strictEqual(parseMinecraftAchievement({ content: "Steve joined the game" }), null);
      assert.strictEqual(parseMinecraftAchievement({ content: "Steve left the game" }), null);
      assert.strictEqual(parseMinecraftAchievement({ content: "Steve was blown up by Creeper" }), null);
      assert.strictEqual(parseMinecraftAchievement({ content: "Steve defeated the Ender Dragon" }), null);
      assert.strictEqual(parseMinecraftAchievement({ content: "Server has started" }), null);
      assert.strictEqual(parseMinecraftAchievement({ content: "<Steve> Steve has made the advancement [Fake]" }), null);
      assert.strictEqual(parseMinecraftAchievement({ content: "s! Steve has made the advancement [Fake]" }), null);

      // Comment sanitization (<= 25 words, plain text, no mentions/s!/t!)
      assert.strictEqual(
        sanitizeAchievementComment("s! **Nice job** <@123456789012345678> <:fire:999> on Stone Age!"),
        "Nice job on Stone Age!"
      );
      const longComment = Array.from({ length: 35 }, (_, i) => `word${i + 1}`).join(" ");
      assert.strictEqual(sanitizeAchievementComment(longComment)?.split(/\s+/).length, 25);

      // Duplicate message ID guard
      assert.strictEqual(isDuplicateAchievementMessage("dup_msg_1", 1000), false);
      assert.strictEqual(isDuplicateAchievementMessage("dup_msg_1", 2000), true);
      assert.strictEqual(isDuplicateAchievementMessage("dup_msg_1", 70_000), false);

      // Cooldown & probability logic
      resetAchievementRuntimeState();
      // Probability skip does NOT consume cooldown
      const skipped = tryReserveAchievementCooldown(GUILD_ID, "steve", 120, 600, 0.25, 1000, () => 0.9);
      assert.strictEqual(skipped.allowed, false);
      assert.strictEqual(skipped.reason, "probability_skipped");

      // Next call with passing RNG succeeds
      const reserved1 = tryReserveAchievementCooldown(GUILD_ID, "steve", 120, 600, 0.25, 1001, () => 0.1);
      assert.strictEqual(reserved1.allowed, true);

      // Global cooldown blocks another player within 120s
      const blockedGlobal = tryReserveAchievementCooldown(GUILD_ID, "alex", 120, 600, 1, 60_000, () => 0);
      assert.strictEqual(blockedGlobal.allowed, false);
      assert.strictEqual(blockedGlobal.reason, "global_cooldown");

      // After global cooldown (150s), Alex allowed, Steve still blocked by 600s per-player cooldown
      const blockedPlayer = tryReserveAchievementCooldown(GUILD_ID, "steve", 120, 600, 1, 150_000, () => 0);
      assert.strictEqual(blockedPlayer.allowed, false);
      assert.strictEqual(blockedPlayer.reason, "player_cooldown");

      const allowedAlex = tryReserveAchievementCooldown(GUILD_ID, "alex", 120, 600, 1, 150_000, () => 0);
      assert.strictEqual(allowedAlex.allowed, true);

      // Rollback restores prior state cleanly
      allowedAlex.rollback();
      const allowedAlexRetry = tryReserveAchievementCooldown(GUILD_ID, "alex", 120, 600, 1, 151_000, () => 0);
      assert.strictEqual(allowedAlexRetry.allowed, true);

      console.log("✓ Test 5 passed: Achievement parser, sanitizer, duplicate guard, probability, and cooldown logic verified.");
    }

    // ============================================================
    // 6. End-to-End Achievement Handler Tests (Guards, Concurrency, Failure Rollback)
    // ============================================================
    {
      resetAchievementRuntimeState();
      CognitionQueue.length = 0;
      const client = makeFakeClient();
      const sentComments: string[] = [];
      let genCalls = 0;
      let chatReads = 0;
      let chatWrites = 0;

      (ChatMemory as any).findOne = async () => {
        chatReads++;
        return null;
      };
      (ChatMemory as any).findOneAndUpdate = async () => {
        chatWrites++;
        return null;
      };
      (genAI.models as any).generateContent = async () => {
        genCalls++;
        return { text: "Stone Age already? Careful not to punch a creeper." };
      };

      setGuildMcConfig({
        enabled: true,
        achievementCommentaryEnabled: true,
        achievementCommentaryProbability: 1,
        globalCooldownSeconds: 120,
        perPlayerCooldownSeconds: 600,
      });

      // Guards: webhook ignored, wrong bot ignored, wrong channel ignored, commentary disabled ignored, ordinary message ignored
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_wh",
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          content: "Steve has made the advancement [Stone Age]",
          onSend: (p) => sentComments.push(p.content),
        })
      );
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_wrongbot",
          authorId: OTHER_BOT_ID,
          authorBot: true,
          content: "Steve has made the advancement [Stone Age]",
          onSend: (p) => sentComments.push(p.content),
        })
      );
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_wrongchan",
          channelId: OTHER_CHANNEL_ID,
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "Steve has made the advancement [Stone Age]",
          onSend: (p) => sentComments.push(p.content),
        })
      );
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_death",
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "Steve fell from a high place",
          onSend: (p) => sentComments.push(p.content),
        })
      );
      setGuildMcConfig({ achievementCommentaryEnabled: false });
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_disabled",
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "Steve has made the advancement [Stone Age]",
          onSend: (p) => sentComments.push(p.content),
        })
      );
      assert.strictEqual(sentComments.length, 0);
      assert.strictEqual(genCalls, 0);

      // Re-enable with probability = 1
      setGuildMcConfig({
        enabled: true,
        achievementCommentaryEnabled: true,
        achievementCommentaryProbability: 1,
      });

      // Concurrent events cannot bypass cooldown!
      (genAI.models as any).generateContent = async () => {
        genCalls++;
        await new Promise((r) => setTimeout(r, 25));
        return { text: "Bold move unlocking Stone Age!" };
      };

      await Promise.all([
        handleMinecraftAchievements(
          client,
          makeFakeMessage({
            id: "ach_concurrent_1",
            authorId: BRIDGE_BOT_ID,
            authorBot: true,
            content: "Steve has made the advancement [Stone Age]",
            onSend: (p) => sentComments.push(p.content),
          })
        ),
        handleMinecraftAchievements(
          client,
          makeFakeMessage({
            id: "ach_concurrent_2",
            authorId: BRIDGE_BOT_ID,
            authorBot: true,
            content: "Alex has completed the challenge [Return to Sender]",
            onSend: (p) => sentComments.push(p.content),
          })
        ),
      ]);

      assert.strictEqual(genCalls, 1, "Concurrent achievement bursts must trigger at most 1 Gemini call");
      assert.strictEqual(sentComments.length, 1, "Concurrent achievement bursts must send at most 1 comment");
      assert.strictEqual(chatReads, 0, "Achievement commentary must perform 0 ChatMemory reads");
      assert.strictEqual(chatWrites, 0, "Achievement commentary must perform 0 ChatMemory writes");
      assert.strictEqual(CognitionQueue.length, 0, "Achievement commentary must never enqueue cognition");

      // Duplicate message ID ignored even after cooldown reset
      resetAchievementRuntimeState();
      genCalls = 0;
      sentComments.length = 0;
      setGuildMcConfig({
        globalCooldownSeconds: 0,
        perPlayerCooldownSeconds: 0,
        achievementCommentaryProbability: 1,
      });
      (genAI.models as any).generateContent = async () => {
        genCalls++;
        return { text: "Nice work!" };
      };

      const dupMsg = makeFakeMessage({
        id: "ach_dup_e2e",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Steve has reached the goal [Hired Help]",
        onSend: (p) => sentComments.push(p.content),
      });
      await handleMinecraftAchievements(client, dupMsg);
      await handleMinecraftAchievements(client, dupMsg);
      assert.strictEqual(genCalls, 1, "Duplicate message ID must be processed only once");
      assert.strictEqual(sentComments.length, 1);

      // Generation failure rolls back cooldown safely and posts nothing
      resetAchievementRuntimeState();
      genCalls = 0;
      sentComments.length = 0;
      setGuildMcConfig({
        globalCooldownSeconds: 120,
        perPlayerCooldownSeconds: 600,
        achievementCommentaryProbability: 1,
      });

      (genAI.models as any).generateContent = async () => {
        genCalls++;
        throw new Error("Simulated Gemini failure");
      };
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_fail_1",
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "Steve has made the advancement [Diamonds!]",
          onSend: (p) => sentComments.push(p.content),
        })
      );
      assert.strictEqual(sentComments.length, 0, "Failed generation must send no fallback error comment");

      // Immediately following achievement succeeds because failed generation rolled back cooldown
      (genAI.models as any).generateContent = async () => {
        genCalls++;
        return { text: "Shiny diamonds at last!" };
      };
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_recover_2",
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "Steve has made the advancement [Cover Me with Diamonds]",
          onSend: (p) => sentComments.push(p.content),
        })
      );
      assert.strictEqual(sentComments.length, 1, "Cooldown rollback after generation failure must allow next achievement");

      console.log("✓ Test 6 passed: handleMinecraftAchievements guards, concurrency, dedup, and failure rollback verified.");
    }

    // ============================================================
    // 7. Phase 2 Hardening Regression Tests
    // ============================================================
    {
      const client = makeFakeClient();
      const mc = makeMcConfig();

      // 7A: Plain "Word: s!" system messages are rejected while explicit player formats still work
      assert.strictEqual(parseRelayedPlayerChat("Notice: s! is enabled"), null);
      assert.strictEqual(parseRelayedPlayerChat("Tip: s! help"), null);
      assert.strictEqual(parseRelayedPlayerChat("Usage: s! <question>"), null);
      assert.strictEqual(
        resolveMinecraftDirectMessage(
          makeFakeMessage({
            authorId: BRIDGE_BOT_ID,
            authorBot: true,
            content: "Notice: s! is enabled",
          }),
          mc,
          SERAPHINA_BOT_ID,
          "Seraphina"
        ),
        null
      );
      assert.strictEqual(
        resolveMinecraftDirectMessage(
          makeFakeMessage({
            authorId: WEBHOOK_ID,
            authorBot: true,
            webhookId: WEBHOOK_ID,
            username: "Minecraft",
            content: "Tip: s! help",
          }),
          mc,
          SERAPHINA_BOT_ID,
          "Seraphina"
        ),
        null
      );
      // Explicit supported formats still accepted
      assert.strictEqual(
        parseRelayedPlayerChat("Steve » s! hello")?.normalizedPlayerName,
        "steve"
      );
      assert.strictEqual(
        parseRelayedPlayerChat("**Steve:** s! hello")?.normalizedPlayerName,
        "steve"
      );
      assert.strictEqual(
        parseRelayedPlayerChat("**Steve**: s! hello")?.normalizedPlayerName,
        "steve"
      );
      assert.strictEqual(
        parseRelayedPlayerChat("<Steve> s! hello")?.normalizedPlayerName,
        "steve"
      );

      // 7B: Empty Minecraft commands are rejected across webhook and bridge bot
      for (const emptyPayload of [
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!" },
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!   " },
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> s!" },
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> s!   " },
        { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "<Steve> S!   " },
      ]) {
        assert.strictEqual(
          resolveMinecraftDirectMessage(
            makeFakeMessage({
              authorId: emptyPayload.authorId,
              authorBot: true,
              webhookId: emptyPayload.webhookId,
              username: emptyPayload.username,
              content: emptyPayload.content,
            }),
            mc,
            SERAPHINA_BOT_ID,
            "Seraphina"
          ),
          null,
          `Empty Minecraft command "${emptyPayload.content}" must be rejected`
        );
      }

      // 7C: Bracket-prefixed and relayed player chat cannot spoof achievements; legitimate bracketed advancements still pass
      assert.strictEqual(
        parseMinecraftAchievement({
          content: "[Steve] Alex has made the advancement [Fake]",
        }),
        null
      );
      assert.strictEqual(
        parseMinecraftAchievement({
          content: "🏆 [Steve] Alex has made the advancement [Fake]",
        }),
        null
      );
      assert.strictEqual(
        parseMinecraftAchievement({
          content: "[VIP] Steve has made the advancement [Fake]",
        }),
        null
      );
      assert.strictEqual(
        parseMinecraftAchievement({
          content: "**Steve:** Alex has made the advancement [Fake]",
        }),
        null
      );
      assert.strictEqual(
        parseMinecraftAchievement({
          content: "Steve » Alex has made the advancement [Fake]",
        }),
        null
      );
      assert.deepStrictEqual(
        parseMinecraftAchievement({
          content: "Steve has made the advancement [Stone Age]",
        }),
        {
          playerName: "Steve",
          normalizedPlayerName: "steve",
          achievementTitle: "Stone Age",
          achievementType: "advancement",
        }
      );

      // 7D: Global cooldown map stays bounded (<= 500 entries)
      resetAchievementRuntimeState();
      for (let i = 0; i < 550; i++) {
        tryReserveAchievementCooldown(
          `guild_bound_${i}`,
          "steve",
          120,
          600,
          1,
          10_000 + i,
          () => 0
        );
      }
      assert.ok(
        getAchievementRuntimeStateSizes().globalCooldowns <= 500,
        "globalAchievementCooldowns must stay bounded at <= 500 entries"
      );
      resetAchievementRuntimeState();

      // 7E: Direct Minecraft reply prefix sanitization (Minecraft only; normal Discord replies unchanged)
      assert.strictEqual(sanitizeMinecraftDirectReply("s! hello there"), "hello there");
      assert.strictEqual(sanitizeMinecraftDirectReply("T! check this"), "check this");
      assert.strictEqual(sanitizeMinecraftDirectReply("Normal reply"), "Normal reply");

      setGuildMcConfig();
      const mcSent: string[] = [];
      const humanSent: string[] = [];
      (ChatMemory as any).findOne = async () => null;
      (ChatMemory as any).findOneAndUpdate = async () => ({ userID: "any", messages: [] });
      (genAI.models as any).embedContent = async () => ({ embeddings: undefined });
      (genAI.chats as any).create = () => ({
        sendMessage: async () => ({ text: "s! is my command prefix." }),
      });

      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          id: "mc_sanitize_1",
          authorId: WEBHOOK_ID,
          authorBot: true,
          webhookId: WEBHOOK_ID,
          username: "Steve",
          content: "s! what is your prefix?",
          onSend: (p) => mcSent.push(p.content),
        })
      );
      assert.deepStrictEqual(
        mcSent,
        ["is my command prefix."],
        "Minecraft direct reply must strip accidental leading s!/t! prefix"
      );

      CognitionQueue.length = 0;
      await handleSeraphinaTalk(
        client,
        makeFakeMessage({
          id: "human_unsanitized_1",
          authorId: HUMAN_USER_ID,
          authorBot: false,
          username: "Alice",
          content: "s! what is your prefix?",
          onSend: (p) => humanSent.push(p.content),
        })
      );
      assert.deepStrictEqual(
        humanSent,
        ["s! is my command prefix."],
        "Normal Discord replies must remain unchanged"
      );

      // 7F: channel.send() failure in handleMinecraftAchievements rolls back cooldown cleanly
      resetAchievementRuntimeState();
      setGuildMcConfig({
        enabled: true,
        achievementCommentaryEnabled: true,
        achievementCommentaryProbability: 1,
        globalCooldownSeconds: 120,
        perPlayerCooldownSeconds: 600,
      });
      const sendRecoveryComments: string[] = [];
      (genAI.models as any).generateContent = async () => ({
        text: "Nice achievement!",
      });

      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_send_fail_1",
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "Steve has made the advancement [Stone Age]",
          onSend: async () => {
            throw new Error("Simulated Discord send error");
          },
        })
      );

      // Next achievement immediately succeeds because send failure rolled back cooldown
      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_send_recover_2",
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "Steve has made the advancement [Getting an Upgrade]",
          onSend: (p) => sendRecoveryComments.push(p.content),
        })
      );
      assert.strictEqual(
        sendRecoveryComments.length,
        1,
        "Cooldown rollback after channel.send() failure must allow next achievement"
      );

      // 7G: Seraphina self-message guard in handleToramQuery
      const toramSelfReplies: string[] = [];
      (fs as any).readFileSync = () => Buffer.from("%PDF-1.4 dummy");
      await handleToramQuery(
        client,
        makeFakeMessage({
          id: "toram_self_1",
          authorId: SERAPHINA_BOT_ID,
          authorBot: true,
          content: "t! garyou tensei",
          onSend: (p) => toramSelfReplies.push(p.content),
        })
      );
      assert.strictEqual(
        toramSelfReplies.length,
        0,
        "handleToramQuery must ignore Seraphina's own messages"
      );

      // 7H: Embed-only achievement handling through actual handleMinecraftAchievements event handler
      resetAchievementRuntimeState();
      const embedAchievementReplies: string[] = [];
      (genAI.models as any).generateContent = async () => ({
        text: "Returning fire like a pro, Alex!",
      });

      await handleMinecraftAchievements(
        client,
        makeFakeMessage({
          id: "ach_embed_e2e_1",
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: "",
          embeds: [
            {
              author: {
                name: "Alex has completed the challenge [Return to Sender]",
              },
            },
          ],
          onSend: (p) => embedAchievementReplies.push(p.content),
        })
      );
      assert.deepStrictEqual(
        embedAchievementReplies,
        ["Returning fire like a pro, Alex!"],
        "Embed-only achievement must be handled end-to-end by handleMinecraftAchievements"
      );

      console.log("✓ Test 7 passed: All Phase 2 hardening regression assertions verified.");
    }

    // ============================================================
    // 8. Offline End-to-End Handler Integration Suite (Concurrent Dispatch)
    // ============================================================
    {
      resetAchievementRuntimeState();
      CognitionQueue.length = 0;
      const client = makeFakeClient();
      const guildConfigStore = new Map<string, any>();
      const setE2EGuildConfig = (
        overrides: Partial<IMinecraftConfig> = {},
        guildId: string = GUILD_ID
      ) => {
        const cfg = {
          serverID: guildId,
          moodConfig: { seraphinaMood: "serene" },
          minecraftConfig: makeMcConfig(overrides),
        };
        guildConfigStore.set(guildId, cfg);
        setCachedGuildConfig(guildId, cfg as any);
      };

      (Config as any).findOne = (filter: any) => ({
        lean: async () => guildConfigStore.get(filter?.serverID) ?? null,
      });

      setE2EGuildConfig({
        enabled: true,
        channelID: MC_CHANNEL_ID,
        webhookID: WEBHOOK_ID,
        bridgeBotID: BRIDGE_BOT_ID,
        achievementCommentaryEnabled: true,
        achievementCommentaryProbability: 1,
        globalCooldownSeconds: 120,
        perPlayerCooldownSeconds: 600,
      });
      setE2EGuildConfig(
        {
          enabled: true,
          channelID: GUILD_B_CHANNEL_ID,
          webhookID: GUILD_B_WEBHOOK_ID,
          bridgeBotID: BRIDGE_BOT_ID,
          achievementCommentaryEnabled: false,
        },
        GUILD_B_ID
      );

      // In-memory ChatMemory store so multi-turn identity isolation is verified end-to-end
      const chatStore = new Map<string, { userID: string; messages: any[] }>();
      const sentDeliveries: Array<{ channelId: string; content: string }> = [];
      const convoCalls: Array<{ userId: string; userInput: string }> = [];
      const chatHistorySnapshots: Array<{ userInput: string; history: any[] }> = [];
      const queuePushCalls: any[] = [];
      const retrieveCalls: Array<{ query: string; userId: string }> = [];
      const embeddingUtilCalls: string[] = [];
      const embedApiCalls: string[] = [];
      const searchVectorCalls: Array<{ userId: string; collection: string }> = [];
      const qdrantSearchCalls: string[] = [];
      let qdrantWriteCalls = 0;
      let extractorCalls = 0;
      let openAiCalls = 0;
      let achievementGenCalls = 0;

      const resetIsolationCounters = () => {
        queuePushCalls.length = 0;
        retrieveCalls.length = 0;
        embeddingUtilCalls.length = 0;
        embedApiCalls.length = 0;
        searchVectorCalls.length = 0;
        qdrantSearchCalls.length = 0;
        qdrantWriteCalls = 0;
        extractorCalls = 0;
        openAiCalls = 0;
      };

      (ChatMemory as any).findOne = async (filter: any) => {
        const doc = chatStore.get(filter.userID);
        return doc
          ? { userID: doc.userID, messages: doc.messages.map((m) => ({ ...m })) }
          : null;
      };
      (ChatMemory as any).findOneAndUpdate = async (filter: any, update: any) => {
        const existing = chatStore.get(filter.userID) ?? {
          userID: filter.userID,
          messages: [],
        };
        const pushed = update?.$push?.messages?.$each ?? [];
        const slice = update?.$push?.messages?.$slice;
        const merged = [...existing.messages, ...pushed];
        const nextMessages =
          typeof slice === "number" && slice < 0 ? merged.slice(slice) : merged;
        const updated = { userID: filter.userID, messages: nextMessages };
        chatStore.set(filter.userID, updated);
        return updated;
      };

      // Spy on generateSeraphinaConvoReply while running its real implementation
      convoReplyModule.generateSeraphinaConvoReply = async (
        mood: any,
        userId: string,
        userInput: string,
        memories: string,
        channelContext: string,
        existingMemory?: any
      ) => {
        convoCalls.push({ userId, userInput });
        return origConvoReply(
          mood,
          userId,
          userInput,
          memories,
          channelContext,
          existingMemory
        );
      };

      // Spy on CognitionQueue.push and all retrieval / embedding / Qdrant / extractor boundaries
      (CognitionQueue as any).push = (...items: any[]) => {
        queuePushCalls.push(...items);
        return origQueuePush.apply(CognitionQueue, items);
      };
      retrieveMemoriesModule.retriveRelatedMemories = async (
        interaction: string,
        userId: string
      ) => {
        retrieveCalls.push({ query: interaction, userId });
        return origRetrieveMemories(interaction, userId);
      };
      generateEmbeddingModule.generateEmbedding = async (text: string) => {
        embeddingUtilCalls.push(text);
        return origGenerateEmbedding(text);
      };
      (genAI.models as any).embedContent = async (req: any) => {
        embedApiCalls.push(String(req?.contents ?? ""));
        return { embeddings: [{ values: new Array(768).fill(0.25) }] };
      };
      qdrantModule.searchVector = async (
        embed: number[],
        userId: string,
        collectionName: string
      ) => {
        searchVectorCalls.push({ userId, collection: collectionName });
        return origSearchVector(embed, userId, collectionName);
      };
      (qdrant as any).search = async (collection: string) => {
        qdrantSearchCalls.push(collection);
        return [];
      };
      (qdrant as any).upsert = async () => {
        qdrantWriteCalls++;
        return {};
      };
      (qdrant as any).delete = async () => {
        qdrantWriteCalls++;
        return {};
      };
      (EpisodicMemoryModel as any).find = () => ({ lean: async () => [] });
      (SemanticMemoryModel as any).find = () => ({ lean: async () => [] });
      (RelationshipStateModel as any).findOne = () => ({ lean: async () => null });
      (ReflectiveMemoryModel as any).find = () => ({
        sort: () => ({ limit: () => ({ lean: async () => [] }) }),
      });

      memoryExtractorsModule.extractEpisodicMemory = async () => {
        extractorCalls++;
        return undefined;
      };
      memoryExtractorsModule.extractSemanticMemory = async () => {
        extractorCalls++;
        return undefined;
      };
      memoryExtractorsModule.extractRelationshipMemory = async () => {
        extractorCalls++;
        return undefined;
      };
      memoryExtractorsModule.extractReflectionMemory = async () => {
        extractorCalls++;
        return undefined;
      };
      (openai.responses as any).parse = async () => {
        openAiCalls++;
        return { status: "completed", output_parsed: null };
      };

      (genAI.chats as any).create = (opts: any) => ({
        sendMessage: async (payload: any) => {
          const text = String(payload?.message ?? "");
          chatHistorySnapshots.push({
            userInput: text,
            history: Array.isArray(opts?.history) ? opts.history : [],
          });
          return { text: `Deterministic reply for: ${text.split("\n").pop()}` };
        },
      });
      (genAI.models as any).generateContent = async () => {
        achievementGenCalls++;
        return { text: "Well played out there!" };
      };
      (fs as any).readFileSync = () => Buffer.from("%PDF-1.4 dummy");

      const sendMessageThroughHandlers = async (
        overrides: Parameters<typeof makeFakeMessage>[0]
      ) => {
        const channelId = overrides?.channelId ?? MC_CHANNEL_ID;
        await dispatchMessageCreate(
          client,
          makeFakeMessage({
            ...overrides,
            channelId,
            onSend: (p) => {
              sentDeliveries.push({ channelId, content: p.content });
            },
          })
        );
      };

      // --- 8A: Direct-message routing through actual handlers ---
      // 1. Configured shared webhook: <Steve> s! Hello Seraphina
      resetIsolationCounters();
      await sendMessageThroughHandlers({
        id: "e2e_wh_steve_1",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Minecraft",
        content: "<Steve> s! Hello Seraphina",
      });
      assert.strictEqual(convoCalls.length, 1);
      assert.deepStrictEqual(convoCalls[0], {
        userId: `mc:${GUILD_ID}:name:steve`,
        userInput: "Hello Seraphina",
      });
      assert.strictEqual(sentDeliveries.length, 1);
      assert.strictEqual(sentDeliveries[0].channelId, MC_CHANNEL_ID);
      assert.strictEqual(queuePushCalls.length, 0);
      assert.strictEqual(retrieveCalls.length, 0);
      assert.strictEqual(embeddingUtilCalls.length, 0);
      assert.strictEqual(embedApiCalls.length, 0);
      assert.strictEqual(searchVectorCalls.length, 0);
      assert.strictEqual(qdrantSearchCalls.length, 0);
      assert.strictEqual(qdrantWriteCalls, 0);
      assert.strictEqual(extractorCalls, 0);
      assert.strictEqual(openAiCalls, 0);

      // 2. Configured shared webhook: <Alex> s! How are you?
      resetIsolationCounters();
      await sendMessageThroughHandlers({
        id: "e2e_wh_alex_1",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Minecraft",
        content: "<Alex> s! How are you?",
      });
      assert.strictEqual(convoCalls.length, 2);
      assert.deepStrictEqual(convoCalls[1], {
        userId: `mc:${GUILD_ID}:name:alex`,
        userInput: "How are you?",
      });
      assert.strictEqual(sentDeliveries.length, 2);
      assert.strictEqual(sentDeliveries[1].channelId, MC_CHANNEL_ID);
      assert.strictEqual(queuePushCalls.length, 0);
      assert.strictEqual(retrieveCalls.length, 0);
      assert.strictEqual(embeddingUtilCalls.length, 0);
      assert.strictEqual(searchVectorCalls.length, 0);
      assert.strictEqual(qdrantSearchCalls.length, 0);
      assert.strictEqual(extractorCalls, 0);

      // 3. Configured per-player webhook username: s! Hello
      resetIsolationCounters();
      await sendMessageThroughHandlers({
        id: "e2e_wh_perplayer_1",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "MinerBob",
        content: "s! Hello",
      });
      assert.strictEqual(convoCalls.length, 3);
      assert.deepStrictEqual(convoCalls[2], {
        userId: `mc:${GUILD_ID}:name:minerbob`,
        userInput: "Hello",
      });
      assert.strictEqual(sentDeliveries.length, 3);
      assert.strictEqual(sentDeliveries[2].channelId, MC_CHANNEL_ID);
      assert.strictEqual(queuePushCalls.length, 0);
      assert.strictEqual(retrieveCalls.length, 0);
      assert.strictEqual(embeddingUtilCalls.length, 0);
      assert.strictEqual(searchVectorCalls.length, 0);
      assert.strictEqual(extractorCalls, 0);

      // 4. Configured bridge bot: <Steve> s! What is Minecraft?
      resetIsolationCounters();
      await sendMessageThroughHandlers({
        id: "e2e_bot_steve_1",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        webhookId: null,
        username: "MCBridgeBot",
        content: "<Steve> s! What is Minecraft?",
      });
      assert.strictEqual(convoCalls.length, 4);
      assert.deepStrictEqual(convoCalls[3], {
        userId: `mc:${GUILD_ID}:name:steve`,
        userInput: "What is Minecraft?",
      });
      assert.strictEqual(sentDeliveries.length, 4);
      assert.strictEqual(sentDeliveries[3].channelId, MC_CHANNEL_ID);
      assert.strictEqual(queuePushCalls.length, 0);
      assert.strictEqual(retrieveCalls.length, 0);
      assert.strictEqual(embeddingUtilCalls.length, 0);
      assert.strictEqual(embedApiCalls.length, 0);
      assert.strictEqual(searchVectorCalls.length, 0);
      assert.strictEqual(qdrantSearchCalls.length, 0);
      assert.strictEqual(qdrantWriteCalls, 0);
      assert.strictEqual(extractorCalls, 0);
      assert.strictEqual(openAiCalls, 0);

      // 5. Configured bridge bot: Notice: s! is enabled + ordinary bridge announcements -> rejected
      const countBeforeReject = sentDeliveries.length;
      const convoBeforeReject = convoCalls.length;
      await sendMessageThroughHandlers({
        id: "e2e_bot_notice_1",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: "Notice: s! is enabled",
      });
      await sendMessageThroughHandlers({
        id: "e2e_bot_join_1",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: "Steve joined the game",
      });
      await sendMessageThroughHandlers({
        id: "e2e_bot_started_1",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: "Server has started",
      });
      await sendMessageThroughHandlers({
        id: "e2e_bot_chat_1",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: "<Steve> hello everyone",
      });
      assert.strictEqual(sentDeliveries.length, countBeforeReject);
      assert.strictEqual(convoCalls.length, convoBeforeReject);
      assert.strictEqual(achievementGenCalls, 0);

      // 6. Normal Discord user in configured MC channel: s! Hello Seraphina (non-trivial -> full retrieval + cognition)
      resetIsolationCounters();
      CognitionQueue.length = 0;
      await sendMessageThroughHandlers({
        id: "e2e_human_mc_1",
        channelId: MC_CHANNEL_ID,
        authorId: HUMAN_USER_ID,
        authorBot: false,
        username: "HumanUser",
        content: "s! Hello Seraphina",
      });
      assert.strictEqual(convoCalls[convoCalls.length - 1].userId, HUMAN_USER_ID);
      assert.strictEqual(sentDeliveries[sentDeliveries.length - 1].channelId, MC_CHANNEL_ID);
      assert.strictEqual(retrieveCalls.length, 1, "Normal Discord user must invoke retriveRelatedMemories");
      assert.strictEqual(retrieveCalls[0].userId, HUMAN_USER_ID);
      assert.strictEqual(embeddingUtilCalls.length, 1, "Normal Discord user must invoke generateEmbedding");
      assert.strictEqual(embedApiCalls.length, 1);
      assert.strictEqual(searchVectorCalls.length, 2, "Normal Discord user must query episodic + semantic Qdrant collections");
      assert.strictEqual(qdrantSearchCalls.length, 2);
      assert.strictEqual(qdrantWriteCalls, 0, "No Qdrant writes occur during offline handler test");
      assert.strictEqual(queuePushCalls.length, 1, "Normal Discord user must enqueue CognitionQueue");
      assert.strictEqual(queuePushCalls[0].userId, HUMAN_USER_ID);

      // 7. Normal Discord user outside MC channel: s! Hello (trivial greeting -> replies to OTHER_CHANNEL_ID)
      resetIsolationCounters();
      CognitionQueue.length = 0;
      await sendMessageThroughHandlers({
        id: "e2e_human_other_1",
        channelId: OTHER_CHANNEL_ID,
        authorId: HUMAN_USER_ID,
        authorBot: false,
        username: "HumanUser",
        content: "s! Hello",
      });
      assert.strictEqual(convoCalls[convoCalls.length - 1].userId, HUMAN_USER_ID);
      assert.strictEqual(convoCalls[convoCalls.length - 1].userInput, "Hello");
      assert.strictEqual(sentDeliveries[sentDeliveries.length - 1].channelId, OTHER_CHANNEL_ID);
      assert.strictEqual(retrieveCalls.length, 0, "Trivial greeting preserves existing retrieval skip");
      assert.strictEqual(queuePushCalls.length, 0, "Trivial greeting preserves existing cognition skip");

      // Normal Discord user outside MC channel with non-trivial message -> full pipeline preserved
      resetIsolationCounters();
      CognitionQueue.length = 0;
      await sendMessageThroughHandlers({
        id: "e2e_human_other_2",
        channelId: OTHER_CHANNEL_ID,
        authorId: HUMAN_USER_ID,
        authorBot: false,
        username: "HumanUser",
        content: "s! Tell me about redstone comparators",
      });
      assert.strictEqual(sentDeliveries[sentDeliveries.length - 1].channelId, OTHER_CHANNEL_ID);
      assert.strictEqual(retrieveCalls.length, 1);
      assert.strictEqual(searchVectorCalls.length, 2);
      assert.strictEqual(queuePushCalls.length, 1);
      assert.strictEqual(queuePushCalls[0].userId, HUMAN_USER_ID);

      // --- 8B: Multi-turn shared-webhook identity isolation & cross-guild isolation ---
      chatHistorySnapshots.length = 0;
      await sendMessageThroughHandlers({
        id: "e2e_wh_steve_2",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Minecraft",
        content: "<Steve> s! Remember my earlier questions?",
      });
      const steveSnapshot = chatHistorySnapshots[chatHistorySnapshots.length - 1];
      const steveHistoryText = steveSnapshot.history
        .map((h) => h.parts?.[0]?.text ?? "")
        .join(" | ");
      assert.ok(steveHistoryText.includes("Hello Seraphina"), "Steve must see Steve's prior turn");
      assert.ok(steveHistoryText.includes("What is Minecraft?"), "Steve must see Steve's bridge-bot turn");
      assert.ok(!steveHistoryText.includes("How are you?"), "Steve's history must never contain Alex's turns");

      await sendMessageThroughHandlers({
        id: "e2e_wh_alex_2",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Minecraft",
        content: "<Alex> s! What did I ask before?",
      });
      const alexSnapshot = chatHistorySnapshots[chatHistorySnapshots.length - 1];
      const alexHistoryText = alexSnapshot.history
        .map((h) => h.parts?.[0]?.text ?? "")
        .join(" | ");
      assert.ok(alexHistoryText.includes("How are you?"), "Alex must see Alex's prior turn");
      assert.ok(!alexHistoryText.includes("Hello Seraphina"), "Alex's history must never contain Steve's turns");

      // Different guild produces a distinct identity and empty isolated ChatMemory
      await sendMessageThroughHandlers({
        id: "e2e_guildb_steve_1",
        guildId: GUILD_B_ID,
        channelId: GUILD_B_CHANNEL_ID,
        authorId: GUILD_B_WEBHOOK_ID,
        authorBot: true,
        webhookId: GUILD_B_WEBHOOK_ID,
        username: "Minecraft",
        content: "<Steve> s! Greetings from Guild B",
      });
      const guildBSteveSnapshot = chatHistorySnapshots[chatHistorySnapshots.length - 1];
      assert.strictEqual(guildBSteveSnapshot.history.length, 0, "Steve in Guild B must not inherit Guild A Steve history");
      assert.ok(chatStore.has(`mc:${GUILD_ID}:name:steve`));
      assert.ok(chatStore.has(`mc:${GUILD_ID}:name:alex`));
      assert.ok(chatStore.has(`mc:${GUILD_B_ID}:name:steve`));
      assert.ok(!chatStore.has(WEBHOOK_ID), "Webhook ID must never become a player identity");
      assert.ok(!chatStore.has(BRIDGE_BOT_ID), "Bridge bot ID must never become a player identity");
      assert.ok(!chatStore.has(GUILD_B_WEBHOOK_ID), "Guild B webhook ID must never become a player identity");

      // --- 8C: Complete Achievement Commentary Flow + Handler-Level Security Regressions ---
      resetAchievementRuntimeState();
      resetIsolationCounters();
      CognitionQueue.length = 0;
      sentDeliveries.length = 0;
      achievementGenCalls = 0;
      const chatStoreCountBeforeAch = chatStore.size;
      const convoCountBeforeAch = convoCalls.length;

      let fakeNow = 1_000_000;
      Date.now = () => fakeNow;

      // Probability gate respected through actual handleMinecraftAchievements
      setE2EGuildConfig({
        enabled: true,
        achievementCommentaryEnabled: true,
        achievementCommentaryProbability: 0.25,
        globalCooldownSeconds: 120,
        perPlayerCooldownSeconds: 600,
      });

      Math.random = () => 0.9; // above 0.25 -> skip without consuming cooldown
      await sendMessageThroughHandlers({
        id: "e2e_ach_prob_skip",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Steve has made the advancement [Stone Age]",
      });
      assert.strictEqual(achievementGenCalls, 0, "Probability miss must not invoke Gemini");
      assert.strictEqual(sentDeliveries.length, 0);

      // 1) Advancement succeeds when RNG passes (proves skip did not consume cooldown)
      Math.random = () => 0.1;
      await sendMessageThroughHandlers({
        id: "e2e_ach_advancement",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Steve has made the advancement [Stone Age]",
      });
      assert.strictEqual(achievementGenCalls, 1);
      assert.strictEqual(sentDeliveries.length, 1);
      assert.strictEqual(sentDeliveries[0].channelId, MC_CHANNEL_ID);

      // Global cooldown blocks Alex at +60s (within 120s global cooldown)
      fakeNow += 60_000;
      await sendMessageThroughHandlers({
        id: "e2e_ach_global_blocked",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Alex has completed the challenge [How Did We Get Here?]",
      });
      assert.strictEqual(achievementGenCalls, 1, "Global cooldown must block Alex within 120s");

      // Advance to +150s from start (past 120s global cooldown, still within Steve's 600s per-player cooldown)
      fakeNow += 90_000;
      await sendMessageThroughHandlers({
        id: "e2e_ach_player_blocked",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Steve has reached the goal [Hired Help]",
      });
      assert.strictEqual(achievementGenCalls, 1, "Per-player cooldown must block Steve within 600s");

      // 2) Challenge completed succeeds for Alex at +150s
      await sendMessageThroughHandlers({
        id: "e2e_ach_challenge",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Alex has completed the challenge [How Did We Get Here?]",
      });
      assert.strictEqual(achievementGenCalls, 2);
      assert.strictEqual(sentDeliveries.length, 2);

      // 3) Goal reached succeeds for Steve once both cooldowns expire (+650s after Alex, +800s after Steve)
      fakeNow += 650_000;
      await sendMessageThroughHandlers({
        id: "e2e_ach_goal",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Steve has reached the goal [Hired Help]",
      });
      assert.strictEqual(achievementGenCalls, 3);
      assert.strictEqual(sentDeliveries.length, 3);

      // 4) Achievement earned succeeds for Alex after global cooldown (+150s)
      fakeNow += 150_000;
      await sendMessageThroughHandlers({
        id: "e2e_ach_earned",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Alex has just earned the achievement [Getting Wood]",
      });
      assert.strictEqual(achievementGenCalls, 4);
      assert.strictEqual(sentDeliveries.length, 4);

      // Handler-level security regressions across all 3 handlers
      fakeNow += 700_000; // clear all cooldowns so only security guards can reject
      const deliveriesBeforeSecurity = sentDeliveries.length;
      const achGenBeforeSecurity = achievementGenCalls;

      // Human user cannot trigger achievement commentary
      await sendMessageThroughHandlers({
        id: "e2e_sec_human_ach",
        authorId: HUMAN_USER_ID,
        authorBot: false,
        content: "Steve has made the advancement [Stone Age]",
      });
      // Seraphina cannot trigger herself on achievement text
      await sendMessageThroughHandlers({
        id: "e2e_sec_self_ach",
        authorId: SERAPHINA_BOT_ID,
        authorBot: true,
        content: "Steve has made the advancement [Stone Age]",
      });
      // Player chat spoofing achievements through bridge bot rejected
      for (const [idx, spoof] of [
        "<Steve> Alex has made the advancement [Fake]",
        "[Steve] Alex has made the advancement [Fake]",
        "**Steve:** Alex has made the advancement [Fake]",
        "Steve » Alex has made the advancement [Fake]",
      ].entries()) {
        await sendMessageThroughHandlers({
          id: `e2e_sec_spoof_${idx}`,
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          content: spoof,
        });
      }
      // Empty s! commands rejected by handleSeraphinaTalk
      for (const [idx, payload] of [
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!" },
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!   " },
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> s!   " },
        { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "<Steve> s!" },
      ].entries()) {
        await sendMessageThroughHandlers({
          id: `e2e_sec_empty_${idx}`,
          authorId: payload.authorId,
          authorBot: true,
          webhookId: payload.webhookId,
          username: payload.username,
          content: payload.content,
        });
      }
      // t! commands from webhook and bridge bot rejected
      for (const [idx, payload] of [
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "t! garyou tensei" },
        { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> t! garyou tensei" },
        { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "t! garyou tensei" },
        { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "<Steve> t! garyou tensei" },
      ].entries()) {
        await sendMessageThroughHandlers({
          id: `e2e_sec_toram_${idx}`,
          authorId: payload.authorId,
          authorBot: true,
          webhookId: payload.webhookId,
          username: payload.username,
          content: payload.content,
        });
      }
      // Disabled integration (enabled: false) rejects bridge-bot direct s! AND achievements even if achievementCommentaryEnabled is true
      setE2EGuildConfig({
        enabled: false,
        achievementCommentaryEnabled: true,
        achievementCommentaryProbability: 1,
      });
      await sendMessageThroughHandlers({
        id: "e2e_sec_disabled_s",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "<Steve> s! are you disabled?",
      });
      await sendMessageThroughHandlers({
        id: "e2e_sec_disabled_ach",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        content: "Steve has made the advancement [Stone Age]",
      });

      assert.strictEqual(sentDeliveries.length, deliveriesBeforeSecurity, "All security regression cases must be rejected");
      assert.strictEqual(achievementGenCalls, achGenBeforeSecurity);
      assert.strictEqual(convoCalls.length, convoCountBeforeAch);
      assert.strictEqual(chatStore.size, chatStoreCountBeforeAch);
      assert.strictEqual(queuePushCalls.length, 0);
      assert.strictEqual(retrieveCalls.length, 0);
      assert.strictEqual(embeddingUtilCalls.length, 0);
      assert.strictEqual(embedApiCalls.length, 0);
      assert.strictEqual(searchVectorCalls.length, 0);
      assert.strictEqual(qdrantSearchCalls.length, 0);
      assert.strictEqual(qdrantWriteCalls, 0);
      assert.strictEqual(extractorCalls, 0);
      assert.strictEqual(openAiCalls, 0);

      console.log("✓ Test 8 passed: Offline end-to-end multi-handler routing, identity isolation, cognition bypass, achievement flow, and security regressions verified.");
    }
  } finally {
    CognitionQueue.length = 0;
    resetAchievementRuntimeState();
    invalidateGuildConfigCache(GUILD_ID);
    invalidateGuildConfigCache(GUILD_B_ID);
    (ChatMemory as any).findOne = origFindOne;
    (ChatMemory as any).findOneAndUpdate = origFindOneAndUpdate;
    (Config as any).findOne = origConfigFindOne;
    (genAI.models as any).embedContent = origEmbedContent;
    (genAI.chats as any).create = origChatsCreate;
    (genAI.models as any).generateContent = origGenerateContent;
    (fs as any).readFileSync = origReadFileSync;
    Math.random = origMathRandom;
    Date.now = origDateNow;
    (CognitionQueue as any).push = origQueuePush;
    convoReplyModule.generateSeraphinaConvoReply = origConvoReply;
    retrieveMemoriesModule.retriveRelatedMemories = origRetrieveMemories;
    generateEmbeddingModule.generateEmbedding = origGenerateEmbedding;
    qdrantModule.searchVector = origSearchVector;
    (qdrant as any).search = origQdrantSearch;
    (qdrant as any).upsert = origQdrantUpsert;
    (qdrant as any).delete = origQdrantDelete;
    memoryExtractorsModule.extractEpisodicMemory = origExtractEpisodic;
    memoryExtractorsModule.extractSemanticMemory = origExtractSemantic;
    memoryExtractorsModule.extractRelationshipMemory = origExtractRelationship;
    memoryExtractorsModule.extractReflectionMemory = origExtractReflection;
    (openai.responses as any).parse = origOpenAiParse;
    (EpisodicMemoryModel as any).find = origEpiFind;
    (SemanticMemoryModel as any).find = origSemFind;
    (RelationshipStateModel as any).findOne = origRelFindOne;
    (ReflectiveMemoryModel as any).find = origRefFind;
  }

  console.log("\nAll Minecraft Integration Phase 2 Bridge & Achievement Tests Passed Successfully!");
};

runTests().catch((err) => {
  console.error("Minecraft Phase 2 tests failed:", err);
  process.exit(1);
});
