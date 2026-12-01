
// ==========================================
// RAMEEZGPT — PREMIUM CHAT + IMAGE AI
// LOGIN + CHAT + VOICE + IMAGE GENERATION
// IMAGE EDITING + FOLLOW-UP + GALLERY
// ==========================================

const SUPABASE_URL = "https://jfvycghnegjlxwpuplji.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_uxyv2qSy9E_11OgE4Jh1dQ_5MNqpZsy";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = id => document.getElementById(id);

const promptBox = $("prompt");
const messagesEl = $("messages");
const welcome = $("welcome");
const historyEl = $("history");
const composer = $("chatForm");
const composerBottom = composer.querySelector(".composer-bottom");
const sendButton = $("sendBtn");

let chats = [];
let gallery = [];
let currentId = null;
let currentUser = null;
let busy = false;
let selectedImage = null;
let currentPanel = "chat";
let authMode = "signin";
let initializedUserId = null;
let initializationPromise = null;
let profileMenu = null;
let recognition = null;
let isListening = false;
let finalTranscript = "";
let voiceStatusError = false;
let ignoreVoiceEnd = false;
let lastVoiceTranscript = "";

// Image context is kept in memory for each chat.
// Images themselves are not stored as huge base64 messages in Supabase.
const imageContextByChat = new Map();

const panel = document.createElement("div");
panel.id = "contentPanel";
panel.style.display = "none";

const chatArea = document.querySelector(".chat-area");
chatArea.append(panel);

// ==========================================
// SMALL HELPERS
// ==========================================

function resetPromptHeight() {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 160) + "px";
}

function resetVoiceState() {
  finalTranscript = "";
  lastVoiceTranscript = "";
  ignoreVoiceEnd = false;
  promptBox.value = "";
  resetPromptHeight();
  setVoiceStatus("");
}

function formatMessage(element, content) {
  const safe = String(content ?? "");

  if (window.marked && window.DOMPurify) {
    element.innerHTML = window.DOMPurify.sanitize(
      window.marked.parse(safe, { breaks:true, gfm:true }),
      { USE_PROFILES:{ html:true } }
    );
  } else {
    element.textContent = safe;
  }
}

function safeGalleryLoad(userId) {
  try {
    const saved = JSON.parse(
      localStorage.getItem(`rameez-gallery-${userId}`) || "[]"
    );
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function dataUrlToImage(dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return null;

  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);

  if (!match) return null;

  return {
    mimeType:match[1],
    data:match[2]
  };
}

function imageToDataUrl(image) {
  if (!image?.data || !image?.mimeType) return null;
  return `data:${image.mimeType};base64,${image.data}`;
}

// ==========================================
// IMAGE REQUEST DETECTION
// ==========================================

function isImageIntent(prompt, hasUpload, hasPreviousImage) {
  const text = String(prompt || "").toLowerCase().trim();

  if (!text) return false;

  const editWords =
    /\b(edit|change|replace|remove|erase|delete|add|put|wear|make|turn|convert|enhance|improve|restore|retouch|redesign|blur|sharpen|brighten|darken|merge|combine|crop|background|backdrop|colour|color|outfit|dress|suit|shirt|hair|style|cartoon|anime|3d|realistic|professional|cinematic)\b/i;

  const createWords =
    /\b(generate|create|draw|design|render|make|produce|create me|generate me)\b/i;

  const imageWords =
    /\b(image|photo|picture|portrait|wallpaper|illustration|logo|poster|artwork|thumbnail|avatar|tasveer|tasvir|تصویر|फोटो|तस्वीर)\b/i;

  const romanUrduImageWords =
    /\b(photo banao|image banao|tasveer banao|tasvir banao|picture banao|photo bana do|image bana do|tasveer bana do|tasveer ko|photo ko)\b/i;

  const editPhrases =
    /\b(background|back ground|kapray|kapde|suit|black suit|white suit|jacket|shirt|dress|libaas|libas|chehra|rang|rang badlo|hata do|remove this|add this|change this|make it|isko|is ko|iss mein|is mein|iske andar|iske background)\b/i;

  // An uploaded photo + an edit instruction means edit the photo.
  if (hasUpload && (editWords.test(text) || editPhrases.test(text))) {
    return true;
  }

  // A previous image + a follow-up edit instruction means edit that image.
  if (hasPreviousImage && (editWords.test(text) || editPhrases.test(text))) {
    return true;
  }

  // A new image request needs an image-related word or a clear phrase.
  if (
    (createWords.test(text) && imageWords.test(text)) ||
    imageWords.test(text) ||
    romanUrduImageWords.test(text)
  ) {
    return true;
  }

  return false;
}

// ==========================================
// VOICE INPUT
// ==========================================

const voiceStatus = document.createElement("span");
voiceStatus.className = "voice-status";
voiceStatus.setAttribute("aria-live", "polite");

const micButton = document.createElement("button");
micButton.type = "button";
micButton.className = "voice-mic-btn";
micButton.title = "Start voice input";
micButton.setAttribute("aria-label", "Start voice input");

function micIcon(active = false) {
  return active
    ? `<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="3"/></svg>`
    : `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></svg>`;
}

micButton.innerHTML = micIcon();

if (composerBottom) {
  const hint = composerBottom.querySelector(".hint");
  if (hint) hint.insertAdjacentElement("afterend", voiceStatus);
  composerBottom.insertBefore(micButton, sendButton);
}

function setVoiceStatus(message, error = false) {
  voiceStatus.textContent = message;
  voiceStatus.classList.toggle("error", error);
  voiceStatusError = error;
}

function setMicState(active) {
  isListening = active;
  micButton.classList.toggle("recording", active);
  micButton.innerHTML = micIcon(active);
  micButton.title = active ? "Stop recording" : "Start voice input";
  micButton.setAttribute(
    "aria-label",
    active ? "Stop recording" : "Start voice input"
  );
}

function updateVoiceText(interim = "") {
  const spoken = (finalTranscript + interim).trim();
  promptBox.value = spoken;
  lastVoiceTranscript = spoken;
  resetPromptHeight();
}

function stopVoiceInput() {
  if (recognition && isListening) {
    try {
      recognition.stop();
    } catch {}
  }
}

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "en-IN";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    setMicState(true);
    setVoiceStatus("Listening... Speak now");
  };

  recognition.onresult = event => {
    if (ignoreVoiceEnd) return;

    let interim = "";

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;

      if (event.results[i].isFinal) {
        finalTranscript += transcript + " ";
      } else {
        interim += transcript;
      }
    }

    updateVoiceText(interim);
  };

  recognition.onerror = event => {
    const errors = {
      "not-allowed":"Microphone permission allow karo.",
      "audio-capture":"Microphone nahi mil raha.",
      "no-speech":"Awaaz sunai nahi di. Dobara try karo.",
      "network":"Internet connection check karo."
    };

    setVoiceStatus(
      errors[event.error] || "Voice input mein problem aayi.",
      true
    );
  };

  recognition.onend = () => {
    setMicState(false);

    if (ignoreVoiceEnd) {
      ignoreVoiceEnd = false;
      return;
    }

    if (finalTranscript.trim()) {
      updateVoiceText();
      setVoiceStatus("Voice text ready. Send dabao.");
    } else if (!voiceStatusError) {
      setVoiceStatus("");
    }
  };

  micButton.addEventListener("click", () => {
    if (isListening) {
      stopVoiceInput();
      return;
    }

    finalTranscript = "";
    lastVoiceTranscript = "";
    promptBox.value = "";
    resetPromptHeight();
    setVoiceStatus("");

    try {
      recognition.start();
    } catch {
      setVoiceStatus(
        "Mic dobara start karne se pehle ek second ruk jao.",
        true
      );
    }
  });
} else {
  micButton.addEventListener("click", () => {
    setVoiceStatus(
      "Voice input supported nahi hai. Android Chrome try karo.",
      true
    );
  });
}

// ==========================================
// VOICE PLAYBACK
// ==========================================

function stopSpeaking() {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  document.querySelectorAll(".voice-speak-btn").forEach(button => {
    button.classList.remove("speaking");
    button.innerHTML = "▶ <span>Listen</span>";
  });
}

function cleanSpeechText(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_~#>|]/g, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/[^\p{L}\p{N}\s.,?!'’؛،؟-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getVoiceForLanguage(language) {
  const voices = window.speechSynthesis.getVoices() || [];
  const prefix = language.toLowerCase().split("-")[0];

  const matching = voices.filter(voice =>
    voice.lang.toLowerCase().startsWith(prefix)
  );

  const male = matching.find(voice =>
    /\b(male|man|david|mark|guy|daniel|james|alex|ravi|hemant|rahul|mohan)\b/i.test(voice.name)
  );

  if (male) return male;

  const defaultVoice = matching.find(voice => voice.default);
  return defaultVoice || matching[0] || null;
}

function speakText(text, button) {
  const synth = window.speechSynthesis;
  const cleanText = cleanSpeechText(text);

  if (!cleanText) {
    setVoiceStatus("Is reply mein sunne ke liye text nahi hai.");
    return;
  }

  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(cleanText);

  utterance.lang = /[\u0900-\u097F]/.test(cleanText)
    ? "hi-IN"
    : /[\u0600-\u06FF]/.test(cleanText)
      ? "ur-PK"
      : "en-IN";

  const voice = getVoiceForLanguage(utterance.lang);
  if (voice) utterance.voice = voice;

  utterance.rate = 0.94;
  utterance.pitch = 0.85;

  utterance.onstart = () => {
    button.classList.add("speaking");
    button.innerHTML = "■ <span>Stop</span>";
  };

  utterance.onend = () => {
    button.classList.remove("speaking");
    button.innerHTML = "▶ <span>Listen</span>";
  };

  utterance.onerror = () => {
    button.classList.remove("speaking");
    button.innerHTML = "▶ <span>Listen</span>";
  };

  synth.speak(utterance);
}

function addSpeakButton(content, container) {
  if (!("speechSynthesis" in window)) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "voice-speak-btn";
  button.innerHTML = "▶ <span>Listen</span>";
  button.title = "Listen to AI response";

  button.onclick = () => {
    if (button.classList.contains("speaking")) {
      stopSpeaking();
      return;
    }

    stopSpeaking();
    speakText(content, button);
  };

  container.append(button);
}

// ==========================================
// AUTHENTICATION
// ==========================================

function showAuth(message = "") {
  $("authScreen").classList.remove("auth-hidden");
  $("appShell").classList.add("auth-hidden");
  $("authMessage").textContent = message;
}

function showApp() {
  $("authScreen").classList.add("auth-hidden");
  $("appShell").classList.remove("auth-hidden");
}

function setAuthMode(mode) {
  authMode = mode;
  $("authForm").reset();
  $("authMessage").textContent = "";

  const signup = mode === "signup";

  $("authSubtitle").textContent = signup
    ? "Create your personal AI account"
    : "Sign in to your personal AI assistant";

  $("authSubmit").textContent = signup ? "Create Account" : "Sign In";
  $("authPassword").autocomplete = signup
    ? "new-password"
    : "current-password";

  $("authModeToggle").textContent = signup
    ? "Already have an account? Sign In"
    : "Don't have an account? Sign Up";
}

$("authModeToggle").onclick = () => {
  setAuthMode(authMode === "signin" ? "signup" : "signin");
};

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();

  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  const button = $("authSubmit");

  button.disabled = true;
  button.textContent = "Please wait...";
  $("authMessage").textContent = "";

  try {
    if (authMode === "signup") {
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options:{ emailRedirectTo:window.location.origin }
      });

      if (error) throw error;

      if (data.session) {
        await initializeUser(data.session.user);
      } else {
        $("authMessage").textContent =
          "Account created! Email verify karke sign in karo.";
      }
    } else {
      const { data, error } = await sb.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;
      await initializeUser(data.user);
    }
  } catch (error) {
    $("authMessage").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent =
      authMode === "signup" ? "Create Account" : "Sign In";
  }
});

$("googleLoginBtn").addEventListener("click", async () => {
  const button = $("googleLoginBtn");
  button.disabled = true;
  button.textContent = "Connecting to Google...";
  $("authMessage").textContent = "";

  try {
    const { error } = await sb.auth.signInWithOAuth({
      provider:"google",
      options:{ redirectTo:window.location.origin }
    });

    if (error) throw error;
  } catch (error) {
    $("authMessage").textContent = "Google login error: " + error.message;
    button.disabled = false;
    button.innerHTML = "<span>G</span> Continue with Google";
  }
});

// ==========================================
// THEME
// ==========================================

function applyTheme(theme, save = true) {
  const light = theme === "light";

  document.documentElement.classList.toggle("light-theme", light);
  document.body.classList.toggle("light-theme", light);

  if (save && currentUser) {
    localStorage.setItem(
      `rameez-theme-${currentUser.id}`,
      light ? "light" : "dark"
    );
  }
}

function applySavedTheme() {
  if (!currentUser) return;

  applyTheme(
    localStorage.getItem(`rameez-theme-${currentUser.id}`) || "dark",
    false
  );
}

// ==========================================
// USER + CHAT DATABASE
// ==========================================

async function initializeUser(user) {
  if (!user) return;

  if (initializedUserId === user.id) {
    currentUser = user;
    showApp();
    return;
  }

  if (initializationPromise) {
    await initializationPromise;
    if (initializedUserId === user.id) return;
  }

  initializationPromise = (async () => {
    currentUser = user;
    applySavedTheme();
    showApp();

    $("profileName").textContent =
      user.user_metadata?.full_name ||
      user.email?.split("@")[0] ||
      "User";

    $("profileEmail").textContent = user.email || "";
    gallery = safeGalleryLoad(user.id);

    try {
      const { data, error } = await sb.from("chats")
        .select("id,title,created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending:true });

      if (error) throw error;

      const loadedChats = (data || []).map(chat => ({
        id:chat.id,
        title:chat.title,
        messages:[]
      }));

      if (loadedChats.length) {
        const ids = loadedChats.map(chat => chat.id);

        const { data:allMessages, error:messageError } = await sb.from("messages")
          .select("id,chat_id,role,content,created_at")
          .in("chat_id", ids)
          .order("created_at", { ascending:true });

        if (messageError) throw messageError;

        const messageMap = new Map();

        for (const message of (allMessages || [])) {
          if (!messageMap.has(message.chat_id)) {
            messageMap.set(message.chat_id, []);
          }

          messageMap.get(message.chat_id).push(message);
        }

        for (const chat of loadedChats) {
          chat.messages = messageMap.get(chat.id) || [];
        }
      }

      chats = loadedChats;
      initializedUserId = user.id;

      renderHistory();
      currentId = null;
      newChat();

    } catch (error) {
      initializedUserId = null;
      chats = [];
      renderHistory();
      alert("Chat loading error: " + error.message);
    }
  })();

  try {
    await initializationPromise;
  } finally {
    initializationPromise = null;
  }
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    stopSpeaking();
    ignoreVoiceEnd = true;
    stopVoiceInput();

    currentUser = null;
    initializedUserId = null;
    initializationPromise = null;
    chats = [];
    gallery = [];
    currentId = null;
    imageContextByChat.clear();

    closeProfileMenu();
    applyTheme("dark", false);
    showAuth("You have signed out.");
  }

  if (session?.user && initializedUserId !== session.user.id) {
    setTimeout(() => initializeUser(session.user), 0);
  }
});

// ==========================================
// PHOTO ATTACHMENT
// ==========================================

const attachBtn = document.createElement("button");
attachBtn.type = "button";
attachBtn.className = "icon-btn attach-btn";
attachBtn.title = "Attach photo";
attachBtn.setAttribute("aria-label", "Attach photo");

attachBtn.innerHTML = `
<svg width="20" height="20" viewBox="0 0 24 24" fill="none"
stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
stroke-linejoin="round">
<rect x="3" y="3" width="18" height="18" rx="4"/>
<circle cx="8.5" cy="8.5" r="1.5"/>
<path d="m21 15-5-5L5 21"/>
</svg>`;

const fileInput = document.createElement("input");
fileInput.type = "file";
fileInput.accept = "image/jpeg,image/png,image/webp";
fileInput.hidden = true;

const preview = document.createElement("div");
preview.style.cssText =
  "display:none;padding:8px;font-size:13px;color:var(--text);";

if (composerBottom) {
  composerBottom.insertBefore(attachBtn, sendButton);
}

composer.append(fileInput);
composer.insertBefore(preview, composerBottom);

attachBtn.onclick = () => fileInput.click();

fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  if (!["image/jpeg","image/png","image/webp"].includes(file.type)) {
    alert("Choose JPG, PNG or WebP photo.");
    clearImage();
    return;
  }

  if (file.size > 7 * 1024 * 1024) {
    alert("Photo must be smaller than 7 MB.");
    clearImage();
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    selectedImage = {
      mimeType:file.type,
      dataUrl:reader.result,
      name:file.name
    };

    preview.innerHTML = "";

    const label = document.createElement("span");
    label.textContent = "📷 " + file.name + " ";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "✕ Remove";
    remove.onclick = clearImage;

    preview.append(label, remove);
    preview.style.display = "block";
  };

  reader.onerror = () => {
    alert("Photo read nahi ho saki. Dobara try karo.");
    clearImage();
  };

  reader.readAsDataURL(file);
};

function clearImage() {
  selectedImage = null;
  fileInput.value = "";
  preview.innerHTML = "";
  preview.style.display = "none";
}

// ==========================================
// GALLERY
// ==========================================

function saveGalleryImage(imageData, name) {
  if (!currentUser || !imageData) return;

  const userId = currentUser.id;
  const img = new Image();

  img.onload = () => {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 500 / Math.max(img.width, img.height));

    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);

    canvas.getContext("2d").drawImage(
      img, 0, 0, canvas.width, canvas.height
    );

    const compressed = canvas.toDataURL("image/jpeg", 0.55);

    gallery.unshift({
      id:String(Date.now()) + Math.random().toString(16).slice(2),
      name,
      image:compressed,
      date:new Date().toLocaleDateString()
    });

    gallery = gallery.slice(0, 12);

    try {
      localStorage.setItem(
        `rameez-gallery-${userId}`,
        JSON.stringify(gallery)
      );
    } catch {
      alert("Gallery storage is full. Remove some old images.");
    }

    if (currentPanel === "images" || currentPanel === "library") {
      renderPanel(currentPanel);
    }
  };

  img.src = imageData;
}

// ==========================================
// CHAT HISTORY
// ==========================================

function currentChat() {
  return chats.find(chat => chat.id === currentId);
}

function closeChatMenus() {
  document.querySelectorAll(".chat-context-menu").forEach(menu => menu.remove());
}

function renderHistory(filter = "") {
  historyEl.innerHTML = "";

  const filtered = chats.slice().reverse().filter(chat =>
    (chat.title || "New conversation")
      .toLowerCase()
      .includes(filter.toLowerCase())
  );

  if (!filtered.length) {
    const empty = document.createElement("p");
    empty.textContent = filter ? "No matching chats" : "No chats yet";
    empty.style.cssText =
      "font-size:12px;color:var(--muted);padding:8px;";
    historyEl.append(empty);
    return;
  }

  filtered.forEach(chat => {
    const row = document.createElement("div");
    row.className = "history-row";

    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "history-item" + (chat.id === currentId ? " active" : "");

    button.textContent = chat.title || "New conversation";
    button.title = chat.title || "New conversation";
    button.onclick = () => loadChat(chat.id);

    const more = document.createElement("button");
    more.type = "button";
    more.className = "chat-more";
    more.textContent = "⋯";
    more.title = "Chat options";

    more.onclick = event => {
      event.stopPropagation();

      const existing = row.querySelector(".chat-context-menu");
      closeChatMenus();
      if (existing) return;

      const menu = document.createElement("div");
      menu.className = "chat-context-menu";

      const rename = document.createElement("button");
      rename.type = "button";
      rename.textContent = "✎ Rename";
      rename.onclick = () => {
        closeChatMenus();
        renameChat(chat.id);
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-chat";
      remove.textContent = "⌫ Delete";
      remove.onclick = () => {
        closeChatMenus();
        deleteChat(chat.id);
      };

      menu.append(rename, remove);
      row.append(menu);
    };

    row.append(button, more);
    historyEl.append(row);
  });
}

async function renameChat(id) {
  const chat = chats.find(item => item.id === id);
  if (!chat || !currentUser) return;

  const newTitle = prompt("Enter a new chat name:", chat.title || "");
  if (newTitle === null) return;

  const cleanTitle = newTitle.trim();

  if (!cleanTitle) {
    alert("Chat name cannot be empty.");
    return;
  }

  const oldTitle = chat.title;
  chat.title = cleanTitle;
  renderHistory($("chatSearch").value);

  try {
    const { error } = await sb.from("chats")
      .update({ title:cleanTitle })
      .eq("id", id)
      .eq("user_id", currentUser.id);

    if (error) throw error;

  } catch (error) {
    chat.title = oldTitle;
    renderHistory($("chatSearch").value);
    alert("Could not rename chat: " + error.message);
  }
}

async function deleteChat(id) {
  const chat = chats.find(item => item.id === id);
  if (!chat || !currentUser) return;

  if (!confirm(
    `Delete "${chat.title || "this chat"}"?\n\nMessages will also be deleted.`
  )) return;

  const oldChats = chats.slice();
  const wasCurrent = currentId === id;

  chats = chats.filter(item => item.id !== id);
  imageContextByChat.delete(id);

  if (wasCurrent) {
    currentId = null;
    newChat();
  }

  renderHistory($("chatSearch").value);

  try {
    const messagesResult = await sb.from("messages")
      .delete()
      .eq("chat_id", id);

    if (messagesResult.error) throw messagesResult.error;

    const chatResult = await sb.from("chats")
      .delete()
      .eq("id", id)
      .eq("user_id", currentUser.id);

    if (chatResult.error) throw chatResult.error;

  } catch (error) {
    chats = oldChats;

    if (wasCurrent) {
      currentId = id;
      showChat();
    }

    renderHistory($("chatSearch").value);
    alert("Could not delete chat: " + error.message);
  }
}

// ==========================================
// MESSAGE DISPLAY + IMAGE DOWNLOAD
// ==========================================

function addMessage(role, content, extraClass = "", imageUrl = null) {
  const row = document.createElement("div");
  row.className = `message ${role} ${extraClass}`;

  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.textContent = role === "user" ? "YOU" : "✳";

  const text = document.createElement("div");
  text.className = "message-content";

  if (imageUrl) {
    const imageWrap = document.createElement("div");
    imageWrap.style.cssText =
      "margin:10px 0;max-width:min(100%,650px);";

    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = role === "assistant" ? "RameezGPT generated image" : "Uploaded photo";
    img.loading = "lazy";
    img.style.cssText =
      "display:block;width:auto;max-width:100%;max-height:560px;object-fit:contain;border-radius:14px;border:1px solid var(--line);";

    imageWrap.append(img);

    if (role === "assistant") {
      const actions = document.createElement("div");
      actions.style.cssText =
        "display:flex;gap:10px;align-items:center;margin-top:9px;flex-wrap:wrap;";

      const download = document.createElement("a");
      download.href = imageUrl;
      download.download = `RameezGPT-${Date.now()}.png`;
      download.textContent = "↓ Download image";
      download.style.cssText =
        "display:inline-flex;align-items:center;padding:8px 12px;border:1px solid var(--line);border-radius:9px;color:var(--text);text-decoration:none;font-size:12px;";

      actions.append(download);
      imageWrap.append(actions);
    }

    text.append(imageWrap);
  }

  const messageText = document.createElement("div");
  messageText.className = "formatted-message";

  if (extraClass === "typing") {
    messageText.textContent = content;
  } else {
    formatMessage(messageText, content);
  }

  text.append(messageText);

  if (role === "assistant" && extraClass !== "typing") {
    addSpeakButton(content, text);
  }

  row.append(avatar, text);
  messagesEl.append(row);

  if (role === "user") {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  } else if (role === "assistant" && extraClass !== "typing") {
    requestAnimationFrame(() => {
      messagesEl.scrollTop = Math.max(0, row.offsetTop);
    });
  }

  return row;
}

function renderMessages() {
  const chat = currentChat();
  messagesEl.innerHTML = "";

  const hasMessages = chat && chat.messages.length;
  welcome.style.display = hasMessages ? "none" : "block";

  if (!hasMessages) return;

  chat.messages.forEach(message => {
    addMessage(message.role, message.content);
  });

  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function showChat() {
  currentPanel = "chat";
  panel.style.display = "none";
  messagesEl.style.display = "flex";
  composer.style.display = "block";
  renderMessages();
}

function newChat() {
  stopSpeaking();
  currentId = null;
  currentPanel = "chat";

  panel.style.display = "none";
  messagesEl.style.display = "flex";
  composer.style.display = "block";
  messagesEl.innerHTML = "";
  welcome.style.display = "block";

  resetVoiceState();
  clearImage();
  renderHistory();
  closeSidebar();
  closeProfileMenu();
}

function loadChat(id) {
  stopSpeaking();
  currentId = id;
  showChat();
  renderHistory();
  closeSidebar();
  closeProfileMenu();
}

// ==========================================
// SAVE CHAT
// ==========================================

async function ensureChat(firstText) {
  if (!currentChat()) {
    const { data, error } = await sb.from("chats")
      .insert({
        user_id:currentUser.id,
        title:firstText.slice(0, 34) || "New conversation"
      })
      .select("id,title")
      .single();

    if (error) throw error;

    chats.push({
      id:data.id,
      title:data.title,
      messages:[]
    });

    currentId = data.id;
  }

  return currentChat();
}

async function saveMessage(chatId, role, content) {
  const { error } = await sb.from("messages")
    .insert({
      chat_id:chatId,
      role,
      content
    });

  if (error) throw error;
}

// ==========================================
// API REQUEST HELPER
// ==========================================

async function postJson(url, body, timeout = 110000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify(body),
      signal:controller.signal
    });

    const responseText = await response.text();

    let data;

    try {
      data = JSON.parse(responseText);
    } catch {
      throw new Error(
        response.ok
          ? "Server ka response samajh nahi aaya."
          : `Server error (${response.status}).`
      );
    }

    if (!response.ok) {
      throw new Error(data.error || `Request failed (${response.status}).`);
    }

    return data;

  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Request timed out. Thodi der baad dobara try karo.");
    }

    if (error instanceof TypeError) {
      throw new Error("Server se connection nahi ho raha. Internet check karo.");
    }

    throw error;

  } finally {
    clearTimeout(timeoutId);
  }
}

// ==========================================
// IMAGE GENERATION / EDITING
// ==========================================

async function requestGeneratedImage(prompt, uploadedImage, previousImage) {
  const body = {
    prompt,
    aspectRatio:"1:1"
  };

  if (uploadedImage) {
    const image = dataUrlToImage(uploadedImage.dataUrl);
    if (!image) throw new Error("Uploaded photo ka format valid nahi hai.");
    body.image = image;
  } else if (previousImage) {
    body.previousImage = previousImage;
  }

  return postJson("/api/image", body, 110000);
}

// ==========================================
// SEND MESSAGE — TEXT OR IMAGE AUTOMATICALLY
// ==========================================

async function sendMessage(text) {
  const clean = String(text || "").trim();

  if ((!clean && !selectedImage) || busy || !currentUser) return;

  if (isListening) {
    ignoreVoiceEnd = true;
    stopVoiceInput();
  }

  const imageToSend = selectedImage;
  const messageText = clean || "Please describe this photo.";

  busy = true;
  sendButton.disabled = true;
  attachBtn.disabled = true;
  micButton.disabled = true;

  let typing = null;

  try {
    const chat = await ensureChat(messageText);

    const previousImage = imageContextByChat.get(chat.id) || null;

    const useImageAI = isImageIntent(
      messageText,
      Boolean(imageToSend),
      Boolean(previousImage)
    );

    if (imageToSend) {
      saveGalleryImage(imageToSend.dataUrl, imageToSend.name);
    }

    chat.messages.push({
      role:"user",
      content:messageText
    });

    addMessage(
      "user",
      messageText,
      "",
      imageToSend ? imageToSend.dataUrl : null
    );

    promptBox.value = "";
    resetPromptHeight();
    finalTranscript = "";
    lastVoiceTranscript = "";
    setVoiceStatus("");
    clearImage();
    welcome.style.display = "none";

    let userSaveError = null;

    try {
      await saveMessage(chat.id, "user", messageText);
    } catch (error) {
      userSaveError = error;
      console.error("User message save failed:", error);
    }

    typing = addMessage(
      "assistant",
      useImageAI ? "Creating your image… This may take a little time." : "Thinking…",
      "typing"
    );

    renderHistory();

    let reply = "";
    let generatedImageUrl = null;

    if (useImageAI) {
      const result = await requestGeneratedImage(
        messageText,
        imageToSend,
        imageToSend ? null : previousImage
      );

      if (!result.image?.data || !result.image?.mimeType) {
        throw new Error(result.error || "AI ne image return nahi ki. Dobara try karo.");
      }

      generatedImageUrl = imageToDataUrl(result.image);

      if (!generatedImageUrl) {
        throw new Error("Generated image ka format valid nahi hai.");
      }

      reply = result.reply || "Your image is ready!";

      // Save the generated image as the context for the next edit.
      imageContextByChat.set(chat.id, {
        mimeType:result.image.mimeType,
        data:result.image.data
      });

      // Save a compressed copy in the user's gallery.
      saveGalleryImage(
        generatedImageUrl,
        `RameezGPT image ${new Date().toLocaleDateString()}`
      );

    } else {
      const body = {
        messages:chat.messages.slice(-20).map(message => ({
          role:message.role,
          content:message.content
        }))
      };

      if (imageToSend) {
        const uploaded = dataUrlToImage(imageToSend.dataUrl);
        if (!uploaded) throw new Error("Uploaded photo ka format valid nahi hai.");
        body.image = uploaded;
      }

      const result = await postJson("/api/chat", body, 70000);
      reply = result.reply;

      if (!reply || typeof reply !== "string") {
        throw new Error("AI ne empty response diya. Dobara try karo.");
      }
    }

    if (typing) {
      typing.remove();
      typing = null;
    }

    chat.messages.push({
      role:"assistant",
      content:reply
    });

    // Generated image appears directly in the assistant's chat message.
    addMessage("assistant", reply, "", generatedImageUrl);

    try {
      await saveMessage(chat.id, "assistant", reply);
    } catch (error) {
      console.error("Assistant message save failed:", error);
      addMessage(
        "assistant",
        "Note: Reply aa gaya, lekin chat history mein save nahi ho saka."
      );
    }

    if (userSaveError) {
      console.warn("User message could not be saved:", userSaveError);
    }

  } catch (error) {
    if (typing) typing.remove();

    console.error("Request failed:", error);
    addMessage("assistant", "Error: " + error.message);

  } finally {
    busy = false;
    sendButton.disabled = false;
    attachBtn.disabled = false;
    micButton.disabled = false;
    renderHistory();
  }
}

// ==========================================
// CONTENT PANELS
// ==========================================

function renderPanel(type) {
  currentPanel = type;
  welcome.style.display = "none";
  messagesEl.style.display = "none";
  composer.style.display = "none";
  panel.style.display = "block";
  panel.innerHTML = "";

  const back = document.createElement("button");
  back.type = "button";
  back.textContent = "← Back to chat";
  back.className = "top-action";
  back.style.marginBottom = "24px";
  back.onclick = showChat;

  const heading = document.createElement("h2");
  heading.textContent = type === "images" ? "Your Images" : "Your Library";
  heading.style.cssText =
    "font-size:26px;font-weight:800;margin:0 0 8px;color:var(--text)";

  const description = document.createElement("p");
  description.textContent = "Your saved photo collection.";
  description.style.cssText =
    "font-size:13px;color:var(--muted);margin:0 0 24px";

  const grid = document.createElement("div");
  grid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:14px";

  if (!gallery.length) {
    const empty = document.createElement("p");
    empty.textContent = "No photos yet. Upload a photo or create an image in chat.";
    empty.style.cssText =
      "color:var(--muted);padding:25px;grid-column:1/-1";
    grid.append(empty);
  }

  gallery.forEach(item => {
    const card = document.createElement("div");
    card.style.cssText =
      "background:var(--panel);border:1px solid var(--line);border-radius:13px;overflow:hidden";

    const img = document.createElement("img");
    img.src = item.image;
    img.alt = item.name;
    img.style.cssText =
      "width:100%;height:130px;object-fit:cover;display:block";

    const details = document.createElement("div");
    details.style.cssText =
      "padding:10px;font-size:11px;color:var(--text)";

    const name = document.createElement("div");
    name.textContent = item.name;

    const date = document.createElement("div");
    date.textContent = item.date;
    date.style.cssText = "color:var(--muted);margin-top:5px";

    const download = document.createElement("a");
    download.href = item.image;
    download.download = "RameezGPT-image.jpg";
    download.textContent = "↓ Download";
    download.style.cssText =
      "display:inline-block;margin-top:9px;margin-right:12px;color:var(--green);text-decoration:none;";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.style.cssText =
      "margin-top:9px;border:0;background:transparent;color:#ff9292;cursor:pointer";

    remove.onclick = () => {
      gallery = gallery.filter(photo => photo.id !== item.id);

      localStorage.setItem(
        `rameez-gallery-${currentUser.id}`,
        JSON.stringify(gallery)
      );

      renderPanel(type);
    };

    details.append(name, date, download, remove);
    card.append(img, details);
    grid.append(card);
  });

  panel.append(back, heading, description, grid);
}

// ==========================================
// SETTINGS
// ==========================================

function renderSettings() {
  currentPanel = "settings";
  welcome.style.display = "none";
  messagesEl.style.display = "none";
  composer.style.display = "none";
  panel.style.display = "block";
  panel.innerHTML = "";

  const page = document.createElement("div");
  page.className = "settings-page";

  const back = document.createElement("button");
  back.type = "button";
  back.className = "top-action";
  back.textContent = "← Back to chat";
  back.style.marginBottom = "24px";
  back.onclick = showChat;

  const heading = document.createElement("h2");
  heading.textContent = "Settings";

  const description = document.createElement("p");
  description.className = "settings-description";
  description.textContent = "Personalize your RameezGPT experience.";

  const card = document.createElement("section");
  card.className = "settings-card";

  const title = document.createElement("h3");
  title.textContent = "Appearance";

  const info = document.createElement("p");
  info.textContent = "Choose how RameezGPT looks on your device.";

  const options = document.createElement("div");
  options.className = "settings-options";

  const darkButton = document.createElement("button");
  darkButton.type = "button";
  darkButton.className = "settings-option";
  darkButton.textContent = "🌙 Dark Mode";

  const lightButton = document.createElement("button");
  lightButton.type = "button";
  lightButton.className = "settings-option";
  lightButton.textContent = "☀️ Light Mode";

  const savedMessage = document.createElement("div");
  savedMessage.className = "settings-saved";
  savedMessage.textContent =
    "✓ Your preference is saved automatically.";

  function updateButtons() {
    const isLight =
      document.documentElement.classList.contains("light-theme");

    darkButton.classList.toggle("selected", !isLight);
    lightButton.classList.toggle("selected", isLight);
  }

  darkButton.onclick = () => {
    applyTheme("dark");
    updateButtons();
  };

  lightButton.onclick = () => {
    applyTheme("light");
    updateButtons();
  };

  options.append(darkButton, lightButton);
  card.append(title, info, options, savedMessage);
  page.append(back, heading, description, card);
  panel.append(page);

  updateButtons();
}

// ==========================================
// PROFILE MENU
// ==========================================

function closeProfileMenu() {
  if (profileMenu) {
    profileMenu.remove();
    profileMenu = null;
  }
}

function addProfileMenuItem(menu, label, icon, action, extraClass = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = extraClass;
  button.textContent = `${icon} ${label}`;

  button.onclick = () => {
    closeProfileMenu();
    action();
  };

  menu.append(button);
}

function openProfileMenu() {
  if (profileMenu) {
    closeProfileMenu();
    return;
  }

  if (!currentUser) return;

  profileMenu = document.createElement("div");
  profileMenu.className = "profile-menu";

  const account = document.createElement("div");
  account.className = "profile-menu-user";

  const name = document.createElement("strong");
  name.textContent = $("profileName").textContent || "User";

  const email = document.createElement("span");
  email.textContent = currentUser.email || "";

  account.append(name, email);
  profileMenu.append(account);

  addProfileMenuItem(profileMenu, "My Account", "👤", () => {
    alert(
      "My Account\n\nName: " +
      (currentUser.user_metadata?.full_name || "User") +
      "\nEmail: " + (currentUser.email || "Not available") +
      "\nLogin: " + (currentUser.app_metadata?.provider || "email")
    );
  });

  addProfileMenuItem(profileMenu, "Settings", "⚙", renderSettings);

  addProfileMenuItem(profileMenu, "Help", "❔", () => {
    alert(
      "RameezGPT Help\n\n" +
      "• Type a message to chat with AI.\n" +
      "• Ask for a new image to generate one.\n" +
      "• Attach a photo and describe the edit you want.\n" +
      "• Ask for more edits in the same image conversation.\n" +
      "• Download generated images or find them in Images.\n" +
      "• Tap the microphone to speak.\n" +
      "• Tap Listen below an AI response to hear it."
    );
  });

  const divider = document.createElement("div");
  divider.className = "profile-menu-divider";
  profileMenu.append(divider);

  addProfileMenuItem(
    profileMenu,
    "Log out",
    "↪",
    logoutUser,
    "menu-logout"
  );

  document.body.append(profileMenu);
}

async function logoutUser() {
  stopSpeaking();

  if (isListening) {
    ignoreVoiceEnd = true;
    stopVoiceInput();
  }

  const { error } = await sb.auth.signOut();

  if (error) {
    alert("Could not sign out: " + error.message);
  }
}

const profileRow = document.querySelector(".sidebar-bottom > .profile-row");

if (profileRow) {
  profileRow.style.cursor = "pointer";
  profileRow.setAttribute("role", "button");
  profileRow.setAttribute("tabindex", "0");
  profileRow.setAttribute("aria-label", "Open account menu");

  profileRow.addEventListener("click", openProfileMenu);

  profileRow.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openProfileMenu();
    }
  });
}

document.addEventListener("click", event => {
  if (
    profileMenu &&
    !profileMenu.contains(event.target) &&
    !profileRow?.contains(event.target)
  ) {
    closeProfileMenu();
  }

  if (
    !event.target.closest(".history-row") &&
    !event.target.closest(".chat-context-menu")
  ) {
    closeChatMenus();
  }
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeProfileMenu();
    closeChatMenus();
    stopSpeaking();

    if (isListening) stopVoiceInput();

    if ($("sidebar").classList.contains("open")) {
      closeSidebar();
    }
  }
});

// ==========================================
// NAVIGATION
// ==========================================

function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("scrim").classList.remove("show");
}

$("newChat").onclick = newChat;
$("clearChat").onclick = newChat;

$("chatSearch").addEventListener("input", event => {
  renderHistory(event.target.value);
});

$("searchNav").onclick = () => {
  closeSidebar();
  $("chatSearch").focus();
};

$("imagesNav").onclick = () => {
  renderPanel("images");
  closeSidebar();
};

$("libraryNav").onclick = () => {
  renderPanel("library");
  closeSidebar();
};

$("openSidebar").onclick = () => {
  $("sidebar").classList.add("open");
  $("scrim").classList.add("show");
};

$("closeSidebar").onclick = closeSidebar;
$("scrim").onclick = closeSidebar;

// ==========================================
// CHAT FORM
// ==========================================

composer.addEventListener("submit", event => {
  event.preventDefault();

  const textToSend = promptBox.value;

  if (isListening) {
    ignoreVoiceEnd = true;
    stopVoiceInput();
  }

  if (currentPanel !== "chat") {
    showChat();
  }

  sendMessage(textToSend);
});

promptBox.addEventListener("input", resetPromptHeight);

promptBox.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

document.querySelectorAll(".suggestion").forEach(button => {
  button.addEventListener("click", () => {
    sendMessage(button.dataset.prompt || button.textContent);
  });
});

$("logoutBtn").onclick = logoutUser;

// ==========================================
// RESTORE SESSION
// ==========================================

async function startApp() {
  showAuth("Checking your account...");

  try {
    const { data, error } = await sb.auth.getSession();

    if (error) throw error;

    if (data.session?.user) {
      await initializeUser(data.session.user);
    } else {
      showAuth();
    }
  } catch (error) {
    showAuth("Login error: " + error.message);
  }
}

setAuthMode("signin");
startApp();
