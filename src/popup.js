// Copyright (c) 2026 Joshua Alforque Ocampo. All Rights Reserved.
import {
  STORAGE_KEYS,
  getGraceRemainingMs,
  isLicenseUsable
} from "./config.js";

// DOM Elements
const viewLoading = document.getElementById("view-loading");
const viewActivate = document.getElementById("view-activate");
const viewBlocked = document.getElementById("view-blocked");
const viewMain = document.getElementById("view-main");

const licensePill = document.getElementById("license-pill");
const btnReverifyHeader = document.getElementById("btn-reverify-header");

// Activation elements
const formActivate = document.getElementById("form-activate");
const inputActivationCode = document.getElementById("input-activation-code");
const btnActivate = document.getElementById("btn-activate");
const activateError = document.getElementById("activate-error");
const activateContactBox = document.getElementById("activate-contact-box");

// Blocked elements
const blockedTitle = document.getElementById("blocked-title");
const blockedMessage = document.getElementById("blocked-message");
const blockedFeedback = document.getElementById("blocked-feedback");
const btnRetryVerify = document.getElementById("btn-retry-verify");
const btnSwitchCode = document.getElementById("btn-switch-code");

// Main workspace elements
const graceBanner = document.getElementById("grace-banner");
const graceText = document.getElementById("grace-text");
const btnGraceVerify = document.getElementById("btn-grace-verify");

const btnFindSku = document.getElementById("btn-find-sku");
const btnClearPage = document.getElementById("btn-clear-page");
const mainToast = document.getElementById("main-toast");

const tabManual = document.getElementById("tab-manual");
const tabExcel = document.getElementById("tab-excel");
const panelManual = document.getElementById("panel-manual");
const panelExcel = document.getElementById("panel-excel");

const formManualSku = document.getElementById("form-manual-sku");
const inputSkuCode = document.getElementById("input-sku-code");
const inputSkuDesc = document.getElementById("input-sku-desc");

const modeAddBtn = document.getElementById("mode-add");
const modeOverrideBtn = document.getElementById("mode-override");
const dropzone = document.getElementById("dropzone");
const inputExcelFile = document.getElementById("input-excel-file");
const btnDownloadTemplate = document.getElementById("btn-download-template");

const skuCountBadge = document.getElementById("sku-count-badge");
const inputSkuSearch = document.getElementById("input-sku-search");
const btnClearSkus = document.getElementById("btn-clear-skus");
const skuListEl = document.getElementById("sku-list");
const skuEmptyEl = document.getElementById("sku-empty");
const footerKey = document.getElementById("footer-key");

// State
let currentLicense = null;
let skus = [];
let importMode = "add";
let searchQuery = "";
let editingKey = null;
let clearAllArmed = false;
let clearAllTimer = null;
let toastTimer = null;

function sendBgMessage(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(response || { ok: false, error: "No response from background worker." });
      }
    });
  });
}

function showOnlyView(viewEl) {
  [viewLoading, viewActivate, viewBlocked, viewMain].forEach((el) => {
    el.classList.toggle("hidden", el !== viewEl);
  });
}

function showToast(message, type = "info", durationMs = 4500) {
  mainToast.textContent = message;
  mainToast.className = `toast ${type}`;
  mainToast.classList.remove("hidden");
  clearTimeout(toastTimer);
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      mainToast.classList.add("hidden");
    }, durationMs);
  }
}

function formatGraceRemaining(ms) {
  const days = Math.ceil(ms / (24 * 60 * 60 * 1000));
  if (days > 1) return `${days} days left`;
  const hours = Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
  return `${hours} hr${hours === 1 ? "" : "s"} left`;
}

function updateHeaderLicenseUI(license) {
  if (!license || !license.activated) {
    licensePill.classList.add("hidden");
    btnReverifyHeader.classList.add("hidden");
    return;
  }

  licensePill.classList.remove("hidden");

  if (license.status === "active") {
    licensePill.textContent = "Active";
    licensePill.className = "pill pill-active";
    btnReverifyHeader.classList.remove("hidden");
  } else if (license.status === "grace" && getGraceRemainingMs(license) > 0) {
    licensePill.textContent = "Offline Grace";
    licensePill.className = "pill pill-grace";
    btnReverifyHeader.classList.remove("hidden");
  } else {
    licensePill.textContent = "Inactive";
    licensePill.className = "pill pill-blocked";
    btnReverifyHeader.classList.add("hidden");
  }
}

function renderLicenseState(license) {
  currentLicense = license;
  updateHeaderLicenseUI(license);

  if (!license || !license.activated) {
    showOnlyView(viewActivate);
    inputActivationCode.focus();
    return;
  }

  if (isLicenseUsable(license)) {
    showOnlyView(viewMain);
    footerKey.textContent = license.codeMasked ? `Key: ${license.codeMasked}` : "";

    if (license.status === "grace") {
      const rem = formatGraceRemaining(getGraceRemainingMs(license));
      graceText.textContent = `Offline mode — ${rem} in 7-day grace period`;
      graceBanner.classList.remove("hidden");
    } else {
      graceBanner.classList.add("hidden");
    }
    return;
  }

  // Blocked states
  showOnlyView(viewBlocked);
  blockedFeedback.classList.add("hidden");

  if (license.status === "grace_expired") {
    blockedTitle.textContent = "Offline Grace Period Expired";
    blockedMessage.textContent =
      "This extension has not been able to verify its active status online for over 7 days. Connect to the internet and retry verification, or contact the author.";
  } else if (license.status === "inactive") {
    blockedTitle.textContent = "Project Currently Inactive";
    blockedMessage.textContent =
      "Access to TE Orders Confirmation Guard has been deactivated. Please contact the author for assistance.";
  } else {
    blockedTitle.textContent = "Activation Invalid";
    blockedMessage.textContent =
      license.lastError ||
      "Your activation code could not be verified for TE Orders Confirmation Guard. Please contact the author.";
  }
}

async function refreshLicense(force = false) {
  const res = await sendBgMessage({ type: "TEOCG_GET_LICENSE", force });
  renderLicenseState(res?.license || null);
  return res;
}

// SKU Storage & Rendering
function normalizeSkuKey(code) {
  return String(code ?? "").trim().toUpperCase();
}

async function loadWorkspaceData() {
  const stored = await chrome.storage.local.get([STORAGE_KEYS.SKUS, STORAGE_KEYS.IMPORT_MODE]);
  skus = Array.isArray(stored[STORAGE_KEYS.SKUS]) ? stored[STORAGE_KEYS.SKUS] : [];
  importMode = stored[STORAGE_KEYS.IMPORT_MODE] === "override" ? "override" : "add";
  applyImportModeUI();
  renderSkuList();
}

async function persistSkus() {
  await chrome.storage.local.set({ [STORAGE_KEYS.SKUS]: skus });
  renderSkuList();
}

function applyImportModeUI() {
  modeAddBtn.classList.toggle("active", importMode === "add");
  modeOverrideBtn.classList.toggle("active", importMode === "override");
}

function renderSkuList() {
  skuCountBadge.textContent = String(skus.length);
  btnClearSkus.disabled = skus.length === 0;

  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? skus.filter(
        (item) =>
          item.code.toLowerCase().includes(q) ||
          (item.description || "").toLowerCase().includes(q)
      )
    : skus;

  skuListEl.innerHTML = "";

  if (filtered.length === 0) {
    skuEmptyEl.classList.remove("hidden");
    skuEmptyEl.textContent =
      skus.length === 0
        ? "No out-of-stock SKUs loaded yet. Add one manually or import an Excel file."
        : `No SKUs matching "${searchQuery}".`;
    return;
  }

  skuEmptyEl.classList.add("hidden");
  const frag = document.createDocumentFragment();

  for (const item of filtered) {
    const key = normalizeSkuKey(item.code);
    const li = document.createElement("li");
    li.className = "sku-item";

    if (editingKey === key) {
      const editWrap = document.createElement("div");
      editWrap.className = "sku-edit-row";

      const inputsRow = document.createElement("div");
      inputsRow.className = "sku-edit-inputs";

      const codeIn = document.createElement("input");
      codeIn.type = "text";
      codeIn.className = "input input-sm input-mono";
      codeIn.value = item.code;
      codeIn.placeholder = "SKU Code";

      const descIn = document.createElement("input");
      descIn.type = "text";
      descIn.className = "input input-sm";
      descIn.value = item.description || "";
      descIn.placeholder = "Description (optional)";

      inputsRow.append(codeIn, descIn);

      const actionsRow = document.createElement("div");
      actionsRow.className = "sku-edit-actions";

      const btnCancel = document.createElement("button");
      btnCancel.type = "button";
      btnCancel.className = "btn btn-xs btn-ghost";
      btnCancel.textContent = "Cancel";
      btnCancel.addEventListener("click", () => {
        editingKey = null;
        renderSkuList();
      });

      const btnSave = document.createElement("button");
      btnSave.type = "button";
      btnSave.className = "btn btn-xs btn-dark";
      btnSave.textContent = "Save";

      const commitEdit = async () => {
        const newCode = codeIn.value.trim();
        const newDesc = descIn.value.trim();
        if (!newCode) {
          codeIn.focus();
          return;
        }
        const newKey = normalizeSkuKey(newCode);
        // Remove old entry and merge if newKey collides with another entry
        const existingOtherIdx = skus.findIndex(
          (s) => normalizeSkuKey(s.code) === newKey && normalizeSkuKey(s.code) !== key
        );
        const currentIdx = skus.findIndex((s) => normalizeSkuKey(s.code) === key);
        if (currentIdx !== -1) {
          if (existingOtherIdx !== -1) {
            skus[existingOtherIdx] = { code: newCode, description: newDesc };
            skus.splice(currentIdx, 1);
          } else {
            skus[currentIdx] = { code: newCode, description: newDesc };
          }
        }
        editingKey = null;
        await persistSkus();
        showToast(`Updated SKU ${newCode}.`, "success", 2500);
      };

      btnSave.addEventListener("click", commitEdit);
      codeIn.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commitEdit();
        if (e.key === "Escape") {
          editingKey = null;
          renderSkuList();
        }
      });
      descIn.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commitEdit();
        if (e.key === "Escape") {
          editingKey = null;
          renderSkuList();
        }
      });

      actionsRow.append(btnCancel, btnSave);
      editWrap.append(inputsRow, actionsRow);
      li.appendChild(editWrap);
    } else {
      const info = document.createElement("div");
      info.className = "sku-info";

      const codeEl = document.createElement("span");
      codeEl.className = "sku-code";
      codeEl.textContent = item.code;
      info.appendChild(codeEl);

      if (item.description) {
        const descEl = document.createElement("span");
        descEl.className = "sku-desc";
        descEl.textContent = item.description;
        descEl.title = item.description;
        info.appendChild(descEl);
      }

      const actions = document.createElement("div");
      actions.className = "sku-actions";

      const btnEdit = document.createElement("button");
      btnEdit.type = "button";
      btnEdit.className = "mini-btn";
      btnEdit.title = "Edit SKU";
      btnEdit.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`;
      btnEdit.addEventListener("click", () => {
        editingKey = key;
        renderSkuList();
      });

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "mini-btn delete";
      btnDel.title = "Delete SKU";
      btnDel.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>`;
      btnDel.addEventListener("click", async () => {
        skus = skus.filter((s) => normalizeSkuKey(s.code) !== key);
        await persistSkus();
        showToast(`Removed SKU ${item.code}.`, "info", 2200);
      });

      actions.append(btnEdit, btnDel);
      li.append(info, actions);
    }

    frag.appendChild(li);
  }

  skuListEl.appendChild(frag);
}

// Excel / CSV Parsing with Auto Header Detection
const SKU_HEADER_REGEX = /^(sku|sku\s*code|item\s*code|product\s*code|code|material|material\s*code|item\s*no\.?|part\s*no\.?|article)$/i;
const DESC_HEADER_REGEX = /^(desc|description|item\s*desc(ription)?|product\s*desc(ription)?|item\s*name|product\s*name|name|particulars|remarks|notes)$/i;

function parseWorksheetRows(rows) {
  const nonEmptyRows = rows
    .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? "").trim()) : []))
    .filter((r) => r.some((cell) => cell.length > 0));

  if (nonEmptyRows.length === 0) return [];

  let skuCol = 0;
  let descCol = 1;
  let startIndex = 0;

  const firstRow = nonEmptyRows[0];
  const detectedSkuCol = firstRow.findIndex((cell) => SKU_HEADER_REGEX.test(cell));
  const detectedDescCol = firstRow.findIndex((cell) => DESC_HEADER_REGEX.test(cell));

  if (detectedSkuCol !== -1 || detectedDescCol !== -1) {
    skuCol = detectedSkuCol !== -1 ? detectedSkuCol : 0;
    descCol = detectedDescCol !== -1 ? detectedDescCol : skuCol === 0 ? 1 : 0;
    startIndex = 1;
  }

  const parsed = [];
  for (let i = startIndex; i < nonEmptyRows.length; i++) {
    const row = nonEmptyRows[i];
    const code = (row[skuCol] || "").trim();
    if (!code) continue;
    const description = descCol >= 0 && descCol !== skuCol ? (row[descCol] || "").trim() : "";
    parsed.push({ code, description });
  }

  return parsed;
}

async function handleExcelFile(file) {
  if (!file) return;
  if (typeof window.XLSX === "undefined") {
    showToast("Excel parser library failed to load.", "danger");
    return;
  }

  try {
    const buffer = await file.arrayBuffer();
    const workbook = window.XLSX.read(buffer, { type: "array" });
    if (!workbook.SheetNames.length) {
      showToast("The uploaded file contains no sheets.", "warning");
      return;
    }

    let extracted = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
      extracted = parseWorksheetRows(rows);
      if (extracted.length > 0) break;
    }

    if (extracted.length === 0) {
      showToast("No valid SKU rows found in that file.", "warning");
      return;
    }

    // Deduplicate incoming rows first (last non-empty description wins)
    const incomingMap = new Map();
    for (const item of extracted) {
      const key = normalizeSkuKey(item.code);
      const prev = incomingMap.get(key);
      incomingMap.set(key, {
        code: item.code,
        description: item.description || prev?.description || ""
      });
    }

    if (importMode === "override") {
      skus = Array.from(incomingMap.values());
      await persistSkus();
      showToast(`Replaced list with ${skus.length} SKU${skus.length === 1 ? "" : "s"} from ${file.name}.`, "success");
    } else {
      const map = new Map();
      for (const existing of skus) {
        map.set(normalizeSkuKey(existing.code), { ...existing });
      }

      let added = 0;
      let updated = 0;

      for (const [key, item] of incomingMap.entries()) {
        if (map.has(key)) {
          const prev = map.get(key);
          if (item.description && item.description !== prev.description) {
            prev.description = item.description;
            updated += 1;
          }
        } else {
          map.set(key, item);
          added += 1;
        }
      }

      skus = Array.from(map.values());
      await persistSkus();
      showToast(
        `Imported from ${file.name}: ${added} added, ${updated} updated (${skus.length} total).`,
        "success"
      );
    }
  } catch (err) {
    showToast(`Failed to read file: ${err?.message || "Invalid format"}`, "danger");
  } finally {
    inputExcelFile.value = "";
  }
}

function downloadSampleTemplate() {
  if (typeof window.XLSX === "undefined") {
    showToast("Excel library unavailable.", "danger");
    return;
  }
  const rows = [
    ["SKU Code", "Description"],
    ["SKU-10025", "Out of Stock - Main Warehouse"],
    ["8804521", "Pending Replenishment (ETA Friday)"]
  ];
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 18 }, { wch: 36 }];
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, "OOS_SKUs");
  window.XLSX.writeFile(wb, "TE_OOS_SKU_Template.xlsx");
}

// Event Listeners
formActivate.addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = inputActivationCode.value.trim();
  if (!code) return;

  btnActivate.disabled = true;
  btnActivate.textContent = "Verifying...";
  activateError.classList.add("hidden");
  activateContactBox.classList.add("hidden");

  const res = await sendBgMessage({ type: "TEOCG_ACTIVATE", code });

  btnActivate.disabled = false;
  btnActivate.textContent = "Activate & Verify";

  if (res?.ok) {
    inputActivationCode.value = "";
    renderLicenseState(res.license);
    await loadWorkspaceData();
    showToast("Extension activated successfully!", "success");
  } else {
    activateError.textContent = res?.message || "Activation failed.";
    activateError.classList.remove("hidden");
    if (res?.showContact || res?.reason === "inactive") {
      activateContactBox.classList.remove("hidden");
    }
  }
});

btnRetryVerify.addEventListener("click", async () => {
  btnRetryVerify.disabled = true;
  btnRetryVerify.textContent = "Checking...";
  blockedFeedback.classList.add("hidden");

  const res = await refreshLicense(true);

  btnRetryVerify.disabled = false;
  btnRetryVerify.textContent = "Retry Verification";

  if (res?.license && isLicenseUsable(res.license)) {
    await loadWorkspaceData();
    showToast("License verified!", "success");
  } else {
    blockedFeedback.textContent =
      res?.license?.lastError || "Still unable to verify an active license.";
    blockedFeedback.classList.remove("hidden");
  }
});

btnSwitchCode.addEventListener("click", () => {
  activateError.classList.add("hidden");
  activateContactBox.classList.add("hidden");
  inputActivationCode.value = "";
  showOnlyView(viewActivate);
  inputActivationCode.focus();
});

async function handleManualReverify() {
  btnReverifyHeader.classList.add("spinning");
  btnReverifyHeader.disabled = true;
  const res = await refreshLicense(true);
  btnReverifyHeader.classList.remove("spinning");
  btnReverifyHeader.disabled = false;

  if (res?.license?.status === "active") {
    showToast("License confirmed active online.", "success", 2800);
  } else if (res?.license?.status === "grace") {
    showToast("Still offline — 7-day grace period active.", "warning", 3200);
  }
}

btnReverifyHeader.addEventListener("click", handleManualReverify);
btnGraceVerify.addEventListener("click", handleManualReverify);

// Tabs
tabManual.addEventListener("click", () => {
  tabManual.classList.add("active");
  tabManual.setAttribute("aria-selected", "true");
  tabExcel.classList.remove("active");
  tabExcel.setAttribute("aria-selected", "false");
  panelManual.classList.remove("hidden");
  panelExcel.classList.add("hidden");
  inputSkuCode.focus();
});

tabExcel.addEventListener("click", () => {
  tabExcel.classList.add("active");
  tabExcel.setAttribute("aria-selected", "true");
  tabManual.classList.remove("active");
  tabManual.setAttribute("aria-selected", "false");
  panelExcel.classList.remove("hidden");
  panelManual.classList.add("hidden");
});

// Import Mode Toggle
async function setImportMode(mode) {
  importMode = mode === "override" ? "override" : "add";
  applyImportModeUI();
  await chrome.storage.local.set({ [STORAGE_KEYS.IMPORT_MODE]: importMode });
}

modeAddBtn.addEventListener("click", () => setImportMode("add"));
modeOverrideBtn.addEventListener("click", () => setImportMode("override"));

// Manual SKU Add
formManualSku.addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = inputSkuCode.value.trim();
  const description = inputSkuDesc.value.trim();
  if (!code) return;

  const key = normalizeSkuKey(code);
  const existingIdx = skus.findIndex((s) => normalizeSkuKey(s.code) === key);

  if (existingIdx !== -1) {
    skus[existingIdx] = {
      code,
      description: description || skus[existingIdx].description || ""
    };
    await persistSkus();
    showToast(`Updated existing SKU ${code}.`, "info", 2500);
  } else {
    skus.unshift({ code, description });
    await persistSkus();
    showToast(`Added SKU ${code}.`, "success", 2200);
  }

  inputSkuCode.value = "";
  inputSkuDesc.value = "";
  inputSkuCode.focus();
});

// Excel Upload & Drag-Drop
inputExcelFile.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) handleExcelFile(file);
});

dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("dragover");
});

dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file) handleExcelFile(file);
});

btnDownloadTemplate.addEventListener("click", downloadSampleTemplate);

// Search & Clear All SKUs
inputSkuSearch.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderSkuList();
});

btnClearSkus.addEventListener("click", async () => {
  if (skus.length === 0) return;

  if (!clearAllArmed) {
    clearAllArmed = true;
    btnClearSkus.textContent = "Confirm Clear?";
    btnClearSkus.classList.add("confirming");
    clearTimeout(clearAllTimer);
    clearAllTimer = setTimeout(() => {
      clearAllArmed = false;
      btnClearSkus.textContent = "Clear All";
      btnClearSkus.classList.remove("confirming");
    }, 3500);
    return;
  }

  clearAllArmed = false;
  clearTimeout(clearAllTimer);
  btnClearSkus.textContent = "Clear All";
  btnClearSkus.classList.remove("confirming");
  skus = [];
  editingKey = null;
  await persistSkus();
  showToast("Cleared all SKUs.", "info", 2500);
});

// Find SKU & Clear Page
async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

btnFindSku.addEventListener("click", async () => {
  if (skus.length === 0) {
    showToast("Add or import at least one out-of-stock SKU first.", "warning");
    return;
  }

  const tab = await getActiveTab();
  if (!tab?.id) {
    showToast("No active browser tab found.", "danger");
    return;
  }

  btnFindSku.disabled = true;
  const originalHtml = btnFindSku.innerHTML;
  btnFindSku.textContent = "Scanning page...";

  const res = await sendBgMessage({ type: "TEOCG_SCAN_TAB", tabId: tab.id });

  btnFindSku.disabled = false;
  btnFindSku.innerHTML = originalHtml;

  if (!res?.ok) {
    if (res?.licenseBlocked && res?.license) {
      renderLicenseState(res.license);
      return;
    }
    showToast(res?.error || "Scan failed on this tab.", "danger", 5000);
    return;
  }

  // Close the extension popup automatically so the Top-Right Findings panel is immediately visible
  window.close();
});

btnClearPage.addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  const res = await sendBgMessage({ type: "TEOCG_CLEAR_TAB", tabId: tab.id });
  if (res?.ok) {
    showToast("Cleared page highlights and Findings panel.", "info", 2500);
  } else {
    showToast("Nothing to clear on this page.", "info", 2000);
  }
});

// Init
(async function init() {
  showOnlyView(viewLoading);
  await loadWorkspaceData();
  await refreshLicense(false);
})();

