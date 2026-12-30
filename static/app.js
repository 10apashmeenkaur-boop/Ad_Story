const form = document.getElementById("product-form");
const photoInput = document.getElementById("photo");
const photoPreviewWrap = document.getElementById("photo-preview-wrap");
const photoPreview = document.getElementById("photo-preview");
const photoMeta = document.getElementById("photo-meta");
const submitBtn = document.getElementById("submit-btn");
const resetBtn = document.getElementById("reset-btn");
const formError = document.getElementById("form-error");

const competitorsSection = document.getElementById("competitors-section");
const urlWarning = document.getElementById("url-warning");
const productSummaryEl = document.getElementById("product-summary");
const competitorListEl = document.getElementById("competitor-list");
const videosPerBrandInput = document.getElementById("videos-per-brand");
const addCompetitorBtn = document.getElementById("add-competitor-btn");
const confirmBtn = document.getElementById("confirm-btn");
const confirmError = document.getElementById("confirm-error");
const confirmSuccess = document.getElementById("confirm-success");

const fetchAdsBtn = document.getElementById("fetch-ads-btn");
const refreshCacheCheckbox = document.getElementById("refresh-cache");
const adsError = document.getElementById("ads-error");
const adsStatus = document.getElementById("ads-status");
const brandReportsEl = document.getElementById("brand-reports");
const adsTable = document.getElementById("ads-table");
const adsTbody = document.getElementById("ads-tbody");
const rejectedDetails = document.getElementById("rejected-details");
const rejectedSummary = document.getElementById("rejected-summary");
const rejectedListEl = document.getElementById("rejected-list");

const manualUploadForm = document.getElementById("manual-upload-form");
const uploadBtn = document.getElementById("upload-btn");
const uploadError = document.getElementById("upload-error");
const uploadSuccess = document.getElementById("upload-success");

const analyseBtn = document.getElementById("analyse-btn");
const refreshAnalysisCheckbox = document.getElementById("refresh-analysis");
const analysisError = document.getElementById("analysis-error");
const analysisStatus = document.getElementById("analysis-status");
const analysisResultsEl = document.getElementById("analysis-results");

const summaryEmpty = document.getElementById("summary-empty");
const summaryTable = document.getElementById("summary-table");
const summaryTbody = document.getElementById("summary-tbody");

const generateIdeasBtn = document.getElementById("generate-ideas-btn");
const ideasError = document.getElementById("ideas-error");
const ideasListEl = document.getElementById("ideas-list");
const chatPanel = document.getElementById("chat-panel");
const chatModeSelect = document.getElementById("chat-mode");
const chatHistoryEl = document.getElementById("chat-history");
const chatInput = document.getElementById("chat-input");
const chatSendBtn = document.getElementById("chat-send-btn");
const approveBtn = document.getElementById("approve-btn");
const chatError = document.getElementById("chat-error");
const approvedPanel = document.getElementById("approved-panel");
const approvedContentEl = document.getElementById("approved-content");
const copyPromptBtn = document.getElementById("copy-prompt-btn");
const copyAllBtn = document.getElementById("copy-all-btn");
const downloadPromptBtn = document.getElementById("download-prompt-btn");

let selectedIdeaId = 1;
let lastApprovedPlan = null;

let lastProduct = null;
let lastSummary = "";

function showBanner(el, message) {
  el.textContent = message;
  el.classList.remove("hidden");
}

function hideBanner(el) {
  el.textContent = "";
  el.classList.add("hidden");
}

function createCompetitorRow(brand = "", reason = "", selected = true, pageIds = []) {
  const row = document.createElement("div");
  row.className = "competitor-row";
  row.dataset.pageIds = JSON.stringify(pageIds || []);

  const checkInput = document.createElement("input");
  checkInput.type = "checkbox";
  checkInput.className = "comp-selected";
  checkInput.checked = selected !== false;
  checkInput.title = "Tick to research this brand";

  const brandInput = document.createElement("input");
  brandInput.type = "text";
  brandInput.className = "comp-brand";
  brandInput.placeholder = "Competitor brand";
  brandInput.value = brand;

  const reasonInput = document.createElement("input");
  reasonInput.type = "text";
  reasonInput.className = "comp-reason";
  reasonInput.placeholder = "One-line reason";
  reasonInput.value = reason;

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "danger-btn";
  removeBtn.textContent = "Remove";
  removeBtn.addEventListener("click", () => row.remove());

  row.appendChild(checkInput);
  row.appendChild(brandInput);
  row.appendChild(reasonInput);
  row.appendChild(removeBtn);
  return row;
}

function renderCompetitors(competitors) {
  competitorListEl.innerHTML = "";
  competitors.forEach((c) => {
    const pids = Array.isArray(c.page_ids) ? c.page_ids : c.page_id ? [c.page_id] : [];
    competitorListEl.appendChild(
      createCompetitorRow(c.brand || "", c.reason || "", c.selected !== false, pids)
    );
  });
}

function renderBrandReports(reports) {
  brandReportsEl.innerHTML = "";
  if (!reports || reports.length === 0) return;

  reports.forEach((rep) => {
    const item = document.createElement("div");
    item.className = "report-item";
    const pages = (rep.matched_pages || []).map((p) => `${p.page_name} (${p.page_id || "id?"})`).join(", ");
    const sourceText = rep.from_cache ? "cached" : "live SerpApi";
    item.innerHTML = `
      <strong>${escapeHtml(rep.brand)}</strong>
      <span class="pill">${sourceText}</span>
      <span class="meta-text"><code>${escapeHtml(rep.query_used || "")}</code> · Kept ${rep.kept_count} of ${rep.raw_count}</span>
      <div class="meta-text">Official pages: ${pages ? escapeHtml(pages) : "<em>Not selected yet</em>"}</div>
      ${rep.error ? `<div class="report-error">${escapeHtml(rep.error)}</div>` : ""}
    `;

    if (rep.returned_pages && rep.returned_pages.length > 0) {
      const picker = document.createElement("div");
      picker.className = "page-picker";
      picker.innerHTML = `<div class="picker-title">Tick the official advertiser page(s) for ${escapeHtml(rep.brand)}:</div>`;

      const list = document.createElement("div");
      list.className = "picker-list";
      rep.returned_pages.forEach((pg) => {
        const sample = pg.sample_ad || {};
        const sampleText = sample.ad_copy ? sample.ad_copy : "No ad text";
        const sampleLink = sample.details_link
          ? ` · <a href="${escapeHtml(sample.details_link)}" target="_blank" rel="noopener">Sample ad</a>`
          : "";
        const label = document.createElement("label");
        label.className = "picker-option-card";
        label.innerHTML = `
          <input type="checkbox" class="page-pick-cb" value="${escapeHtml(pg.page_id)}" />
          <div>
            <div><strong>${escapeHtml(pg.page_name)}</strong> <span class="meta-text">(${pg.ad_count} ads · id ${escapeHtml(pg.page_id)})</span>${sampleLink}</div>
            <div class="meta-text sample-snippet">${escapeHtml(sampleText)}</div>
          </div>
        `;
        list.appendChild(label);
      });

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "secondary small-btn";
      saveBtn.textContent = "Save Selected Page(s) & Fetch Ads";
      saveBtn.addEventListener("click", async () => {
        const checked = Array.from(list.querySelectorAll(".page-pick-cb:checked")).map((el) => el.value);
        if (checked.length === 0) {
          showBanner(adsError, `Please tick at least one page for ${rep.brand}.`);
          return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving & fetching...";
        try {
          const res = await fetch("/ads/select-pages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              selections: [{ brand: rep.brand, page_ids: checked }],
            }),
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.detail || "Failed to save page_ids");
          }
          fetchAdsBtn.click();
        } catch (err) {
          showBanner(adsError, err.message);
          saveBtn.disabled = false;
          saveBtn.textContent = "Save Selected Page(s) & Fetch Ads";
        }
      });

      picker.appendChild(list);
      picker.appendChild(saveBtn);
      item.appendChild(picker);
    }

    brandReportsEl.appendChild(item);
  });
}

function renderAdsTable(ads) {
  adsTbody.innerHTML = "";
  if (!ads || ads.length === 0) {
    adsTable.classList.add("hidden");
    return;
  }

  ads.forEach((ad) => {
    const tr = document.createElement("tr");
    const videoSrc = escapeHtml(ad.video_url || "");
    const posterAttr = ad.preview_image ? `poster="${escapeHtml(ad.preview_image)}"` : "";
    const detailsLink = ad.details_link
      ? `<a href="${escapeHtml(ad.details_link)}" target="_blank" rel="noopener">Ad Library</a>`
      : "";

    tr.innerHTML = `
      <td>
        <strong>${escapeHtml(ad.brand || "")}</strong>
        <div class="meta-text">${escapeHtml(ad.page_name || "")}</div>
        <span class="pill">${escapeHtml(ad.source || "serpapi")}</span>
      </td>
      <td>
        <strong>${ad.days_running ?? 0}d</strong>
        <div class="meta-text">${escapeHtml(ad.start_date || "—")}</div>
      </td>
      <td>
        <div class="ad-copy">${escapeHtml(ad.ad_copy || "No ad copy")}</div>
        ${ad.cta ? `<div class="meta-text">CTA: ${escapeHtml(ad.cta)}</div>` : ""}
        ${detailsLink}
      </td>
      <td>
        <video class="ad-video" controls preload="metadata" ${posterAttr} src="${videoSrc}"></video>
      </td>
    `;
    adsTbody.appendChild(tr);
  });

  adsTable.classList.remove("hidden");
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

photoInput.addEventListener("change", () => {
  const file = photoInput.files[0];
  if (!file) {
    photoPreviewWrap.classList.add("hidden");
    photoPreview.removeAttribute("src");
    photoMeta.textContent = "";
    return;
  }

  const sizeKB = (file.size / 1024).toFixed(1);
  photoMeta.textContent = `${file.name} (${sizeKB} KB)`;

  const reader = new FileReader();
  reader.onload = (e) => {
    photoPreview.src = e.target.result;
    photoPreviewWrap.classList.remove("hidden");
  };
  reader.readAsDataURL(file);
});

resetBtn.addEventListener("click", () => {
  photoPreviewWrap.classList.add("hidden");
  photoPreview.removeAttribute("src");
  photoMeta.textContent = "";
  hideBanner(formError);
  hideBanner(urlWarning);
  hideBanner(confirmError);
  hideBanner(confirmSuccess);
  competitorsSection.classList.add("hidden");
  lastProduct = null;
  lastSummary = "";
});

addCompetitorBtn.addEventListener("click", () => {
  hideBanner(confirmError);
  hideBanner(confirmSuccess);
  competitorListEl.appendChild(createCompetitorRow("", ""));
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideBanner(formError);
  hideBanner(urlWarning);
  hideBanner(confirmError);
  hideBanner(confirmSuccess);

  submitBtn.disabled = true;
  submitBtn.textContent = "Analyzing with Gemini...";

  try {
    const formData = new FormData(form);
    const response = await fetch("/competitors", {
      method: "POST",
      body: formData,
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || `Request failed (${response.status})`);
    }

    lastProduct = data.product;
    lastSummary = data.product_summary || "";
    productSummaryEl.textContent = lastSummary;

    if (data.url_warning) {
      showBanner(urlWarning, data.url_warning);
    }

    renderCompetitors(data.competitors || []);
    competitorsSection.classList.remove("hidden");
  } catch (err) {
    showBanner(formError, err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Find Competitors";
  }
});

confirmBtn.addEventListener("click", async () => {
  hideBanner(confirmError);
  hideBanner(confirmSuccess);

  if (!lastProduct) {
    showBanner(confirmError, "Please submit the product form first.");
    return;
  }

  const rows = Array.from(competitorListEl.querySelectorAll(".competitor-row"));
  const competitors = rows
    .map((row) => ({
      brand: row.querySelector(".comp-brand").value.trim(),
      reason: row.querySelector(".comp-reason").value.trim(),
      selected: row.querySelector(".comp-selected").checked,
      page_ids: JSON.parse(row.dataset.pageIds || "[]"),
    }))
    .filter((c) => c.brand.length > 0);

  if (competitors.length === 0) {
    showBanner(confirmError, "Please keep or add at least one competitor brand.");
    return;
  }
  if (!competitors.some((c) => c.selected)) {
    showBanner(confirmError, "Please tick at least one competitor brand to research.");
    return;
  }

  const videosPerBrand = Math.max(2, Math.min(10, parseInt(videosPerBrandInput.value || "2", 10) || 2));
  videosPerBrandInput.value = String(videosPerBrand);

  confirmBtn.disabled = true;
  confirmBtn.textContent = "Saving...";

  try {
    const response = await fetch("/competitors/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...lastProduct,
        product_summary: lastSummary,
        videos_per_brand: videosPerBrand,
        competitors,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || `Save failed (${response.status})`);
    }

    showBanner(
      confirmSuccess,
      `Saved ${data.ticked_count} ticked competitor(s) (${data.videos_per_brand} videos/brand) to ${data.file}.`
    );
  } catch (err) {
    showBanner(confirmError, err.message);
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Confirm & Save Competitors";
  }
});

fetchAdsBtn.addEventListener("click", async () => {
  hideBanner(adsError);
  hideBanner(adsStatus);
  fetchAdsBtn.disabled = true;
  fetchAdsBtn.textContent = "Fetching ads...";

  try {
    const refresh = refreshCacheCheckbox.checked ? "true" : "false";
    const response = await fetch(`/ads?refresh=${refresh}`, { method: "POST" });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || `Ad fetch failed (${response.status})`);
    }

    renderBrandReports(data.brand_reports || []);
    renderAdsTable(data.ads || []);
    renderRejectedAds(data.rejected_ads || []);
    renderSummaryTable(data.summary || []);
    showBanner(
      adsStatus,
      `Loaded ${(data.ads || []).length} video ad(s). SerpApi searches used this run: ${data.searches_used}.`
    );
  } catch (err) {
    showBanner(adsError, err.message);
  } finally {
    fetchAdsBtn.disabled = false;
    fetchAdsBtn.textContent = "Fetch Video Ads";
  }
});

manualUploadForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideBanner(uploadError);
  hideBanner(uploadSuccess);
  uploadBtn.disabled = true;
  uploadBtn.textContent = "Uploading...";

  try {
    const formData = new FormData(manualUploadForm);
    const response = await fetch("/ads/upload", {
      method: "POST",
      body: formData,
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || `Upload failed (${response.status})`);
    }

    manualUploadForm.reset();
    showBanner(uploadSuccess, `Uploaded manual video ad for ${data.ad.brand}.`);
    await loadSavedState();
  } catch (err) {
    showBanner(uploadError, err.message);
  } finally {
    uploadBtn.disabled = false;
    uploadBtn.textContent = "Upload Video Ad";
  }
});

async function loadSavedState() {
  try {
    const compRes = await fetch("/competitors");
    if (compRes.ok) {
      const compData = await compRes.json();
      if (compData.exists) {
        lastProduct = compData.product || null;
        lastSummary = compData.product_summary || "";
        productSummaryEl.textContent = lastSummary;
        videosPerBrandInput.value = String(compData.videos_per_brand || 2);
        renderCompetitors(compData.competitors || []);
        competitorsSection.classList.remove("hidden");
      }
    }

    const response = await fetch("/ads");
    if (!response.ok) return;
    const data = await response.json();
    if ((data.brand_reports || []).length > 0) {
      renderBrandReports(data.brand_reports);
    }
    if ((data.ads || []).length > 0) {
      renderAdsTable(data.ads);
      renderAnalysisResults(data.ads);
    }
    renderRejectedAds(data.rejected_ads || []);
    renderSummaryTable(data.summary || []);

    const ideasRes = await fetch("/ideas");
    if (ideasRes.ok) {
      const ideasData = await ideasRes.json();
      if ((ideasData.ideas || []).length > 0) {
        selectedIdeaId = ideasData.selected_idea_id || ideasData.ideas[0].id || 1;
        chatModeSelect.value = ideasData.mode || "inspired_by";
        renderIdeas(ideasData.ideas);
        renderChatHistory(ideasData.history || []);
        renderApprovedPlan(ideasData.approved_plan || null);
      }
    }
  } catch {
    // ignore initial load errors
  }
}

function renderRejectedAds(rejectedAds) {
  rejectedListEl.innerHTML = "";
  if (!rejectedAds || rejectedAds.length === 0) {
    rejectedDetails.classList.add("hidden");
    return;
  }

  rejectedSummary.textContent = `Rejected Ads (${rejectedAds.length}) — click to inspect or restore`;
  rejectedAds.forEach((ad) => {
    const rel = ad.relevance || {};
    const div = document.createElement("div");
    div.className = "rejected-item";
    div.innerHTML = `
      <div>
        <strong>${escapeHtml(ad.brand || "")}</strong> · ${escapeHtml(ad.page_name || "")} (${ad.days_running ?? 0}d)
        <div class="report-error">Rejected: ${escapeHtml(rel.reason || "Off-category")}</div>
        <div class="meta-text">${escapeHtml((ad.ad_copy || "").slice(0, 180))}</div>
      </div>
    `;
    const restoreBtn = document.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "secondary small-btn";
    restoreBtn.textContent = "Restore";
    restoreBtn.addEventListener("click", async () => {
      restoreBtn.disabled = true;
      try {
        const res = await fetch("/ads/restore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: ad.id }),
        });
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.detail || "Restore failed");
        }
        await loadSavedState();
      } catch (err) {
        showBanner(adsError, err.message);
        restoreBtn.disabled = false;
      }
    });
    div.appendChild(restoreBtn);
    rejectedListEl.appendChild(div);
  });

  rejectedDetails.classList.remove("hidden");
}

function renderSummaryTable(rows) {
  summaryTbody.innerHTML = "";
  if (!rows || rows.length === 0) {
    summaryTable.classList.add("hidden");
    summaryEmpty.classList.remove("hidden");
    return;
  }

  rows.forEach((s) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${escapeHtml(s.brand || "")}</strong></td>
      <td>${s.ads_found ?? 0}</td>
      <td>${escapeHtml(s.longest_running_ad || "")}</td>
      <td>${escapeHtml(s.language || "N/A")}</td>
      <td>${escapeHtml(s.what_happens || "")}</td>
      <td>${escapeHtml(s.common_hooks || "")}</td>
      <td>${escapeHtml(s.common_ctas || "")}</td>
      <td>${escapeHtml(s.common_hashtags || "None")}</td>
    `;
    summaryTbody.appendChild(tr);
  });

  summaryEmpty.classList.add("hidden");
  summaryTable.classList.remove("hidden");
}

function renderAnalysisResults(ads) {
  analysisResultsEl.innerHTML = "";
  const withAnalysis = (ads || []).filter((a) => a.analysis || a.analysis_error);
  if (withAnalysis.length === 0) return;

  withAnalysis.forEach((ad) => {
    const card = document.createElement("div");
    card.className = "analysis-card";
    if (ad.analysis_error && !ad.analysis) {
      card.innerHTML = `
        <div class="analysis-head">
          <strong>${escapeHtml(ad.brand || "")} · ${escapeHtml(ad.page_name || "")}</strong>
          <span class="pill">failed</span>
        </div>
        <div class="report-error">${escapeHtml(ad.analysis_error)}</div>
      `;
    } else {
      const an = ad.analysis || {};
      card.innerHTML = `
        <div class="analysis-head">
          <strong>${escapeHtml(ad.brand || "")} · ${escapeHtml(ad.page_name || "")} (${ad.days_running ?? 0}d)</strong>
          <span class="pill">${escapeHtml(an.model_used || "unknown model")}</span>
        </div>
        <div class="analysis-field"><span>Language:</span> ${escapeHtml(an.language || "")} · <span>Visual Style:</span> ${escapeHtml(an.visual_style || "")}</div>
        <div class="analysis-field"><span>Hook:</span> ${escapeHtml(an.hook || "")}</div>
        <div class="analysis-field"><span>Actions:</span> ${escapeHtml(an.actions || "")}</div>
        <div class="analysis-field"><span>On-screen Text:</span> ${escapeHtml(an.on_screen_text || "")}</div>
        <div class="analysis-field"><span>Voiceover:</span> ${escapeHtml(an.voiceover || "")}</div>
        <div class="analysis-field"><span>Offer:</span> ${escapeHtml(an.offer || "")}</div>
        <div class="analysis-field"><span>CTA:</span> ${escapeHtml(an.cta || "")}</div>
        <div class="analysis-field"><span>Hashtags:</span> ${escapeHtml(an.hashtags || "None")}</div>
      `;
    }
    analysisResultsEl.appendChild(card);
  });
}

analyseBtn.addEventListener("click", async () => {
  hideBanner(analysisError);
  hideBanner(analysisStatus);
  analyseBtn.disabled = true;
  analyseBtn.textContent = "Analysing videos...";

  try {
    const refresh = refreshAnalysisCheckbox.checked ? "true" : "false";
    const response = await fetch(`/analyse?refresh=${refresh}`, { method: "POST" });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || `Analysis failed (${response.status})`);
    }
    renderAnalysisResults(data.ads || []);
    renderSummaryTable(data.summary || []);
    showBanner(
      analysisStatus,
      `Analysed ${data.analysed_count} ad(s)${data.failed_count ? `, ${data.failed_count} failed` : ""}.`
    );
  } catch (err) {
    showBanner(analysisError, err.message);
  } finally {
    analyseBtn.disabled = false;
    analyseBtn.textContent = "Analyse Videos with Gemini";
  }
});

function renderIdeas(ideas) {
  ideasListEl.innerHTML = "";
  if (!ideas || ideas.length === 0) {
    chatPanel.classList.add("hidden");
    return;
  }

  ideas.forEach((idea, idx) => {
    const isChecked = idea.id === selectedIdeaId || (idx === 0 && !selectedIdeaId);
    if (isChecked) selectedIdeaId = idea.id;

    const card = document.createElement("label");
    card.className = "idea-card";
    card.innerHTML = `
      <div class="idea-head">
        <input type="radio" name="selected_idea" value="${idea.id}" ${isChecked ? "checked" : ""} />
        <strong>${escapeHtml(idea.title || `Idea ${idea.id}`)}</strong>
      </div>
      <div class="analysis-field"><span>Hook:</span> ${escapeHtml(idea.hook || "")}</div>
      <div class="analysis-field"><span>Concept:</span> ${escapeHtml(idea.concept || "")}</div>
      <div class="analysis-field"><span>CTA:</span> ${escapeHtml(idea.cta || "")}</div>
      <div class="meta-text">Inspired by: ${escapeHtml((idea.inspired_by || []).join(", "))}</div>
    `;
    card.querySelector("input").addEventListener("change", () => {
      selectedIdeaId = idea.id;
    });
    ideasListEl.appendChild(card);
  });

  chatPanel.classList.remove("hidden");
}

function renderChatHistory(history) {
  chatHistoryEl.innerHTML = "";
  (history || []).forEach((m) => {
    const div = document.createElement("div");
    div.className = `chat-msg ${m.role === "user" ? "chat-user" : "chat-assistant"}`;
    const badge = m.model_used ? `<span class="pill">${escapeHtml(m.model_used)}</span>` : "";
    div.innerHTML = `<strong>${m.role === "user" ? "You" : "Ad Studio"}</strong>${badge}<div class="chat-body">${escapeHtml(m.content || "")}</div>`;
    chatHistoryEl.appendChild(div);
  });
  chatHistoryEl.scrollTop = chatHistoryEl.scrollHeight;
}

function formatApprovedText(plan) {
  if (!plan) return "";
  const shots = (plan.shot_list || []).map((s, i) => `${i + 1}. ${s}`).join("\n");
  return [
    "=== SCRIPT ===",
    plan.script || "",
    "",
    "=== VOICEOVER ===",
    plan.voiceover || "",
    "",
    "=== SHOT LIST (8s) ===",
    shots,
    "",
    "=== 9:16 8-SECOND VIDEO PROMPT ===",
    plan.video_prompt || "",
  ].join("\n");
}

function renderApprovedPlan(plan) {
  lastApprovedPlan = plan;
  if (!plan) {
    approvedPanel.classList.add("hidden");
    approvedContentEl.innerHTML = "";
    return;
  }

  const shotsHtml = (plan.shot_list || [])
    .map((s) => `<li>${escapeHtml(s)}</li>`)
    .join("");
  approvedContentEl.innerHTML = `
    <div class="analysis-field"><span>Script:</span> ${escapeHtml(plan.script || "")}</div>
    <div class="analysis-field"><span>Voiceover:</span> ${escapeHtml(plan.voiceover || "")}</div>
    <div class="analysis-field"><span>Shot List (8s):</span><ul class="shot-list">${shotsHtml}</ul></div>
    <div class="prompt-box">
      <span class="summary-label">9:16, 8-Second Video Prompt (Product Photo Reference)</span>
      <pre id="video-prompt-text">${escapeHtml(plan.video_prompt || "")}</pre>
    </div>
  `;
  approvedPanel.classList.remove("hidden");
}

generateIdeasBtn.addEventListener("click", async () => {
  hideBanner(ideasError);
  generateIdeasBtn.disabled = true;
  generateIdeasBtn.textContent = "Generating ideas...";

  try {
    const res = await fetch("/ideas", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || `Failed (${res.status})`);
    }
    selectedIdeaId = data.selected_idea_id || 1;
    renderIdeas(data.ideas || []);
    renderChatHistory(data.history || []);
    renderApprovedPlan(null);
  } catch (err) {
    showBanner(ideasError, err.message);
  } finally {
    generateIdeasBtn.disabled = false;
    generateIdeasBtn.textContent = "Generate 3 Ideas";
  }
});

async function sendChat(approve = false) {
  hideBanner(chatError);
  const message = chatInput.value.trim();
  if (!approve && !message) return;

  chatSendBtn.disabled = true;
  approveBtn.disabled = true;
  try {
    const res = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idea_id: selectedIdeaId || 1,
        mode: chatModeSelect.value,
        message,
        approve,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || `Chat failed (${res.status})`);
    }
    if (!approve) chatInput.value = "";
    renderChatHistory(data.history || []);
    if (data.approved_plan) {
      renderApprovedPlan(data.approved_plan);
    }
  } catch (err) {
    showBanner(chatError, err.message);
  } finally {
    chatSendBtn.disabled = false;
    approveBtn.disabled = false;
  }
}

chatSendBtn.addEventListener("click", () => sendChat(false));
approveBtn.addEventListener("click", () => sendChat(true));
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    sendChat(false);
  }
});

copyPromptBtn.addEventListener("click", async () => {
  if (!lastApprovedPlan) return;
  await navigator.clipboard.writeText(lastApprovedPlan.video_prompt || "");
  copyPromptBtn.textContent = "Copied!";
  setTimeout(() => { copyPromptBtn.textContent = "Copy Prompt"; }, 1500);
});

copyAllBtn.addEventListener("click", async () => {
  if (!lastApprovedPlan) return;
  await navigator.clipboard.writeText(formatApprovedText(lastApprovedPlan));
  copyAllBtn.textContent = "Copied!";
  setTimeout(() => { copyAllBtn.textContent = "Copy All"; }, 1500);
});

downloadPromptBtn.addEventListener("click", () => {
  if (!lastApprovedPlan) return;
  const blob = new Blob([formatApprovedText(lastApprovedPlan)], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ad_studio_9x16_prompt.txt";
  a.click();
  URL.revokeObjectURL(url);
});

loadSavedState();
