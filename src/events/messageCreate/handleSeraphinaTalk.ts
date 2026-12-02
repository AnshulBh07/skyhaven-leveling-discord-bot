import { ChannelType, Client, Message } from "discord.js";
import { getCachedGuildConfig } from "../../utils/configCache";
import {
	CONVO_FALLBACK_REPLY,
	generateSeraphinaConvoReply,
} from "../../utils/LLMUtils/generateSeraphinaConvoReply";
import {
	getIntentScore,
	matchCommand,
} from "../../utils/commandKnowledgeBaseUtils";
import { generateCommandQueryReply } from "../../utils/LLMUtils/generateCommandQueryReply";
import { seraphinaAnalyzeImage } from "../../utils/LLMUtils/seraphinaImageAnalysis";
import ChatMemory from "../../models/chatMemorySchema";
import { StoredChatMemory } from "../../utils/interfaces";
import { retriveRelatedMemories } from "../../cognition/vector/retrieveMemories";
import { CognitionQueue } from "../../cognition/queues.ts/cognitionQueue";

// Flow for cognition and reply is given below, we try to simulate human thinking
// message
// ↓
// detect type
// ↓
// retrieve memories (so that new reply has knowledge of older one too)
// ↓
// generate reply
// ↓
// send reply
// ↓
// run cognition pipeline using a queueud worker

const TRIVIAL_GREETINGS = new Set([
	"hi", "hello", "hey", "heya", "yo", "sup",
	"gm", "gn", "good morning", "good night",
	"ok", "okay", "k", "kk", "cool", "nice",
	"ty", "thx", "thanks", "thank you",
	"bye", "cya", "gnite"
]);

export interface ChannelMessageLike {
	id: string;
	author: { id: string; bot?: boolean; username?: string };
	member?: { displayName: string } | null;
	content: string;
	createdTimestamp?: number;
}

export interface CurrentMessageLike {
	id: string;
	author: { id: string };
	reference?: { messageId?: string } | null;
}

export interface ChatMemoryMessageLike {
	role: string;
	content?: string;
	timeStamp?: number;
}

// 10 minutes maximum delta between Discord message creation and ChatMemory save
export const MAX_TIMESTAMP_DELTA_MS = 10 * 60 * 1000;

export const deduplicateChannelMessages = <T extends ChannelMessageLike>(
	recentMsgsChronological: T[],
	currentMessage: CurrentMessageLike,
	clientUserId: string,
	memoryMessages: ChatMemoryMessageLike[]
): T[] => {
	// Track which ChatMemory message indices have already matched a channel message
	const consumedMemoryIndices = new Set<number>();

	return recentMsgsChronological.filter((msg) => {
		// 1. Never include the current user message being processed (it goes to Latest User Message)
		if (msg.id === currentMessage.id) return false;

		// 2. Messages from other guild members are never in ChatMemory (which is 1-on-1 between user and Seraphina).
		// Always preserve other guild members' messages.
		if (msg.author.id !== currentMessage.author.id && msg.author.id !== clientUserId) {
			return true;
		}

		// 3. Candidate message from current user or Seraphina:
		const isUserMsg = msg.author.id === currentMessage.author.id;
		const expectedRole = isUserMsg ? "user" : "model";
		const normalizedContent = isUserMsg
			? msg.content.replace(/^s!/i, "").trim()
			: msg.content.trim();

		// 4. Check for an unconsumed matching turn in ChatMemory
		let matchedIndex = -1;
		for (let i = 0; i < memoryMessages.length; i++) {
			if (consumedMemoryIndices.has(i)) continue;

			const mem = memoryMessages[i];
			if (mem.role !== expectedRole) continue;

			const memContent = (mem.content || "").trim();
			if (memContent !== normalizedContent) continue;

			// If both timestamps are available, ensure they are within a reasonable conversation window
			if (
				typeof msg.createdTimestamp === "number" &&
				typeof mem.timeStamp === "number" &&
				msg.createdTimestamp > 0 &&
				mem.timeStamp > 0
			) {
				const delta = Math.abs(msg.createdTimestamp - mem.timeStamp);
				if (delta > MAX_TIMESTAMP_DELTA_MS) {
					continue;
				}
			}

			matchedIndex = i;
			break;
		}

		// If this channel message matches an unconsumed ChatMemory turn:
		if (matchedIndex !== -1) {
			consumedMemoryIndices.add(matchedIndex);
			// It is demonstrably represented in ChatMemory (which is fed into Gemini chat.history).
			// Exclude from channelContext to avoid duplicate history.
			return false;
		}

		// If not found in ChatMemory:
		// Retain in channelContext. This preserves:
		// - Distinct messages with repeated content (once ChatMemory occurrences are exhausted)
		// - Older messages outside the ChatMemory window
		// - Messages when ChatMemory is missing or empty
		// - Referenced messages not in ChatMemory
		return true;
	});
};

export const formatChannelContext = <T extends ChannelMessageLike>(
	channelMsgs: T[],
	clientUserId: string
): string => {
	return channelMsgs.length
		? channelMsgs
				.map((msg) => {
					const speaker =
						msg.author.id === clientUserId
							? "Seraphina"
							: msg.member?.displayName || msg.author.username || "Unknown";
					return `${speaker} : ${msg.content.replace(/^s!/i, "").trim()}`;
				})
				.join("\n")
		: "";
};

export const MAX_COGNITION_CHANNEL_LINES = 5;
export const MAX_COGNITION_CHANNEL_CHARS = 800;

export const buildRetrievalQuery = (userMsg: string): string => {
	return userMsg.trim();
};

export const getSpeakerName = (message: {
	member?: { displayName?: string } | null;
	author: { displayName?: string; username?: string };
}): string => {
	return (
		message.member?.displayName ||
		message.author.displayName ||
		message.author.username ||
		"Unknown"
	);
};

const boundChannelContextForCognition = (channelContext?: string): string => {
	if (!channelContext || !channelContext.trim()) return "";

	const lines = channelContext
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0);

	if (!lines.length) return "";

	const latestLines = lines.slice(-MAX_COGNITION_CHANNEL_LINES);
	const selected: string[] = [];
	let totalLength = 0;

	for (let i = latestLines.length - 1; i >= 0; i--) {
		const line = latestLines[i];
		const addedLength = selected.length > 0 ? line.length + 1 : line.length;

		if (totalLength + addedLength <= MAX_COGNITION_CHANNEL_CHARS) {
			selected.unshift(line);
			totalLength += addedLength;
		} else {
			if (selected.length === 0) {
				selected.unshift(line.slice(0, MAX_COGNITION_CHANNEL_CHARS));
			}
			break;
		}
	}

	return selected.join("\n");
};

export const buildCognitionInteraction = (
	speakerName: string,
	userMsg: string,
	seraphinaReply: string,
	channelContext?: string,
): string => {
	const boundedChannelContext = boundChannelContextForCognition(channelContext);
	const sections: string[] = [
		`## Current Speaker (Target User)\n${speakerName}`,
		`## Current User Message\n${speakerName}: ${userMsg.trim()}`,
		`## Seraphina's Actual Reply\nSeraphina: ${seraphinaReply.trim()}`,
	];

	if (boundedChannelContext.length > 0) {
		sections.push(
			`## Recent Channel Context — Read-Only Background Reference\n${boundedChannelContext}`,
		);
	}

	return sections.join("\n\n");
};

export const shouldQueueCognition = (
	userMsg: string,
	seraphinaReply: string,
	isTrivial: boolean,
): boolean => {
	if (!userMsg || !userMsg.trim()) return false;
	if (isTrivial) return false;
	if (!seraphinaReply || !seraphinaReply.trim()) return false;
	if (seraphinaReply === CONVO_FALLBACK_REPLY) return false;
	return true;
};


const execute = async (client: Client, message: Message) => {
	try {
		const guild = message.guild;
		const channel = message.channel;
		const msg = message.content;

		if (
			!guild ||
			!channel ||
			channel.type != ChannelType.GuildText ||
			!message.content.length
		)
			return;

		if (!msg.startsWith("s!") && !msg.startsWith("S!")) return;

		const guildConfig = await getCachedGuildConfig(guild.id);

		if (!guildConfig) return;

		const { seraphinaMood } = guildConfig.moodConfig;

		const userMsg = msg.slice(2).trim();
		// console.log("Seraphina mood is : ", seraphinaMood);

		// check if the message has images alongside content
		const msg_attachments = Array.from(message.attachments.entries()).map(
			([_, atch]) => atch,
		);

		// message contains an image, user is most likely asking for an analysis so do it
		if (
			msg_attachments.length &&
			msg_attachments.every((attachment) =>
				attachment.contentType?.includes("image/"),
			)
		) {
			// send only the first image
			const imageAnalysisResult = await seraphinaAnalyzeImage(
				message.author.id,
				msg_attachments[0],
				userMsg,
				seraphinaMood,
			);

			await channel.send({ content: imageAnalysisResult });
			return;
		}

		// first check if it is a command query, if so generate a command query reply
		if (getIntentScore(userMsg) > 5) {
			// get command
			const normalizedMsg = userMsg.toLowerCase().replace(/[^\w\s/]/g, "");
			const command = matchCommand(normalizedMsg);

			if (!command) {
				await channel.send({
					content:
						"Hmm… I’m not sure which command that was about. Can you rephrase it?",
				});
				return;
			}

			const commandReply = await generateCommandQueryReply(
				userMsg,
				command,
				seraphinaMood,
				message.author.id,
			);

			await channel.send({ content: commandReply });
			return;
		}

		const retrievalQuery = buildRetrievalQuery(userMsg);

		// Check if message is a trivial greeting/acknowledgment to skip expensive memory embedding & search
		const normalizedForCheck = retrievalQuery.toLowerCase().replace(/[^\w\s]/g, "").trim();
		const isTrivial = TRIVIAL_GREETINGS.has(normalizedForCheck);

		// parallelize ChatMemory read, memory retrieval (if non-empty and not trivial), and discord channel history fetch
		const [userChats, pastMemories, recentMsgs] = await Promise.all([
			ChatMemory.findOne({
				userID: message.author.id,
			}) as Promise<StoredChatMemory | null>,
			!retrievalQuery || isTrivial
				? Promise.resolve("")
				: retriveRelatedMemories(
						retrievalQuery,
						message.author.id,
					).catch((err) => {
						console.error("Memory retrieval failed : ", err);
						return "";
					}),
			channel.messages.fetch({ limit: 20 }),
		]);

		// Deduplicate: Direct conversation between user and Seraphina is already provided via
		// ChatMemory.history in generateSeraphinaConvoReply. Filter out only messages that are
		// demonstrably present in userChats.messages, accounting for role, occurrences, and timestamps.
		const chronologicalRecentMsgs = Array.from(recentMsgs.values()).reverse();
		const dedupedChannelMsgs = deduplicateChannelMessages(
			chronologicalRecentMsgs,
			message,
			client.user?.id || "",
			userChats?.messages || []
		);

		const channelContext = formatChannelContext(
			dedupedChannelMsgs,
			client.user?.id || ""
		);

		// generate normal reply with convo prompt, reusing existing ChatMemory lookup result (including explicit null)
		const seraphinaReply = await generateSeraphinaConvoReply(
			seraphinaMood,
			message.author.id,
			userMsg,
			pastMemories,
			channelContext,
			userChats ?? null,
		);

		await channel.send({ content: seraphinaReply });

		if (!shouldQueueCognition(userMsg, seraphinaReply, isTrivial)) {
			return;
		}

		if (CognitionQueue.length >= 100) {
			console.warn("Cognition queue full, dropping job");
			return;
		}

		const speakerName = getSpeakerName(message);
		const cognitionInteraction = buildCognitionInteraction(
			speakerName,
			userMsg,
			seraphinaReply,
			channelContext,
		);

		// push cognition in queue
		CognitionQueue.push({
			id: message.id ? `msg:${message.id}` : crypto.randomUUID(),
			userId: message.author.id,
			interaction: cognitionInteraction,
			createdAt: Date.now(),
		});
	} catch (err) {
		console.error("Error while talking to seraphina :", err);
	}
};

export default execute;
