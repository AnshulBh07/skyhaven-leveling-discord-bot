"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateCommandQueryReply = void 0;
const genai_1 = require("@google/genai");
const chatMemorySchema_1 = __importDefault(require("../../models/chatMemorySchema"));
const chatMemoryUtils_1 = require("../chatMemoryUtils");
const seraphinaPrompt_1 = require("./seraphinaPrompt");
const getFinalPrompt = (input, prompt) => {
    const entries = Object.entries(input);
    let newPrompt = prompt;
    for (const [key, value] of entries) {
        newPrompt = newPrompt.replace(new RegExp(`{{${key}}}`, "g"), value);
    }
    return newPrompt;
};
const MAX_HISTORY = chatMemoryUtils_1.CHAT_MEMORY_MAX_HISTORY;
const generateCommandQueryReply = (msg, command, mood, userID) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const inputInfo = {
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
        const finalPrompt = getFinalPrompt(inputInfo, seraphinaPrompt_1.commandQueryPrompt);
        // console.log("final prompt is : ", finalPrompt);
        const memory = yield chatMemorySchema_1.default.findOne({ userID: userID });
        const userTimeStamp = Date.now();
        const chat = seraphinaPrompt_1.genAI.chats.create({
            model: seraphinaPrompt_1.aiModel,
            history: (0, chatMemoryUtils_1.sanitizeChatHistory)(memory === null || memory === void 0 ? void 0 : memory.messages),
            // Apply system instruction and safety settings here
            config: {
                temperature: 0.85,
                safetySettings: [
                    {
                        category: genai_1.HarmCategory.HARM_CATEGORY_HARASSMENT,
                        threshold: genai_1.HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
                    },
                    {
                        category: genai_1.HarmCategory.HARM_CATEGORY_HATE_SPEECH,
                        threshold: genai_1.HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
                    },
                    {
                        category: genai_1.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                        threshold: genai_1.HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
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
        const result = yield chat.sendMessage({ message: msg });
        const reply = result.text;
        if (!reply || !reply.trim())
            return "⚠️ Seraphina fell out of sync with the divine stream. Try again shortly.";
        yield (0, chatMemoryUtils_1.appendChatMemoryTurn)(userID, msg, reply, userTimeStamp, Date.now(), MAX_HISTORY);
        return reply;
    }
    catch (err) {
        console.error("Error generating command query reply : ", err);
        return "⚠️ Seraphina fell out of sync with the divine stream. Try again shortly.";
    }
});
exports.generateCommandQueryReply = generateCommandQueryReply;
