import { HarmBlockThreshold, HarmCategory } from "@google/genai";
import ChatMemory from "../../models/chatMemorySchema";
import {
	appendChatMemoryTurn,
	CHAT_MEMORY_MAX_HISTORY,
	sanitizeChatHistory,
} from "../chatMemoryUtils";
import { CommandEntry, ICommandQueryInput, moodType } from "../interfaces";
import { aiModel, commandQueryPrompt, genAI } from "./seraphinaPrompt";

const getFinalPrompt = (input: ICommandQueryInput, prompt: string) => {
	const entries = Object.entries(input);
	let newPrompt = prompt;

	for (const [key, value] of entries) {
		newPrompt = newPrompt.replace(new RegExp(`{{${key}}}`, "g"), value);
	}

	return newPrompt;
};

const MAX_HISTORY = CHAT_MEMORY_MAX_HISTORY;

export const generateCommandQueryReply = async (
	msg: string,
	command: CommandEntry,
	mood: moodType,
	userID: string,
) => {
	try {
		const inputInfo: ICommandQueryInput = {
			name: command.name,
			description: command.description,
			category: command.category,
			usage: command.usage,
			aliases: command.aliases,
			examples: command.examples,
			notes: command.notes,
			userQuery: msg,
			mood: mood,
		};

		const finalPrompt = getFinalPrompt(inputInfo, commandQueryPrompt);

		// console.log("final prompt is : ", finalPrompt);

		const memory = await ChatMemory.findOne({ userID: userID });
		const userTimeStamp = Date.now();

		const chat = genAI.chats.create({
			model: aiModel,
			history: sanitizeChatHistory(memory?.messages),
			// Apply system instruction and safety settings here
			config: {
				temperature: 0.85,

				safetySettings: [
					{
						category: HarmCategory.HARM_CATEGORY_HARASSMENT,
						threshold: HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
					},
					{
						category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
						threshold: HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
					},
					{
						category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
						threshold: HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
					},
				],

				systemInstruction: {
					parts: [
						{
							text: finalPrompt,
						},
					],
				},
			},
		});

		// You pass the user's *latest* message to sendMessage
		const result = await chat.sendMessage({ message: msg });
		const reply = result.text;

		if (!reply || !reply.trim())
			return "⚠️ Seraphina fell out of sync with the divine stream. Try again shortly.";

		await appendChatMemoryTurn(
			userID,
			msg,
			reply,
			userTimeStamp,
			Date.now(),
			MAX_HISTORY,
		);

		return reply;
	} catch (err) {
		console.error("Error generating command query reply : ", err);
		return "⚠️ Seraphina fell out of sync with the divine stream. Try again shortly.";
	}
};
