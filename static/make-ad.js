const savedProductImg = document.getElementById("saved-product-img");
const savedProductBrand = document.getElementById("saved-product-brand");
const savedProductCat = document.getElementById("saved-product-cat");
const savedProductDesc = document.getElementById("saved-product-desc");
const photoStatus = document.getElementById("photo-status");
const replacePhotoInput = document.getElementById("replace-photo-input");
const inspirationListEl = document.getElementById("inspiration-list");

const aspectRatioEl = document.getElementById("aspect-ratio");
const durationEl = document.getElementById("duration-seconds");
const visualStyleEl = document.getElementById("visual-style");
const audioModeEl = document.getElementById("audio-mode");
const resetChatBtn = document.getElementById("reset-chat-btn");

const chatHistoryEl = document.getElementById("make-chat-history");
const tapOptionsEl = document.getElementById("tap-options");
const chatInput = document.getElementById("make-chat-input");
const sendBtn = document.getElementById("make-send-btn");
const approveBtn = document.getElementById("make-approve-btn");
const chatError = document.getElementById("make-chat-error");

const draftCard = document.getElementById("draft-card");
const draftTitle = document.getElementById("draft-title");
const draftModelPill = document.getElementById("draft-model-pill");
const draftBody = document.getElementById("draft-body");
const veoCopyBox = document.getElementById("veo-copy-box");
const veoFinalBlock = document.getElementById("veo-final-block");
const copyVeoBtn = document.getElementById("copy-veo-btn");

let selectedInspirationId = null;
let currentQuestionKey = "";
let currentDraft = null;

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showError(msg) {
  chatError.textContent = msg;
  chatError.classList.remove("hidden");
}

function hideError() {
  chatError.textContent = "";
  chatError.classList.add("hidden");
}

function renderInspiration(ads) {
  inspirationListEl.innerHTML = "";
  if (!ads || ads.length === 0) {
    inspirationListEl.innerHTML = `<div class="meta-text">No analysed ads for ticked brands yet.</div>`;
    return;
  }

  ads.forEach((ad) => {
    const card = document.createElement("div");
    card.className = `insp-card ${ad.id === selectedInspirationId ? "selected" : ""}`;
    const link = ad.video_url || ad.details_link || "";
    const linkHtml = link
      ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener">Watch Video</a>`
      : "";

    card.innerHTML = `
      <div class="insp-head">
        <strong>${escapeHtml(ad.brand || "")}</strong>
        <span class="meta-text">${ad.days_running ?? 0}d running · ${linkHtml}</span>
      </div>
      <div class="analysis-field"><span>Hook:</span> ${escapeHtml(ad.hook || "")}</div>
      <div class="analysis-field"><span>CTA:</span> ${escapeHtml(ad.cta || "")}</div>
      <button type="button" class="secondary small-btn pick-insp-btn">
        ${ad.id === selectedInspirationId ? "Selected as Inspiration" : "Use as Inspiration"}
      </button>
    `;

    card.querySelector(".pick-insp-btn").addEventListener("click", () => {
      selectedInspirationId = ad.id === selectedInspirationId ? null : ad.id;
      renderInspiration(ads);
    });
    inspirationListEl.appendChild(card);
  });
}

function renderSession(session) {
  const history = session.history || [];
  chatHistoryEl.innerHTML = "";
  history.forEach((m) => {
    const div = document.createElement("div");
    div.className = `chat-msg ${m.role === "user" ? "chat-user" : "chat-assistant"}`;
    const badge = m.model_used ? `<span class="pill">${escapeHtml(m.model_used)}</span>` : "";
    div.innerHTML = `<strong>${m.role === "user" ? "You" : "Ad Studio"}</strong>${badge}<div class="chat-body">${escapeHtml(m.content || "")}</div>`;
    chatHistoryEl.appendChild(div);
  });
  chatHistoryEl.scrollTop = chatHistoryEl.scrollHeight;

  const q = session.current_question;
  currentQuestionKey = q ? q.key : "";
  tapOptionsEl.innerHTML = "";
  if (q && !session.draft && Array.isArray(q.options)) {
    q.options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn";
      btn.textContent = opt;
      btn.addEventListener("click", () => sendMessage(opt));
      tapOptionsEl.appendChild(btn);
    });
  }

  if (session.draft) {
    approveBtn.classList.remove("hidden");
    renderDraft(session.draft, session.approved, session.video_settings || {});
  } else {
    approveBtn.classList.add("hidden");
    draftCard.classList.add("hidden");
  }
}

function renderDraft(draft, approved, settings) {
  currentDraft = draft;
  draftTitle.textContent = approved ? "Approved Ad Package" : "Draft Script & Veo Prompt";
  draftModelPill.textContent = draft.model_used || "";

  const shots = (draft.shot_list || []).map((s) => `<li>${escapeHtml(s)}</li>`).join("");
  draftBody.innerHTML = `
    <div class="analysis-field"><span>Script:</span> ${escapeHtml(draft.script || "")}</div>
    <div class="analysis-field"><span>Voiceover:</span> ${escapeHtml(draft.voiceover || "")}</div>
    <div class="analysis-field"><span>Shot List:</span><ul class="shot-list">${shots}</ul></div>
    <div class="analysis-field"><span>Veo Prompt (${escapeHtml(settings.aspect_ratio || "9:16")}, ${settings.duration_seconds || 8}s):</span></div>
    <pre>${escapeHtml(draft.veo_prompt || "")}</pre>
  `;
  draftCard.classList.remove("hidden");

  if (approved) {
    veoFinalBlock.textContent = draft.veo_prompt || "";
    veoCopyBox.classList.remove("hidden");
  } else {
    veoCopyBox.classList.add("hidden");
  }
}

async function loadContext() {
  try {
    const res = await fetch("/make-ad/context");
    if (!res.ok) return;
    const data = await res.json();

    const p = data.product || {};
    savedProductBrand.textContent = p.brand || "No saved product yet (complete Research first)";
    savedProductCat.textContent = p.product_category ? `Category: ${p.product_category} · ${p.country || ""}` : "";
    savedProductDesc.textContent = p.description || "";

    if (data.has_photo) {
      savedProductImg.src = `/product-photo?t=${Date.now()}`;
      savedProductImg.classList.remove("hidden");
      photoStatus.textContent = "Product photo saved and ready for Veo reference.";
    } else {
      savedProductImg.classList.add("hidden");
      photoStatus.textContent = "No product photo saved yet. Use 'Replace Photo' to add one.";
    }

    const session = data.session || {};
    selectedInspirationId = session.inspiration_ad_id || null;
    const vs = session.video_settings || {};
    if (vs.aspect_ratio) aspectRatioEl.value = vs.aspect_ratio;
    if (vs.duration_seconds) durationEl.value = String(vs.duration_seconds);
    if (vs.visual_style) visualStyleEl.value = vs.visual_style;
    if (vs.audio_mode) audioModeEl.value = vs.audio_mode;

    renderInspiration(data.competitor_ads || []);
    renderSession(session);
  } catch (err) {
    showError(err.message);
  }
}

async function sendMessage(textOverride = null, approve = false) {
  hideError();
  const message = textOverride !== null ? textOverride : chatInput.value.trim();
  if (!approve && !message) return;

  sendBtn.disabled = true;
  approveBtn.disabled = true;
  try {
    const res = await fetch("/make-ad/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        option_key: currentQuestionKey,
        inspiration_ad_id: selectedInspirationId,
        aspect_ratio: aspectRatioEl.value,
        duration_seconds: parseInt(durationEl.value, 10) || 8,
        visual_style: visualStyleEl.value,
        audio_mode: audioModeEl.value,
        approve,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || `Chat error (${res.status})`);
    }
    if (textOverride === null && !approve) {
      chatInput.value = "";
    }
    renderSession(data);
  } catch (err) {
    showError(err.message);
  } finally {
    sendBtn.disabled = false;
    approveBtn.disabled = false;
  }
}

sendBtn.addEventListener("click", () => sendMessage(null, false));
approveBtn.addEventListener("click", () => sendMessage("", true));
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    sendMessage(null, false);
  }
});

resetChatBtn.addEventListener("click", async () => {
  await fetch("/make-ad/reset", { method: "POST" });
  await loadContext();
});

replacePhotoInput.addEventListener("change", async () => {
  const file = replacePhotoInput.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append("photo", file);
  const res = await fetch("/make-ad/photo", { method: "POST", body: fd });
  if (res.ok) {
    await loadContext();
  }
});

copyVeoBtn.addEventListener("click", async () => {
  if (!currentDraft) return;
  await navigator.clipboard.writeText(currentDraft.veo_prompt || "");
  copyVeoBtn.textContent = "Copied!";
  setTimeout(() => { copyVeoBtn.textContent = "Copy for Veo"; }, 1500);
});

loadContext();
