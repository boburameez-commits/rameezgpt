
// ==========================================
// RAMEEZGPT - COMPLETE APP.JS
// PREMIUM CHAT + ACCOUNT + VOICE CHAT
// Existing features preserved
// ==========================================

// SUPABASE CONNECTION
const SUPABASE_URL = "https://jfvycghnegjlxwpuplji.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_uxyv2qSy9E_11OgE4Jh1dQ_5MNqpZsy";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = id => document.getElementById(id);

// MAIN ELEMENTS
const promptBox = $("prompt");
const messagesEl = $("messages");
const welcome = $("welcome");
const historyEl = $("history");
const composer = $("chatForm");

let chats = [];
let gallery = [];
let currentId = null;
let currentUser = null;
let busy = false;
let selectedImage = null;
let currentPanel = "chat";
let authMode = "signin";
let initializedUserId = null;
let profileMenu = null;

// VOICE STATE
let recognition = null;
let isListening = false;
let speechBaseText = "";
let finalTranscript = "";

// ==========================================
// PREMIUM MENU + VOICE STYLES
// ==========================================

const extraStyles = document.createElement("style");
extraStyles.textContent = `
.history-row{display:flex;align-items:center;gap:4px;width:100%;position:relative;margin:2px 0}
.history-row .history-item{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
.chat-more{flex:0 0 34px;width:34px;height:34px;border:0;border-radius:8px;background:transparent;color:#9aabb8;font-size:21px;cursor:pointer;opacity:.65}
.history-row:hover .chat-more,.chat-more:focus{opacity:1;background:#1b2934;color:#fff}
.chat-more:hover{background:#263744}
.chat-context-menu{position:absolute;z-index:10000;right:5px;top:35px;width:155px;padding:6px;border:1px solid #263744;border-radius:12px;background:#111c25;box-shadow:0 12px 35px #0009}
.chat-context-menu button,.profile-menu button{display:flex;align-items:center;gap:10px;width:100%;padding:10px 11px;border:0;border-radius:8px;background:transparent;color:#eaf1f6;text-align:left;font-size:13px;cursor:pointer}
.chat-context-menu button:hover,.profile-menu button:hover{background:#22313d}
.chat-context-menu .delete-chat{color:#ff8585}
.profile-menu{position:fixed;z-index:10001;left:12px;bottom:82px;width:245px;padding:9px;border:1px solid #263744;border-radius:15px;background:#111c25;box-shadow:0 14px 40px #000a}
.profile-menu-user{padding:10px 11px 12px;border-bottom:1px solid #263744;margin-bottom:6px;overflow:hidden}
.profile-menu-user strong{display:block;color:#f3f8fb;font-size:13px;overflow:hidden;text-overflow:ellipsis}
.profile-menu-user span{display:block;color:#8b9aa8;font-size:11px;margin-top:4px;overflow:hidden;text-overflow:ellipsis}
.profile-menu .menu-logout{color:#ff9292}
.profile-menu-divider{height:1px;background:#263744;margin:5px 2px}
.voice-mic-btn{display:inline-flex;align-items:center;justify-content:center;flex:0 0 39px;width:39px;height:39px;border:1px solid var(--line);border-radius:11px;background:var(--panel2);color:var(--text);font-size:17px;cursor:pointer;transition:.2s}
.voice-mic-btn:hover{border-color:var(--green);color:var(--green)}
.voice-mic-btn.recording{border-color:#ff6464;background:rgba(255,80,80,.13);color:#ff7777;animation:voicePulse 1.2s infinite}
@keyframes voicePulse{0%,100%{box-shadow:0 0 0 0 rgba(255,90,90,.25)}50%{box-shadow:0 0 0 7px rgba(255,90,90,0)}}
.voice-status{font-size:10px;line-height:1.3;color:var(--green);max-width:160px}
.voice-status.error{color:var(--danger)}
.voice-speak-btn{display:inline-flex;align-items:center;justify-content:center;min-height:30px;padding:0 10px;margin-top:12px;border:1px solid var(--line);border-radius:9px;background:var(--panel2);color:var(--muted);font-size:11px;font-weight:700;cursor:pointer;transition:.2s}
.voice-speak-btn:hover{border-color:var(--green);color:var(--green)}
@media(max-width:760px){.profile-menu{left:12px;bottom:82px}.voice-mic-btn{flex-basis:36px;width:36px;height:36px}.voice-status{max-width:105px;font-size:9px}}
`;
document.head.append(extraStyles);

// ==========================================
// MARKDOWN MESSAGE FORMATTING
// ==========================================

function formatMessage(element, content) {
  const safeContent = String(content ?? "");
  if (window.marked && window.DOMPurify) {
    const html = window.marked.parse(safeContent, { breaks:true, gfm:true });
    element.innerHTML = window.DOMPurify.sanitize(html, {
      USE_PROFILES:{ html:true }
    });
  } else {
    element.textContent = safeContent;
  }
}

// ==========================================
// VOICE CHAT — SPEECH TO TEXT
// ==========================================

const voiceStatus = document.createElement("span");
voiceStatus.className = "voice-status";
voiceStatus.setAttribute("aria-live", "polite");
voiceStatus.textContent = "";

const composerBottom = composer.querySelector(".composer-bottom");
const sendButton = $("sendBtn");

if (composerBottom) {
  const hint = composerBottom.querySelector(".hint");
  if (hint) hint.insertAdjacentElement("afterend", voiceStatus);
  else composerBottom.prepend(voiceStatus);
}

const micButton = document.createElement("button");
micButton.type = "button";
micButton.className = "voice-mic-btn";
micButton.textContent = "🎙";
micButton.title = "Speak to RameezGPT";
micButton.setAttribute("aria-label", "Start voice input");

if (composerBottom && sendButton) {
  composerBottom.insertBefore(micButton, sendButton);
}

function setVoiceStatus(message, error = false) {
  voiceStatus.textContent = message;
  voiceStatus.classList.toggle("error", error);
}

function setMicState(active) {
  isListening = active;
  micButton.classList.toggle("recording", active);
  micButton.textContent = active ? "■" : "🎙";
  micButton.title = active ? "Stop recording" : "Speak to RameezGPT";
  micButton.setAttribute(
    "aria-label",
    active ? "Stop voice recording" : "Start voice input"
  );
}

function updateVoiceText(interim = "") {
  const spoken = (finalTranscript + interim).trim();
  promptBox.value = [speechBaseText.trim(), spoken]
    .filter(Boolean)
    .join(" ");
  promptBox.dispatchEvent(new Event("input", { bubbles:true }));
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 160) + "px";
}

function stopVoiceInput() {
  if (recognition && isListening) {
    recognition.stop();
  }
}

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "hi-IN";
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    setMicState(true);
    setVoiceStatus("Listening... Speak now");
  };

  recognition.onresult = event => {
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
      "network":"Voice recognition ke liye internet check karo."
    };

    setVoiceStatus(
      errors[event.error] || "Voice input mein problem aayi.",
      true
    );
  };

  recognition.onend = () => {
    setMicState(false);

    if (finalTranscript.trim()) {
      updateVoiceText();
      setVoiceStatus("Voice text added. Ab Send dabao.");
    } else if (!voiceStatus.classList.contains("error")) {
      setVoiceStatus("");
    }

    finalTranscript = "";
  };

  micButton.addEventListener("click", () => {
    if (isListening) {
      stopVoiceInput();
      return;
    }

    speechBaseText = promptBox.value;
    finalTranscript = "";
    setVoiceStatus("");

    try {
      recognition.start();
    } catch (error) {
      setVoiceStatus("Mic dobara start karne se pehle ruk jao.", true);
    }
  });
} else {
  micButton.addEventListener("click", () => {
    setVoiceStatus(
      "Voice input supported nahi hai. Chrome browser try karo.",
      true
    );
  });
}

// ==========================================
// VOICE CHAT — AI RESPONSE PLAYBACK
// ==========================================

function stopSpeaking() {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  document.querySelectorAll(".voice-speak-btn").forEach(button => {
    button.textContent = "🔊 Listen";
    button.classList.remove("speaking");
  });
}

function addSpeakButton(content, messageText) {
  if (!("speechSynthesis" in window)) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "voice-speak-btn";
  button.textContent = "🔊 Listen";
  button.title = "Listen to AI response";

  button.onclick = () => {
    if (button.classList.contains("speaking")) {
      stopSpeaking();
      return;
    }

    stopSpeaking();

    const text = String(content || "").trim();
    if (!text) return;

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "hi-IN";
    utterance.rate = 1;
    utterance.pitch = 1;

    utterance.onstart = () => {
      button.textContent = "⏹ Stop";
      button.classList.add("speaking");
    };

    utterance.onend = () => {
      button.textContent = "🔊 Listen";
      button.classList.remove("speaking");
    };

    utterance.onerror = () => {
      button.textContent = "🔊 Listen";
      button.classList.remove("speaking");
    };

    window.speechSynthesis.speak(utterance);
  };

  messageText.append(button);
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
  $("authPassword").autocomplete = signup ? "new-password" : "current-password";
  $("authModeToggle").textContent = signup
    ? "Already have an account? Sign In"
    : "Don't have an account? Sign Up";
}

$("authModeToggle").onclick = () => {
  setAuthMode(authMode === "signin" ? "signup" : "signin");
};

// EMAIL SIGN UP AND LOGIN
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
          "Account created! Check your email and verify your account. Then sign in.";
      }
    } else {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await initializeUser(data.user);
    }
  } catch (error) {
    $("authMessage").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = authMode === "signup" ? "Create Account" : "Sign In";
  }
});

// GOOGLE LOGIN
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
    button.textContent = "Continue with Google";
  }
});

// ==========================================
// APPEARANCE THEME
// ==========================================

function applyTheme(theme, save = true) {
  const selectedTheme = theme === "light" ? "light" : "dark";
  const isLight = selectedTheme === "light";

  document.documentElement.classList.toggle("light-theme", isLight);
  document.body.classList.toggle("light-theme", isLight);

  if (save && currentUser) {
    localStorage.setItem(`rameez-theme-${currentUser.id}`, selectedTheme);
  }

  return selectedTheme;
}

function applySavedTheme() {
  if (!currentUser) return;
  const savedTheme = localStorage.getItem(`rameez-theme-${currentUser.id}`) || "dark";
  applyTheme(savedTheme, false);
}

// ==========================================
// USER ACCOUNT AND CHAT DATABASE
// ==========================================

async function initializeUser(user) {
  if (!user) return;

  currentUser = user;
  applySavedTheme();
  showApp();

  $("profileName").textContent =
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "User";
  $("profileEmail").textContent = user.email || "";

  if (initializedUserId === user.id) return;
  initializedUserId = user.id;

  gallery = JSON.parse(localStorage.getItem(`rameez-gallery-${user.id}`) || "[]");

  try {
    const { data, error } = await sb
      .from("chats")
      .select("id,title,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending:true });

    if (error) throw error;

    chats = (data || []).map(chat => ({
      id:chat.id,
      title:chat.title,
      messages:[]
    }));

    for (const chat of chats) {
      const result = await sb
        .from("messages")
        .select("id,role,content,created_at")
        .eq("chat_id", chat.id)
        .order("created_at", { ascending:true });

      if (result.error) throw result.error;
      chat.messages = result.data || [];
    }

    renderHistory();

    if (chats.length) loadChat(chats[chats.length - 1].id);
    else newChat();
  } catch (error) {
    alert("Chat loading error: " + error.message);
  }
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    stopSpeaking();
    stopVoiceInput();
    currentUser = null;
    initializedUserId = null;
    chats = [];
    gallery = [];
    currentId = null;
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
preview.style.cssText = "display:none;padding:8px;font-size:13px;color:#cbd5df;";

if (composerBottom) {
  composerBottom.insertBefore(attachBtn, composerBottom.querySelector("#sendBtn"));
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
  if (!currentUser) return;

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 500 / Math.max(img.width, img.height));
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);

    gallery.unshift({
      id:String(Date.now()),
      name,
      image:canvas.toDataURL("image/jpeg", 0.55),
      date:new Date().toLocaleDateString()
    });
    gallery = gallery.slice(0, 12);

    try {
      localStorage.setItem(`rameez-gallery-${currentUser.id}`, JSON.stringify(gallery));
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
// CHAT HISTORY + THREE DOT MENU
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
    (chat.title || "New conversation").toLowerCase().includes(filter.toLowerCase())
  );

  if (!filtered.length) {
    const empty = document.createElement("p");
    empty.textContent = filter ? "No matching chats" : "No chats yet";
    empty.style.cssText = "font-size:12px;color:#718493;padding:8px;";
    historyEl.append(empty);
    return;
  }

  filtered.forEach(chat => {
    const row = document.createElement("div");
    row.className = "history-row";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "history-item" + (chat.id === currentId ? " active" : "");
    button.textContent = chat.title || "New conversation";
    button.title = chat.title || "New conversation";
    button.onclick = () => loadChat(chat.id);

    const more = document.createElement("button");
    more.type = "button";
    more.className = "chat-more";
    more.textContent = "⋯";
    more.title = "Chat options";
    more.setAttribute("aria-label", "Chat options");

    more.onclick = event => {
      event.stopPropagation();
      const existing = row.querySelector(".chat-context-menu");
      closeChatMenus();
      if (existing) return;

      const menu = document.createElement("div");
      menu.className = "chat-context-menu";

      const rename = document.createElement("button");
      rename.type = "button";
      rename.textContent = "✎  Rename";
      rename.onclick = event => {
        event.stopPropagation();
        closeChatMenus();
        renameChat(chat.id);
      };

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-chat";
      remove.textContent = "⌫  Delete";
      remove.onclick = event => {
        event.stopPropagation();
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
  if (!chat) return;

  const newTitle = prompt("Enter a new chat name:", chat.title || "");
  if (newTitle === null) return;

  const cleanTitle = newTitle.trim();
  if (!cleanTitle) {
    alert("Chat name cannot be empty.");
    return;
  }

  try {
    const { error } = await sb.from("chats")
      .update({ title:cleanTitle })
      .eq("id", id)
      .eq("user_id", currentUser.id);
    if (error) throw error;

    chat.title = cleanTitle;
    renderHistory($("chatSearch").value);
  } catch (error) {
    alert("Could not rename chat: " + error.message);
  }
}

async function deleteChat(id) {
  const chat = chats.find(item => item.id === id);
  if (!chat) return;

  const confirmed = confirm(
    `Delete "${chat.title || "this chat"}"?\n\nThis will permanently delete its messages too.`
  );
  if (!confirmed) return;

  try {
    const messagesResult = await sb.from("messages").delete().eq("chat_id", id);
    if (messagesResult.error) throw messagesResult.error;

    const chatResult = await sb.from("chats").delete()
      .eq("id", id).eq("user_id", currentUser.id);
    if (chatResult.error) throw chatResult.error;

    chats = chats.filter(item => item.id !== id);

    if (currentId === id) {
      currentId = null;
      if (chats.length) loadChat(chats[chats.length - 1].id);
      else newChat();
    }
    renderHistory($("chatSearch").value);
  } catch (error) {
    alert("Could not delete chat: " + error.message +
      "\n\nCheck your Supabase delete permissions.");
  }
}

// ==========================================
// MESSAGE DISPLAY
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
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = "Uploaded photo";
    img.style.cssText =
      "display:block;max-width:220px;max-height:220px;object-fit:contain;border-radius:12px;margin-bottom:8px;";
    text.append(img);
  }

  const messageText = document.createElement("div");
  messageText.className = "formatted-message";

  if (extraClass === "typing") messageText.textContent = content;
  else formatMessage(messageText, content);

  text.append(messageText);

  if (role === "assistant" && extraClass !== "typing") {
    addSpeakButton(content, text);
  }

  row.append(avatar, text);
  messagesEl.append(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return row;
}

function renderMessages() {
  const chat = currentChat();
  messagesEl.innerHTML = "";
  const hasMessages = chat && chat.messages.length;
  welcome.style.display = hasMessages ? "none" : "block";
  if (!hasMessages) return;
  chat.messages.forEach(message => addMessage(message.role, message.content));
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
  promptBox.value = "";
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
// SAVE CHAT AND MESSAGES
// ==========================================

async function ensureChat(firstText) {
  if (!currentChat()) {
    const { data, error } = await sb.from("chats")
      .insert({
        user_id:currentUser.id,
        title:firstText.slice(0, 34) || "Photo conversation"
      })
      .select("id,title")
      .single();

    if (error) throw error;

    chats.push({ id:data.id, title:data.title, messages:[] });
    currentId = data.id;
  }
  return currentChat();
}

async function saveMessage(chatId, role, content) {
  const { error } = await sb.from("messages")
    .insert({ chat_id:chatId, role, content });
  if (error) throw error;
}

// ==========================================
// SEND MESSAGE TO AI
// ==========================================

async function sendMessage(text) {
  const clean = text.trim();
  if ((!clean && !selectedImage) || busy || !currentUser) return;

  stopVoiceInput();

  const imageToSend = selectedImage;
  const messageText = clean || "Please describe this photo.";

  busy = true;
  $("sendBtn").disabled = true;
  let typing = null;

  try {
    const chat = await ensureChat(messageText);

    if (imageToSend) saveGalleryImage(imageToSend.dataUrl, imageToSend.name);

    chat.messages.push({ role:"user", content:messageText });
    addMessage("user", messageText, "", imageToSend ? imageToSend.dataUrl : null);

    promptBox.value = "";
    promptBox.style.height = "auto";
    clearImage();
    welcome.style.display = "none";

    await saveMessage(chat.id, "user", messageText);
    typing = addMessage("assistant", "Thinking…", "typing");
    renderHistory();

    const body = {
      messages:chat.messages.slice(-20).map(message => ({
        role:message.role,
        content:message.content
      }))
    };

    if (imageToSend) {
      body.image = {
        mimeType:imageToSend.mimeType,
        data:imageToSend.dataUrl.split(",")[1]
      };
    }

    const response = await fetch("/api/chat", {
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify(body)
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "AI request failed.");

    typing.remove();
    typing = null;

    chat.messages.push({ role:"assistant", content:data.reply });
    addMessage("assistant", data.reply);
    await saveMessage(chat.id, "assistant", data.reply);
  } catch (error) {
    if (typing) typing.remove();
    addMessage("assistant", "Error: " + error.message);
  } finally {
    busy = false;
    $("sendBtn").disabled = false;
    renderHistory();
  }
}

// ==========================================
// CONTENT PANELS
// ==========================================

const panel = document.createElement("div");
panel.id = "contentPanel";
panel.style.cssText = "display:none;width:100%;padding:20px 0;";

const chatArea = document.querySelector(".chat-area") ||
  document.querySelector("main");
if (chatArea) chatArea.append(panel);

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
    "font-size:13px;color:var(--muted);margin:0 0 24px;";

  const grid = document.createElement("div");
  grid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:14px;";

  if (!gallery.length) {
    const empty = document.createElement("p");
    empty.textContent = "No photos yet. Upload a photo in a chat.";
    empty.style.cssText = "color:var(--muted);padding:25px;grid-column:1/-1;";
    grid.append(empty);
  }

  gallery.forEach(item => {
    const card = document.createElement("div");
    card.style.cssText =
      "background:var(--panel);border:1px solid var(--line);border-radius:13px;overflow:hidden;";

    const img = document.createElement("img");
    img.src = item.image;
    img.alt = item.name;
    img.style.cssText =
      "width:100%;height:130px;object-fit:cover;display:block;";

    const details = document.createElement("div");
    details.style.cssText = "padding:10px;font-size:11px;color:var(--text);";

    const name = document.createElement("div");
    name.textContent = item.name;

    const date = document.createElement("div");
    date.textContent = item.date;
    date.style.cssText = "color:var(--muted);margin-top:5px;";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.style.cssText =
      "margin-top:9px;border:0;background:transparent;color:#ff9292;cursor:pointer;";

    remove.onclick = () => {
      gallery = gallery.filter(photo => photo.id !== item.id);
      localStorage.setItem(`rameez-gallery-${currentUser.id}`, JSON.stringify(gallery));
      renderPanel(type);
    };

    details.append(name, date, remove);
    card.append(img, details);
    grid.append(card);
  });

  panel.append(back, heading, description, grid);
}

// ==========================================
// APPEARANCE SETTINGS PAGE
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
  savedMessage.textContent = "✓ Your preference is saved automatically.";

  function updateButtons() {
    const isLight = document.documentElement.classList.contains("light-theme");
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
// PROFILE DROPDOWN MENU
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
  button.textContent = `${icon}  ${label}`;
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
      "RameezGPT Help\n\n• Type a message to chat with AI.\n• Use the microphone to speak your message.\n• Press Listen below an AI response to hear it.\n• Use the attachment icon to upload a photo.\n• Use the three dots beside a chat to rename or delete it.\n• Your chats are saved to your account.\n• Change Dark or Light Mode in Settings."
    );
  });

  const divider = document.createElement("div");
  divider.className = "profile-menu-divider";
  profileMenu.append(divider);

  addProfileMenuItem(profileMenu, "Log out", "↪", logoutUser, "menu-logout");
  document.body.append(profileMenu);
}

async function logoutUser() {
  stopSpeaking();
  stopVoiceInput();
  const { error } = await sb.auth.signOut();
  if (error) alert("Could not sign out: " + error.message);
}

// Make existing profile row clickable
const profileRow = document.querySelector(".sidebar-bottom > div");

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

// Close menus on outside click or Escape
document.addEventListener("click", event => {
  if (
    profileMenu &&
    !profileMenu.contains(event.target) &&
    !profileRow?.contains(event.target)
  ) closeProfileMenu();

  if (
    !event.target.closest(".history-row") &&
    !event.target.closest(".chat-context-menu")
  ) closeChatMenus();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeProfileMenu();
    closeChatMenus();
    stopSpeaking();
    stopVoiceInput();
  }
});

// ==========================================
// NAVIGATION AND SIDEBAR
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
  stopVoiceInput();
  if (currentPanel !== "chat") showChat();
  sendMessage(promptBox.value);
});

promptBox.addEventListener("input", () => {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 160) + "px";
});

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

// ==========================================
// LOGOUT BUTTON
// ==========================================

$("logoutBtn").onclick = logoutUser;

// ==========================================
// RESTORE LOGIN SESSION
// ==========================================

async function startApp() {
  showAuth("Checking your account...");

  try {
    const { data, error } = await sb.auth.getSession();
    if (error) throw error;

    if (data.session?.user) await initializeUser(data.session.user);
    else showAuth();
  } catch (error) {
    showAuth("Login error: " + error.message);
  }
}

setAuthMode("signin");
startApp();
