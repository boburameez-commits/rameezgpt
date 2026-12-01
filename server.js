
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

const CLOUDFLARE_IMAGE_WORKER_URL =
  "https://autumn-disk-01a7rameezgpt-image.boburameez.workers.dev/";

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
// IMAGE VALIDATION
// ==========================================

function validateImage(image) {
  if (!image) return null;

  const allowed = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowed.includes(image.mimeType)) {
    throw new Error(
      "Only JPG, PNG and WebP images are supported."
    );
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

// ==========================================
// GEMINI API — PHOTO UNDERSTANDING
// ==========================================

async function callGemini(model, parts, config = {}) {
  if (!GEMINI_API_KEY) {
    throw new Error(
      "Gemini API key is not configured."
    );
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
      data.error?.message ||
      `Gemini request failed (${response.status}).`
    );
  }

  return data;
}

function extractGeminiResponse(data) {
  const parts =
    data.candidates?.[0]?.content?.parts || [];

  let reply = "";

  for (const part of parts) {
    if (part.text) {
      reply += part.text;
    }
  }

  return { reply };
}

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    groqConfigured: Boolean(GROQ_API_KEY),
    geminiConfigured: Boolean(GEMINI_API_KEY),
    imageGenerationConfigured: Boolean(
      CLOUDFLARE_IMAGE_WORKER_URL
    ),
    imageProvider: "Cloudflare Workers AI"
  });
});

// ==========================================
// NORMAL CHAT + PHOTO UNDERSTANDING
// ==========================================

app.post("/api/chat", async (req, res) => {
  try {
    const messages = req.body?.messages;
    const uploadedImage = validateImage(
      req.body?.image
    );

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
      if (
        !["user", "assistant"].includes(message.role)
      ) {
        throw new Error("Invalid message role.");
      }

      if (
        typeof message.content !== "string" ||
        message.content.length > 12000
      ) {
        throw new Error(
          "Invalid or oversized message."
        );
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
        .map(message =>
          `${message.role}: ${message.content}`
        )
        .join("\n\n");

      const result = await callGemini(
        GEMINI_CHAT_MODEL,
        [
          {
            text:
              "You are RameezGPT. Understand the attached " +
              "image and answer the user's request accurately. " +
              "Be helpful and natural.\n\n" +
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
        throw new Error(
          "Gemini returned an empty response."
        );
      }

      return res.json({
        reply: output.reply
      });
    }

    // Normal text chat uses Groq.
    if (!groq) {
      throw new Error(
        "Groq API key is not configured."
      );
    }

    const completion =
      await groq.chat.completions.create({
        model: CHAT_MODEL,
        messages: cleanMessages,
        temperature: 0.7,
        max_tokens: 4096
      });

    const reply =
      completion.choices?.[0]?.message?.content;

    if (!reply || typeof reply !== "string") {
      throw new Error(
        "AI returned an empty response."
      );
    }

    return res.json({ reply });

  } catch (error) {
    console.error("CHAT ERROR:", error);

    return res.status(500).json({
      error: error.message || "Chat request failed."
    });
  }
});

// ==========================================
// CLOUDFLARE IMAGE GENERATION
// FLUX.1 SCHNELL
// ==========================================

app.post("/api/image", async (req, res) => {
  try {
    const prompt = String(
      req.body?.prompt || ""
    ).trim();

    if (!prompt) {
      return res.status(400).json({
        error: "Please describe the image you want."
      });
    }

    if (prompt.length > 2000) {
      return res.status(400).json({
        error: "Image prompt is too long."
      });
    }

    // FLUX Schnell is currently used for
    // new text-to-image generation only.
    if (
      req.body?.image ||
      req.body?.previousImage
    ) {
      return res.status(400).json({
        error:
          "New image generation is supported. " +
          "Image editing is not enabled in this provider yet."
      });
    }

    console.log(
      "Cloudflare image request:",
      prompt.slice(0, 200)
    );

    const response = await fetch(
      CLOUDFLARE_IMAGE_WORKER_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          prompt
        }),
        signal: AbortSignal.timeout(120000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error(
        "Cloudflare response error:",
        data
      );

      throw new Error(
        data.error ||
        `Cloudflare failed (${response.status}).`
      );
    }

    if (!data.image?.data) {
      console.error(
        "Cloudflare returned no image:",
        data
      );

      throw new Error(
        "Cloudflare did not return an image."
      );
    }

    console.log(
      "Cloudflare image generated successfully."
    );

    return res.json({
      reply:
        data.reply || "Your image is ready!",
      image: {
        mimeType:
          data.image.mimeType || "image/jpeg",
        data: data.image.data
      }
    });

  } catch (error) {
    console.error(
      "CLOUDFLARE IMAGE ERROR:",
      error
    );

    return res.status(500).json({
      error:
        error.message || "Image generation failed."
    });
  }
});

// ==========================================
// FALLBACK
// ==========================================

app.get("*", (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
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
  console.log("Image provider: Cloudflare Workers AI");
  console.log("----------------------------------");
});
