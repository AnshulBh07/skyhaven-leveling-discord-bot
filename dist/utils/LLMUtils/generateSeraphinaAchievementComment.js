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
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateSeraphinaAchievementComment = exports.sanitizeAchievementComment = void 0;
const generateSeraphinaConvoReply_1 = require("./generateSeraphinaConvoReply");
const seraphinaPrompt_1 = require("./seraphinaPrompt");
const MAX_ACHIEVEMENT_COMMENT_WORDS = 25;
const buildAchievementCommentPrompt = (mood, playerName, achievementTitle, achievementType) => {
    var _a;
    const moodStyle = (_a = generateSeraphinaConvoReply_1.moodStyles[mood]) !== null && _a !== void 0 ? _a : "";
    return `
You are Seraphina, guardian of Skyhaven, reacting casually in the guild's Minecraft chat.

Player "${playerName}" just unlocked the Minecraft ${achievementType}: "[${achievementTitle}]".

Current mood: "${mood}"
${moodStyle.trim()}

Rules:
- Reply with ONE short, natural, occasionally humorous comment reacting to this achievement.
- Maximum 25 words total.
- Plain text only (no markdown formatting, no custom Discord emojis, no <@...> mentions).
- Never start your message with "s!" or "t!".
- Never mention being an AI or bot.
`.trim();
};
const sanitizeAchievementComment = (raw) => {
    if (typeof raw !== "string")
        return null;
    let cleaned = raw
        .replace(/\r?\n+/g, " ")
        .replace(/<@!?\d+>/g, "")
        .replace(/<a?:\w+:\d+>/g, "")
        .replace(/__/g, "")
        .replace(/[*`~]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    // Strip any accidental leading s!/t! command prefix
    cleaned = cleaned.replace(/^(?:s!|t!)\s*/i, "").trim();
    if (!cleaned.length)
        return null;
    const words = cleaned.split(/\s+/);
    if (words.length > MAX_ACHIEVEMENT_COMMENT_WORDS) {
        cleaned = words.slice(0, MAX_ACHIEVEMENT_COMMENT_WORDS).join(" ");
    }
    return cleaned;
};
exports.sanitizeAchievementComment = sanitizeAchievementComment;
const generateSeraphinaAchievementComment = (mood, playerName, achievementTitle, achievementType) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const promptText = buildAchievementCommentPrompt(mood, playerName, achievementTitle, achievementType);
        const response = yield seraphinaPrompt_1.genAI.models.generateContent({
            model: seraphinaPrompt_1.aiModel,
            contents: [
                {
                    role: "user",
                    parts: [{ text: promptText }],
                },
            ],
        });
        return (0, exports.sanitizeAchievementComment)(response.text);
    }
    catch (err) {
        console.error("Error generating Seraphina Minecraft achievement comment:", err);
        return null;
    }
});
exports.generateSeraphinaAchievementComment = generateSeraphinaAchievementComment;
