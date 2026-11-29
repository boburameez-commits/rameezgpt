const $ = (id) => document.getElementById(id);
const promptBox = $("prompt");
const messagesEl = $("messages");
const welcome = $("welcome");
const historyEl = $("history");
let chats = JSON.parse(localStorage.getItem("myai-chats") || "[]");
let currentId = null;
let busy = false;

function save() { localStorage.setItem("myai-chats", JSON.stringify(chats)); }
function currentChat() { return chats.find(c => c.id === currentId); }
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
function addMessage(role, content, extraClass = "") {
  const row = document.createElement("div");
  row.className = `message ${role} ${extraClass}`;
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.textContent = role === "user" ? "YOU" : "✳";
  const text = document.createElement("div");
  text.className = "message-content";
  text.textContent = content;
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
    chats.push({ id: currentId, title: firstText.slice(0, 34), messages: [] });
  }
  return currentChat();
}
async function sendMessage(text) {
  const clean = text.trim();
  if (!clean || busy) return;
  const chat = ensureChat(clean);
  chat.messages.push({ role: "user", content: clean });
  welcome.style.display = "none";
  addMessage("user", clean);
  promptBox.value = "";
  promptBox.style.height = "auto";
  busy = true;
  $("sendBtn").disabled = true;
  const typing = addMessage("assistant", "Thinking…", "typing");
  save(); renderHistory();

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: chat.messages.slice(-20) })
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
    save(); renderHistory();
  }
}
$("chatForm").addEventListener("submit", e => { e.preventDefault(); sendMessage(promptBox.value); });
promptBox.addEventListener("input", () => {
  promptBox.style.height = "auto";
  promptBox.style.height = Math.min(promptBox.scrollHeight, 160) + "px";
});
promptBox.addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("chatForm").requestSubmit(); }
});
$("newChat").onclick = newChat;
$("clearChat").onclick = newChat;
document.querySelectorAll(".suggestion").forEach(b => b.addEventListener("click", () => sendMessage(b.dataset.prompt)));
function closeSidebar() { $("sidebar").classList.remove("open"); $("scrim").classList.remove("show"); }
$("openSidebar").onclick = () => { $("sidebar").classList.add("open"); $("scrim").classList.add("show"); };
$("closeSidebar").onclick = closeSidebar;
$("scrim").onclick = closeSidebar;
renderHistory();
if (chats.length) loadChat(chats[chats.length - 1].id);