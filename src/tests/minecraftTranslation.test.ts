import assert from "assert";
import { ChannelType } from "discord.js";
import { CognitionQueue } from "../cognition/queues.ts/cognitionQueue";
import { openai } from "../cognition/utils/openai";
import { qdrant } from "../cognition/vector/qdrant";
import handleMinecraftAchievements from "../events/messageCreate/handleMinecraftAchievements";
import handleMinecraftTranslation from "../events/messageCreate/handleMinecraftTranslation";
import handleSeraphinaTalk from "../events/messageCreate/handleSeraphinaTalk";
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
const MC_CHANNEL_ID = "111111111111111111";
const OTHER_CHANNEL_ID = "222222222222222222";
const WEBHOOK_ID = "333333333333333333";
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
  } finally {
    CognitionQueue.length = 0;
    invalidateGuildConfigCache(GUILD_ID);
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
