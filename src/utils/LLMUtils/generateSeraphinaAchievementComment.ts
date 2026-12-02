import { moodType } from "../interfaces";
import { MinecraftAchievementType } from "../minecraftBridgeUtils";
import { moodStyles } from "./generateSeraphinaConvoReply";
import { aiModel, genAI } from "./seraphinaPrompt";

const MAX_ACHIEVEMENT_COMMENT_WORDS = 25;

const buildAchievementCommentPrompt = (
  mood: moodType,
  playerName: string,
  achievementTitle: string,
  achievementType: MinecraftAchievementType
) => {
  const moodStyle = moodStyles[mood] ?? "";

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

export const sanitizeAchievementComment = (
  raw: string | null | undefined
): string | null => {
  if (typeof raw !== "string") return null;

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

  if (!cleaned.length) return null;

  const words = cleaned.split(/\s+/);
  if (words.length > MAX_ACHIEVEMENT_COMMENT_WORDS) {
    cleaned = words.slice(0, MAX_ACHIEVEMENT_COMMENT_WORDS).join(" ");
  }

  return cleaned;
};

export const generateSeraphinaAchievementComment = async (
  mood: moodType,
  playerName: string,
  achievementTitle: string,
  achievementType: MinecraftAchievementType
): Promise<string | null> => {
  try {
    const promptText = buildAchievementCommentPrompt(
      mood,
      playerName,
      achievementTitle,
      achievementType
    );

    const response = await genAI.models.generateContent({
      model: aiModel,
      contents: [
        {
          role: "user",
          parts: [{ text: promptText }],
        },
      ],
    });

    return sanitizeAchievementComment(response.text);
  } catch (err) {
    console.error(
      "Error generating Seraphina Minecraft achievement comment:",
      err
    );
    return null;
  }
};
