
import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = process.env.PORT || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: "12mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
});

app.post("/api/chat", async (req, res) => {
  const messages = req.body?.messages;
  const image = req.body?.image;

  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
    return res.status(400).json({ error: "Please send a valid chat." });
  }

  const safeMessages = messages
    .filter(m => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string")
    .map(m => ({ role: m.role, content: m.content.slice(0, 12000) }));

  if (!safeMessages.length || safeMessages[safeMessages.length - 1].role !== "user") {
    return res.status(400).json({ error: "Your latest message is missing." });
  }

  try {
    // PHOTO QUESTIONS: use Gemini
    if (image) {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({ error: "Gemini API key is missing." });
      }

      const mimeType = image.mimeType;
      const imageData = image.data;

      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType) ||
          typeof imageData !== "string" ||
          imageData.length > 9500000 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(imageData)) {
        return res.status(400).json({ error: "Please upload a valid JPG, PNG or WebP image." });
      }

      const latestQuestion = safeMessages[safeMessages.length - 1].content;

      const history = safeMessages.slice(-10, -1)
        .map(m => `${m.role}: ${m.content}`)
        .join("\n");

      const prompt = `You are RameezGPT, a helpful and friendly AI assistant.
Reply in the language used by the user.
Look carefully at the attached image and answer the user's question.
${history ? `Previous conversation:\n${history}\n` : ""}
User's question: ${latestQuestion}`;

      const geminiResponse = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY
          },
          body: JSON.stringify({
            contents: [{
              role: "user",
              parts: [
                { text: prompt },
                { inlineData: { mimeType, data: imageData } }
              ]
            }]
          })
        }
      );

      const result = await geminiResponse.json();

      if (!geminiResponse.ok) {
        console.error("Gemini error:", result?.error?.message || "Request failed");
        return res.status(502).json({
          error: result?.error?.message || "Gemini could not read the image. Please try again."
        });
      }

      const reply = result.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

      return res.json({
        reply: reply || "I couldn't understand that image. Please try another photo."
      });
    }

    // TEXT QUESTIONS: use Groq
    if (!process.env.GROQ_API_KEY) {
      return res.status(503).json({ error: "Groq API key is missing." });
    }

    const client = new OpenAI({
      apiKey: process.env.GROQ_API_KEY,
      baseURL: "https://api.groq.com/openai/v1"
    });

    const response = await client.chat.completions.create({
      model: "openai/gpt-oss-20b",
      messages: [
        {
          role: "system",
          content: "You are RameezGPT, a helpful, clear, friendly assistant. Reply in the language the user uses."
        },
        ...safeMessages
      ]
    });

    res.json({
      reply: response.choices[0]?.message?.content || "Please try again."
    });

  } catch (error) {
    console.error("AI request failed:", error?.message || error);
    res.status(500).json({
      error: "Sorry, the AI request failed. Please try again."
    });
  }
});

app.listen(port, () => {
  console.log(`RameezGPT is running on port ${port}`);
});
