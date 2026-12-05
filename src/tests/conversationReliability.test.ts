import assert from "assert";
import { ChannelType } from "discord.js";
import { CognitionQueue } from "../cognition/queues.ts/cognitionQueue";
import handleSeraphinaTalk, {
	deduplicateChannelMessages,
	DISCORD_MAX_MESSAGE_LENGTH,
} from "../events/messageCreate/handleSeraphinaTalk";
import ChatMemory from "../models/chatMemorySchema";
import {
	invalidateGuildConfigCache,
	setCachedGuildConfig,
} from "../utils/configCache";
import {
	buildConversationQueueKey,
	conversationQueue,
	formatSafeConversationKey,
	geminiConcurrencyLimiter,
	resetAllConversationRuntimeState,
} from "../utils/conversationQueue";
import {
	buildConvoThinkingConfig,
	configureConvoRuntime,
	CONVO_BUSY_REPLY,
	CONVO_FALLBACK_REPLY,
	CONVO_QUOTA_REPLY,
	CONVO_TIMEOUT_REPLY,
	generateSeraphinaConvoReply,
	resetConvoRuntimeConfig,
} from "../utils/LLMUtils/generateSeraphinaConvoReply";
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";
import { TRANSLATION_FAILURE_MESSAGE } from "../utils/LLMUtils/translateMinecraftMessage";

const GUILD_ID = "940123225831120999";
const CHANNEL_A = "111111111111111901";
const CHANNEL_B = "111111111111111902";
const MC_CHANNEL = "111111111111111903";
const WEBHOOK_ID = "333333333333333901";
const BOT_ID = "777777777777777901";
const USER_A = "888888888888888901";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Deferred<T = void> {
	promise: Promise<T>;
	resolve: (val: T) => void;
	reject: (err: unknown) => void;
}

const createDeferred = <T = void>(): Deferred<T> => {
	let resolve!: (val: T) => void;
	let reject!: (err: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
};

const makeFakeMessage = (opts: {
	id: string;
	content: string;
	guildId?: string;
	channelId?: string;
	authorId?: string;
	authorBot?: boolean;
	webhookId?: string | null;
	username?: string;
	recentMessages?: any[];
	onSend?: (payload: any) => any;
	onFetch?: () => Promise<Map<string, any>>;
}) => {
	const guildId = opts.guildId ?? GUILD_ID;
	const channelId = opts.channelId ?? CHANNEL_A;
	const recentMap = new Map<string, any>();
	for (const m of [...(opts.recentMessages ?? [])].reverse()) {
		recentMap.set(m.id, m);
	}

	return {
		id: opts.id,
		guildId,
		guild: { id: guildId },
		channelId,
		content: opts.content,
		webhookId: opts.webhookId ?? null,
		author: {
			id: opts.authorId ?? USER_A,
			bot: opts.authorBot ?? false,
			username: opts.username ?? "Alice",
			displayName: opts.username ?? "Alice",
		},
		member: opts.webhookId ? null : { displayName: opts.username ?? "Alice" },
		attachments: new Map(),
		channel: {
			id: channelId,
			type: ChannelType.GuildText,
			messages: {
				fetch: opts.onFetch ?? (async () => recentMap),
			},
			send: async (payload: any) => {
				if (opts.onSend) {
					await opts.onSend(payload);
				}
				return payload;
			},
		},
	} as any;
};

const createMemoryStore = () => {
	const docs = new Map<
		string,
		{ userID: string; messages: Array<{ role: string; content: string; timeStamp: number }> }
	>();
	const reads: string[] = [];
	const writes: Array<{ userID: string; userMsg: string; modelMsg: string }> = [];

	const findOne = async (filter: { userID: string }) => {
		reads.push(filter.userID);
		const doc = docs.get(filter.userID);
		if (!doc) return null;
		return { userID: doc.userID, messages: [...doc.messages] };
	};

	const findOneAndUpdate = async (filter: { userID: string }, update: any) => {
		const existing = docs.get(filter.userID) ?? {
			userID: filter.userID,
			messages: [],
		};
		const pushed = update?.$push?.messages?.$each ?? [];
		const slice = update?.$push?.messages?.$slice;
		const merged = [...existing.messages, ...pushed];
		const next =
			typeof slice === "number" && slice < 0 ? merged.slice(slice) : merged;
		const updated = { userID: filter.userID, messages: next };
		docs.set(filter.userID, updated);
		if (pushed.length >= 2) {
			writes.push({
				userID: filter.userID,
				userMsg: pushed[0].content,
				modelMsg: pushed[1].content,
			});
		}
		return updated;
	};

	return { docs, reads, writes, findOne, findOneAndUpdate };
};

const runTests = async () => {
	const origFindOne = ChatMemory.findOne;
	const origFindOneAndUpdate = ChatMemory.findOneAndUpdate;
	const origChatsCreate = genAI.chats.create;
	const origEmbedContent = genAI.models.embedContent;
	const origConsoleInfo = console.info;
	const origConsoleWarn = console.warn;
	const origConsoleError = console.error;

	const fakeClient = {
		user: { id: BOT_ID, username: "Seraphina" },
	} as any;

	const setTestGuildConfig = () => {
		setCachedGuildConfig(GUILD_ID, {
			serverID: GUILD_ID,
			moodConfig: { seraphinaMood: "serene" },
			minecraftConfig: {
				enabled: true,
				channelID: MC_CHANNEL,
				webhookID: WEBHOOK_ID,
				bridgeBotID: "",
				achievementCommentaryEnabled: false,
				achievementCommentaryProbability: 0,
				globalCooldownSeconds: 0,
				perPlayerCooldownSeconds: 0,
			},
		} as any);
	};

	const resetTestState = () => {
		CognitionQueue.length = 0;
		resetAllConversationRuntimeState();
		resetConvoRuntimeConfig();
		configureConvoRuntime({
			timeoutMs: 2000,
			maxRetries: 1,
			retryBaseDelayMs: 10,
			retryMaxJitterMs: 5,
		});
		setTestGuildConfig();
		(genAI.models as any).embedContent = async () => ({
			embeddings: undefined,
		});
	};

	try {
		// ============================================================
		// 1. Two messages from the same normal Discord conversation process in FIFO order
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const gate1 = createDeferred();
			const events: string[] = [];
			const sent: string[] = [];
			let capturedHistoryOnMsg2: any[] = [];

			(genAI.chats as any).create = (opts: any) => ({
				sendMessage: async ({ message }: any) => {
					if (message.includes("first question")) {
						events.push("gemini_start_1");
						await gate1.promise;
						events.push("gemini_end_1");
						return { text: "Answer 1" };
					}
					capturedHistoryOnMsg2 = opts.history ?? [];
					events.push("gemini_start_2");
					events.push("gemini_end_2");
					return { text: "Answer 2" };
				},
			});

			const p1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "disc_fifo_1",
					content: "s! first question",
					onSend: (p) => {
						events.push(`send_${p.content}`);
						sent.push(p.content);
					},
				}),
			);

			await delay(20);

			const p2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "disc_fifo_2",
					content: "s! second question",
					onSend: (p) => {
						events.push(`send_${p.content}`);
						sent.push(p.content);
					},
				}),
			);

			await delay(25);
			assert.deepStrictEqual(
				events,
				["gemini_start_1"],
				"Message 2 must not start before Message 1 finishes",
			);

			gate1.resolve();
			await Promise.all([p1, p2]);

			assert.deepStrictEqual(sent, ["Answer 1", "Answer 2"]);
			assert.deepStrictEqual(events, [
				"gemini_start_1",
				"gemini_end_1",
				"send_Answer 1",
				"gemini_start_2",
				"gemini_end_2",
				"send_Answer 2",
			]);
			assert.strictEqual(
				capturedHistoryOnMsg2.length,
				2,
				"Message 2 must see Message 1's persisted ChatMemory turn",
			);
			assert.strictEqual(capturedHistoryOnMsg2[1].parts[0].text, "Answer 1");
			console.log("✓ Test 1 passed: Same Discord conversation processes strictly in FIFO order.");
		}

		// ============================================================
		// 2. Two Minecraft messages from the same player process in FIFO order
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const gate1 = createDeferred();
			const sent: string[] = [];
			const order: string[] = [];

			(genAI.chats as any).create = () => ({
				sendMessage: async ({ message }: any) => {
					if (message.includes("mine iron")) {
						order.push("start_1");
						await gate1.promise;
						order.push("end_1");
						return { text: "Iron is at Y=16" };
					}
					order.push("start_2");
					order.push("end_2");
					return { text: "Diamonds are at Y=-59" };
				},
			});

			const p1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "mc_fifo_1",
					channelId: MC_CHANNEL,
					authorId: WEBHOOK_ID,
					authorBot: true,
					webhookId: WEBHOOK_ID,
					username: "Steve",
					content: "s! where do I mine iron?",
					onSend: (p) => {
						order.push(`send_${p.content}`);
						sent.push(p.content);
					},
				}),
			);

			await delay(20);

			const p2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "mc_fifo_2",
					channelId: MC_CHANNEL,
					authorId: WEBHOOK_ID,
					authorBot: true,
					webhookId: WEBHOOK_ID,
					username: "Steve",
					content: "s! what about diamonds?",
					onSend: (p) => {
						order.push(`send_${p.content}`);
						sent.push(p.content);
					},
				}),
			);

			await delay(20);
			assert.deepStrictEqual(order, ["start_1"]);

			gate1.resolve();
			await Promise.all([p1, p2]);

			assert.deepStrictEqual(sent, ["Iron is at Y=16", "Diamonds are at Y=-59"]);
			assert.deepStrictEqual(store.writes.map((w) => w.userID), [
				`mc:${GUILD_ID}:name:steve`,
				`mc:${GUILD_ID}:name:steve`,
			]);
			assert.strictEqual(CognitionQueue.length, 0, "Minecraft must remain isolated from cognition");
			console.log("✓ Test 2 passed: Same Minecraft player processes in FIFO order with identity preserved.");
		}

		// ============================================================
		// 3. Two different players process independently (no cross-player blocking)
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const slowSteve = createDeferred();
			const completed: string[] = [];

			(genAI.chats as any).create = () => ({
				sendMessage: async ({ message }: any) => {
					if (message.includes("slow steve")) {
						await slowSteve.promise;
						return { text: "Steve reply" };
					}
					return { text: "Alex fast reply" };
				},
			});

			const pSteve = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "mc_steve_slow",
					channelId: MC_CHANNEL,
					authorId: WEBHOOK_ID,
					authorBot: true,
					webhookId: WEBHOOK_ID,
					username: "Steve",
					content: "s! slow steve prompt",
					onSend: (p) => completed.push(p.content),
				}),
			);

			await delay(15);

			const pAlex = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "mc_alex_fast",
					channelId: MC_CHANNEL,
					authorId: WEBHOOK_ID,
					authorBot: true,
					webhookId: WEBHOOK_ID,
					username: "Alex",
					content: "s! fast alex prompt",
					onSend: (p) => completed.push(p.content),
				}),
			);

			await pAlex;
			assert.deepStrictEqual(
				completed,
				["Alex fast reply"],
				"Player B must finish without waiting for slow Player A",
			);

			slowSteve.resolve();
			await pSteve;
			assert.deepStrictEqual(completed, ["Alex fast reply", "Steve reply"]);
			console.log("✓ Test 3 passed: Different Minecraft players process independently.");
		}

		// ============================================================
		// 4. Different conversations belonging to the same user remain isolated
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const keyChanA = buildConversationQueueKey({
				isMinecraftBridge: false,
				effectiveUserId: USER_A,
				guildId: GUILD_ID,
				channelId: CHANNEL_A,
				userId: USER_A,
			});
			const keyChanB = buildConversationQueueKey({
				isMinecraftBridge: false,
				effectiveUserId: USER_A,
				guildId: GUILD_ID,
				channelId: CHANNEL_B,
				userId: USER_A,
			});
			assert.notStrictEqual(keyChanA, keyChanB);

			const slowChanA = createDeferred();
			const delivered: string[] = [];

			(genAI.chats as any).create = () => ({
				sendMessage: async ({ message }: any) => {
					if (message.includes("channel A")) {
						await slowChanA.promise;
						return { text: "Reply A" };
					}
					return { text: "Reply B" };
				},
			});

			const pA = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "iso_chan_a",
					channelId: CHANNEL_A,
					authorId: USER_A,
					content: "s! hello from channel A",
					onSend: (p) => delivered.push(p.content),
				}),
			);

			await delay(15);

			const pB = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "iso_chan_b",
					channelId: CHANNEL_B,
					authorId: USER_A,
					content: "s! hello from channel B",
					onSend: (p) => delivered.push(p.content),
				}),
			);

			await pB;
			assert.deepStrictEqual(
				delivered,
				["Reply B"],
				"Same user in a different channel must not be blocked by channel A",
			);

			slowChanA.resolve();
			await pA;
			assert.deepStrictEqual(delivered, ["Reply B", "Reply A"]);
			console.log("✓ Test 4 passed: Same user across separate channels remains isolated.");
		}

		// ============================================================
		// 5. Failed first request does not block subsequent messages
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const sent: string[] = [];
			(genAI.chats as any).create = () => ({
				sendMessage: async ({ message }: any) => {
					if (message.includes("boom")) {
						throw new Error("Non-retryable crash");
					}
					return { text: "Recovered cleanly!" };
				},
			});

			const p1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "fail_unblock_1",
					content: "s! boom first message",
					onSend: (p) => sent.push(p.content),
				}),
			);
			const p2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "fail_unblock_2",
					content: "s! second message works",
					onSend: (p) => sent.push(p.content),
				}),
			);

			await Promise.all([p1, p2]);
			assert.deepStrictEqual(sent, [CONVO_FALLBACK_REPLY, "Recovered cleanly!"]);
			assert.strictEqual(conversationQueue.getStats().laneCount, 0);
			console.log("✓ Test 5 passed: Failed first request does not block subsequent messages.");
		}

		// ============================================================
		// 6. Queue overflow returns concise busy response (1 active + 3 waiting max)
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const gate = createDeferred();
			const sent: string[] = [];
			let geminiCount = 0;

			(genAI.chats as any).create = () => ({
				sendMessage: async ({ message }: any) => {
					geminiCount++;
					if (message.includes("msg 1")) {
						await gate.promise;
					}
					const match = message.match(/msg (\d)/);
					return { text: `Reply ${match?.[1] ?? "?"}` };
				},
			});

			// 1 active + 3 waiting = 4 accepted; 5th must overflow immediately with busy reply
			const p1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "ovf_1", content: "s! msg 1", onSend: (p) => sent.push(p.content) }),
			);
			await delay(15);

			const p2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "ovf_2", content: "s! msg 2", onSend: (p) => sent.push(p.content) }),
			);
			const p3 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "ovf_3", content: "s! msg 3", onSend: (p) => sent.push(p.content) }),
			);
			const p4 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "ovf_4", content: "s! msg 4", onSend: (p) => sent.push(p.content) }),
			);
			const p5 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "ovf_5", content: "s! msg 5", onSend: (p) => sent.push(p.content) }),
			);

			await p5;
			assert.deepStrictEqual(
				sent,
				[CONVO_BUSY_REPLY],
				"5th concurrent message (exceeding 3 waiting) must receive busy response immediately",
			);

			gate.resolve();
			await Promise.all([p1, p2, p3, p4]);

			assert.strictEqual(geminiCount, 4, "Overflowed message must not call Gemini");
			assert.deepStrictEqual(sent, [
				CONVO_BUSY_REPLY,
				"Reply 1",
				"Reply 2",
				"Reply 3",
				"Reply 4",
			]);
			assert.strictEqual(conversationQueue.getStats().laneCount, 0);
			console.log("✓ Test 6 passed: Queue overflow returns busy reply while preserving FIFO for accepted messages.");
		}

		// ============================================================
		// 7. Global Gemini concurrency never exceeds configured limit
		// ============================================================
		{
			resetTestState();
			geminiConcurrencyLimiter.configure({ maxConcurrent: 2, maxWaiters: 16, acquireTimeoutMs: 2000 });
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			let activeNow = 0;
			let maxObserved = 0;
			const sent: string[] = [];

			(genAI.chats as any).create = () => ({
				sendMessage: async () => {
					activeNow++;
					if (activeNow > maxObserved) maxObserved = activeNow;
					await delay(30);
					activeNow--;
					return { text: "OK" };
				},
			});

			const promises = Array.from({ length: 6 }, (_, i) =>
				handleSeraphinaTalk(
					fakeClient,
					makeFakeMessage({
						id: `conc_${i}`,
						channelId: MC_CHANNEL,
						authorId: WEBHOOK_ID,
						authorBot: true,
						webhookId: WEBHOOK_ID,
						username: `Player${i}`,
						content: `s! hello ${i}`,
						onSend: (p) => sent.push(p.content),
					}),
				),
			);

			await Promise.all(promises);
			assert.strictEqual(sent.length, 6);
			assert.ok(maxObserved <= 2, `Expected max concurrent <= 2, observed ${maxObserved}`);
			assert.strictEqual(maxObserved, 2, "Expected concurrency limiter to utilize configured limit of 2");
			assert.strictEqual(geminiConcurrencyLimiter.getStats().inFlight, 0);
			console.log("✓ Test 7 passed: Global Gemini concurrency never exceeds configured limit.");
		}

		// ============================================================
		// 8 & 9. Queue cleanup after successful requests and after exceptions
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({ text: "Clean!" }),
			});
			await handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "clean_ok_1", content: "s! hi" }),
			);
			assert.deepStrictEqual(conversationQueue.getStats(), {
				activeConversations: 0,
				totalWaiting: 0,
				laneCount: 0,
			});
			assert.strictEqual(geminiConcurrencyLimiter.getStats().inFlight, 0);

			// Force an unexpected exception inside queue task
			await assert.rejects(
				() =>
					conversationQueue.enqueue("discord:g:c:err_lane", async () => {
						throw new Error("Forced lane exception");
					}),
				/Forced lane exception/,
			);
			assert.deepStrictEqual(conversationQueue.getStats(), {
				activeConversations: 0,
				totalWaiting: 0,
				laneCount: 0,
			});
			assert.strictEqual(geminiConcurrencyLimiter.getStats().inFlight, 0);
			console.log("✓ Tests 8 & 9 passed: Queue and limiter clean up cleanly after successes and exceptions.");
		}

		// ============================================================
		// 10. Timeout releases queue and concurrency permit (plus stale queue handling)
		// ============================================================
		{
			resetTestState();
			geminiConcurrencyLimiter.configure({ maxConcurrent: 1, maxWaiters: 8, acquireTimeoutMs: 2000 });
			configureConvoRuntime({ timeoutMs: 60, maxRetries: 1, retryBaseDelayMs: 5, retryMaxJitterMs: 0 });
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			let abortSignalFired = false;
			let callNum = 0;
			const sent: string[] = [];

			(genAI.chats as any).create = (opts: any) => ({
				sendMessage: async () => {
					callNum++;
					if (callNum === 1) {
						opts.config?.abortSignal?.addEventListener("abort", () => {
							abortSignalFired = true;
						});
						// Hang far longer than timeoutMs
						await delay(500);
						return { text: "Too late" };
					}
					return { text: "Next message succeeded" };
				},
			});

			const p1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "timeout_1",
					content: "s! slow hang",
					onSend: (p) => sent.push(p.content),
				}),
			);
			await delay(10);
			const p2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "timeout_2",
					content: "s! after timeout",
					onSend: (p) => sent.push(p.content),
				}),
			);

			await Promise.all([p1, p2]);
			assert.strictEqual(abortSignalFired, true, "AbortSignal must be triggered on timeout");
			assert.deepStrictEqual(sent, [CONVO_TIMEOUT_REPLY, "Next message succeeded"]);
			assert.strictEqual(geminiConcurrencyLimiter.getStats().inFlight, 0);
			assert.strictEqual(conversationQueue.getStats().laneCount, 0);

			// Also verify stale queue wait guard
			conversationQueue.configure({ maxWaitingPerConversation: 3, maxQueueWaitMs: 35 });
			configureConvoRuntime({ timeoutMs: 2000 });
			const sentStale: string[] = [];
			let staleGeminiCalls = 0;
			(genAI.chats as any).create = () => ({
				sendMessage: async () => {
					staleGeminiCalls++;
					await delay(70);
					return { text: "First done" };
				},
			});
			const ps1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "stale_1", content: "s! hold lane", onSend: (p) => sentStale.push(p.content) }),
			);
			await delay(5);
			const ps2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "stale_2", content: "s! becomes stale", onSend: (p) => sentStale.push(p.content) }),
			);
			await Promise.all([ps1, ps2]);
			assert.strictEqual(staleGeminiCalls, 1, "Stale queued message must not invoke Gemini");
			assert.deepStrictEqual(sentStale, ["First done", CONVO_TIMEOUT_REPLY]);
			console.log("✓ Test 10 passed: Timeout aborts cleanly, releases queue & permit, and stale guard protects queue.");
		}

		// ============================================================
		// 11. Duplicate message delivery does not generate duplicate responses
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			let geminiCalls = 0;
			const sent: string[] = [];
			(genAI.chats as any).create = () => ({
				sendMessage: async () => {
					geminiCalls++;
					return { text: "Single reply" };
				},
			});

			const msg = makeFakeMessage({
				id: "1312345678909999999",
				content: "s! duplicate gateway event",
				onSend: (p) => sent.push(p.content),
			});

			await Promise.all([
				handleSeraphinaTalk(fakeClient, msg),
				handleSeraphinaTalk(fakeClient, msg),
			]);

			assert.strictEqual(geminiCalls, 1, "Duplicate message ID must only invoke Gemini once");
			assert.deepStrictEqual(sent, ["Single reply"]);
			console.log("✓ Test 11 passed: Duplicate message delivery does not generate duplicate responses.");
		}

		// ============================================================
		// 12. Gemini success followed by MongoDB failure still preserves the valid response
		// ============================================================
		{
			resetTestState();
			const sent: string[] = [];
			(ChatMemory as any).findOne = async () => null;
			(ChatMemory as any).findOneAndUpdate = async () => {
				const err: any = new Error("MongoNetworkError: write timeout");
				err.code = "MONGO_TIMEOUT";
				throw err;
			};
			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({ text: "Valid Gemini reply!" }),
			});

			// Path A: Through handleSeraphinaTalk
			await handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "mongo_fail_handler",
					content: "s! test mongo write failure",
					onSend: (p) => sent.push(p.content),
				}),
			);
			assert.deepStrictEqual(
				sent,
				["Valid Gemini reply!"],
				"Valid reply must still be delivered even if MongoDB persistence fails",
			);

			// Path B: Direct generateSeraphinaConvoReply call
			const directReply = await generateSeraphinaConvoReply(
				"serene",
				USER_A,
				"direct mongo fail",
				"",
				"",
				null,
			);
			assert.strictEqual(
				directReply,
				"Valid Gemini reply!",
				"Direct call must return valid reply even when appendChatMemoryTurn fails",
			);
			console.log("✓ Test 12 passed: Gemini success followed by MongoDB write failure still delivers valid reply.");
		}

		// ============================================================
		// 13. Unsent responses are not persisted as delivered
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({ text: "Never delivered" }),
			});

			await handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "unsent_1",
					content: "s! discord will fail send",
					onSend: async () => {
						throw new Error("Discord 50013 Missing Permissions");
					},
				}),
			);

			assert.strictEqual(
				store.writes.length,
				0,
				"Unsent response must NOT be persisted into ChatMemory",
			);
			assert.strictEqual(CognitionQueue.length, 0);
			console.log("✓ Test 13 passed: Unsent responses are never persisted as delivered.");
		}

		// ============================================================
		// 14. Fallback messages are excluded from future context
		// ============================================================
		{
			const recent = [
				{
					id: "m1",
					author: { id: BOT_ID, bot: true, username: "Seraphina" },
					content: CONVO_FALLBACK_REPLY,
					createdTimestamp: 1000,
				},
				{
					id: "m2",
					author: { id: BOT_ID, bot: true, username: "Seraphina" },
					content: CONVO_BUSY_REPLY,
					createdTimestamp: 2000,
				},
				{
					id: "m3",
					author: { id: BOT_ID, bot: true, username: "Seraphina" },
					content: CONVO_TIMEOUT_REPLY,
					createdTimestamp: 3000,
				},
				{
					id: "m4",
					author: { id: BOT_ID, bot: true, username: "Seraphina" },
					content: CONVO_QUOTA_REPLY,
					createdTimestamp: 4000,
				},
				{
					id: "m5",
					author: { id: BOT_ID, bot: true, username: "Seraphina" },
					content: TRANSLATION_FAILURE_MESSAGE,
					createdTimestamp: 5000,
				},
				{
					id: "m6",
					author: { id: BOT_ID, bot: true, username: "Seraphina" },
					content: "Actual helpful reply",
					createdTimestamp: 6000,
				},
			];

			const filtered = deduplicateChannelMessages(
				recent,
				{ id: "curr", author: { id: USER_A } },
				BOT_ID,
				[],
			);

			assert.deepStrictEqual(
				filtered.map((m) => m.id),
				["m6"],
				"All fallback/error replies from Seraphina must be excluded from future channelContext",
			);
			console.log("✓ Test 14 passed: Fallback messages are excluded from future channel context.");
		}

		// ============================================================
		// 15. Empty / safety-blocked responses produce structured diagnostic logs (without private prompt content)
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const loggedErrors: string[] = [];
			console.error = (...args: any[]) => {
				loggedErrors.push(args.map(String).join(" "));
			};

			const secretUserPrompt = "super secret private user text 998877";
			const sent: string[] = [];

			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({
					text: undefined,
					promptFeedback: { blockReason: "SAFETY" },
					candidates: [
						{
							finishReason: "SAFETY",
							safetyRatings: [
								{
									category: "HARM_CATEGORY_HARASSMENT",
									probability: "LOW",
									blocked: true,
								},
							],
							content: { parts: [{ thought: true, text: "internal" }] },
						},
					],
				}),
			});

			try {
				await handleSeraphinaTalk(
					fakeClient,
					makeFakeMessage({
						id: "safety_diag_1",
						content: `s! ${secretUserPrompt}`,
						onSend: (p) => sent.push(p.content),
					}),
				);
			} finally {
				console.error = origConsoleError;
			}

			assert.deepStrictEqual(sent, [CONVO_FALLBACK_REPLY]);
			const diagLogRaw = loggedErrors.find((l) => l.includes("seraphina_conversation"));
			assert.ok(diagLogRaw, "Expected structured diagnostic JSON log for safety-blocked response");
			const diag = JSON.parse(diagLogRaw!);
			assert.strictEqual(diag.correlationId, "safety_diag_1");
			assert.strictEqual(diag.outcome, "safety_blocked");
			assert.strictEqual(diag.failureStage, "gemini");
			assert.strictEqual(diag.emptyMetadata.blockReason, "SAFETY");
			assert.strictEqual(diag.emptyMetadata.finishReason, "SAFETY");
			assert.strictEqual(diag.emptyMetadata.partCount, 1);
			assert.strictEqual(diag.emptyMetadata.thoughtOnly, true);
			assert.strictEqual(diag.emptyMetadata.safetyRatings.length, 1);
			assert.ok(
				!diagLogRaw!.includes(secretUserPrompt),
				"Diagnostics must NEVER log private user conversation text",
			);
			assert.ok(
				!diagLogRaw!.includes(USER_A),
				"Diagnostics must mask raw user IDs",
			);
			assert.strictEqual(
				diag.conversationId,
				formatSafeConversationKey(
					buildConversationQueueKey({
						isMinecraftBridge: false,
						effectiveUserId: USER_A,
						guildId: GUILD_ID,
						channelId: CHANNEL_A,
						userId: USER_A,
					}),
				),
			);
			console.log("✓ Test 15 passed: Safety/empty responses log rich privacy-safe diagnostics.");
		}

		// ============================================================
		// 16. Transient retry occurs at most once and stays inside the FIFO slot
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			// 16A: Transient 503 on attempt 1 -> succeeds on attempt 2, message 2 does not overtake
			let msg1Attempts = 0;
			const sent: string[] = [];

			(genAI.chats as any).create = () => ({
				sendMessage: async ({ message }: any) => {
					if (message.includes("transient 1")) {
						msg1Attempts++;
						if (msg1Attempts === 1) {
							const err: any = new Error("503 Service Unavailable");
							err.status = 503;
							throw err;
						}
						return { text: "Succeeded on retry!" };
					}
					return { text: "Second after retry" };
				},
			});

			const p1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "retry_ok_1",
					content: "s! transient 1",
					onSend: (p) => sent.push(p.content),
				}),
			);
			await delay(5);
			const p2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "retry_ok_2",
					content: "s! follow up 2",
					onSend: (p) => sent.push(p.content),
				}),
			);
			await Promise.all([p1, p2]);
			assert.strictEqual(msg1Attempts, 2);
			assert.deepStrictEqual(sent, ["Succeeded on retry!", "Second after retry"]);

			// 16B: Persistent 503 retries at most once (2 total attempts)
			let persistentAttempts = 0;
			const sentPersistent: string[] = [];
			(genAI.chats as any).create = () => ({
				sendMessage: async () => {
					persistentAttempts++;
					const err: any = new Error("503 Service Unavailable");
					err.status = 503;
					throw err;
				},
			});
			await handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "retry_cap_1",
					content: "s! persistent 503",
					onSend: (p) => sentPersistent.push(p.content),
				}),
			);
			assert.strictEqual(persistentAttempts, 2, "Transient error must retry at most once (2 total attempts)");
			assert.deepStrictEqual(sentPersistent, [CONVO_FALLBACK_REPLY]);
			console.log("✓ Test 16 passed: Transient retry occurs at most once and stays inside the FIFO slot.");
		}

		// ============================================================
		// 17. Non-retryable failures do not retry (400, 401, 403, daily quota, safety)
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const cases: Array<{ name: string; errFactory: () => any; expectedReply: string }> = [
				{
					name: "400 invalid request",
					errFactory: () => Object.assign(new Error("Invalid argument"), { status: 400 }),
					expectedReply: CONVO_FALLBACK_REPLY,
				},
				{
					name: "401 auth failure",
					errFactory: () => Object.assign(new Error("Unauthorized"), { status: 401 }),
					expectedReply: CONVO_FALLBACK_REPLY,
				},
				{
					name: "403 forbidden",
					errFactory: () => Object.assign(new Error("Forbidden"), { status: 403 }),
					expectedReply: CONVO_FALLBACK_REPLY,
				},
				{
					name: "429 daily quota exhausted",
					errFactory: () =>
						Object.assign(
							new Error("Quota exceeded for quota metric GenerateRequestsPerDay"),
							{ status: 429 },
						),
					expectedReply: CONVO_QUOTA_REPLY,
				},
			];

			for (let i = 0; i < cases.length; i++) {
				const c = cases[i];
				let attempts = 0;
				const sent: string[] = [];
				(genAI.chats as any).create = () => ({
					sendMessage: async () => {
						attempts++;
						throw c.errFactory();
					},
				});

				await handleSeraphinaTalk(
					fakeClient,
					makeFakeMessage({
						id: `nonretry_${i}`,
						content: `s! nonretry case ${i}`,
						onSend: (p) => sent.push(p.content),
					}),
				);
				assert.strictEqual(attempts, 1, `${c.name} must NOT retry`);
				assert.deepStrictEqual(sent, [c.expectedReply]);
			}

			// Safety block also must not retry
			let safetyAttempts = 0;
			(genAI.chats as any).create = () => ({
				sendMessage: async () => {
					safetyAttempts++;
					return { text: undefined, promptFeedback: { blockReason: "SAFETY" } };
				},
			});
			await handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({ id: "nonretry_safety", content: "s! blocked" }),
			);
			assert.strictEqual(safetyAttempts, 1, "Safety block must NOT retry");
			console.log("✓ Test 17 passed: Non-retryable errors and daily quota exhaustion never retry.");
		}

		// ============================================================
		// 18. Discord delivery failures do not block queue + 2000-char cap + allowedMentions + thinkingConfig + fetch resilience
		// ============================================================
		{
			resetTestState();
			const store = createMemoryStore();
			(ChatMemory as any).findOne = store.findOne;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const payloads: any[] = [];
			let capturedCreateConfig: any = null;
			const hugeReply = "A".repeat(2500);

			(genAI.chats as any).create = (opts: any) => {
				capturedCreateConfig = opts.config;
				return {
					sendMessage: async ({ message }: any) => {
						if (message.includes("first fail send")) {
							return { text: "Reply that fails delivery" };
						}
						return { text: hugeReply };
					},
				};
			};

			const p1 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "deliv_1",
					content: "s! first fail send",
					onSend: async () => {
						throw new Error("Transient Discord 500");
					},
				}),
			);
			const p2 = handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage({
					id: "deliv_2",
					content: "s! second long reply with failed fetch",
					onFetch: async () => {
						throw new Error("Discord fetch 503");
					},
					onSend: (payload) => {
						payloads.push(payload);
					},
				}),
			);

			await Promise.all([p1, p2]);
			assert.strictEqual(payloads.length, 1);
			assert.ok(
				payloads[0].content.length <= DISCORD_MAX_MESSAGE_LENGTH,
				"Discord reply must respect 2000-char limit",
			);
			assert.deepStrictEqual(payloads[0].allowedMentions, { parse: [] });
			assert.strictEqual(
				store.writes.length,
				1,
				"Only the delivered message must be persisted to ChatMemory",
			);
			assert.strictEqual(store.writes[0].userMsg, "second long reply with failed fetch");

			// Verify thinkingConfig & removed BLOCK_LOW_AND_ABOVE safetySettings
			assert.deepStrictEqual(capturedCreateConfig.thinkingConfig, {
				includeThoughts: false,
			});
			assert.strictEqual(
				capturedCreateConfig.safetySettings,
				undefined,
				"Overly strict BLOCK_LOW_AND_ABOVE safetySettings must be removed",
			);
			assert.deepStrictEqual(buildConvoThinkingConfig("gemini-3.5-flash-lite"), {
				includeThoughts: false,
			});
			assert.deepStrictEqual(buildConvoThinkingConfig("gemini-2.5-flash-lite"), {
				thinkingBudget: 0,
				includeThoughts: false,
			});
			assert.strictEqual(conversationQueue.getStats().laneCount, 0);
			console.log(
				"✓ Test 18 passed: Discord delivery failure resilience, 2000-char cap, allowedMentions, fetch resilience, and thinkingConfig verified.",
			);
		}

		console.log("\nAll 18 Conversation Reliability, Queue & Concurrency Tests Passed Successfully!");
	} finally {
		console.info = origConsoleInfo;
		console.warn = origConsoleWarn;
		console.error = origConsoleError;
		(ChatMemory as any).findOne = origFindOne;
		(ChatMemory as any).findOneAndUpdate = origFindOneAndUpdate;
		(genAI.chats as any).create = origChatsCreate;
		(genAI.models as any).embedContent = origEmbedContent;
		CognitionQueue.length = 0;
		resetAllConversationRuntimeState();
		resetConvoRuntimeConfig();
		invalidateGuildConfigCache(GUILD_ID);
	}
};

runTests().catch((err) => {
	console.error("Conversation reliability tests failed:", err);
	process.exit(1);
});
