
const $ = (id) => document.getElementById(id);
const promptBox = $("prompt");
const messagesEl = $("messages");
const welcome = $("welcome");
const historyEl = $("history");

let chats = JSON.parse(localStorage.getItem("myai-chats") || "[]");
let currentId = null;
let busy = false;
let selectedImage = null;

// Photo upload button with a professional image icon
const composer = $("chatForm");
const attachBtn = document.createElement("button");
attachBtn.type = "button";
attachBtn.className = "icon-btn attach-btn";
attachBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';
attachBtn.title = "Attach a photo";
attachBtn.setAttribute("aria-label", "Attach a photo");

const fileInput = document.createElement("input");
fileInput.type = "file";
fileInput.accept = "image/jpeg,image/png,image/webp";
fileInput.hidden = true;

const preview = document.createElement("div");
preview.style.cssText = "display:none;padding:8px;font-size:13px;color:#cbd5df;";

const composerBottom = composer.querySelector(".composer-bottom");
composerBottom.insertBefore(attachBtn, composerBottom.querySelector("#sendBtn"));
composer.append(fileInput);
composer.insertBefore(preview, composerBottom);

attachBtn.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    alert("Please choose a JPG, PNG or WebP photo.");
    fileInput.value = "";
    return;
  }

  if (file.size > 7 * 1024 * 1024) {
    alert("Photo must be smaller than 7 MB.");
    fileInput.value = "";
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    selectedImage = {
      mimeType: file.type,
      dataUrl: reader.result
    };

    preview.innerHTML = "";
    preview.style.display = "block";

    const label = document.createElement("span");
    label.textContent = "📷 " + file.name + " ";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "✕ Remove";
    remove.onclick = clearImage;

    preview.append(label, remove);
  };

  reader.readAsDataURL(file);
});

function clearImage() {
  selectedImage = null;
  fileInput.value = "";
  preview.innerHTML = "";
  preview.style.display = "none";
}

function save() {
  localStorage.setItem("myai-chats", JSON.stringify(chats));
}

function currentChat() {
  return chats.find(c => c.id === currentId);
}

function renderHistory() {
  historyEl.innerHTML = "";
  chats.slice().reverse().forEach(chat => {
    const button = document.createElement("button");
    button.className = "history-item" + (chat.id === currentId ? " active" : "");
    button.textContent = chat.title || "New conversation";
    button.onclick = () => loadChat(chat.id);
    historyEl.append(button);
  });
}

function renderMessages() {
  const chat = currentChat();
  messagesEl.innerHTML = "";
  const hasMessages = chat && chat.messages.length;
  welcome.style.display = hasMessages ? "none" : "block";
  if (!hasMessages) return;
  chat.messages.forEach(m => addMessage(m.role, m.content));
}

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
    img.style.cssText = "display:block;max-width:220px;max-height:220px;object-fit:contain;border-radius:12px;margin-bottom:8px;";
    text.append(img);
  }

  const messageText = document.createElement("div");
  messageText.textContent = content;
  text.append(messageText);

  row.append(avatar, text);
  messagesEl.append(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  $("chatArea").scrollTop = $("chatArea").scrollHeight;
  return row;
}

function newChat() {
  currentId = null;
  messagesEl.innerHTML = "";
  welcome.style.display = "block";
  promptBox.value = "";
  clearImage();
  renderHistory();
  closeSidebar();
  promptBox.focus();
}

function loadChat(id) {
  currentId = id;
  renderMessages();
  renderHistory();
  closeSidebar();
}

function ensureChat(firstText) {
  if (!currentChat()) {
    currentId = String(Date.now());
    chats.push({
      id: currentId,
      title: firstText.slice(0, 34) || "Photo conversation",
      messages: []
    });
  }
  return currentChat();
}

async function sendMessage(text) {
  const clean = text.trim();
  if ((!clean && !selectedImage) || busy) return;

  const imageToSend = selectedImage;
  const messageText = clean || "Please describe this photo.";
  const chat = ensureChat(messageText);

  chat.messages.push({ role: "user", content: messageText });
  welcome.style.display = "none";

  addMessage(
    "user",
    messageText,
    "",
    imageToSend ? imageToSend.dataUrl : null
  );

  promptBox.value = "";
  promptBox.style.height = "auto";
  clearImage();

  busy = true;
  $("sendBtn").disabled = true;

  const typing = addMessage("assistant", "Thinking…", "typing");
  save();
  renderHistory();

  try {
    const body = {
      messages: chat.messages.slice(-20)
    };

    if (imageToSend) {
      body.image = {
        mimeType: imageToSend.mimeType,
        data: imageToSend.dataUrl.split(",")[1]
      };
    }

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Something went wrong.");

    typing.remove();
    chat.messages.push({ role: "assistant", content: data.reply });
    addMessage("assistant", data.reply);
  } catch (err) {
    typing.remove();
    const errorText = err.message.includes("Failed to fetch")
      ? "I can't reach the server. Make sure the website server is running."
      : err.message;
    addMessage("assistant", errorText);
  } finally {
    busy = false;
    $("sendBtn").disabled = false;
    promptBox.focus();
    save();
    renderHistory();
  }
}

$("chatForm").addEventListener("submit", e => {
  e.preventDefault();
  sendMessage(promptBox.value);
});

promptBox.addEventListener("input", () => {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 160) + "px";
});

promptBox.addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("chatForm").requestSubmit();
  }
});

$("newChat").onclick = newChat;
$("clearChat").onclick = newChat;

document.querySelectorAll(".suggestion").forEach(b =>
  b.addEventListener("click", () => sendMessage(b.dataset.prompt))
);

function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("scrim").classList.remove("show");
}

$("openSidebar").onclick = () => {
  $("sidebar").classList.add("open");
  $("scrim").classList.add("show");
};

$("closeSidebar").onclick = closeSidebar;
$("scrim").onclick = closeSidebar;

renderHistory();
if (chats.length) loadChat(chats[chats.length - 1].id);
