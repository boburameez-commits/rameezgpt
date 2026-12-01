import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = process.env.PORT || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const IMAGE_MODEL = "gemini-3.1-flash-lite-image";
const CHAT_MODEL = "openai/gpt-oss-20b";

app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    imageGenerationConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
});

// ==========================================
// COMMON HELPERS
// ==========================================

function getSafeError(error) {
  let message = error?.message || "Something went wrong.";

  // Avoid returning very long provider error messages.
  message = String(message).slice(0, 350);

  if (/timeout|timed out|aborted/i.test(message)) {
    return "The AI request took too long. Please try again.";
  }

  if (/rate.limit|too many requests|quota/i.test(message)) {
    return "The AI service is busy or its request limit has been reached. Please try again later.";
  }

  if (/api key|unauthorized|invalid.*key|authentication/i.test(message)) {
    return "The AI API key is invalid or not configured correctly.";
  }

  return message;
}

function getErrorStatus(error, fallback = 500) {
  const status = Number(error?.status || error?.statusCode);

  if (status >= 400 && status <= 599) {
    return status;
  }

  return fallback;
}

function validateImage(image) {
  if (!image || typeof image !== "object") {
    return false;
  }

  const { mimeType, data } = image;

  return (
    ["image/jpeg", "image/png", "image/webp"].includes(mimeType) &&
    typeof data === "string" &&
    data.length > 0 &&
    data.length <= 15000000 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(data)
  );
}

// ==========================================
// GEMINI REQUEST HELPER
// ==========================================

async function callGemini(contents, config = {}) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("Gemini API key is missing.");
  }

  const model = config.model || "gemini-3.1-flash-lite";

  let response;

  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          contents,
          ...(config.responseModalities
            ? {
                generationConfig: {
                  responseModalities: config.responseModalities,
                  imageConfig: config.imageConfig || {
                    aspectRatio: "1:1"
                  }
                }
              }
            : {})
        }),
        signal: AbortSignal.timeout(60000)
      }
    );
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw new Error("Gemini request timed out. Please try again.");
    }

    throw new Error("Could not connect to Gemini. Please check your connection.");
  }

  const responseText = await response.text();

  let result;

  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error("Gemini returned an invalid response.");
  }

  if (!response.ok) {
    const message =
      result?.error?.message || `Gemini request failed (${response.status}).`;

    const error = new Error(message);
    error.status = response.status;

    console.error("Gemini API error:", response.status, message);

    throw error;
  }

  return result;
}

// ==========================================
// CHAT: TEXT + PHOTO UNDERSTANDING
// ==========================================

app.post("/api/chat", async (req, res) => {
  const messages = req.body?.messages;
  const image = req.body?.image;

  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > 30
  ) {
    return res.status(400).json({
      error: "Please send a valid chat."
    });
  }

  const safeMessages = messages
    .filter(
      message =>
        message &&
        ["user", "assistant"].includes(message.role) &&
        typeof message.content === "string"
    )
    .map(message => ({
      role: message.role,
      content: message.content.slice(0, 12000)
    }));

  if (
    safeMessages.length === 0 ||
    safeMessages[safeMessages.length - 1].role !== "user"
  ) {
    return res.status(400).json({
      error: "Your latest message is missing."
    });
  }

  try {
    // PHOTO UNDERSTANDING
    if (image) {
      if (!validateImage(image)) {
        return res.status(400).json({
          error: "Please upload a valid JPG, PNG or WebP image."
        });
      }

      const latestQuestion =
        safeMessages[safeMessages.length - 1].content;

      const history = safeMessages
        .slice(-10, -1)
        .map(message => `${message.role}: ${message.content}`)
        .join("\n");

      const prompt = `You are RameezGPT, a helpful and friendly AI assistant.
Reply in the language used by the user.
Look carefully at the attached image and answer the user's question.

${history ? `Previous conversation:\n${history}\n` : ""}

User's question: ${latestQuestion}`;

      const result = await callGemini([
        {
          role: "user",
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: image.mimeType,
                data: image.data
              }
            }
          ]
        }
      ]);

      const reply = result.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

      if (!reply) {
        throw new Error("Gemini could not understand that image. Please try again.");
      }

      return res.json({ reply });
    }

    // TEXT CHAT
    if (!process.env.GROQ_API_KEY) {
      return res.status(503).json({
        error: "Groq API key is missing. Please configure GROQ_API_KEY on Render."
      });
    }

    const client = new OpenAI({
      apiKey: process.env.GROQ_API_KEY,
      baseURL: "https://api.groq.com/openai/v1",
      timeout: 60000,
      maxRetries: 1
    });

    const response = await client.chat.completions.create({
      model: CHAT_MODEL,
      messages: [
        {
          role: "system",
          content:
            "You are RameezGPT, a helpful, clear and friendly assistant. Reply in the language the user uses. Use readable formatting, headings and lists when helpful."
        },
        ...safeMessages
      ]
    });

    const reply = response.choices?.[0]?.message?.content;

    if (!reply || typeof reply !== "string") {
      throw new Error("The AI returned an empty response. Please try again.");
    }

    return res.json({ reply });

  } catch (error) {
    const message = getSafeError(error);
    const status = getErrorStatus(error);

    console.error("Chat error:", error?.status || "", error?.message || error);

    return res.status(status).json({
      error: message
    });
  }
});

// ==========================================
// IMAGE GENERATION + IMAGE EDITING
// ==========================================

app.post("/api/image", async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: "Gemini API key is missing."
    });
  }

  const prompt = req.body?.prompt;
  const image = req.body?.image;

  if (
    typeof prompt !== "string" ||
    !prompt.trim() ||
    prompt.length > 5000
  ) {
    return res.status(400).json({
      error: "Please enter an image description."
    });
  }

  if (image && !validateImage(image)) {
    return res.status(400).json({
      error: "Please upload a valid JPG, PNG or WebP image."
    });
  }

  const parts = [{ text: prompt.trim() }];

  if (image) {
    parts.push({
      inlineData: {
        mimeType: image.mimeType,
        data: image.data
      }
    });
  }

  try {
    const result = await callGemini(
      [
        {
          role: "user",
          parts
        }
      ],
      {
        model: IMAGE_MODEL,
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: {
          aspectRatio: "1:1"
        }
      }
    );

    const responseParts =
      result.candidates?.[0]?.content?.parts || [];

    const generatedImage = responseParts.find(
      part => part.inlineData?.data
    );

    const reply = responseParts
      .filter(part => part.text)
      .map(part => part.text)
      .join("\n")
      .trim();

    if (!generatedImage) {
      throw new Error(
        "Gemini did not return an image. Please try another prompt."
      );
    }

    return res.json({
      reply: reply || "Your image is ready!",
      image: {
        mimeType:
          generatedImage.inlineData.mimeType || "image/png",
        data: generatedImage.inlineData.data
      }
    });

  } catch (error) {
    const message = getSafeError(error);
    const status = getErrorStatus(error, 502);

    console.error(
      "Image generation error:",
      error?.status || "",
      error?.message || error
    );

    return res.status(status).json({
      error: message
    });
  }
});

// ==========================================
// SERVER ERROR HANDLER
// ==========================================

app.use((error, _req, res, _next) => {
  console.error("Server error:", error?.message || error);

  if (error?.type === "entity.too.large") {
    return res.status(413).json({
      error: "The uploaded content is too large. Please use a smaller image."
    });
  }

  if (error instanceof SyntaxError && error.status === 400) {
    return res.status(400).json({
      error: "Invalid request data. Please try again."
    });
  }

  return res.status(500).json({
    error: "Something went wrong on the server. Please try again."
  });
});

// ==========================================
// START SERVER
// ==========================================

app.listen(port, () => {
  console.log(`RameezGPT is running on port ${port}`);
});
