
// ==========================================
// RAMEEZGPT - COMPLETE APP.JS
// KEYBOARD AUTO-OPEN FIXED
// ==========================================

// SUPABASE CONNECTION
const SUPABASE_URL = "https://jfvycghnegjlxwpuplji.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_uxyv2qSy9E_11OgE4Jh1dQ_5MNqpZsy";

const sb = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);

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

// ==========================================
// MARKDOWN MESSAGE FORMATTING
// ==========================================

function formatMessage(element, content) {
  const safeContent = String(content ?? "");

  if (window.marked && window.DOMPurify) {
    const html = window.marked.parse(safeContent, {
      breaks: true,
      gfm: true
    });

    element.innerHTML = window.DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true }
    });
  } else {
    element.textContent = safeContent;
  }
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

  $("authSubmit").textContent = signup
    ? "Create Account"
    : "Sign In";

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
        options: {
          emailRedirectTo: window.location.origin
        }
      });

      if (error) throw error;

      if (data.session) {
        await initializeUser(data.session.user);
      } else {
        $("authMessage").textContent =
          "Account created! Check your email and verify your account. Then sign in.";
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

// GOOGLE LOGIN
$("googleLoginBtn").addEventListener("click", async () => {
  const button = $("googleLoginBtn");

  button.disabled = true;
  button.textContent = "Connecting to Google...";
  $("authMessage").textContent = "";

  try {
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin
      }
    });

    if (error) throw error;
  } catch (error) {
    $("authMessage").textContent =
      "Google login error: " + error.message;

    button.disabled = false;
    button.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 48 48">
        <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.7c3.9-3.6 6-8.8 6-15z"/>
        <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.7-5.1c-1.8 1.2-4 1.9-6.8 1.9-5.2 0-9.6-3.5-11.2-8.2H5.9v5.3A20 20 0 0 0 24 44z"/>
        <path fill="#FBBC05" d="M12.8 27.8a12 12 0 0 1 0-7.6v-5.3H5.9a20 20 0 0 0 0 18.2z"/>
        <path fill="#EA4335" d="M24 12.1c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6.2 29.5 4 24 4A20 20 0 0 0 5.9 14.9l6.9 5.3c1.6-4.7 6-8.1 11.2-8.1z"/>
      </svg>
      Continue with Google
    `;
  }
});

// ==========================================
// USER ACCOUNT AND CHAT DATABASE
// ==========================================

async function initializeUser(user) {
  if (!user) return;

  currentUser = user;
  showApp();

  $("profileName").textContent =
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "User";

  $("profileEmail").textContent = user.email || "";

  if (initializedUserId === user.id) return;
  initializedUserId = user.id;

  gallery = JSON.parse(
    localStorage.getItem(`rameez-gallery-${user.id}`) || "[]"
  );

  try {
    const { data, error } = await sb
      .from("chats")
      .select("id,title,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });

    if (error) throw error;

    chats = (data || []).map(chat => ({
      id: chat.id,
      title: chat.title,
      messages: []
    }));

    for (const chat of chats) {
      const result = await sb
        .from("messages")
        .select("id,role,content,created_at")
        .eq("chat_id", chat.id)
        .order("created_at", { ascending: true });

      if (result.error) throw result.error;

      chat.messages = result.data || [];
    }

    renderHistory();

    if (chats.length) {
      loadChat(chats[chats.length - 1].id);
    } else {
      newChat();
    }
  } catch (error) {
    alert("Chat loading error: " + error.message);
  }
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    currentUser = null;
    initializedUserId = null;
    chats = [];
    gallery = [];
    currentId = null;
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
<svg width="20" height="20" viewBox="0 0 24 24"
fill="none" stroke="currentColor" stroke-width="1.8"
stroke-linecap="round" stroke-linejoin="round">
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
  "display:none;padding:8px;font-size:13px;color:#cbd5df;";

const composerBottom = composer.querySelector(".composer-bottom");

if (composerBottom) {
  composerBottom.insertBefore(
    attachBtn,
    composerBottom.querySelector("#sendBtn")
  );
}

composer.append(fileInput);
composer.insertBefore(preview, composerBottom);

attachBtn.onclick = () => fileInput.click();

fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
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
      mimeType: file.type,
      dataUrl: reader.result,
      name: file.name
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

    canvas.getContext("2d").drawImage(
      img, 0, 0, canvas.width, canvas.height
    );

    gallery.unshift({
      id: String(Date.now()),
      name,
      image: canvas.toDataURL("image/jpeg", 0.55),
      date: new Date().toLocaleDateString()
    });

    gallery = gallery.slice(0, 12);

    try {
      localStorage.setItem(
        `rameez-gallery-${currentUser.id}`,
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
      "font-size:12px;color:#718493;padding:8px;";
    historyEl.append(empty);
    return;
  }

  filtered.forEach(chat => {
    const button = document.createElement("button");
    button.className =
      "history-item" + (chat.id === currentId ? " active" : "");

    button.textContent = chat.title || "New conversation";
    button.onclick = () => loadChat(chat.id);

    historyEl.append(button);
  });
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

  if (extraClass === "typing") {
    messageText.textContent = content;
  } else {
    formatMessage(messageText, content);
  }

  text.append(messageText);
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

  chat.messages.forEach(message => {
    addMessage(message.role, message.content);
  });
}

function showChat() {
  currentPanel = "chat";
  panel.style.display = "none";
  messagesEl.style.display = "flex";
  composer.style.display = "block";
  renderMessages();
}

function newChat() {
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

  // Do not automatically open the mobile keyboard.
}

function loadChat(id) {
  currentId = id;
  showChat();
  renderHistory();
  closeSidebar();
}

// ==========================================
// SAVE CHAT AND MESSAGES
// ==========================================

async function ensureChat(firstText) {
  if (!currentChat()) {
    const { data, error } = await sb
      .from("chats")
      .insert({
        user_id: currentUser.id,
        title: firstText.slice(0, 34) || "Photo conversation"
      })
      .select("id,title")
      .single();

    if (error) throw error;

    chats.push({
      id: data.id,
      title: data.title,
      messages: []
    });

    currentId = data.id;
  }

  return currentChat();
}

async function saveMessage(chatId, role, content) {
  const { error } = await sb
    .from("messages")
    .insert({
      chat_id: chatId,
      role,
      content
    });

  if (error) throw error;
}

// ==========================================
// SEND MESSAGE TO AI
// ==========================================

async function sendMessage(text) {
  const clean = text.trim();

  if ((!clean && !selectedImage) || busy || !currentUser) return;

  const imageToSend = selectedImage;
  const messageText = clean || "Please describe this photo.";

  busy = true;
  $("sendBtn").disabled = true;

  let typing = null;

  try {
    const chat = await ensureChat(messageText);

    if (imageToSend) {
      saveGalleryImage(imageToSend.dataUrl, imageToSend.name);
    }

    chat.messages.push({
      role: "user",
      content: messageText
    });

    addMessage(
      "user",
      messageText,
      "",
      imageToSend ? imageToSend.dataUrl : null
    );

    promptBox.value = "";
    promptBox.style.height = "auto";
    clearImage();

    welcome.style.display = "none";

    await saveMessage(chat.id, "user", messageText);

    typing = addMessage("assistant", "Thinking…", "typing");

    renderHistory();

    const body = {
      messages: chat.messages.slice(-20).map(message => ({
        role: message.role,
        content: message.content
      }))
    };

    if (imageToSend) {
      body.image = {
        mimeType: imageToSend.mimeType,
        data: imageToSend.dataUrl.split(",")[1]
      };
    }

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "AI request failed.");
    }

    typing.remove();
    typing = null;

    chat.messages.push({
      role: "assistant",
      content: data.reply
    });

    addMessage("assistant", data.reply);

    await saveMessage(chat.id, "assistant", data.reply);

  } catch (error) {
    if (typing) typing.remove();

    addMessage("assistant", "Error: " + error.message);

  } finally {
    busy = false;
    $("sendBtn").disabled = false;

    // IMPORTANT:
    // Do not call promptBox.focus() here.
    // This prevents the Android keyboard from opening
    // automatically after the AI reply.

    renderHistory();
  }
}

// ==========================================
// IMAGES AND LIBRARY PANELS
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
  heading.textContent =
    type === "images" ? "Your Images" : "Your Library";

  heading.style.cssText =
    "font-size:26px;font-weight:800;margin:0 0 8px;color:#f3f8fb;";

  const description = document.createElement("p");
  description.textContent = "Your saved photo collection.";
  description.style.cssText =
    "font-size:13px;color:#8b9aa8;margin:0 0 24px;";

  const grid = document.createElement("div");
  grid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:14px;";

  if (!gallery.length) {
    const empty = document.createElement("p");
    empty.textContent = "No photos yet. Upload a photo in a chat.";
    empty.style.cssText =
      "color:#8b9aa8;padding:25px;grid-column:1/-1;";
    grid.append(empty);
  }

  gallery.forEach(item => {
    const card = document.createElement("div");
    card.style.cssText =
      "background:#101a22;border:1px solid #20313d;border-radius:13px;overflow:hidden;";

    const img = document.createElement("img");
    img.src = item.image;
    img.alt = item.name;
    img.style.cssText =
      "width:100%;height:130px;object-fit:cover;display:block;";

    const details = document.createElement("div");
    details.style.cssText =
      "padding:10px;font-size:11px;color:#cbd5df;";

    const name = document.createElement("div");
    name.textContent = item.name;

    const date = document.createElement("div");
    date.textContent = item.date;
    date.style.cssText = "color:#718493;margin-top:5px;";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.style.cssText =
      "margin-top:9px;border:0;background:transparent;color:#ff9292;cursor:pointer;";

    remove.onclick = () => {
      gallery = gallery.filter(photo => photo.id !== item.id);

      localStorage.setItem(
        `rameez-gallery-${currentUser.id}`,
        JSON.stringify(gallery)
      );

      renderPanel(type);
    };

    details.append(name, date, remove);
    card.append(img, details);
    grid.append(card);
  });

  panel.append(back, heading, description, grid);
}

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

  if (currentPanel !== "chat") showChat();

  sendMessage(promptBox.value);
});

promptBox.addEventListener("input", () => {
  promptBox.style.height = "auto";
  promptBox.style.height =
    Math.min(promptBox.scrollHeight, 160) + "px";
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
// LOGOUT
// ==========================================

$("logoutBtn").onclick = async () => {
  const { error } = await sb.auth.signOut();

  if (error) {
    alert("Could not sign out: " + error.message);
  }
};

// ==========================================
// RESTORE LOGIN SESSION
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
