
const $ = (id) => document.getElementById(id);
const promptBox = $("prompt");
const messagesEl = $("messages");
const welcome = $("welcome");
const historyEl = $("history");

let chats = JSON.parse(localStorage.getItem("myai-chats") || "[]");
let gallery = JSON.parse(localStorage.getItem("rameez-gallery") || "[]");
let currentId = null;
let busy = false;
let selectedImage = null;
let currentPanel = "chat";

const composer = $("chatForm");
const chatArea = $("chatArea");

const attachBtn = document.createElement("button");
attachBtn.type = "button";
attachBtn.className = "icon-btn attach-btn";
attachBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';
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

const panel = document.createElement("div");
panel.id = "contentPanel";
panel.style.cssText = "display:none;width:100%;padding:20px 0;";
chatArea.append(panel);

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
      dataUrl: reader.result,
      name: file.name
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

function saveGalleryImage(imageData, name) {
  const img = new Image();

  img.onload = () => {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 500 / Math.max(img.width, img.height));

    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);

    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const thumbnail = canvas.toDataURL("image/jpeg", 0.55);

    gallery.unshift({
      id: String(Date.now()),
      name: name,
      image: thumbnail,
      date: new Date().toLocaleDateString()
    });

    gallery = gallery.slice(0, 12);

    try {
      localStorage.setItem("rameez-gallery", JSON.stringify(gallery));
    } catch (error) {
      gallery.pop();
      alert("Gallery storage is full. Remove some old images.");
    }

    if (currentPanel === "images" || currentPanel === "library") {
      renderPanel(currentPanel);
    }
  };

  img.src = imageData;
}

function currentChat() {
  return chats.find(c => c.id === currentId);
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
  chatArea.scrollTop = chatArea.scrollHeight;

  return row;
}

function showChat() {
  currentPanel = "chat";
  panel.style.display = "none";
  welcome.style.display = currentChat()?.messages.length ? "none" : "block";
  messagesEl.style.display = "flex";
  composer.style.display = "block";
  renderMessages();
}

function renderPanel(type) {
  currentPanel = type;
  welcome.style.display = "none";
  messagesEl.style.display = "none";
  composer.style.display = "none";
  panel.style.display = "block";
  panel.innerHTML = "";

  const heading = document.createElement("h2");
  heading.textContent = type === "images" ? "Your Images" : "Your Library";
  heading.style.cssText = "font:800 28px 'Plus Jakarta Sans';margin:0 0 8px;color:#f3f8fb;";

  const description = document.createElement("p");
  description.textContent = type === "images"
    ? "Your uploaded photo collection."
    : "Your saved photo collection.";
  description.style.cssText = "font-size:13px;color:#8b9aa8;margin:0 0 24px;";

  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:14px;";

  if (!gallery.length) {
    const empty = document.createElement("div");
    empty.style.cssText = "padding:35px 15px;border:1px solid #20313d;border-radius:15px;color:#8b9aa8;text-align:center;grid-column:1/-1;";
    empty.innerHTML = '<div style="font-size:32px;margin-bottom:12px">▧</div><strong style="color:#f3f8fb">Nothing here yet</strong><p style="font-size:12px">Upload a photo in a chat and it will appear here.</p>';
    grid.append(empty);
  } else {
    gallery.forEach(item => {
      const card = document.createElement("div");
      card.style.cssText = "background:#101a22;border:1px solid #20313d;border-radius:13px;overflow:hidden;";

      const img = document.createElement("img");
      img.src = item.image;
      img.alt = item.name;
      img.style.cssText = "width:100%;height:130px;object-fit:cover;display:block;";

      const details = document.createElement("div");
      details.style.cssText = "padding:10px;font-size:11px;color:#cbd5df;";

      const name = document.createElement("div");
      name.textContent = item.name;
      name.style.cssText = "overflow-wrap:anywhere;font-weight:600;";

      const date = document.createElement("div");
      date.textContent = item.date;
      date.style.cssText = "color:#718493;margin-top:5px;";

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.style.cssText = "margin-top:9px;border:0;background:transparent;color:#ff9292;cursor:pointer;font-size:11px;";
      remove.onclick = () => {
        gallery = gallery.filter(g => g.id !== item.id);
        localStorage.setItem("rameez-gallery", JSON.stringify(gallery));
        renderPanel(type);
      };

      details.append(name, date, remove);
      card.append(img, details);
      grid.append(card);
    });
  }

  const back = document.createElement("button");
  back.type = "button";
  back.textContent = "← Back to chat";
  back.className = "top-action";
  back.style.marginBottom = "24px";
  back.onclick = showChat;

  panel.append(back, heading, description, grid);
}

function newChat() {
  currentId = null;
  panel.style.display = "none";
  messagesEl.style.display = "flex";
  composer.style.display = "block";
  currentPanel = "chat";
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
  showChat();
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

  if (imageToSend) {
    saveGalleryImage(imageToSend.dataUrl, imageToSend.name);
  }

  chat.messages.push({ role: "user", content: messageText });
  welcome.style.display = "none";

  addMessage("user", messageText, "", imageToSend ? imageToSend.dataUrl : null);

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
  if (currentPanel !== "chat") showChat();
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

$("chatSearch").addEventListener("input", e => {
  renderHistory(e.target.value);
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
