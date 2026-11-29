
import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = process.env.PORT || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));

const IMAGE_MODEL = "gemini-3.1-flash-lite-image";

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    imageGenerationConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
});

// GEMINI REQUEST HELPER
async function callGemini(contents, config = {}) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${config.model || "gemini-3.1-flash-lite"}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents,
        ...(config.responseModalities
          ? { generationConfig: {
              responseModalities: config.responseModalities,
              imageConfig: config.imageConfig || { aspectRatio: "1:1" }
            }}
          : {})
      })
    }
  );

  const result = await response.json();

  if (!response.ok) {
    console.error("Gemini error:", result?.error?.message || "Request failed");
    throw new Error(result?.error?.message || "Gemini request failed.");
  }

  return result;
}

// CHAT: TEXT + PHOTO UNDERSTANDING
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
    if (image) {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({ error: "Gemini API key is missing." });
      }

      const { mimeType, data } = image;

      if (
        !["image/jpeg", "image/png", "image/webp"].includes(mimeType) ||
        typeof data !== "string" ||
        data.length > 15000000 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
      ) {
        return res.status(400).json({
          error: "Please upload a valid JPG, PNG or WebP image."
        });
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

      const result = await callGemini([{
        role: "user",
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data } }
        ]
      }]);

      const reply = result.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

      return res.json({
        reply: reply || "I couldn't understand that image. Please try another photo."
      });
    }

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

    return res.json({
      reply: response.choices[0]?.message?.content || "Please try again."
    });

  } catch (error) {
    console.error("Chat error:", error?.message || error);
    return res.status(500).json({
      error: "Sorry, the AI request failed. Please try again."
    });
  }
});

// IMAGE GENERATION + IMAGE EDITING
app.post("/api/image", async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({ error: "Gemini API key is missing." });
  }

  const prompt = req.body?.prompt;
  const image = req.body?.image;

  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 5000) {
    return res.status(400).json({ error: "Please enter an image description." });
  }

  const parts = [{ text: prompt.trim() }];

  if (image) {
    const { mimeType, data } = image;

    if (
      !["image/jpeg", "image/png", "image/webp"].includes(mimeType) ||
      typeof data !== "string" ||
      data.length > 15000000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
    ) {
      return res.status(400).json({
        error: "Please upload a valid JPG, PNG or WebP image."
      });
    }

    parts.push({
      inlineData: { mimeType, data }
    });
  }

  try {
    const result = await callGemini(
      [{ role: "user", parts }],
      {
        model: IMAGE_MODEL,
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: "1:1" }
      }
    );

    const responseParts = result.candidates?.[0]?.content?.parts || [];

    const generatedImage = responseParts.find(
      part => part.inlineData?.data
    );

    const reply = responseParts
      .filter(part => part.text)
      .map(part => part.text)
      .join("\n")
      .trim();

    if (!generatedImage) {
      return res.status(502).json({
        error: "Gemini did not return an image. Please try another prompt."
      });
    }

    return res.json({
      reply: reply || "Your image is ready!",
      image: {
        mimeType: generatedImage.inlineData.mimeType || "image/png",
        data: generatedImage.inlineData.data
      }
    });

  } catch (error) {
    console.error("Image generation error:", error?.message || error);
    return res.status(502).json({
      error: error?.message || "Image generation failed. Please try again."
    });
  }
});

app.listen(port, () => {
  console.log(`RameezGPT is running on port ${port}`);
});
