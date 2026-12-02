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
import handleMessageEvents from "../events/messageCreate/handleMessageEvents";
import handleMinecraftAchievements from "../events/messageCreate/handleMinecraftAchievements";
import handleMinecraftTranslation from "../events/messageCreate/handleMinecraftTranslation";
import handleSeraphinaTalk, {
  ChannelMessageLike,
  CurrentMessageLike,
  deduplicateChannelMessages,
  formatChannelContext,
} from "../events/messageCreate/handleSeraphinaTalk";
import handleToramQuery from "../events/messageCreate/handleToramQuery";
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
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";
import {
  isConfiguredMinecraftWebhookMessage,
  resetAchievementRuntimeState,
  resolveConfiguredMinecraftWebhookMessage,
  resolveMinecraftDirectMessage,
  resolveMinecraftTranslationMessage,
  TRANSLATION_USAGE_MESSAGE,
} from "../utils/minecraftBridgeUtils";

const convoReplyModule = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const retrieveMemoriesModule = require("../cognition/vector/retrieveMemories");
const generateEmbeddingModule = require("../cognition/vector/generateEmbedding");
const qdrantModule = require("../cognition/vector/qdrant");
const memoryExtractorsModule = require("../cognition/vector/memoryExtractors");

const GUILD_ID = "940123225831120947";
const WRONG_GUILD_ID = "940888888888888888";
const MC_CHANNEL_ID = "111111111111111111";
const WRONG_CHANNEL_ID = "222222222222222222";
const WEBHOOK_ID = "333333333333333333";
const WRONG_WEBHOOK_ID = "444444444444444444";
const UNRELATED_WEBHOOK_ID = "444444444444444445";
const BRIDGE_BOT_ID = "555555555555555555";
const UNRELATED_BOT_ID = "666666666666666666";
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

interface OfflineDiscordHarness {
  client: Client;
  sentMessages: Array<{ channelId: string; payload: any }>;
  recentByChannel: Map<string, Message[]>;
  buildRealMessage: (options: {
    id: string;
    guildId?: string;
    channelId?: string;
    webhookId?: string | null;
    authorId?: string;
    authorBot?: boolean;
    username?: string;
    content: string;
    discriminator?: string;
  }) => Message;
  destroy: () => void;
}

/**
 * Constructs a real offline discord.js Client with cached Guild & TextChannel
 * structures and builds real `discord.js` Message instances from Discord API v10
 * MESSAGE_CREATE gateway payloads. Never connects to Discord or performs network I/O.
 */
const createOfflineDiscordHarness = (): OfflineDiscordHarness => {
  const client = new Client({
    intents: [
      IntentsBitField.Flags.Guilds,
      IntentsBitField.Flags.GuildMessages,
      IntentsBitField.Flags.MessageContent,
    ],
  });

  const sentMessages: Array<{ channelId: string; payload: any }> = [];
  const recentByChannel = new Map<string, Message[]>();

  // Attach ClientUser without logging in
  const rawSelf = {
    id: SERAPHINA_BOT_ID,
    username: "Seraphina",
    discriminator: "0",
    bot: true,
    avatar: null,
  };
  (client as any).user = new (ClientUser as any)(client, rawSelf);
  (client.users as any)._add(rawSelf, true);

  const registerGuildAndChannels = (guildId: string, channelIds: string[]) => {
    const guild = (client.guilds as any)._add({
      id: guildId,
      name: `TestGuild-${guildId}`,
      owner_id: HUMAN_USER_ID,
      roles: [],
      emojis: [],
      features: [],
    });

    for (const channelId of channelIds) {
      const channel = (client.channels as any)._add(
        {
          id: channelId,
          type: ChannelType.GuildText,
          guild_id: guildId,
          name: `channel-${channelId}`,
        },
        guild
      );

      // Stub channel.send and channel.messages.fetch so zero Discord API calls occur
      channel.send = async (payload: any) => {
        sentMessages.push({ channelId, payload });
        return payload;
      };
      channel.messages.fetch = async () => {
        const list = recentByChannel.get(channelId) || [];
        const col = new Collection<string, Message>();
        for (const msg of [...list].reverse()) {
          col.set(msg.id, msg);
        }
        return col;
      };
    }
  };

  registerGuildAndChannels(GUILD_ID, [MC_CHANNEL_ID, WRONG_CHANNEL_ID]);
  registerGuildAndChannels(WRONG_GUILD_ID, [MC_CHANNEL_ID, WRONG_CHANNEL_ID]);

  const buildRealMessage = (options: {
    id: string;
    guildId?: string;
    channelId?: string;
    webhookId?: string | null;
    authorId?: string;
    authorBot?: boolean;
    username?: string;
    content: string;
    discriminator?: string;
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

    const rawGatewayPayload: Record<string, any> = {
      id: options.id,
      type: 0, // MessageType.Default
      content: options.content,
      channel_id: channelId,
      guild_id: guildId,
      author: {
        id: authorId,
        username,
        avatar: null,
        discriminator: options.discriminator ?? (webhookId ? "0000" : "0"),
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
      rawGatewayPayload.webhook_id = webhookId;
    }

    const msg = new (Message as any)(client, rawGatewayPayload) as Message;
    // Ensure Message resolves to the intended guild's channel when testing cross-guild scenarios
    const targetGuild = client.guilds.cache.get(guildId);
    if (targetGuild && msg.guild?.id !== guildId) {
      Object.defineProperty(msg, "guild", { value: targetGuild });
    }
    return msg;
  };

  return {
    client,
    sentMessages,
    recentByChannel,
    buildRealMessage,
    destroy: () => {
      client.destroy();
    },
  };
};

const runTests = async () => {
  console.log(
    "Starting Realistic discord.js Minecraft Webhook Recognition & Integration Tests...\n"
  );

  const harness = createOfflineDiscordHarness();
  let passedCases = 0;

  const origFindOne = ChatMemory.findOne;
  const origFindOneAndUpdate = ChatMemory.findOneAndUpdate;
  const origConfigFindOne = Config.findOne;
  const origUserFindOne = UserModel.findOne;
  const origEmbedContent = genAI.models.embedContent;
  const origChatsCreate = genAI.chats.create;
  const origGenerateContent = genAI.models.generateContent;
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
  const origExtractRelationship =
    memoryExtractorsModule.extractRelationshipMemory;
  const origExtractReflection = memoryExtractorsModule.extractReflectionMemory;
  const origOpenAiParse = openai.responses.parse;
  const origEpiFind = EpisodicMemoryModel.find;
  const origEpiCreate = EpisodicMemoryModel.create;
  const origSemFind = SemanticMemoryModel.find;
  const origSemCreate = SemanticMemoryModel.create;
  const origRelFindOne = RelationshipStateModel.findOne;
  const origRelCreate = RelationshipStateModel.create;
  const origRefFind = ReflectiveMemoryModel.find;
  const origRefCreate = ReflectiveMemoryModel.create;

  try {
    // ============================================================
    // 0. Verify Realistic discord.js Message Fixture Characteristics
    // ============================================================
    {
      const sample = harness.buildRealMessage({
        id: "1312345678901234501",
        username: "Mingyue",
        content: "s! hello",
      });
      assert.strictEqual(sample instanceof Message, true, "Fixture must be a real discord.js Message");
      assert.strictEqual(sample.author instanceof User, true, "Author must be a real discord.js User");
      assert.strictEqual(sample.author.bot, true, "Webhook author.bot must be true");
      assert.strictEqual(sample.author.username, "Mingyue");
      assert.strictEqual(sample.author.discriminator, "0000");
      assert.strictEqual(sample.webhookId, WEBHOOK_ID);
      assert.strictEqual(sample.guildId, GUILD_ID);
      assert.strictEqual(sample.channelId, MC_CHANNEL_ID);
      assert.strictEqual(sample.channel.type, ChannelType.GuildText);
      assert.strictEqual(sample.member, null, "Webhook messages must have member === null");
      assert.strictEqual(sample.partial, false);
      assert.strictEqual(sample.content, "s! hello");

      // Unit-level dedicated recognition verification
      const mcConfig = makeMcConfig();
      assert.strictEqual(
        isConfiguredMinecraftWebhookMessage(
          sample,
          mcConfig,
          GUILD_ID,
          SERAPHINA_BOT_ID
        ),
        true
      );
      assert.deepStrictEqual(
        resolveConfiguredMinecraftWebhookMessage(
          sample,
          mcConfig,
          SERAPHINA_BOT_ID,
          "Seraphina",
          GUILD_ID
        ),
        {
          playerName: "Mingyue",
          normalizedPlayerName: "mingyue",
          messageText: "s! hello",
          sourceType: "webhook",
        }
      );

      // Spoofing prevention: Mingyue sending "<Alex> s! hello" cannot impersonate Alex
      const spoofMsg = harness.buildRealMessage({
        id: "1312345678901234502",
        username: "Mingyue",
        content: "<Alex> s! hello",
      });
      assert.strictEqual(
        resolveMinecraftDirectMessage(
          spoofMsg,
          mcConfig,
          SERAPHINA_BOT_ID,
          "Seraphina",
          GUILD_ID
        ),
        null
      );

      // Channel deduplication/formatting attributes Mingyue instead of content prefix
      const deduped = deduplicateChannelMessages(
        [
          {
            id: "wh_spoof_ctx",
            author: { id: WEBHOOK_ID, bot: true, username: "Mingyue" },
            webhookId: WEBHOOK_ID,
            content: "<Alex> hello there",
          } as ChannelMessageLike,
        ],
        {
          id: "wh_current",
          author: { id: WEBHOOK_ID, bot: true, username: "Alex" },
          webhookId: WEBHOOK_ID,
          content: "s! what did they say?",
        } as CurrentMessageLike,
        SERAPHINA_BOT_ID,
        []
      );
      assert.strictEqual(
        formatChannelContext(deduped, SERAPHINA_BOT_ID),
        "Mingyue : <Alex> hello there"
      );

      // Bot-self username "Seraphina" rejected even with relayed syntax
      const selfNamedWebhook = harness.buildRealMessage({
        id: "1312345678901234503",
        username: "Seraphina",
        content: "<Steve> s! hello",
      });
      assert.strictEqual(
        resolveMinecraftDirectMessage(
          selfNamedWebhook,
          mcConfig,
          SERAPHINA_BOT_ID,
          "Seraphina",
          GUILD_ID
        ),
        null
      );

      // Wrong guild rejected directly in helper
      assert.strictEqual(
        resolveMinecraftDirectMessage(
          sample,
          mcConfig,
          SERAPHINA_BOT_ID,
          "Seraphina",
          WRONG_GUILD_ID
        ),
        null
      );
      assert.strictEqual(
        resolveMinecraftTranslationMessage(
          harness.buildRealMessage({
            id: "1312345678901234504",
            username: "Mingyue",
            content: 'tl! ja "Hello everyone!"',
          }),
          mcConfig,
          SERAPHINA_BOT_ID,
          "Seraphina",
          WRONG_GUILD_ID
        ),
        null
      );
      console.log("✓ Fixture & unit verification passed (real discord.js Message instance).");
    }

    // ============================================================
    // Shared Offline Handler Harness & Zero-Cognition Spies
    // ============================================================
    const guildConfigStore = new Map<string, any>();
    const registerGuildConfig = (
      guildId: string,
      mcOverrides: Partial<IMinecraftConfig>
    ) => {
      const cfg = {
        serverID: guildId,
        levelConfig: {
          ignoredChannels: [],
          notificationChannelID: "",
          xpCooldown: 5000,
          levelRoles: [],
          xpFromAttachments: true,
          xpFromEmbeds: true,
          xpFromEmojis: true,
          xpFromStickers: true,
          xpFromText: true,
        },
        moodConfig: { seraphinaMood: "serene" },
        minecraftConfig: makeMcConfig(mcOverrides),
      };
      guildConfigStore.set(guildId, cfg);
      setCachedGuildConfig(guildId, cfg as any);
    };

    registerGuildConfig(GUILD_ID, {
      enabled: true,
      channelID: MC_CHANNEL_ID,
      webhookID: WEBHOOK_ID,
      bridgeBotID: BRIDGE_BOT_ID,
      achievementCommentaryEnabled: true,
      achievementCommentaryProbability: 1,
      globalCooldownSeconds: 0,
      perPlayerCooldownSeconds: 0,
    });
    registerGuildConfig(WRONG_GUILD_ID, {
      enabled: false,
      channelID: "",
      webhookID: "",
      bridgeBotID: "",
      achievementCommentaryEnabled: false,
    });

    (Config as any).findOne = (filter: any) => ({
      lean: async () => guildConfigStore.get(filter?.serverID) ?? null,
    });

    let userLevelLookups = 0;
    (UserModel as any).findOne = async () => {
      userLevelLookups++;
      return null;
    };

    const chatStore = new Map<string, { userID: string; messages: any[] }>();
    const convoCalls: Array<{ userId: string; userInput: string }> = [];
    const historySnapshots: Array<{ userId: string; history: any[] }> = [];
    const queuePushCalls: any[] = [];
    const retrieveCalls: Array<{ query: string; userId: string }> = [];
    const embeddingUtilCalls: string[] = [];
    const embedApiCalls: string[] = [];
    const searchVectorCalls: Array<{ userId: string; collection: string }> = [];
    const qdrantSearchCalls: string[] = [];
    let qdrantWriteCalls = 0;
    let extractorCalls = 0;
    let longTermDbWrites = 0;
    let openAiCalls = 0;
    let generateContentCalls = 0;

    const resetCounters = () => {
      queuePushCalls.length = 0;
      retrieveCalls.length = 0;
      embeddingUtilCalls.length = 0;
      embedApiCalls.length = 0;
      searchVectorCalls.length = 0;
      qdrantSearchCalls.length = 0;
      qdrantWriteCalls = 0;
      extractorCalls = 0;
      longTermDbWrites = 0;
      openAiCalls = 0;
      userLevelLookups = 0;
    };

    const assertZeroLongTermCognition = (label: string) => {
      assert.strictEqual(queuePushCalls.length, 0, `${label}: must not push CognitionQueue`);
      assert.strictEqual(CognitionQueue.length, 0, `${label}: CognitionQueue must stay empty`);
      assert.strictEqual(retrieveCalls.length, 0, `${label}: must not invoke retriveRelatedMemories`);
      assert.strictEqual(embeddingUtilCalls.length, 0, `${label}: must not invoke generateEmbedding`);
      assert.strictEqual(embedApiCalls.length, 0, `${label}: must not invoke embedContent`);
      assert.strictEqual(searchVectorCalls.length, 0, `${label}: must not invoke searchVector`);
      assert.strictEqual(qdrantSearchCalls.length, 0, `${label}: must not query Qdrant`);
      assert.strictEqual(qdrantWriteCalls, 0, `${label}: must not write to Qdrant`);
      assert.strictEqual(extractorCalls, 0, `${label}: must not run memory extractors`);
      assert.strictEqual(longTermDbWrites, 0, `${label}: must not persist long-term memories`);
      assert.strictEqual(openAiCalls, 0, `${label}: must not call OpenAI`);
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

    let activeUserId = "";
    convoReplyModule.generateSeraphinaConvoReply = async (
      mood: any,
      userId: string,
      userInput: string,
      memories: string,
      channelContext: string,
      existingMemory?: any
    ) => {
      activeUserId = userId;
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
      return { embeddings: [{ values: new Array(768).fill(0.1) }] };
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
    (EpisodicMemoryModel as any).create = async () => {
      longTermDbWrites++;
      return null;
    };
    (SemanticMemoryModel as any).find = () => ({ lean: async () => [] });
    (SemanticMemoryModel as any).create = async () => {
      longTermDbWrites++;
      return null;
    };
    (RelationshipStateModel as any).findOne = () => ({ lean: async () => null });
    (RelationshipStateModel as any).create = async () => {
      longTermDbWrites++;
      return null;
    };
    (ReflectiveMemoryModel as any).find = () => ({
      sort: () => ({ limit: () => ({ lean: async () => [] }) }),
    });
    (ReflectiveMemoryModel as any).create = async () => {
      longTermDbWrites++;
      return null;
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

    (genAI.chats as any).create = (opts: any) => ({
      sendMessage: async (payload: any) => {
        historySnapshots.push({
          userId: activeUserId,
          history: Array.isArray(opts?.history) ? opts.history : [],
        });
        const text = String(payload?.message ?? "");
        return { text: `Seraphina reply to: ${text.split("\n").pop()}` };
      },
    });
    (genAI.models as any).generateContent = async (req: any) => {
      generateContentCalls++;
      const prompt = String(req?.contents?.[0]?.parts?.[0]?.text ?? "");
      if (prompt.includes("ISO 639-1: ja")) {
        return { text: "みなさん、こんにちは！" };
      }
      return { text: "Nice advancement, Steve!" };
    };

    // Mirrors src/handlers/eventHandler.ts concurrent messageCreate dispatch across all 5 handlers
    const dispatchMessageCreate = async (msg: Message) => {
      await Promise.all([
        handleMessageEvents(harness.client, msg),
        handleSeraphinaTalk(harness.client, msg),
        handleMinecraftTranslation(harness.client, msg),
        handleMinecraftAchievements(harness.client, msg),
        handleToramQuery(harness.client, msg),
      ]);
    };

    // Case 1 & Case 4: Mingyue webhook (`author.bot === true`) sends `s! hello`
    {
      resetCounters();
      CognitionQueue.length = 0;
      const msg = harness.buildRealMessage({
        id: "1312345678901234510",
        username: "Mingyue",
        authorBot: true,
        content: "s! hello",
      });
      assert.strictEqual(msg.author.bot, true);
      await dispatchMessageCreate(msg);
      assert.strictEqual(convoCalls.length, 1);
      assert.deepStrictEqual(convoCalls[0], {
        userId: `mc:${GUILD_ID}:name:mingyue`,
        userInput: "hello",
      });
      assert.strictEqual(harness.sentMessages.length, 1);
      assert.strictEqual(harness.sentMessages[0].channelId, MC_CHANNEL_ID);
      assert.strictEqual(userLevelLookups, 0, "Webhook must not trigger leveling XP");
      assertZeroLongTermCognition("Case 1/4: Mingyue s! hello");
      passedCases += 2;
      console.log("✓ Case 1 & 4 passed: Mingyue webhook (author.bot === true) s! hello accepted and routed.");
    }

    // Case 2: Alex webhook sends `s! hello` → accepted with separate player identity
    {
      resetCounters();
      const msg = harness.buildRealMessage({
        id: "1312345678901234511",
        username: "Alex",
        authorBot: true,
        content: "s! hello",
      });
      await dispatchMessageCreate(msg);
      assert.strictEqual(convoCalls.length, 2);
      assert.deepStrictEqual(convoCalls[1], {
        userId: `mc:${GUILD_ID}:name:alex`,
        userInput: "hello",
      });
      assert.strictEqual(harness.sentMessages.length, 2);
      assertZeroLongTermCognition("Case 2: Alex s! hello");
      passedCases++;
      console.log("✓ Case 2 passed: Alex webhook s! hello accepted with distinct player identity.");
    }

    // Case 3: Configured webhook sends `tl! ja "Hello everyone!"` → accepted by translation routing
    {
      resetCounters();
      const convoBefore = convoCalls.length;
      const chatSizeBefore = chatStore.size;
      const msg = harness.buildRealMessage({
        id: "1312345678901234512",
        username: "Mingyue",
        authorBot: true,
        content: 'tl! ja "Hello everyone!"',
      });
      await dispatchMessageCreate(msg);
      assert.strictEqual(generateContentCalls, 1);
      assert.strictEqual(convoCalls.length, convoBefore, "tl! must not invoke handleSeraphinaTalk");
      assert.strictEqual(chatStore.size, chatSizeBefore, "tl! must not touch ChatMemory");
      assert.strictEqual(harness.sentMessages.length, 3);
      assert.strictEqual(
        harness.sentMessages[2].payload.content,
        "みなさん、こんにちは！"
      );
      assertZeroLongTermCognition('Case 3: webhook tl! ja "Hello everyone!"');
      passedCases++;
      console.log('✓ Case 3 passed: Configured webhook tl! ja "Hello everyone!" translated with zero memory/cognition.');
    }

    // Case 5: Wrong webhook ID → rejected
    {
      resetCounters();
      const sentBefore = harness.sentMessages.length;
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234513",
          webhookId: WRONG_WEBHOOK_ID,
          username: "Mingyue",
          content: "s! hello",
        })
      );
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234514",
          webhookId: WRONG_WEBHOOK_ID,
          username: "Mingyue",
          content: 'tl! ja "Hello everyone!"',
        })
      );
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assertZeroLongTermCognition("Case 5: Wrong webhook ID");
      passedCases++;
      console.log("✓ Case 5 passed: Wrong webhook ID rejected.");
    }

    // Case 6: Wrong channel ID → rejected
    {
      resetCounters();
      const sentBefore = harness.sentMessages.length;
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234515",
          channelId: WRONG_CHANNEL_ID,
          username: "Mingyue",
          content: "s! hello",
        })
      );
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234516",
          channelId: WRONG_CHANNEL_ID,
          username: "Mingyue",
          content: 'tl! ja "Hello everyone!"',
        })
      );
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assertZeroLongTermCognition("Case 6: Wrong channel ID");
      passedCases++;
      console.log("✓ Case 6 passed: Wrong channel ID rejected.");
    }

    // Case 7: Wrong guild ID → rejected
    {
      resetCounters();
      const sentBefore = harness.sentMessages.length;
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234517",
          guildId: WRONG_GUILD_ID,
          username: "Mingyue",
          content: "s! hello",
        })
      );
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234518",
          guildId: WRONG_GUILD_ID,
          username: "Mingyue",
          content: 'tl! ja "Hello everyone!"',
        })
      );
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assertZeroLongTermCognition("Case 7: Wrong guild ID");
      passedCases++;
      console.log("✓ Case 7 passed: Wrong guild ID rejected.");
    }

    // Case 8: Unrelated webhook → rejected
    {
      resetCounters();
      const sentBefore = harness.sentMessages.length;
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234519",
          webhookId: UNRELATED_WEBHOOK_ID,
          authorId: UNRELATED_WEBHOOK_ID,
          username: "GitHubWebhook",
          content: "s! hello",
        })
      );
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234520",
          webhookId: UNRELATED_WEBHOOK_ID,
          authorId: UNRELATED_WEBHOOK_ID,
          username: "Mingyue",
          content: 'tl! ja "Hello"',
        })
      );
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assertZeroLongTermCognition("Case 8: Unrelated webhook");
      passedCases++;
      console.log("✓ Case 8 passed: Unrelated webhook rejected.");
    }

    // Case 9: Unrelated bot with webhookId = null → rejected
    {
      resetCounters();
      const sentBefore = harness.sentMessages.length;
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234521",
          webhookId: null,
          authorId: UNRELATED_BOT_ID,
          authorBot: true,
          username: "RandomBot",
          content: "s! hello",
        })
      );
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234522",
          webhookId: null,
          authorId: UNRELATED_BOT_ID,
          authorBot: true,
          username: "RandomBot",
          content: '<Mingyue> tl! ja "Hello"',
        })
      );
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assertZeroLongTermCognition("Case 9: Unrelated bot");
      passedCases++;
      console.log("✓ Case 9 passed: Unrelated bot (webhookId = null) rejected.");
    }

    // Case 10: Empty webhook username → rejected
    {
      resetCounters();
      const sentBefore = harness.sentMessages.length;
      for (const [idx, emptyName] of ["", "   "].entries()) {
        await dispatchMessageCreate(
          harness.buildRealMessage({
            id: `131234567890123452${3 + idx * 3}`,
            username: emptyName,
            content: "s! hello",
          })
        );
        await dispatchMessageCreate(
          harness.buildRealMessage({
            id: `131234567890123452${4 + idx * 3}`,
            username: emptyName,
            content: "<Steve> s! hello",
          })
        );
        await dispatchMessageCreate(
          harness.buildRealMessage({
            id: `131234567890123452${5 + idx * 3}`,
            username: emptyName,
            content: 'tl! ja "Hello"',
          })
        );
      }
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assertZeroLongTermCognition("Case 10: Empty webhook username");
      passedCases++;
      console.log("✓ Case 10 passed: Empty webhook username rejected.");
    }

    // Case 11: Normal Discord human `s!` → existing behavior preserved
    {
      resetCounters();
      CognitionQueue.length = 0;
      const sentBefore = harness.sentMessages.length;
      const msg = harness.buildRealMessage({
        id: "1312345678901234530",
        webhookId: null,
        authorId: HUMAN_USER_ID,
        authorBot: false,
        username: "DiscordHuman",
        content: "s! Tell me a story about starlight.",
      });
      await dispatchMessageCreate(msg);
      assert.strictEqual(harness.sentMessages.length, sentBefore + 1);
      assert.strictEqual(convoCalls[convoCalls.length - 1].userId, HUMAN_USER_ID);
      assert.strictEqual(retrieveCalls.length, 1, "Human must retain memory retrieval");
      assert.strictEqual(embeddingUtilCalls.length, 1, "Human must retain embeddings");
      assert.strictEqual(searchVectorCalls.length, 2, "Human must retain Qdrant search");
      assert.strictEqual(queuePushCalls.length, 1, "Human must retain CognitionQueue");
      assert.strictEqual(queuePushCalls[0].userId, HUMAN_USER_ID);
      passedCases++;
      console.log("✓ Case 11 passed: Normal Discord human s! behavior fully preserved.");
    }

    // Case 12: Seraphina's own messages → rejected
    {
      resetCounters();
      CognitionQueue.length = 0;
      const sentBefore = harness.sentMessages.length;
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234531",
          webhookId: null,
          authorId: SERAPHINA_BOT_ID,
          authorBot: true,
          username: "Seraphina",
          content: "s! echo loop test",
        })
      );
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234532",
          webhookId: null,
          authorId: SERAPHINA_BOT_ID,
          authorBot: true,
          username: "Seraphina",
          content: 'tl! ja "echo loop"',
        })
      );
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assertZeroLongTermCognition("Case 12: Seraphina self-message");
      passedCases++;
      console.log("✓ Case 12 passed: Seraphina self-messages rejected.");
    }

    // Case 13: Different Minecraft players maintain separate ChatMemory identities
    {
      resetCounters();
      CognitionQueue.length = 0;
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234533",
          username: "Mingyue",
          content: "s! Remember I love building lantern towers.",
        })
      );
      assertZeroLongTermCognition("Case 13: Mingyue non-trivial s!");

      resetCounters();
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234534",
          username: "Alex",
          content: "s! Remember I love redstone contraptions.",
        })
      );
      assertZeroLongTermCognition("Case 13: Alex non-trivial s!");

      resetCounters();
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234535",
          username: "Mingyue",
          content: "s! What do I love building?",
        })
      );
      const mingyueSnap = historySnapshots[historySnapshots.length - 1];
      assert.strictEqual(mingyueSnap.userId, `mc:${GUILD_ID}:name:mingyue`);
      const mingyueHist = mingyueSnap.history
        .map((h) => h.parts?.[0]?.text ?? "")
        .join(" | ");
      assert.ok(mingyueHist.includes("lantern towers"));
      assert.ok(!mingyueHist.includes("redstone contraptions"));
      assertZeroLongTermCognition("Case 13: Mingyue follow-up");

      resetCounters();
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234536",
          username: "Alex",
          content: "s! What do I love?",
        })
      );
      const alexSnap = historySnapshots[historySnapshots.length - 1];
      assert.strictEqual(alexSnap.userId, `mc:${GUILD_ID}:name:alex`);
      const alexHist = alexSnap.history
        .map((h) => h.parts?.[0]?.text ?? "")
        .join(" | ");
      assert.ok(alexHist.includes("redstone contraptions"));
      assert.ok(!alexHist.includes("lantern towers"));
      assert.ok(!chatStore.has(WEBHOOK_ID));
      assertZeroLongTermCognition("Case 13: Alex follow-up");
      passedCases++;
      console.log("✓ Case 13 passed: Different Minecraft webhook players maintain isolated ChatMemory.");
    }

    // Case 14: Invalid and empty Minecraft commands → rejected
    {
      resetCounters();
      CognitionQueue.length = 0;
      const sentBefore = harness.sentMessages.length;
      const genBefore = generateContentCalls;
      const convoBefore = convoCalls.length;

      for (const [idx, badCmd] of [
        "s!",
        "s!   ",
        "hello everyone",
        "t! garyou tensei",
      ].entries()) {
        await dispatchMessageCreate(
          harness.buildRealMessage({
            id: `131234567890123454${idx}`,
            username: "Mingyue",
            content: badCmd,
          })
        );
      }
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assert.strictEqual(convoCalls.length, convoBefore);

      // Invalid tl! returns usage message without calling Gemini or touching memory
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234549",
          username: "Mingyue",
          content: "tl! zz Hello",
        })
      );
      assert.strictEqual(generateContentCalls, genBefore, "Invalid tl! must not call Gemini");
      assert.strictEqual(harness.sentMessages.length, sentBefore + 1);
      assert.strictEqual(
        harness.sentMessages[harness.sentMessages.length - 1].payload.content,
        TRANSLATION_USAGE_MESSAGE
      );
      assertZeroLongTermCognition("Case 14: Invalid/empty Minecraft commands");
      passedCases++;
      console.log("✓ Case 14 passed: Invalid and empty Minecraft commands rejected cleanly.");
    }

    // Case 15: Existing achievement handling remains unaffected
    {
      resetAchievementRuntimeState();
      resetCounters();
      CognitionQueue.length = 0;
      const sentBefore = harness.sentMessages.length;
      const genBefore = generateContentCalls;

      // Webhook cannot trigger achievement commentary
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234550",
          webhookId: WEBHOOK_ID,
          username: "Mingyue",
          content: "Steve has made the advancement [Stone Age]",
        })
      );
      assert.strictEqual(harness.sentMessages.length, sentBefore);
      assert.strictEqual(generateContentCalls, genBefore);

      // Configured bridge bot (webhookId = null) triggers achievement commentary
      await dispatchMessageCreate(
        harness.buildRealMessage({
          id: "1312345678901234551",
          webhookId: null,
          authorId: BRIDGE_BOT_ID,
          authorBot: true,
          username: "MCBridgeBot",
          content: "Steve has made the advancement [Stone Age]",
        })
      );
      assert.strictEqual(generateContentCalls, genBefore + 1);
      assert.strictEqual(harness.sentMessages.length, sentBefore + 1);
      assert.strictEqual(
        harness.sentMessages[harness.sentMessages.length - 1].payload.content,
        "Nice advancement, Steve!"
      );
      assertZeroLongTermCognition("Case 15: Achievement commentary");
      passedCases++;
      console.log("✓ Case 15 passed: Existing achievement handling remains unaffected.");
    }

    assert.strictEqual(passedCases, 15, "All 15 required webhook integration cases must pass");
  } finally {
    harness.destroy();
    CognitionQueue.length = 0;
    resetAchievementRuntimeState();
    invalidateGuildConfigCache(GUILD_ID);
    invalidateGuildConfigCache(WRONG_GUILD_ID);
    (ChatMemory as any).findOne = origFindOne;
    (ChatMemory as any).findOneAndUpdate = origFindOneAndUpdate;
    (Config as any).findOne = origConfigFindOne;
    (UserModel as any).findOne = origUserFindOne;
    (genAI.models as any).embedContent = origEmbedContent;
    (genAI.chats as any).create = origChatsCreate;
    (genAI.models as any).generateContent = origGenerateContent;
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
    (EpisodicMemoryModel as any).create = origEpiCreate;
    (SemanticMemoryModel as any).find = origSemFind;
    (SemanticMemoryModel as any).create = origSemCreate;
    (RelationshipStateModel as any).findOne = origRelFindOne;
    (RelationshipStateModel as any).create = origRelCreate;
    (ReflectiveMemoryModel as any).find = origRefFind;
    (ReflectiveMemoryModel as any).create = origRefCreate;
  }

  console.log(
    `\nAll ${passedCases}/15 Realistic discord.js Minecraft Webhook Recognition Tests Passed Successfully!`
  );
};

runTests().catch((err) => {
  console.error("Realistic Minecraft Webhook Recognition tests failed:", err);
  process.exit(1);
});
