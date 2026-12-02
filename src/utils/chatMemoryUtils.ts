import { Content } from "@google/genai";
import ChatMemory from "../models/chatMemorySchema";

export const CHAT_MEMORY_MAX_HISTORY = 10;

export interface ChatMemoryEntryLike {
	role?: string | null;
	content?: string | null;
	timeStamp?: number | null;
}

export const sanitizeChatHistory = (
	messages?: ReadonlyArray<ChatMemoryEntryLike> | null,
): Content[] => {
	if (!Array.isArray(messages) || messages.length === 0) {
		return [];
	}

	const sanitized: Array<{ role: "user" | "model"; text: string }> = [];

	for (const msg of messages) {
		if (!msg) continue;

		const role = msg.role;
		if (role !== "user" && role !== "model") continue;

		if (typeof msg.content !== "string" || msg.content.trim().length === 0) {
			continue;
		}

		const text = msg.content;

		// Gemini chat history must start with a user turn
		if (sanitized.length === 0) {
			if (role !== "user") continue;
			sanitized.push({ role, text });
			continue;
		}

		const prev = sanitized[sanitized.length - 1];

		if (role === prev.role) {
			if (role === "user") {
				// Replace unpaired earlier user turn so the subsequent model turn pairs with the latest user message
				sanitized[sanitized.length - 1] = { role, text };
			}
			// Drop consecutive model turns (e.g., legacy orphaned Toram replies) to preserve the original reply
			continue;
		}

		sanitized.push({ role, text });
	}

	// Gemini chat history must end with a model turn before the next chat.sendMessage() user turn
	if (
		sanitized.length > 0 &&
		sanitized[sanitized.length - 1].role === "user"
	) {
		sanitized.pop();
	}

	return sanitized.map((entry) => ({
		role: entry.role,
		parts: [{ text: entry.text }],
	}));
};

export const appendChatMemoryTurn = async (
	userID: string,
	userContent: string,
	modelContent: string,
	userTimeStamp: number = Date.now(),
	modelTimeStamp: number = Date.now(),
	maxHistory: number = CHAT_MEMORY_MAX_HISTORY,
) => {
	if (
		typeof userContent !== "string" ||
		userContent.trim().length === 0 ||
		typeof modelContent !== "string" ||
		modelContent.trim().length === 0
	) {
		return null;
	}

	const safeModelTimeStamp = Math.max(modelTimeStamp, userTimeStamp);

	const update = {
		$push: {
			messages: {
				$each: [
					{
						role: "user",
						content: userContent,
						timeStamp: userTimeStamp,
					},
					{
						role: "model",
						content: modelContent,
						timeStamp: safeModelTimeStamp,
					},
				],
				$slice: -maxHistory,
			},
		},
	};

	try {
		return await ChatMemory.findOneAndUpdate(
			{ userID: userID },
			update,
			{ upsert: true, new: true },
		);
	} catch (err: any) {
		// Retry once without upsert if two first-time writes raced on a unique userID index
		if (err?.code === 11000) {
			return await ChatMemory.findOneAndUpdate(
				{ userID: userID },
				update,
				{ new: true },
			);
		}
		throw err;
	}
};
