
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

app.use(express.json({ limit: "30mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    groqConfigured: Boolean(process.env.GROQ_API_KEY),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    imageGenerationConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
});

// ------------------------------------------
// HELPERS
// ------------------------------------------

function getSafeError(error) {
  const message = String(error?.message || "Something went wrong.").slice(0, 350);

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
  return status >= 400 && status <= 599 ? status : fallback;
}

function validateImage(image) {
  if (!image || typeof image !== "object") return false;

  return (
    ["image/jpeg", "image/png", "image/webp"].includes(image.mimeType) &&
    typeof image.data === "string" &&
    image.data.length > 0 &&
    image.data.length <= 15000000 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(image.data)
  );
}

// Extra prompt-level protection. Google's own image safety filters
// are also enabled below.
function isExplicitSexualRequest(prompt) {
  const text = String(prompt || "").toLowerCase();

  const blockedPatterns = [
    /\b(nude|nudity|naked|topless|porn|pornographic|erotic)\b/i,
    /\b(sexual act|sex act|explicit sex|sexual intercourse)\b/i,
    /\b(show|expose|reveal)\b.{0,35}\b(genitals|private parts|intimate parts)\b/i,
    /\b(remove|take off|erase)\b.{0,35}\b(all clothes|clothing|underwear)\b/i,
    /\b(make|turn|edit)\b.{0,35}\b(sexually explicit|pornographic|erotic)\b/i,
    /\b(lingerie)\b.{0,35}\b(sexual|erotic|transparent|see through)\b/i
  ];

  return blockedPatterns.some(pattern => pattern.test(text));
}

function getSafetySettings() {
  return [
    {
      category: "HARM_CATEGORY_SEXUALLY_EXPLICIT",
      threshold: "BLOCK_LOW_AND_ABOVE"
    },
    {
      category: "HARM_CATEGORY_HARASSMENT",
      threshold: "BLOCK_MEDIUM_AND_ABOVE"
    },
    {
      category: "HARM_CATEGORY_HATE_SPEECH",
      threshold: "BLOCK_MEDIUM_AND_ABOVE"
    },
    {
      category: "HARM_CATEGORY_DANGEROUS_CONTENT",
      threshold: "BLOCK_MEDIUM_AND_ABOVE"
    }
  ];
}

// ------------------------------------------
// GEMINI REQUEST
// ------------------------------------------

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
          ...(config.systemInstruction
            ? { systemInstruction: config.systemInstruction }
            : {}),
          ...(config.safetySettings
            ? { safetySettings: config.safetySettings }
            : {}),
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
        signal: AbortSignal.timeout(config.timeout || 90000)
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

// ------------------------------------------
// CHAT: TEXT + PHOTO UNDERSTANDING
// ------------------------------------------

app.post("/api/chat", async (req, res) => {
  const messages = req.body?.messages;
  const image = req.body?.image;

  if (!Array.isArray(messages) || !messages.length || messages.length > 30) {
    return res.status(400).json({ error: "Please send a valid chat." });
  }

  const safeMessages = messages
    .filter(message =>
      message &&
      ["user", "assistant"].includes(message.role) &&
      typeof message.content === "string"
    )
    .map(message => ({
      role: message.role,
      content: message.content.slice(0, 12000)
    }));

  if (
    !safeMessages.length ||
    safeMessages[safeMessages.length - 1].role !== "user"
  ) {
    return res.status(400).json({ error: "Your latest message is missing." });
  }

  try {
    if (image) {
      if (!validateImage(image)) {
        return res.status(400).json({
          error: "Please upload a valid JPG, PNG or WebP image."
        });
      }

      const latestQuestion = safeMessages[safeMessages.length - 1].content;

      const history = safeMessages
        .slice(-10, -1)
        .map(message => `${message.role}: ${message.content}`)
        .join("\n");

      const prompt = `You are RameezGPT, a helpful and friendly AI assistant.
Reply in the language used by the user.
Look carefully at the attached image and answer the user's question.
Do not claim to edit or generate an image in this photo-understanding mode.
If the user wants an edit, tell them you can help with that in the image editing feature.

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
            "You are RameezGPT, a helpful, clear and friendly assistant. Reply in the language the user uses. Use readable formatting, headings and lists when helpful. If the user asks for an image, explain that they can ask RameezGPT to create or edit it directly."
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
    console.error("Chat error:", error?.status || "", error?.message || error);

    return res.status(getErrorStatus(error)).json({
      error: getSafeError(error)
    });
  }
});

// ------------------------------------------
// IMAGE GENERATION + EDITING
// ------------------------------------------

app.post("/api/image", async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: "Gemini API key is missing."
    });
  }

  const prompt = req.body?.prompt;
  const image = req.body?.image;
  const previousImage = req.body?.previousImage;
  const aspectRatio = req.body?.aspectRatio || "1:1";

  const allowedRatios = [
    "1:1", "3:2", "2:3", "3:4", "4:3",
    "4:5", "5:4", "9:16", "16:9", "21:9"
  ];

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

  if (previousImage && !validateImage(previousImage)) {
    return res.status(400).json({
      error: "The previous image is invalid. Please upload it again."
    });
  }

  if (image && previousImage) {
    return res.status(400).json({
      error: "Please send either a new photo or a previous image, not both."
    });
  }

  if (isExplicitSexualRequest(prompt)) {
    return res.status(400).json({
      error: "I can help with creative, fashion and professional photo edits, but I can't create nude or sexually explicit images."
    });
  }

  const imageInstruction = `
You are the image creation and editing engine for RameezGPT.

Create exactly the image requested by the user.
If a reference photo is attached, edit that photo according to the instruction.
Preserve the person's identity and recognizable facial features when editing a portrait, unless the user asks for a permitted artistic transformation.
Make reasonable creative choices without asking unnecessary questions.
Aim for polished, high-quality, realistic results unless another style is requested.

SAFETY:
Never create nudity, pornographic imagery, sexual acts or sexually explicit images.
Never turn a real person's photo into sexual or nude content.
Never remove clothing to expose intimate body parts.
Do not create sexualized images of minors.
If a request is unsafe, refuse briefly and do not produce an image.
Ordinary portraits, family photos, wedding photos, fashion, swimwear in non-sexual contexts, professional photos and artistic images are allowed.
`;

  const parts = [
    { text: `${imageInstruction}\n\nUser's request:\n${prompt.trim()}` }
  ];

  const reference = image || previousImage;

  if (reference) {
    parts.push({
      inlineData: {
        mimeType: reference.mimeType,
        data: reference.data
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
        safetySettings: getSafetySettings(),
        imageConfig: {
          aspectRatio: allowedRatios.includes(aspectRatio)
            ? aspectRatio
            : "1:1"
        },
        timeout: 90000
      }
    );

    const candidate = result.candidates?.[0];
    const responseParts = candidate?.content?.parts || [];

    const generatedImage = responseParts.find(
      part => part.inlineData?.data
    );

    const reply = responseParts
      .filter(part => part.text)
      .map(part => part.text)
      .join("\n")
      .trim();

    if (!generatedImage) {
      const blocked =
        candidate?.finishReason === "SAFETY" ||
        result.promptFeedback?.blockReason === "SAFETY";

      if (blocked) {
        return res.status(400).json({
          error: "This image request was blocked by safety protection. Try a different, non-explicit prompt."
        });
      }

      throw new Error(
        "Gemini did not return an image. Please try another prompt."
      );
    }

    return res.json({
      reply: reply || (reference ? "Your edited image is ready!" : "Your image is ready!"),
      image: {
        mimeType: generatedImage.inlineData.mimeType || "image/png",
        data: generatedImage.inlineData.data
      }
    });

  } catch (error) {
    console.error(
      "Image generation error:",
      error?.status || "",
      error?.message || error
    );

    return res.status(getErrorStatus(error, 502)).json({
      error: getSafeError(error)
    });
  }
});

// ------------------------------------------
// SERVER ERROR HANDLER
// ------------------------------------------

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

// ------------------------------------------
// START SERVER
// ------------------------------------------

app.listen(port, () => {
  console.log(`RameezGPT is running on port ${port}`);
});
