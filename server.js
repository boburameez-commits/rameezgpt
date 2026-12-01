
import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import path from "path";
import { fileURLToPath } from "url";

const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const CHAT_MODEL = "openai/gpt-oss-20b";
const GEMINI_CHAT_MODEL = "gemini-3.1-flash-lite";
const IMAGE_MODEL = "gemini-3.1-flash-lite-image";

const groq = GROQ_API_KEY
  ? new OpenAI({
      apiKey: GROQ_API_KEY,
      baseURL: "https://api.groq.com/openai/v1",
      timeout: 60000,
      maxRetries: 1
    })
  : null;

app.use(express.json({ limit: "20mb" }));

app.use(express.static(path.join(__dirname, "public")));

// ==========================================
// HELPERS
// ==========================================

function validateImage(image) {
  if (!image) return null;

  const allowed = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowed.includes(image.mimeType)) {
    throw new Error("Only JPG, PNG and WebP images are supported.");
  }

  if (
    typeof image.data !== "string" ||
    !image.data.length ||
    image.data.length > 16 * 1024 * 1024 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)
  ) {
    throw new Error("Invalid or oversized image data.");
  }

  return {
    mimeType: image.mimeType,
    data: image.data
  };
}

async function callGemini(model, parts, config = {}) {
  if (!GEMINI_API_KEY) {
    throw new Error("Gemini API key is not configured.");
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts
        }],
        generationConfig: config
      }),
      signal: AbortSignal.timeout(110000)
    }
  );

  const data = await response.json();

  if (!response.ok) {
    console.error("Gemini API error:", data);

    throw new Error(
      data.error?.message || `Gemini request failed (${response.status}).`
    );
  }

  return data;
}

function extractGeminiResponse(data) {
  const parts = data.candidates?.[0]?.content?.parts || [];

  let reply = "";
  let image = null;

  for (const part of parts) {
    if (part.text) {
      reply += part.text;
    }

    const inline = part.inlineData || part.inline_data;

    if (inline?.data && inline?.mimeType) {
      image = {
        mimeType: inline.mimeType,
        data: inline.data
      };
    }
  }

  return { reply, image };
}

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    groqConfigured: Boolean(GROQ_API_KEY),
    geminiConfigured: Boolean(GEMINI_API_KEY),
    imageGenerationConfigured: Boolean(GEMINI_API_KEY)
  });
});

// ==========================================
// NORMAL CHAT + PHOTO UNDERSTANDING
// ==========================================

app.post("/api/chat", async (req, res) => {
  try {
    const messages = req.body?.messages;
    const uploadedImage = validateImage(req.body?.image);

    if (!Array.isArray(messages) || !messages.length) {
      return res.status(400).json({
        error: "Please send a message."
      });
    }

    if (messages.length > 30) {
      return res.status(400).json({
        error: "Too many messages."
      });
    }

    const cleanMessages = messages.map(message => {
      if (!["user", "assistant"].includes(message.role)) {
        throw new Error("Invalid message role.");
      }

      if (
        typeof message.content !== "string" ||
        message.content.length > 12000
      ) {
        throw new Error("Invalid or oversized message.");
      }

      return {
        role: message.role,
        content: message.content
      };
    });

    // Photo understanding uses Gemini.
    if (uploadedImage) {
      const conversation = cleanMessages
        .slice(-10)
        .map(message => `${message.role}: ${message.content}`)
        .join("\n\n");

      const result = await callGemini(
        GEMINI_CHAT_MODEL,
        [
          {
            text:
              "You are RameezGPT. Understand the attached image and " +
              "answer the user's request accurately. Be helpful and natural.\n\n" +
              conversation
          },
          {
            inlineData: {
              mimeType: uploadedImage.mimeType,
              data: uploadedImage.data
            }
          }
        ],
        {
          temperature: 0.7,
          maxOutputTokens: 4096
        }
      );

      const output = extractGeminiResponse(result);

      if (!output.reply) {
        throw new Error("Gemini returned an empty response.");
      }

      return res.json({
        reply: output.reply
      });
    }

    // Normal text chat uses Groq.
    if (!groq) {
      throw new Error("Groq API key is not configured.");
    }

    const completion = await groq.chat.completions.create({
      model: CHAT_MODEL,
      messages: cleanMessages,
      temperature: 0.7,
      max_tokens: 4096
    });

    const reply =
      completion.choices?.[0]?.message?.content;

    if (!reply || typeof reply !== "string") {
      throw new Error("AI returned an empty response.");
    }

    res.json({ reply });

  } catch (error) {
    console.error("CHAT ERROR:", error);

    res.status(500).json({
      error: error.message || "Chat request failed."
    });
  }
});

// ==========================================
// IMAGE GENERATION + IMAGE EDITING
// ==========================================

app.post("/api/image", async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(503).json({
        error: "Gemini image generation is not configured."
      });
    }

    const prompt = String(req.body?.prompt || "").trim();

    if (!prompt) {
      return res.status(400).json({
        error: "Please describe the image you want."
      });
    }

    if (prompt.length > 5000) {
      return res.status(400).json({
        error: "Image prompt is too long."
      });
    }

    const parts = [];

    // User's image editing instructions.
    parts.push({
      text:
        "You are RameezGPT, a professional AI image creator and editor. " +
        "Follow the user's image instructions carefully. " +
        "If an input image is provided, edit that image according to the " +
        "instructions while preserving details that the user did not ask " +
        "to change. If no image is provided, create a new image. " +
        "Return an actual generated image, not just a description.\n\n" +
        "User instructions: " + prompt
    });

    // Uploaded image for editing.
    if (req.body?.image) {
      const image = validateImage(req.body.image);

      parts.push({
        inlineData: {
          mimeType: image.mimeType,
          data: image.data
        }
      });
    }

    // Previous generated image for follow-up editing.
    else if (req.body?.previousImage) {
      const image = validateImage(req.body.previousImage);

      parts.push({
        inlineData: {
          mimeType: image.mimeType,
          data: image.data
        }
      });
    }

    const result = await callGemini(
      IMAGE_MODEL,
      parts,
      {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: {
          aspectRatio: "1:1"
        }
      }
    );

    const output = extractGeminiResponse(result);

    if (!output.image) {
      console.error(
        "Gemini image response:",
        JSON.stringify(result).slice(0, 3000)
      );

      throw new Error(
        "Gemini did not return an image. Check model access, API billing and safety restrictions."
      );
    }

    res.json({
      reply: output.reply || "Your image is ready!",
      image: output.image
    });

  } catch (error) {
    console.error("IMAGE ERROR:", error);

    res.status(500).json({
      error: error.message || "Image generation failed."
    });
  }
});

// ==========================================
// FALLBACK
// ==========================================

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// ==========================================
// SERVER START
// ==========================================

app.listen(PORT, () => {
  console.log("----------------------------------");
  console.log(" RAMEEZGPT SERVER STARTED");
  console.log("----------------------------------");
  console.log("Port:", PORT);
  console.log("Groq:", Boolean(GROQ_API_KEY));
  console.log("Gemini:", Boolean(GEMINI_API_KEY));
  console.log("Image model:", IMAGE_MODEL);
  console.log("----------------------------------");
});
