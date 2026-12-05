import assert from "assert";
import {
  ChannelType,
  Client,
  ClientUser,
  Collection,
  IntentsBitField,
  Message,
  User,
} from "discord.js";
import { CognitionQueue } from "../cognition/queues.ts/cognitionQueue";
import { openai } from "../cognition/utils/openai";
import { qdrant } from "../cognition/vector/qdrant";
import handleMinecraftAchievements from "../events/messageCreate/handleMinecraftAchievements";
import handleMinecraftTranslation from "../events/messageCreate/handleMinecraftTranslation";
import handleSeraphinaTalk from "../events/messageCreate/handleSeraphinaTalk";
import handleToramQuery from "../events/messageCreate/handleToramQuery";
import eventHandler from "../handlers/eventHandler";
import ChatMemory from "../models/chatMemorySchema";
import Config from "../models/configSchema";
import UserModel from "../models/userSchema";
import EpisodicMemoryModel from "../models/cognition/episodicMemorySchema";
import ReflectiveMemoryModel from "../models/cognition/reflectiveMemorySchema";
import RelationshipStateModel from "../models/cognition/relationshipStateSchema";
import SemanticMemoryModel from "../models/cognition/semanticMemorySchema";
import {
  invalidateGuildConfigCache,
  setCachedGuildConfig,
} from "../utils/configCache";
import { IMinecraftConfig } from "../utils/interfaces";
import { aiModel, genAI } from "../utils/LLMUtils/seraphinaPrompt";
import {
  MAX_TRANSLATION_INPUT_CHARS,
  MAX_TRANSLATION_OUTPUT_CHARS,
  sanitizeTranslationOutput,
  TRANSLATION_FAILURE_MESSAGE,
  TRANSLATION_TOO_LONG_MESSAGE,
  translateMinecraftMessage,
} from "../utils/LLMUtils/translateMinecraftMessage";
import {
  parseMinecraftTranslationCommand,
  TRANSLATION_USAGE_MESSAGE,
} from "../utils/minecraftBridgeUtils";

const retrieveMemoriesModule = require("../cognition/vector/retrieveMemories");
const generateEmbeddingModule = require("../cognition/vector/generateEmbedding");
const qdrantModule = require("../cognition/vector/qdrant");
const memoryExtractorsModule = require("../cognition/vector/memoryExtractors");

const GUILD_ID = "940123225831120947";
const WRONG_GUILD_ID = "940888888888888888";
const MC_CHANNEL_ID = "111111111111111111";
const OTHER_CHANNEL_ID = "222222222222222222";
const WEBHOOK_ID = "333333333333333333";
const OTHER_WEBHOOK_ID = "444444444444444444";
const BRIDGE_BOT_ID = "555555555555555555";
const OTHER_BOT_ID = "666666666666666666";
const SERAPHINA_BOT_ID = "777777777777777777";
const HUMAN_USER_ID = "888888888888888888";

const DEFAULT_LEVEL_CONFIG = {
  ignoredChannels: [],
  notificationChannelID: "",
  xpCooldown: 5000,
  levelRoles: [],
  xpFromAttachments: true,
  xpFromEmbeds: true,
  xpFromEmojis: true,
  xpFromStickers: true,
  xpFromText: true,
};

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

const setGuildMcConfig = (overrides: Partial<IMinecraftConfig> = {}) => {
  setCachedGuildConfig(GUILD_ID, {
    serverID: GUILD_ID,
    moodConfig: { seraphinaMood: "serene" },
    minecraftConfig: makeMcConfig(overrides),
  } as any);
};

const makeFakeClient = () =>
  ({
    user: { id: SERAPHINA_BOT_ID, username: "Seraphina" },
  }) as any;

const makeFakeMessage = (
  overrides: {
    id?: string;
    channelId?: string;
    authorId?: string;
    authorBot?: boolean;
    username?: string;
    webhookId?: string | null;
    content?: string;
    onSend?: (payload: any) => unknown;
  } = {}
) =>
  ({
    id: overrides.id ?? "tl_msg_1",
    content: overrides.content ?? "",
    guild: { id: GUILD_ID },
    author: {
      id: overrides.authorId ?? HUMAN_USER_ID,
      bot: overrides.authorBot ?? false,
      username: overrides.username ?? "DiscordPlayer",
      displayName: overrides.username ?? "DiscordPlayer",
    },
    member: overrides.webhookId
      ? null
      : { displayName: overrides.username ?? "DiscordPlayer" },
    webhookId: overrides.webhookId ?? null,
    attachments: new Map(),
    embeds: [],
    channel: {
      id: overrides.channelId ?? MC_CHANNEL_ID,
      type: ChannelType.GuildText,
      messages: {
        fetch: async () => new Map(),
      },
      send: async (payload: any) => {
        if (overrides.onSend) {
          await overrides.onSend(payload);
        }
      },
    },
  }) as any;

const runTests = async () => {
  console.log("Starting Minecraft Translation (tl!) Offline Tests...\n");

  const origGenerateContent = genAI.models.generateContent;
  const origEmbedContent = genAI.models.embedContent;
  const origChatsCreate = genAI.chats.create;
  const origChatFindOne = ChatMemory.findOne;
  const origChatFindOneAndUpdate = ChatMemory.findOneAndUpdate;
  const origChatCreate = ChatMemory.create;
  const origChatUpdateOne = ChatMemory.updateOne;
  const origConfigFindOne = Config.findOne;
  const origConfigUpdateOne = Config.updateOne;
  const origConfigFindOneAndUpdate = Config.findOneAndUpdate;
  const origConfigCreate = Config.create;
  const origUserFindOne = UserModel.findOne;
  const origQueuePush = CognitionQueue.push;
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
    // 1. Command Parsing Tests
    // ============================================================
    {
      // Valid quoted & unquoted formats
      assert.deepStrictEqual(
        parseMinecraftTranslationCommand('tl! id "Hello everyone!"'),
        {
          valid: true,
          targetLanguageCode: "id",
          sourceText: "Hello everyone!",
        }
      );
      assert.deepStrictEqual(
        parseMinecraftTranslationCommand("tl! hi How are you?"),
        {
          valid: true,
          targetLanguageCode: "hi",
          sourceText: "How are you?",
        }
      );
      assert.deepStrictEqual(
        parseMinecraftTranslationCommand('tl! ja "Good morning!"'),
        {
          valid: true,
          targetLanguageCode: "ja",
          sourceText: "Good morning!",
        }
      );

      // Mixed-case prefix and language code
      assert.deepStrictEqual(
        parseMinecraftTranslationCommand('TL! ID "Hello everyone!"'),
        {
          valid: true,
          targetLanguageCode: "id",
          sourceText: "Hello everyone!",
        }
      );
      assert.deepStrictEqual(
        parseMinecraftTranslationCommand("Tl! Ja Good morning!"),
        {
          valid: true,
          targetLanguageCode: "ja",
          sourceText: "Good morning!",
        }
      );

      // Text containing punctuation and quotation marks
      assert.deepStrictEqual(
        parseMinecraftTranslationCommand(
          'tl! id He said "hello, world!" — right?'
        ),
        {
          valid: true,
          targetLanguageCode: "id",
          sourceText: 'He said "hello, world!" — right?',
        }
      );
      assert.deepStrictEqual(
        parseMinecraftTranslationCommand(
          'tl! id "He said \\"hello!\\" — isn\'t it great?"'
        ),
        {
          valid: true,
          targetLanguageCode: "id",
          sourceText: 'He said "hello!" — isn\'t it great?',
        }
      );

      // Non-tl! messages return null
      assert.strictEqual(parseMinecraftTranslationCommand("Hello everyone!"), null);
      assert.strictEqual(parseMinecraftTranslationCommand("s! hello"), null);

      // Missing language code
      for (const input of ["tl!", "tl!   ", 'tl! "Hello everyone!"']) {
        const res = parseMinecraftTranslationCommand(input);
        assert.strictEqual(res?.valid, false, `Expected invalid for: ${input}`);
        assert.strictEqual(
          !res?.valid ? res?.usageMessage : "",
          TRANSLATION_USAGE_MESSAGE
        );
      }

      // Invalid language code (never interpret missing/invalid code as source text)
      for (const input of [
        "tl! zz Hello",
        "tl! eng Hello",
        "tl! 12 Hello",
        "tl! en-US Hello",
        "tl! Hello everyone!",
        "tl!id Hello",
      ]) {
        const res = parseMinecraftTranslationCommand(input);
        assert.strictEqual(res?.valid, false, `Expected invalid for: ${input}`);
        assert.strictEqual(
          !res?.valid ? res?.reason : "",
          "invalid_language_code"
        );
        assert.strictEqual(
          !res?.valid ? res?.usageMessage : "",
          TRANSLATION_USAGE_MESSAGE
        );
      }

      // Missing text
      for (const input of ["tl! id", "tl! id   "]) {
        const res = parseMinecraftTranslationCommand(input);
        assert.strictEqual(res?.valid, false);
        assert.strictEqual(!res?.valid ? res?.reason : "", "missing_text");
        assert.strictEqual(
          !res?.valid ? res?.usageMessage : "",
          TRANSLATION_USAGE_MESSAGE
        );
      }

      // Empty quoted text
      for (const input of ['tl! id ""', 'tl! id "   "']) {
        const res = parseMinecraftTranslationCommand(input);
        assert.strictEqual(res?.valid, false);
        assert.strictEqual(!res?.valid ? res?.reason : "", "empty_quoted_text");
        assert.strictEqual(
          !res?.valid ? res?.usageMessage : "",
          TRANSLATION_USAGE_MESSAGE
        );
      }

      // Malformed quotation marks
      for (const input of [
        'tl! id "Hello everyone!',
        'tl! id "Hello" extra',
        'tl! id Hello everyone!"',
      ]) {
        const res = parseMinecraftTranslationCommand(input);
        assert.strictEqual(res?.valid, false, `Expected malformed quotes for: ${input}`);
        assert.strictEqual(!res?.valid ? res?.reason : "", "malformed_quotes");
        assert.strictEqual(
          !res?.valid ? res?.usageMessage : "",
          TRANSLATION_USAGE_MESSAGE
        );
      }

      console.log("✓ Test 1 passed: tl! command parsing and validation verified.");
    }

    // ============================================================
    // 2. Translation Generation, Prompting, Sanitization & Error Handling
    // ============================================================
    {
      const capturedRequests: any[] = [];
      (genAI.models as any).generateContent = async (req: any) => {
        capturedRequests.push(req);
        return { text: "Halo semuanya! Temui Steve di x=100 https://example.com" };
      };

      const translated = await translateMinecraftMessage(
        "id",
        "Hello everyone! Meet Steve at x=100 https://example.com"
      );
      assert.strictEqual(capturedRequests.length, 1, "Must make exactly 1 Gemini call");
      assert.strictEqual(capturedRequests[0].model, aiModel);
      const sentPrompt = String(
        capturedRequests[0].contents?.[0]?.parts?.[0]?.text ?? ""
      );
      assert.ok(
        sentPrompt.includes("ISO 639-1: id"),
        "Prompt must pass the target language code"
      );
      assert.ok(
        sentPrompt.includes(
          "Hello everyone! Meet Steve at x=100 https://example.com"
        ),
        "Prompt must preserve source text"
      );
      assert.strictEqual(
        translated,
        "Halo semuanya! Temui Steve di x=100 https://example.com"
      );

      // Model error handled safely without leaking API error text and without retrying
      capturedRequests.length = 0;
      (genAI.models as any).generateContent = async (req: any) => {
        capturedRequests.push(req);
        throw new Error("Simulated secret API quota error");
      };
      const failedResult = await translateMinecraftMessage("hi", "How are you?");
      assert.strictEqual(capturedRequests.length, 1, "Must not retry on failure");
      assert.strictEqual(failedResult, TRANSLATION_FAILURE_MESSAGE);
      assert.ok(!failedResult.includes("secret API quota error"));

      // Overly long input rejected before calling Gemini
      capturedRequests.length = 0;
      const tooLongResult = await translateMinecraftMessage(
        "ja",
        "a".repeat(MAX_TRANSLATION_INPUT_CHARS + 50)
      );
      assert.strictEqual(capturedRequests.length, 0);
      assert.strictEqual(tooLongResult, TRANSLATION_TOO_LONG_MESSAGE);

      // Output sanitization: no mentions, no command prefixes, length bounded
      assert.strictEqual(
        sanitizeTranslationOutput(
          "tl! s! <@123456789012345678> <@&987654321> @everyone @here Halo!"
        ),
        "everyone here Halo!"
      );
      assert.strictEqual(sanitizeTranslationOutput("t!   Bonjour!"), "Bonjour!");
      const hugeOutput = "x".repeat(MAX_TRANSLATION_OUTPUT_CHARS + 500);
      const bounded = sanitizeTranslationOutput(hugeOutput);
      assert.ok(bounded && bounded.length <= MAX_TRANSLATION_OUTPUT_CHARS);
      assert.ok(bounded!.length < 2000, "Output must remain below Discord's 2000-char limit");

      console.log("✓ Test 2 passed: Translation generation, sanitization, limits, and error handling verified.");
    }

    // ============================================================
    // 3. Handler-Level Minecraft-Only Routing & Strict Zero-Memory Isolation
    // ============================================================
    {
      const client = makeFakeClient();
      setGuildMcConfig({ enabled: true });

      const sentPayloads: Array<{ channelId: string; payload: any }> = [];
      let geminiGenCalls = 0;
      let chatReads = 0;
      let chatWrites = 0;
      let queuePushes = 0;
      let retrievalCalls = 0;
      let embeddingUtilCalls = 0;
      let embedApiCalls = 0;
      let searchVectorCalls = 0;
      let qdrantCalls = 0;
      let extractorCalls = 0;
      let openAiCalls = 0;
      let mongoWrites = 0;
      let longTermModelReads = 0;

      (genAI.models as any).generateContent = async (req: any) => {
        geminiGenCalls++;
        const promptText = String(req?.contents?.[0]?.parts?.[0]?.text ?? "");
        if (promptText.includes("ISO 639-1: id")) {
          return { text: "tl! @everyone Halo semuanya!" };
        }
        if (promptText.includes("ISO 639-1: hi")) {
          return { text: "आप कैसे हैं?" };
        }
        return { text: "おはようございます！" };
      };
      (genAI.chats as any).create = () => {
        throw new Error("handleSeraphinaTalk should not be invoked for tl! messages");
      };

      // Memory / DB / Cognition spies
      (ChatMemory as any).findOne = async () => {
        chatReads++;
        return null;
      };
      (ChatMemory as any).findOneAndUpdate = async () => {
        chatWrites++;
        return null;
      };
      (ChatMemory as any).create = async () => {
        chatWrites++;
        return null;
      };
      (ChatMemory as any).updateOne = async () => {
        chatWrites++;
        return null;
      };
      (Config as any).findOne = () => {
        mongoWrites++;
        return { lean: async () => null };
      };
      (Config as any).updateOne = async () => {
        mongoWrites++;
        return null;
      };
      (Config as any).findOneAndUpdate = async () => {
        mongoWrites++;
        return null;
      };
      (Config as any).create = async () => {
        mongoWrites++;
        return null;
      };
      (CognitionQueue as any).push = (...items: any[]) => {
        queuePushes += items.length;
        return origQueuePush.apply(CognitionQueue, items);
      };
      retrieveMemoriesModule.retriveRelatedMemories = async () => {
        retrievalCalls++;
        return "";
      };
      generateEmbeddingModule.generateEmbedding = async () => {
        embeddingUtilCalls++;
        return [];
      };
      (genAI.models as any).embedContent = async () => {
        embedApiCalls++;
        return { embeddings: undefined };
      };
      qdrantModule.searchVector = async () => {
        searchVectorCalls++;
        return [];
      };
      (qdrant as any).search = async () => {
        qdrantCalls++;
        return [];
      };
      (qdrant as any).upsert = async () => {
        qdrantCalls++;
        return {};
      };
      (qdrant as any).delete = async () => {
        qdrantCalls++;
        return {};
      };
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
      (EpisodicMemoryModel as any).find = () => {
        longTermModelReads++;
        return { lean: async () => [] };
      };
      (SemanticMemoryModel as any).find = () => {
        longTermModelReads++;
        return { lean: async () => [] };
      };
      (RelationshipStateModel as any).findOne = () => {
        longTermModelReads++;
        return { lean: async () => null };
      };
      (ReflectiveMemoryModel as any).find = () => {
        longTermModelReads++;
        return { sort: () => ({ limit: () => ({ lean: async () => [] }) }) };
      };

      const dispatchAllHandlers = async (
        overrides: Parameters<typeof makeFakeMessage>[0]
      ) => {
        const channelId = overrides?.channelId ?? MC_CHANNEL_ID;
        const msg = makeFakeMessage({
          ...overrides,
          channelId,
          onSend: (payload) => sentPayloads.push({ channelId, payload }),
        });
        await Promise.all([
          handleMinecraftTranslation(client, msg),
          handleSeraphinaTalk(client, msg),
          handleMinecraftAchievements(client, msg),
          handleToramQuery(client, msg),
        ]);
      };

      // Accepted: Configured shared webhook (<Steve>, **Alex:**, MinerBob »)
      await dispatchAllHandlers({
        id: "tl_wh_shared_1",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Minecraft",
        content: '<Steve> tl! id "Hello everyone!"',
      });
      assert.strictEqual(geminiGenCalls, 1);
      assert.strictEqual(sentPayloads.length, 1);
      assert.strictEqual(sentPayloads[0].channelId, MC_CHANNEL_ID);
      assert.strictEqual(
        sentPayloads[0].payload.content,
        "everyone Halo semuanya!",
        "Command prefix and @everyone must be stripped from sent translation"
      );
      assert.deepStrictEqual(sentPayloads[0].payload.allowedMentions, {
        parse: [],
      });

      // Accepted: Configured per-player webhook
      await dispatchAllHandlers({
        id: "tl_wh_perplayer_1",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Alex",
        content: "tl! hi How are you?",
      });
      assert.strictEqual(geminiGenCalls, 2);
      assert.strictEqual(sentPayloads.length, 2);
      assert.strictEqual(sentPayloads[1].payload.content, "आप कैसे हैं?");

      // Accepted: Configured bridge bot with valid relayed player chat
      await dispatchAllHandlers({
        id: "tl_bot_relayed_1",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        webhookId: null,
        username: "MCBridgeBot",
        content: 'MinerBob » tl! ja "Good morning!"',
      });
      assert.strictEqual(geminiGenCalls, 3);
      assert.strictEqual(sentPayloads.length, 3);
      assert.strictEqual(sentPayloads[2].payload.content, "おはようございます！");

      // Invalid tl! syntax from authorized Minecraft player returns usage without calling Gemini
      await dispatchAllHandlers({
        id: "tl_invalid_usage_1",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Steve",
        content: 'tl! "Missing code"',
      });
      assert.strictEqual(geminiGenCalls, 3, "Invalid syntax must not call Gemini");
      assert.strictEqual(sentPayloads.length, 4);
      assert.strictEqual(
        sentPayloads[3].payload.content,
        TRANSLATION_USAGE_MESSAGE
      );

      // Rejected sources: normal human (MC channel & other channel), unconfigured bot, unconfigured webhook,
      // wrong channel, ordinary announcements, system messages, Seraphina self-message, disabled integration
      const sentBeforeRejects = sentPayloads.length;
      const genBeforeRejects = geminiGenCalls;

      // Normal Discord human in configured MC channel
      await dispatchAllHandlers({
        id: "tl_rej_human_mc",
        channelId: MC_CHANNEL_ID,
        authorId: HUMAN_USER_ID,
        authorBot: false,
        username: "DiscordHuman",
        content: 'tl! id "Hello everyone!"',
      });
      // Normal Discord human outside MC channel
      await dispatchAllHandlers({
        id: "tl_rej_human_other",
        channelId: OTHER_CHANNEL_ID,
        authorId: HUMAN_USER_ID,
        authorBot: false,
        username: "DiscordHuman",
        content: 'tl! id "Hello everyone!"',
      });
      // Unconfigured bot
      await dispatchAllHandlers({
        id: "tl_rej_other_bot",
        authorId: OTHER_BOT_ID,
        authorBot: true,
        username: "RandomBot",
        content: '<Steve> tl! id "Hello"',
      });
      // Unconfigured webhook
      await dispatchAllHandlers({
        id: "tl_rej_other_wh",
        authorId: OTHER_WEBHOOK_ID,
        authorBot: true,
        webhookId: OTHER_WEBHOOK_ID,
        username: "Steve",
        content: 'tl! id "Hello"',
      });
      // Wrong channel (configured webhook & configured bridge bot)
      await dispatchAllHandlers({
        id: "tl_rej_wrong_chan_wh",
        channelId: OTHER_CHANNEL_ID,
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Steve",
        content: 'tl! id "Hello"',
      });
      await dispatchAllHandlers({
        id: "tl_rej_wrong_chan_bot",
        channelId: OTHER_CHANNEL_ID,
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: '<Steve> tl! id "Hello"',
      });
      // Ordinary bridge announcements & system messages
      await dispatchAllHandlers({
        id: "tl_rej_notice",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: "Notice: tl! id is enabled",
      });
      await dispatchAllHandlers({
        id: "tl_rej_join",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: "Steve joined the game",
      });
      await dispatchAllHandlers({
        id: "tl_rej_shared_wh_system",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Minecraft",
        content: 'tl! id "System message without player"',
      });
      // Seraphina's own message
      await dispatchAllHandlers({
        id: "tl_rej_self",
        authorId: SERAPHINA_BOT_ID,
        authorBot: true,
        username: "Seraphina",
        content: '<Steve> tl! id "Loop test"',
      });
      // Disabled integration
      setGuildMcConfig({ enabled: false });
      await dispatchAllHandlers({
        id: "tl_rej_disabled_wh",
        authorId: WEBHOOK_ID,
        authorBot: true,
        webhookId: WEBHOOK_ID,
        username: "Steve",
        content: 'tl! id "Hello"',
      });
      await dispatchAllHandlers({
        id: "tl_rej_disabled_bot",
        authorId: BRIDGE_BOT_ID,
        authorBot: true,
        username: "MCBridgeBot",
        content: '<Steve> tl! id "Hello"',
      });

      assert.strictEqual(
        sentPayloads.length,
        sentBeforeRejects,
        "All unauthorized, human, wrong-channel, announcement, self, and disabled tl! messages must be rejected"
      );
      assert.strictEqual(geminiGenCalls, genBeforeRejects);

      // Strict stateless / zero-memory assertions
      assert.strictEqual(chatReads, 0, "tl! must perform 0 ChatMemory reads");
      assert.strictEqual(chatWrites, 0, "tl! must perform 0 ChatMemory writes");
      assert.strictEqual(queuePushes, 0, "tl! must perform 0 CognitionQueue pushes");
      assert.strictEqual(CognitionQueue.length, 0);
      assert.strictEqual(retrievalCalls, 0, "tl! must perform 0 memory retrieval calls");
      assert.strictEqual(embeddingUtilCalls, 0, "tl! must perform 0 embedding utility calls");
      assert.strictEqual(embedApiCalls, 0, "tl! must perform 0 embedding API calls");
      assert.strictEqual(searchVectorCalls, 0, "tl! must perform 0 Qdrant searchVector calls");
      assert.strictEqual(qdrantCalls, 0, "tl! must perform 0 Qdrant calls");
      assert.strictEqual(extractorCalls, 0, "tl! must perform 0 long-term extractor calls");
      assert.strictEqual(openAiCalls, 0, "tl! must perform 0 OpenAI calls");
      assert.strictEqual(mongoWrites, 0, "tl! must perform 0 MongoDB persistence/fallback calls");
      assert.strictEqual(longTermModelReads, 0, "tl! must perform 0 long-term memory model reads");

      console.log("✓ Test 3 passed: Minecraft-only routing, non-interference, and strict zero-memory isolation verified.");
    }

    // ============================================================
    // 4. Realistic discord.js Webhook & Production eventHandler Dispatch Tests
    // ============================================================
    {
      const realClient = new Client({
        intents: [
          IntentsBitField.Flags.Guilds,
          IntentsBitField.Flags.GuildMessages,
          IntentsBitField.Flags.MessageContent,
        ],
      });

      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason);
      };
      process.on("unhandledRejection", onUnhandledRejection);

      try {
        const rawSelf = {
          id: SERAPHINA_BOT_ID,
          username: "Seraphina",
          discriminator: "0",
          bot: true,
          avatar: null,
        };
        (realClient as any).user = new (ClientUser as any)(realClient, rawSelf);
        (realClient.users as any)._add(rawSelf, true);

        const sentPayloads: Array<{ guildId: string; channelId: string; payload: any }> = [];

        const registerGuildAndChannels = (guildId: string, channelIds: string[]) => {
          const guild = (realClient.guilds as any)._add({
            id: guildId,
            name: `TestGuild-${guildId}`,
            owner_id: HUMAN_USER_ID,
            roles: [],
            emojis: [],
            features: [],
          });

          for (const channelId of channelIds) {
            const channel = (realClient.channels as any)._add(
              {
                id: channelId,
                type: ChannelType.GuildText,
                guild_id: guildId,
                name: `channel-${channelId}`,
              },
              guild
            );

            channel.send = async (payload: any) => {
              sentPayloads.push({ guildId, channelId, payload });
              return payload;
            };
            channel.messages.fetch = async () => new Collection<string, Message>();
          }
        };

        registerGuildAndChannels(GUILD_ID, [MC_CHANNEL_ID, OTHER_CHANNEL_ID]);
        registerGuildAndChannels(WRONG_GUILD_ID, [MC_CHANNEL_ID, OTHER_CHANNEL_ID]);

        const buildRealWebhookOrHumanMessage = (options: {
          id: string;
          guildId?: string;
          channelId?: string;
          webhookId?: string | null;
          authorId?: string;
          authorBot?: boolean;
          username?: string;
          content: string;
        }): Message => {
          const guildId = options.guildId ?? GUILD_ID;
          const channelId = options.channelId ?? MC_CHANNEL_ID;
          const webhookId =
            options.webhookId !== undefined ? options.webhookId : WEBHOOK_ID;
          const username =
            options.username !== undefined ? options.username : "Mingyue";
          const authorId = options.authorId ?? webhookId ?? HUMAN_USER_ID;
          const authorBot =
            options.authorBot !== undefined ? options.authorBot : Boolean(webhookId);

          const rawPayload: Record<string, any> = {
            id: options.id,
            type: 0,
            content: options.content,
            channel_id: channelId,
            guild_id: guildId,
            author: {
              id: authorId,
              username,
              avatar: null,
              discriminator: webhookId ? "0000" : "0",
              public_flags: 0,
              bot: authorBot,
            },
            attachments: [],
            embeds: [],
            mentions: [],
            mention_roles: [],
            pinned: false,
            mention_everyone: false,
            tts: false,
            timestamp: new Date().toISOString(),
            edited_timestamp: null,
            flags: 0,
            components: [],
          };

          if (webhookId !== null) {
            rawPayload.webhook_id = webhookId;
          }

          const msg = new (Message as any)(realClient, rawPayload) as Message;
          const targetGuild = realClient.guilds.cache.get(guildId);
          if (targetGuild && msg.guild?.id !== guildId) {
            Object.defineProperty(msg, "guild", { value: targetGuild });
          }
          return msg;
        };

        // Wrap client.on so we can deterministically await the real async eventHandler listener
        const pendingEventPromises: Promise<unknown>[] = [];
        const origOn = realClient.on.bind(realClient);
        (realClient as any).on = (event: string, listener: (...args: any[]) => any) => {
          return origOn(event, (...args: any[]) => {
            const res = listener(...args);
            if (res && typeof res.then === "function") {
              pendingEventPromises.push(res);
            }
            return res;
          });
        };

        // Register actual production eventHandler
        eventHandler(realClient);
        assert.strictEqual(
          realClient.listenerCount("messageCreate"),
          1,
          "Production eventHandler must register messageCreate listener"
        );

        const dispatchViaEventHandler = async (msg: Message) => {
          assert.strictEqual(msg instanceof Message, true);
          assert.strictEqual(msg.author instanceof User, true);
          realClient.emit("messageCreate", msg as any);
          const pending = pendingEventPromises.splice(0);
          assert.strictEqual(pending.length, 1, "messageCreate dispatch must invoke registered listener");
          await Promise.all(pending);
        };

        const guildConfigs = new Map<string, any>([
          [
            GUILD_ID,
            {
              serverID: GUILD_ID,
              levelConfig: DEFAULT_LEVEL_CONFIG,
              moodConfig: { seraphinaMood: "serene" },
              minecraftConfig: makeMcConfig({
                enabled: true,
                channelID: MC_CHANNEL_ID,
                webhookID: WEBHOOK_ID,
                bridgeBotID: BRIDGE_BOT_ID,
              }),
            },
          ],
          [
            WRONG_GUILD_ID,
            {
              serverID: WRONG_GUILD_ID,
              levelConfig: DEFAULT_LEVEL_CONFIG,
              moodConfig: { seraphinaMood: "serene" },
              minecraftConfig: makeMcConfig({
                enabled: false,
                channelID: "",
                webhookID: "",
                bridgeBotID: "",
              }),
            },
          ],
        ]);

        setCachedGuildConfig(GUILD_ID, guildConfigs.get(GUILD_ID));
        setCachedGuildConfig(WRONG_GUILD_ID, guildConfigs.get(WRONG_GUILD_ID));

        (Config as any).findOne = (filter: any) => ({
          lean: async () => guildConfigs.get(filter?.serverID) ?? null,
        });
        (UserModel as any).findOne = async () => null;

        let chatReads = 0;
        let chatWrites = 0;
        let queuePushes = 0;
        let retrievalCalls = 0;
        let embeddingUtilCalls = 0;
        let embedApiCalls = 0;
        let searchVectorCalls = 0;
        let qdrantCalls = 0;
        let extractorCalls = 0;
        let openAiCalls = 0;
        let longTermModelReads = 0;
        let geminiCalls = 0;
        const capturedTranslationPrompts: string[] = [];
        const convoUserIds: string[] = [];

        const resetIsolationCounters = () => {
          chatReads = 0;
          chatWrites = 0;
          queuePushes = 0;
          retrievalCalls = 0;
          embeddingUtilCalls = 0;
          embedApiCalls = 0;
          searchVectorCalls = 0;
          qdrantCalls = 0;
          extractorCalls = 0;
          openAiCalls = 0;
          longTermModelReads = 0;
          CognitionQueue.length = 0;
        };

        const assertZeroMemoryIsolation = (label: string) => {
          assert.strictEqual(chatReads, 0, `${label}: 0 ChatMemory reads`);
          assert.strictEqual(chatWrites, 0, `${label}: 0 ChatMemory writes`);
          assert.strictEqual(queuePushes, 0, `${label}: 0 CognitionQueue pushes`);
          assert.strictEqual(CognitionQueue.length, 0, `${label}: empty CognitionQueue`);
          assert.strictEqual(retrievalCalls, 0, `${label}: 0 long-term retrieval calls`);
          assert.strictEqual(embeddingUtilCalls, 0, `${label}: 0 embedding utility calls`);
          assert.strictEqual(embedApiCalls, 0, `${label}: 0 embedding API calls`);
          assert.strictEqual(searchVectorCalls, 0, `${label}: 0 Qdrant searchVector calls`);
          assert.strictEqual(qdrantCalls, 0, `${label}: 0 Qdrant calls`);
          assert.strictEqual(extractorCalls, 0, `${label}: 0 memory extractor calls`);
          assert.strictEqual(openAiCalls, 0, `${label}: 0 OpenAI calls`);
          assert.strictEqual(longTermModelReads, 0, `${label}: 0 long-term model reads`);
        };

        (ChatMemory as any).findOne = async (filter: any) => {
          chatReads++;
          convoUserIds.push(filter.userID);
          return null;
        };
        (ChatMemory as any).findOneAndUpdate = async () => {
          chatWrites++;
          return { userID: "mock", messages: [] };
        };
        (ChatMemory as any).create = async () => {
          chatWrites++;
          return null;
        };
        (ChatMemory as any).updateOne = async () => {
          chatWrites++;
          return null;
        };
        (CognitionQueue as any).push = (...items: any[]) => {
          queuePushes += items.length;
          return origQueuePush.apply(CognitionQueue, items);
        };
        retrieveMemoriesModule.retriveRelatedMemories = async () => {
          retrievalCalls++;
          return "";
        };
        generateEmbeddingModule.generateEmbedding = async () => {
          embeddingUtilCalls++;
          return [];
        };
        (genAI.models as any).embedContent = async () => {
          embedApiCalls++;
          return { embeddings: undefined };
        };
        qdrantModule.searchVector = async () => {
          searchVectorCalls++;
          return [];
        };
        (qdrant as any).search = async () => {
          qdrantCalls++;
          return [];
        };
        (qdrant as any).upsert = async () => {
          qdrantCalls++;
          return {};
        };
        (qdrant as any).delete = async () => {
          qdrantCalls++;
          return {};
        };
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
        (EpisodicMemoryModel as any).find = () => {
          longTermModelReads++;
          return { lean: async () => [] };
        };
        (SemanticMemoryModel as any).find = () => {
          longTermModelReads++;
          return { lean: async () => [] };
        };
        (RelationshipStateModel as any).findOne = () => {
          longTermModelReads++;
          return { lean: async () => null };
        };
        (ReflectiveMemoryModel as any).find = () => {
          longTermModelReads++;
          return { sort: () => ({ limit: () => ({ lean: async () => [] }) }) };
        };

        let geminiMode: "normal" | "throw" | "empty" = "normal";
        (genAI.models as any).generateContent = async (req: any) => {
          geminiCalls++;
          const promptText = String(req?.contents?.[0]?.parts?.[0]?.text ?? "");
          capturedTranslationPrompts.push(promptText);

          if (geminiMode === "throw") {
            throw new Error("Simulated Gemini network error");
          }
          if (geminiMode === "empty") {
            return { text: "" };
          }
          if (promptText.includes("ISO 639-1: id") && promptText.includes("welcome to our server")) {
            return { text: "Halo semuanya, selamat datang di server kami!" };
          }
          if (promptText.includes("ISO 639-1: id")) {
            return { text: "Halo semuanya!" };
          }
          if (promptText.includes("ISO 639-1: ja") && promptText.includes("Good morning!")) {
            return { text: "おはようございます！" };
          }
          if (promptText.includes("ISO 639-1: ja")) {
            return { text: "みなさん、こんにちは！" };
          }
          if (promptText.includes("ISO 639-1: hi")) {
            return { text: "आप कैसे हैं?" };
          }
          if (promptText.includes("ISO 639-1: es")) {
            return { text: "Por favor protege la aldea de los zombis." };
          }
          return { text: "Translated text" };
        };

        (genAI.chats as any).create = () => ({
          sendMessage: async (payload: any) => {
            const text = String(payload?.message ?? "");
            return { text: `Seraphina reply: ${text.split("\n").pop()}` };
          },
        });

        // Cases 1, 2, 3, 4, 5, 10, 14 + production failing example & success criterion
        const validWebhookCases = [
          {
            id: "1312345678902000001",
            content: 'tl! id "Hello everyone!"',
            expectedCode: "ISO 639-1: id",
            expectedReply: "Halo semuanya!",
          },
          {
            id: "1312345678902000002",
            content: 'tl! id "Hello everyone, welcome to our server!"',
            expectedCode: "ISO 639-1: id",
            expectedReply: "Halo semuanya, selamat datang di server kami!",
          },
          {
            id: "1312345678902000003",
            content: 'tl! ja "Good morning!"',
            expectedCode: "ISO 639-1: ja",
            expectedReply: "おはようございます！",
          },
          {
            id: "1312345678902000004",
            content: 'tl! ja "Hello everyone!"',
            expectedCode: "ISO 639-1: ja",
            expectedReply: "みなさん、こんにちは！",
          },
          {
            id: "1312345678902000005",
            content: 'tl! hi "How are you?"',
            expectedCode: "ISO 639-1: hi",
            expectedReply: "आप कैसे हैं?",
          },
          {
            id: "1312345678902000006",
            content: "tl! es Please protect the village from zombies.",
            expectedCode: "ISO 639-1: es",
            expectedReply: "Por favor protege la aldea de los zombis.",
          },
          {
            id: "1312345678902000007",
            content: 'TL! Id "Hello everyone!"',
            expectedCode: "ISO 639-1: id",
            expectedReply: "Halo semuanya!",
          },
        ];

        for (const tc of validWebhookCases) {
          resetIsolationCounters();
          const sentBefore = sentPayloads.length;
          const callsBefore = geminiCalls;
          const msg = buildRealWebhookOrHumanMessage({
            id: tc.id,
            username: "Mingyue",
            authorBot: true,
            webhookId: WEBHOOK_ID,
            content: tc.content,
          });
          assert.strictEqual(msg.author.bot, true);
          assert.strictEqual(msg.webhookId, WEBHOOK_ID);
          assert.strictEqual(msg.author.username, "Mingyue");

          await dispatchViaEventHandler(msg);

          assert.strictEqual(geminiCalls, callsBefore + 1, `Expected 1 Gemini call for: ${tc.content}`);
          assert.ok(
            capturedTranslationPrompts[capturedTranslationPrompts.length - 1].includes(tc.expectedCode),
            `Expected language code ${tc.expectedCode} in prompt for: ${tc.content}`
          );
          assert.strictEqual(sentPayloads.length, sentBefore + 1, `Expected 1 sent reply for: ${tc.content}`);
          assert.strictEqual(sentPayloads[sentPayloads.length - 1].channelId, MC_CHANNEL_ID);
          assert.strictEqual(sentPayloads[sentPayloads.length - 1].payload.content, tc.expectedReply);
          assert.deepStrictEqual(sentPayloads[sentPayloads.length - 1].payload.allowedMentions, {
            parse: [],
          });
          assertZeroMemoryIsolation(`Valid webhook translation (${tc.content})`);
        }

        // Cases 6, 7, 8, 9: Missing language code, invalid language code, empty quoted text, malformed quotes
        const invalidSyntaxCases = [
          { id: "1312345678902000010", content: "tl!" },
          { id: "1312345678902000011", content: 'tl! "Hello everyone!"' },
          { id: "1312345678902000012", content: 'tl! zz "Hello everyone!"' },
          { id: "1312345678902000013", content: 'tl! eng "Hello everyone!"' },
          { id: "1312345678902000014", content: 'tl! id ""' },
          { id: "1312345678902000015", content: 'tl! id "   "' },
          { id: "1312345678902000016", content: 'tl! id "Hello everyone!' },
          { id: "1312345678902000017", content: 'tl! id "Hello" trailing' },
          { id: "1312345678902000018", content: 'tl! id Hello everyone!"' },
        ];

        for (const ic of invalidSyntaxCases) {
          resetIsolationCounters();
          const sentBefore = sentPayloads.length;
          const callsBefore = geminiCalls;
          await dispatchViaEventHandler(
            buildRealWebhookOrHumanMessage({
              id: ic.id,
              username: "Mingyue",
              authorBot: true,
              webhookId: WEBHOOK_ID,
              content: ic.content,
            })
          );
          assert.strictEqual(geminiCalls, callsBefore, `Invalid syntax must not call Gemini: ${ic.content}`);
          assert.strictEqual(sentPayloads.length, sentBefore + 1, `Usage reply expected for: ${ic.content}`);
          assert.strictEqual(
            sentPayloads[sentPayloads.length - 1].payload.content,
            TRANSLATION_USAGE_MESSAGE
          );
          assertZeroMemoryIsolation(`Invalid syntax (${ic.content})`);
        }

        // Cases 11, 12, 13: Wrong webhook ID, wrong channel, wrong guild rejected
        {
          resetIsolationCounters();
          const sentBefore = sentPayloads.length;
          const callsBefore = geminiCalls;

          // Wrong webhook ID
          await dispatchViaEventHandler(
            buildRealWebhookOrHumanMessage({
              id: "1312345678902000020",
              webhookId: OTHER_WEBHOOK_ID,
              authorId: OTHER_WEBHOOK_ID,
              authorBot: true,
              username: "Mingyue",
              content: 'tl! ja "Hello everyone!"',
            })
          );
          // Wrong channel
          await dispatchViaEventHandler(
            buildRealWebhookOrHumanMessage({
              id: "1312345678902000021",
              channelId: OTHER_CHANNEL_ID,
              webhookId: WEBHOOK_ID,
              authorBot: true,
              username: "Mingyue",
              content: 'tl! ja "Hello everyone!"',
            })
          );
          // Wrong guild
          await dispatchViaEventHandler(
            buildRealWebhookOrHumanMessage({
              id: "1312345678902000022",
              guildId: WRONG_GUILD_ID,
              channelId: MC_CHANNEL_ID,
              webhookId: WEBHOOK_ID,
              authorBot: true,
              username: "Mingyue",
              content: 'tl! ja "Hello everyone!"',
            })
          );

          assert.strictEqual(geminiCalls, callsBefore, "Rejected webhook/channel/guild must not call Gemini");
          assert.strictEqual(sentPayloads.length, sentBefore, "Rejected webhook/channel/guild must not send");
          assertZeroMemoryIsolation("Rejected webhook/channel/guild");
        }

        // Case 15: Gemini failure and empty response produce controlled error handling, no unhandled rejection
        {
          resetIsolationCounters();
          geminiMode = "throw";
          const sentBefore = sentPayloads.length;
          const callsBefore = geminiCalls;
          await dispatchViaEventHandler(
            buildRealWebhookOrHumanMessage({
              id: "1312345678902000030",
              username: "Mingyue",
              authorBot: true,
              webhookId: WEBHOOK_ID,
              content: 'tl! id "Hello everyone, welcome to our server!"',
            })
          );
          assert.strictEqual(geminiCalls, callsBefore + 1);
          assert.strictEqual(sentPayloads.length, sentBefore + 1);
          assert.strictEqual(
            sentPayloads[sentPayloads.length - 1].payload.content,
            TRANSLATION_FAILURE_MESSAGE
          );
          assert.strictEqual(unhandledRejections.length, 0, "Gemini failure must not produce unhandled rejection");
          assertZeroMemoryIsolation("Gemini throw fallback");

          resetIsolationCounters();
          geminiMode = "empty";
          await dispatchViaEventHandler(
            buildRealWebhookOrHumanMessage({
              id: "1312345678902000031",
              username: "Mingyue",
              authorBot: true,
              webhookId: WEBHOOK_ID,
              content: 'tl! id "Hello everyone!"',
            })
          );
          assert.strictEqual(
            sentPayloads[sentPayloads.length - 1].payload.content,
            TRANSLATION_FAILURE_MESSAGE
          );
          assert.strictEqual(unhandledRejections.length, 0);
          assertZeroMemoryIsolation("Gemini empty response fallback");
          geminiMode = "normal";
        }

        // Case 16: Normal Discord human s! behavior remains unchanged through real eventHandler
        {
          resetIsolationCounters();
          convoUserIds.length = 0;
          const sentBefore = sentPayloads.length;
          const humanMsg = buildRealWebhookOrHumanMessage({
            id: "1312345678902000040",
            webhookId: null,
            authorId: HUMAN_USER_ID,
            authorBot: false,
            username: "DiscordHuman",
            content: "s! Tell me a story about Skyhaven.",
          });
          await dispatchViaEventHandler(humanMsg);
          assert.strictEqual(sentPayloads.length, sentBefore + 1);
          assert.strictEqual(chatReads, 1, "Human s! must still read ChatMemory");
          assert.strictEqual(chatWrites, 1, "Human s! must still write ChatMemory");
          assert.strictEqual(retrievalCalls, 1, "Human s! must still retrieve long-term memories");
          assert.strictEqual(queuePushes, 1, "Human s! must still queue CognitionQueue");
          assert.strictEqual(convoUserIds[0], HUMAN_USER_ID);
        }

        // Case 17: Minecraft webhook s! behavior remains unchanged through real eventHandler
        {
          resetIsolationCounters();
          convoUserIds.length = 0;
          const sentBefore = sentPayloads.length;
          const mcTalkMsg = buildRealWebhookOrHumanMessage({
            id: "1312345678902000041",
            webhookId: WEBHOOK_ID,
            authorBot: true,
            username: "Mingyue",
            content: "s! Where can I find emeralds?",
          });
          await dispatchViaEventHandler(mcTalkMsg);
          assert.strictEqual(sentPayloads.length, sentBefore + 1);
          assert.strictEqual(chatReads, 1, "Minecraft s! uses isolated ChatMemory read");
          assert.strictEqual(chatWrites, 1, "Minecraft s! uses isolated ChatMemory write");
          assert.strictEqual(convoUserIds[0], `mc:${GUILD_ID}:name:mingyue`);
          assert.strictEqual(retrievalCalls, 0, "Minecraft s! bypasses long-term retrieval");
          assert.strictEqual(queuePushes, 0, "Minecraft s! never queues CognitionQueue");
        }

        console.log(
          "✓ Test 4 passed: Realistic discord.js webhook messages through production eventHandler verified for all 17 cases."
        );
      } finally {
        process.off("unhandledRejection", onUnhandledRejection);
        realClient.destroy();
      }
    }
  } finally {
    CognitionQueue.length = 0;
    invalidateGuildConfigCache(GUILD_ID);
    invalidateGuildConfigCache(WRONG_GUILD_ID);
    (UserModel as any).findOne = origUserFindOne;
    (genAI.models as any).generateContent = origGenerateContent;
    (genAI.models as any).embedContent = origEmbedContent;
    (genAI.chats as any).create = origChatsCreate;
    (ChatMemory as any).findOne = origChatFindOne;
    (ChatMemory as any).findOneAndUpdate = origChatFindOneAndUpdate;
    (ChatMemory as any).create = origChatCreate;
    (ChatMemory as any).updateOne = origChatUpdateOne;
    (Config as any).findOne = origConfigFindOne;
    (Config as any).updateOne = origConfigUpdateOne;
    (Config as any).findOneAndUpdate = origConfigFindOneAndUpdate;
    (Config as any).create = origConfigCreate;
    (CognitionQueue as any).push = origQueuePush;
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

  console.log("\nAll Minecraft Translation (tl!) Offline Tests Passed Successfully!");
};

runTests().catch((err) => {
  console.error("Minecraft Translation tests failed:", err);
  process.exit(1);
});
