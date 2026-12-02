import assert from "assert";
import axios from "axios";
import fs from "fs";
import ChatMemory from "../models/chatMemorySchema";
import {
	appendChatMemoryTurn,
	CHAT_MEMORY_MAX_HISTORY,
	ChatMemoryEntryLike,
	sanitizeChatHistory,
} from "../utils/chatMemoryUtils";
import { CommandEntry } from "../utils/interfaces";
import { generateCommandQueryReply } from "../utils/LLMUtils/generateCommandQueryReply";
import { generateSeraphinaConvoReply } from "../utils/LLMUtils/generateSeraphinaConvoReply";
import { generateToramReply } from "../utils/LLMUtils/generateToramKnowledgeReply";
import { seraphinaAnalyzeImage } from "../utils/LLMUtils/seraphinaImageAnalysis";
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";

interface StoredMsg {
	role: string;
	content: string;
	timeStamp: number;
}

const createInMemoryStore = (
	initialDocs: Record<string, StoredMsg[]> = {},
	options: { simulateDuplicateKeyOnSecondUpsert?: boolean } = {},
) => {
	const docs = new Map<string, StoredMsg[]>();
	for (const [userID, msgs] of Object.entries(initialDocs)) {
		docs.set(userID, [...msgs]);
	}

	let upsertCalls = 0;
	const calls: Array<{
		filter: any;
		update: any;
		options: any;
	}> = [];

	const findOneAndUpdate = async (filter: any, update: any, opts: any) => {
		calls.push({ filter, update, options: opts });

		const userID = filter.userID as string;
		const each: StoredMsg[] = update.$push.messages.$each;
		const slice: number = update.$push.messages.$slice;

		if (opts?.upsert) {
			upsertCalls++;
			if (
				options.simulateDuplicateKeyOnSecondUpsert &&
				upsertCalls === 2
			) {
				const dupErr: any = new Error("E11000 duplicate key error collection");
				dupErr.code = 11000;
				throw dupErr;
			}
		}

		const existing = docs.get(userID);
		if (!existing) {
			if (!opts?.upsert) {
				return null;
			}
			const next = [...each].slice(slice);
			docs.set(userID, next);
			return { userID, messages: [...next] };
		}

		const next = [...existing, ...each].slice(slice);
		docs.set(userID, next);
		return { userID, messages: [...next] };
	};

	return { docs, calls, findOneAndUpdate };
};

const runTests = async () => {
	console.log("Starting ChatMemory Integrity & Concurrency Tests...\n");

	// ============================================================
	// 1. History Sanitization Tests
	// ============================================================

	// Scenario 1: Valid alternating history remains unchanged and input is not mutated
	{
		const raw: ChatMemoryEntryLike[] = [
			{ role: "user", content: "Hello Seraphina", timeStamp: 1000 },
			{ role: "model", content: "Hey there.", timeStamp: 2000 },
			{ role: "user", content: "How is Skyhaven?", timeStamp: 3000 },
			{ role: "model", content: "Peaceful today.", timeStamp: 4000 },
		];
		const snapshot = JSON.stringify(raw);

		const sanitized = sanitizeChatHistory(raw);

		assert.strictEqual(sanitized.length, 4, "Valid alternating history must keep all 4 turns");
		assert.deepStrictEqual(
			sanitized.map((c) => [c.role, c.parts?.[0]?.text]),
			[
				["user", "Hello Seraphina"],
				["model", "Hey there."],
				["user", "How is Skyhaven?"],
				["model", "Peaceful today."],
			],
		);
		assert.strictEqual(JSON.stringify(raw), snapshot, "Sanitizer must not mutate original messages array");
		console.log("✓ Sanitization 1 passed: Valid alternating history preserved without mutating input.");
	}

	// Scenario 2: Legacy consecutive model turns (e.g. orphaned Toram replies)
	{
		const raw: ChatMemoryEntryLike[] = [
			{ role: "user", content: "Hi!" },
			{ role: "model", content: "Hey, good to see you." },
			{ role: "model", content: "**Garyou Tensei** MP Cost: 100..." },
			{ role: "model", content: "**Tenryu Ransei** MP Cost: 300..." },
			{ role: "user", content: "What's up?" },
			{ role: "model", content: "Just watching the guild." },
		];

		const sanitized = sanitizeChatHistory(raw);

		assert.deepStrictEqual(
			sanitized.map((c) => [c.role, c.parts?.[0]?.text]),
			[
				["user", "Hi!"],
				["model", "Hey, good to see you."],
				["user", "What's up?"],
				["model", "Just watching the guild."],
			],
			"Consecutive model turns must drop orphaned extra model turns while keeping valid pairs",
		);
		console.log("✓ Sanitization 2 passed: Legacy consecutive model turns cleaned while preserving valid exchanges.");
	}

	// Scenario 3: Model-first history
	{
		const raw: ChatMemoryEntryLike[] = [
			{ role: "model", content: "Orphan Toram reply at start" },
			{ role: "user", content: "Remember me?" },
			{ role: "model", content: "Of course I do." },
		];

		const sanitized = sanitizeChatHistory(raw);

		assert.deepStrictEqual(
			sanitized.map((c) => [c.role, c.parts?.[0]?.text]),
			[
				["user", "Remember me?"],
				["model", "Of course I do."],
			],
			"Leading model turns must be dropped so history starts with user",
		);

		assert.deepStrictEqual(
			sanitizeChatHistory([{ role: "model", content: "Only model" }]),
			[],
			"Model-only history must sanitize to empty array",
		);
		console.log("✓ Sanitization 3 passed: Model-first history starts with user.");
	}

	// Scenario 4: Trailing orphan user turn & consecutive user turns
	{
		const rawTrailing: ChatMemoryEntryLike[] = [
			{ role: "user", content: "First question" },
			{ role: "model", content: "First answer" },
			{ role: "user", content: "Unanswered user turn" },
		];

		assert.deepStrictEqual(
			sanitizeChatHistory(rawTrailing).map((c) => [c.role, c.parts?.[0]?.text]),
			[
				["user", "First question"],
				["model", "First answer"],
			],
			"Trailing orphan user turn must be removed so history ends with model",
		);

		const rawConsecUsers: ChatMemoryEntryLike[] = [
			{ role: "user", content: "First question" },
			{ role: "model", content: "First answer" },
			{ role: "user", content: "Unanswered follow-up" },
			{ role: "user", content: "Actual paired question" },
			{ role: "model", content: "Answer to actual question" },
		];

		assert.deepStrictEqual(
			sanitizeChatHistory(rawConsecUsers).map((c) => [c.role, c.parts?.[0]?.text]),
			[
				["user", "First question"],
				["model", "First answer"],
				["user", "Actual paired question"],
				["model", "Answer to actual question"],
			],
			"Consecutive user turns must keep the latest paired user message",
		);

		assert.deepStrictEqual(sanitizeChatHistory([{ role: "user", content: "Alone" }]), []);
		console.log("✓ Sanitization 4 passed: Trailing orphan and consecutive user turns handled cleanly.");
	}

	// Scenario 5: Invalid roles, empty content, and null/empty inputs
	{
		const raw: ChatMemoryEntryLike[] = [
			{ role: "system", content: "Internal system note" },
			{ role: "user", content: "   " },
			{ role: "model", content: "Reply to empty caption" },
			{ role: "user", content: "Valid user message" },
			{ role: "assistant", content: "Wrong role name" },
			{ role: "model", content: "Valid model reply" },
			{ role: "user", content: "" },
			{ role: "model", content: undefined },
		];

		const sanitized = sanitizeChatHistory(raw);

		assert.deepStrictEqual(
			sanitized.map((c) => [c.role, c.parts?.[0]?.text]),
			[
				["user", "Valid user message"],
				["model", "Valid model reply"],
			],
			"Invalid roles and empty content must be filtered while preserving valid turns",
		);

		assert.deepStrictEqual(sanitizeChatHistory(null), []);
		assert.deepStrictEqual(sanitizeChatHistory(undefined), []);
		assert.deepStrictEqual(sanitizeChatHistory([]), []);
		console.log("✓ Sanitization 5 passed: Invalid roles, empty content, and null inputs handled cleanly.");
	}

	// ============================================================
	// 2. Writer Behavior Tests (Direct Production Functions)
	// ============================================================

	const origFindOne = ChatMemory.findOne;
	const origFindOneAndUpdate = ChatMemory.findOneAndUpdate;
	const origSave = ChatMemory.prototype.save;
	const origChatsCreate = genAI.chats.create;
	const origGenerateContent = genAI.models.generateContent;
	const origAxiosGet = axios.get;
	const origReadFileSync = fs.readFileSync;

	try {
		// Scenario 6: Toram query performs ZERO ChatMemory reads or writes
		{
			let findOneCount = 0;
			let updateCount = 0;
			let saveCount = 0;

			(ChatMemory as any).findOne = async () => {
				findOneCount++;
				return null;
			};
			(ChatMemory as any).findOneAndUpdate = async () => {
				updateCount++;
				return null;
			};
			(ChatMemory.prototype as any).save = async () => {
				saveCount++;
				return null;
			};
			(fs as any).readFileSync = () => Buffer.from("%PDF-1.4 dummy");
			(genAI.models as any).generateContent = async () => ({
				text: "**Garyou Tensei** costs 100 MP.",
			});

			const reply = await generateToramReply(
				"user_toram_1",
				"serene",
				"what is garyou tensei",
				null,
			);

			assert.strictEqual(reply, "**Garyou Tensei** costs 100 MP.");
			assert.strictEqual(findOneCount, 0, "Toram must perform 0 ChatMemory.findOne calls");
			assert.strictEqual(updateCount, 0, "Toram must perform 0 ChatMemory.findOneAndUpdate calls");
			assert.strictEqual(saveCount, 0, "Toram must perform 0 ChatMemory.save calls");
			console.log("✓ Writer 1 passed: generateToramReply performs zero ChatMemory reads and writes.");
		}

		// Scenario 7: Command query sends current message ONCE, sanitizes history, appends [user, model] atomically with cap 10
		{
			const fullTenTurns: StoredMsg[] = [];
			for (let i = 1; i <= 5; i++) {
				fullTenTurns.push({ role: "user", content: `old u${i}`, timeStamp: i * 1000 });
				fullTenTurns.push({ role: "model", content: `old m${i}`, timeStamp: i * 1000 + 500 });
			}
			const store = createInMemoryStore({ user_cmd_1: fullTenTurns });

			let capturedHistory: any[] = [];
			let sentMessages: string[] = [];

			(ChatMemory as any).findOne = async () => ({
				userID: "user_cmd_1",
				messages: [...(store.docs.get("user_cmd_1") || [])],
			});
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;
			(genAI.chats as any).create = (opts: any) => {
				capturedHistory = opts.history;
				return {
					sendMessage: async (arg: any) => {
						sentMessages.push(arg.message);
						return { text: "Use /raid start to schedule a raid." };
					},
				};
			};

			const dummyCmd: CommandEntry = {
				name: "/raid start",
				aliases: ["raid"],
				category: "raids",
				usage: "/raid start",
				description: "Starts a raid",
				examples: ["/raid start"],
				notes: "",
			};

			const reply = await generateCommandQueryReply(
				"how do i start a raid?",
				dummyCmd,
				"serene",
				"user_cmd_1",
			);

			assert.strictEqual(reply, "Use /raid start to schedule a raid.");
			assert.strictEqual(capturedHistory.length, 10, "History should contain prior 10 turns");
			assert.strictEqual(capturedHistory[0].role, "user", "History must start with user even at cap 10");
			assert.strictEqual(capturedHistory[capturedHistory.length - 1].role, "model", "History must end with model");
			assert.ok(
				!capturedHistory.some((h) => h.parts?.[0]?.text === "how do i start a raid?"),
				"Current user message must NOT be pre-pushed into history",
			);
			assert.deepStrictEqual(sentMessages, ["how do i start a raid?"], "Current message must be sent exactly once");

			const saved = store.docs.get("user_cmd_1")!;
			assert.strictEqual(saved.length, CHAT_MEMORY_MAX_HISTORY, "History must stay capped at 10");
			assert.strictEqual(saved[saved.length - 2].role, "user");
			assert.strictEqual(saved[saved.length - 2].content, "how do i start a raid?");
			assert.strictEqual(saved[saved.length - 1].role, "model");
			assert.strictEqual(saved[saved.length - 1].content, "Use /raid start to schedule a raid.");
			assert.strictEqual(store.calls[0].update.$push.messages.$slice, -10);
			console.log("✓ Writer 2 passed: generateCommandQueryReply sends message once and appends atomically (cap 10).");
		}

		// Scenario 8: Image analysis stores "[Shared an image]" for captionless images, never empty content, and respects cap 10
		{
			const store = createInMemoryStore();
			let findOneCount = 0;

			(ChatMemory as any).findOne = async () => {
				findOneCount++;
				return null;
			};
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;
			(axios as any).get = async () => ({ data: Buffer.from("fake-image-bytes") });
			(genAI.models as any).generateContent = async () => ({
				text: "Nice Toram screenshot!",
			});

			const fakeAttachment: any = {
				url: "https://example.com/pic.png",
				contentType: "image/png",
			};

			// Captionless ("")
			const reply1 = await seraphinaAnalyzeImage("user_img_1", fakeAttachment, "", "cheerful");
			assert.strictEqual(reply1, "Nice Toram screenshot!");
			assert.strictEqual(findOneCount, 0, "Image analysis does not need to read ChatMemory");

			// Whitespace caption ("   ")
			await seraphinaAnalyzeImage("user_img_1", fakeAttachment, "   ", "cheerful");

			// Non-empty caption
			await seraphinaAnalyzeImage("user_img_1", fakeAttachment, "Rate my build", "cheerful");

			const saved = store.docs.get("user_img_1")!;
			assert.strictEqual(saved.length, 6);
			assert.strictEqual(saved[0].role, "user");
			assert.strictEqual(saved[0].content, "[Shared an image]");
			assert.strictEqual(saved[1].role, "model");
			assert.strictEqual(saved[2].content, "[Shared an image]");
			assert.strictEqual(saved[4].content, "Rate my build");
			assert.ok(
				saved.every((m) => m.content.trim().length > 0 && typeof m.timeStamp === "number"),
				"No empty user messages allowed in ChatMemory",
			);
			assert.strictEqual(store.calls[0].update.$push.messages.$slice, -10);
			console.log("✓ Writer 3 passed: seraphinaAnalyzeImage stores '[Shared an image]' for captionless images and never empty turns.");
		}

		// Scenario 9: Conversation reply sanitizes legacy history and appends [user, model] atomically after success
		{
			const legacyCorrupted: StoredMsg[] = [
				{ role: "model", content: "Leading orphan" },
				{ role: "user", content: "Hi", timeStamp: 100 },
				{ role: "model", content: "Hello!", timeStamp: 200 },
				{ role: "model", content: "Corrupted Toram dump", timeStamp: 300 },
			] as StoredMsg[];

			const store = createInMemoryStore({ user_convo_1: legacyCorrupted });
			const existingDoc = { userID: "user_convo_1", messages: [...legacyCorrupted] };
			const existingSnapshot = JSON.stringify(existingDoc.messages);

			let capturedHistory: any[] = [];
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;
			(genAI.chats as any).create = (opts: any) => {
				capturedHistory = opts.history;
				return {
					sendMessage: async () => ({ text: "I remember you!" }),
				};
			};

			const reply = await generateSeraphinaConvoReply(
				"serene",
				"user_convo_1",
				"Do you remember me?",
				"",
				"",
				existingDoc,
			);

			assert.strictEqual(reply, "I remember you!");
			assert.deepStrictEqual(
				capturedHistory.map((c) => [c.role, c.parts?.[0]?.text]),
				[
					["user", "Hi"],
					["model", "Hello!"],
				],
				"Legacy corrupted history must be sanitized before passing to Gemini",
			);
			assert.strictEqual(
				JSON.stringify(existingDoc.messages),
				existingSnapshot,
				"existingMemory.messages must not be mutated in place",
			);

			const lastCall = store.calls[store.calls.length - 1];
			assert.strictEqual(lastCall.update.$push.messages.$slice, -10);
			const pushed = lastCall.update.$push.messages.$each;
			assert.strictEqual(pushed[0].role, "user");
			assert.strictEqual(pushed[0].content, "Do you remember me?");
			assert.strictEqual(pushed[1].role, "model");
			assert.strictEqual(pushed[1].content, "I remember you!");
			assert.ok(pushed[1].timeStamp >= pushed[0].timeStamp, "Chronological timestamps preserved");
			console.log("✓ Writer 4 passed: generateSeraphinaConvoReply sanitizes legacy history and appends atomically.");
		}

		// Scenario 10: Empty replies & failed model calls do NOT write incomplete exchanges
		{
			const store = createInMemoryStore();
			(ChatMemory as any).findOne = async () => null;
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			// Convo empty reply
			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({ text: "   " }),
			});
			const emptyConvo = await generateSeraphinaConvoReply("serene", "user_fail", "hello", "", "");
			assert.ok(emptyConvo.includes("out of sync"));

			// Convo thrown error
			(genAI.chats as any).create = () => ({
				sendMessage: async () => {
					throw new Error("Simulated Gemini failure");
				},
			});
			const errConvo = await generateSeraphinaConvoReply("serene", "user_fail", "hello", "", "");
			assert.ok(errConvo.includes("out of sync"));

			// Command query empty reply
			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({ text: "" }),
			});
			const dummyCmd: CommandEntry = {
				name: "/lvl",
				aliases: ["lvl"],
				category: "leveling",
				usage: "/lvl",
				description: "Shows level",
				examples: ["/lvl"],
				notes: "",
			};
			await generateCommandQueryReply("how to check lvl", dummyCmd, "serene", "user_fail");

			// Image analysis empty reply
			(axios as any).get = async () => ({ data: Buffer.from("img") });
			(genAI.models as any).generateContent = async () => ({ text: "" });
			await seraphinaAnalyzeImage(
				"user_fail",
				{ url: "https://example.com/a.png", contentType: "image/png" } as any,
				"look",
				"serene",
			);

			assert.strictEqual(store.calls.length, 0, "Failed or empty replies must never write to ChatMemory");
			console.log("✓ Writer 5 passed: Empty replies and failed model calls write zero ChatMemory updates.");
		}

		// ============================================================
		// 3. Concurrency & Duplicate-Key Retry Tests
		// ============================================================

		// Scenario 11: Concurrent updates do not overwrite one another, stay <= 10, preserve alternation
		{
			const store = createInMemoryStore();
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			const turns = Array.from({ length: 7 }, (_, idx) =>
				appendChatMemoryTurn(
					"user_concurrent_1",
					`message ${idx + 1}`,
					`reply ${idx + 1}`,
					1000 + idx * 100,
					1050 + idx * 100,
					CHAT_MEMORY_MAX_HISTORY,
				),
			);

			await Promise.all(turns);

			const saved = store.docs.get("user_concurrent_1")!;
			assert.strictEqual(saved.length, 10, "7 concurrent exchanges (14 msgs) must slice cleanly to 10");
			assert.strictEqual(store.calls.length, 7, "All 7 atomic updates must execute");

			for (let i = 0; i < saved.length; i += 2) {
				assert.strictEqual(saved[i].role, "user", `Index ${i} must be user`);
				assert.strictEqual(saved[i + 1].role, "model", `Index ${i + 1} must be model`);
				const turnNum = saved[i].content.replace("message ", "");
				assert.strictEqual(
					saved[i + 1].content,
					`reply ${turnNum}`,
					"Each user message must stay paired with its own model reply",
				);
				assert.ok(saved[i + 1].timeStamp >= saved[i].timeStamp);
			}
			console.log("✓ Concurrency 1 passed: Concurrent updates preserve pairs, alternation, and 10-message cap.");
		}

		// Scenario 12: Simultaneous first-time upserts with simulated E11000 duplicate-key retry
		{
			const store = createInMemoryStore({}, { simulateDuplicateKeyOnSecondUpsert: true });
			(ChatMemory as any).findOneAndUpdate = store.findOneAndUpdate;

			await Promise.all([
				appendChatMemoryTurn("user_race_1", "first hi", "first reply", 1000, 1010),
				appendChatMemoryTurn("user_race_1", "second hi", "second reply", 1020, 1030),
			]);

			const saved = store.docs.get("user_race_1")!;
			assert.strictEqual(store.calls.length, 3, "Second upsert hitting E11000 must trigger exactly one non-upsert retry");
			assert.strictEqual(store.calls[2].options.upsert, undefined, "Retry must not pass upsert: true");
			assert.strictEqual(saved.length, 4, "Both concurrent first-time exchanges must be persisted");
			assert.deepStrictEqual(
				saved.map((m) => [m.role, m.content]),
				[
					["user", "first hi"],
					["model", "first reply"],
					["user", "second hi"],
					["model", "second reply"],
				],
			);
			console.log("✓ Concurrency 2 passed: Simultaneous first-time upserts recover cleanly from E11000 via single retry.");
		}

		// Scenario 13: Unrelated DB errors are NOT swallowed by appendChatMemoryTurn
		{
			(ChatMemory as any).findOneAndUpdate = async () => {
				const dbErr: any = new Error("MongoNetworkError: connection closed");
				dbErr.code = 89;
				throw dbErr;
			};

			await assert.rejects(
				() => appendChatMemoryTurn("user_db_err", "hello", "world", 1000, 1010),
				/MongoNetworkError/,
				"Unrelated DB errors must propagate and not be silently swallowed",
			);
			console.log("✓ Concurrency 3 passed: Unrelated database errors propagate properly.");
		}
	} finally {
		(ChatMemory as any).findOne = origFindOne;
		(ChatMemory as any).findOneAndUpdate = origFindOneAndUpdate;
		(ChatMemory.prototype as any).save = origSave;
		(genAI.chats as any).create = origChatsCreate;
		(genAI.models as any).generateContent = origGenerateContent;
		(axios as any).get = origAxiosGet;
		(fs as any).readFileSync = origReadFileSync;
	}

	console.log("\nAll 13 ChatMemory Integrity & Concurrency Test Scenarios Passed Successfully!");
};

runTests().catch((err) => {
	console.error("ChatMemory tests failed:", err);
	process.exit(1);
});
