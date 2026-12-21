// Copyright (c) 2026 Joshua Alforque Ocampo. All Rights Reserved.
(() => {
  if (window.__TEOCG_INSTALLED__) return;
  window.__TEOCG_INSTALLED__ = true;

  const STYLE_ID = "teocg-page-styles";
  const OVERLAY_HOST_ID = "teocg-overlay-host";
  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEMPLATE",
    "SVG",
    "HEAD",
    "META",
    "LINK",
    "TITLE",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "CANVAS"
  ]);
  const SKIP_INPUT_TYPES = new Set([
    "hidden",
    "password",
    "checkbox",
    "radio",
    "file",
    "submit",
    "button",
    "reset",
    "image",
    "range",
    "color"
  ]);

  let matchCounter = 0;
  // matchId -> { el, checkBtn, row, skuMeta, sourceType, verified }
  const matchRecords = new Map();
  // { wrap, originalText }
  const insertedWraps = [];
  // { el, checkBtn, hadTitle, prevTitle, matchIds }
  const modifiedInputs = [];
  const highlightedRows = new Set();
  const unclippedElements = new Set();

  let overlayState = {
    collapsed: false,
    customPos: null, // { left, top }
    cycleIndexBySku: new Map(),
    summary: null,
    verifiedKeys: new Set() // `${frameId}:${matchId}`
  };

  function ensurePageStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      span.teocg-hl-wrap {
        position: relative !important;
        z-index: 2 !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 2px !important;
        vertical-align: baseline !important;
        max-width: none !important;
      }
      .teocg-unclip {
        overflow: visible !important;
      }
      mark.teocg-hl-mark {
        background: #fef08a !important;
        color: #991b1b !important;
        border: 1px solid #dc2626 !important;
        border-radius: 3px !important;
        padding: 0 2px !important;
        font-weight: 700 !important;
        box-shadow: 0 0 0 1px rgba(220, 38, 38, 0.18) !important;
        display: inline !important;
        transition: background-color 0.18s ease, color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease !important;
      }
      mark.teocg-hl-mark.teocg-verified {
        background: #dcfce7 !important;
        color: #166534 !important;
        border-color: #16a34a !important;
        box-shadow: 0 0 0 1px rgba(22, 163, 74, 0.22) !important;
      }
      button.teocg-check-btn {
        all: unset !important;
        box-sizing: border-box !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        flex-shrink: 0 !important;
        width: 15px !important;
        height: 15px !important;
        min-width: 15px !important;
        border-radius: 3px !important;
        border: 1.5px solid #dc2626 !important;
        background: #ffffff !important;
        color: #dc2626 !important;
        font-family: "Segoe UI", Arial, sans-serif !important;
        font-size: 10px !important;
        font-weight: 800 !important;
        line-height: 1 !important;
        cursor: pointer !important;
        user-select: none !important;
        vertical-align: middle !important;
        transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.08s ease !important;
      }
      button.teocg-check-btn:hover {
        background: #fee2e2 !important;
        transform: scale(1.08) !important;
      }
      button.teocg-check-btn.teocg-verified {
        background: #16a34a !important;
        border-color: #15803d !important;
        color: #ffffff !important;
      }
      button.teocg-check-btn.teocg-verified:hover {
        background: #15803d !important;
      }
      button.teocg-check-input-btn {
        margin-left: 4px !important;
      }
      .teocg-hl-input {
        background-color: #fee2e2 !important;
        color: #991b1b !important;
        outline: 2px solid #dc2626 !important;
        outline-offset: -1px !important;
        box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.25) !important;
        transition: background-color 0.18s ease, color 0.18s ease, outline-color 0.18s ease, box-shadow 0.18s ease !important;
      }
      .teocg-hl-input.teocg-verified {
        background-color: #dcfce7 !important;
        color: #166534 !important;
        outline-color: #16a34a !important;
        box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.25) !important;
      }
      tr.teocg-hl-row,
      tr.teocg-hl-row > td,
      tr.teocg-hl-row > th {
        background-color: #fef2f2 !important;
        transition: background-color 0.18s ease !important;
      }
      tr.teocg-hl-row {
        outline: 1.5px solid #ef4444 !important;
        outline-offset: -1px !important;
      }
      tr.teocg-hl-row.teocg-row-verified,
      tr.teocg-hl-row.teocg-row-verified > td,
      tr.teocg-hl-row.teocg-row-verified > th {
        background-color: #f0fdf4 !important;
      }
      tr.teocg-hl-row.teocg-row-verified {
        outline-color: #22c55e !important;
      }
      @keyframes teocg-pulse-ring {
        0% {
          box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.85);
          background-color: #fde047;
        }
        50% {
          box-shadow: 0 0 0 10px rgba(220, 38, 38, 0);
          background-color: #fca5a5;
        }
        100% {
          box-shadow: 0 0 0 0 rgba(220, 38, 38, 0);
        }
      }
      @keyframes teocg-pulse-green {
        0% {
          box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.85);
        }
        50% {
          box-shadow: 0 0 0 10px rgba(22, 163, 74, 0);
        }
        100% {
          box-shadow: 0 0 0 0 rgba(22, 163, 74, 0);
        }
      }
      .teocg-hl-pulse {
        animation: teocg-pulse-ring 0.65s ease-out 2 !important;
      }
      .teocg-verified.teocg-hl-pulse,
      .teocg-row-verified.teocg-hl-pulse {
        animation: teocg-pulse-green 0.65s ease-out 2 !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function removePageStyles() {
    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function buildChunkedRegexes(skuKeys) {
    const sorted = [...skuKeys].sort((a, b) => b.length - a.length);
    const chunkSize = 250;
    const regexes = [];

    for (let i = 0; i < sorted.length; i += chunkSize) {
      const chunk = sorted.slice(i, i + chunkSize).map(escapeRegex);
      if (chunk.length === 0) continue;
      const pattern = `(?<![A-Za-z0-9_-])(?:${chunk.join("|")})(?![A-Za-z0-9_-])`;
      regexes.push(new RegExp(pattern, "gi"));
    }

    return regexes;
  }

  function findTokenMatches(text, regexes) {
    if (!text || regexes.length === 0) return [];
    const raw = [];

    for (const rx of regexes) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(text)) !== null) {
        const value = m[0];
        if (!value) {
          rx.lastIndex += 1;
          continue;
        }
        raw.push({
          start: m.index,
          end: m.index + value.length,
          text: value,
          skuKey: value.toUpperCase()
        });
      }
    }

    if (raw.length <= 1) return raw;

    raw.sort((a, b) => a.start - b.start || b.end - a.end);
    const merged = [];
    let lastEnd = -1;
    for (const item of raw) {
      if (item.start >= lastEnd) {
        merged.push(item);
        lastEnd = item.end;
      }
    }
    return merged;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    if (SKIP_TAGS.has(el.tagName)) return false;
    if (el.closest(`#${OVERLAY_HOST_ID}`)) return false;

    const rects = el.getClientRects();
    if (!rects || rects.length === 0) return false;

    const style = window.getComputedStyle(el);
    if (
      !style ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      parseFloat(style.opacity) === 0
    ) {
      return false;
    }

    return true;
  }

  function getSafeRow(el) {
    const tr = el?.closest?.("tr");
    if (!tr) return null;
    if (tr.querySelector("table")) return null;
    return tr;
  }

  function highlightContainingRow(el) {
    const tr = getSafeRow(el);
    if (!tr) return null;
    tr.classList.add("teocg-hl-row");
    tr.classList.remove("teocg-row-verified");
    highlightedRows.add(tr);
    return tr;
  }

  function unclipContainingCell(el) {
    let cur = el;
    let steps = 0;
    while (cur && cur.nodeType === Node.ELEMENT_NODE && steps < 4) {
      const style = window.getComputedStyle(cur);
      if (style && (style.overflow === "hidden" || style.overflowX === "hidden")) {
        cur.classList.add("teocg-unclip");
        unclippedElements.add(cur);
      }
      if (cur.tagName === "TD" || cur.tagName === "TH") break;
      cur = cur.parentElement;
      steps += 1;
    }
  }

  function refreshRowVerifiedState(row) {
    if (!row || !row.isConnected) return;
    let hasRecordsInRow = false;
    let allVerified = true;

    for (const rec of matchRecords.values()) {
      if (rec.row === row) {
        hasRecordsInRow = true;
        if (!rec.verified) {
          allVerified = false;
          break;
        }
      }
    }

    if (hasRecordsInRow && allVerified) {
      row.classList.add("teocg-row-verified");
    } else {
      row.classList.remove("teocg-row-verified");
    }
  }

  function formatTooltip(skuMeta, verified = false) {
    const prefix = verified ? "CLEARED & VERIFIED" : "OUT OF STOCK";
    if (!skuMeta) return prefix;
    return skuMeta.description
      ? `${prefix}: ${skuMeta.code} — ${skuMeta.description}`
      : `${prefix}: ${skuMeta.code}`;
  }

  function applyMatchVerifiedVisual(matchId, verified) {
    const rec = matchRecords.get(matchId);
    if (!rec) return;

    rec.verified = Boolean(verified);

    if (rec.sourceType === "text") {
      rec.el.classList.toggle("teocg-verified", rec.verified);
      rec.el.title = formatTooltip(rec.skuMeta, rec.verified);
      if (rec.checkBtn) {
        rec.checkBtn.classList.toggle("teocg-verified", rec.verified);
        rec.checkBtn.setAttribute("aria-pressed", rec.verified ? "true" : "false");
        rec.checkBtn.title = rec.verified
          ? "Cleared & verified (click to mark as pending)"
          : "Mark this finding as cleared & verified";
      }
    } else if (rec.sourceType === "input") {
      // An input might contain multiple matched SKUs; mark green once all SKUs in it are verified
      const inputInfo = modifiedInputs.find((i) => i.el === rec.el);
      const allInputVerified = inputInfo
        ? inputInfo.matchIds.every((id) => matchRecords.get(id)?.verified)
        : rec.verified;

      rec.el.classList.toggle("teocg-verified", allInputVerified);
      if (inputInfo?.checkBtn) {
        inputInfo.checkBtn.classList.toggle("teocg-verified", allInputVerified);
        inputInfo.checkBtn.setAttribute("aria-pressed", allInputVerified ? "true" : "false");
        inputInfo.checkBtn.title = allInputVerified
          ? "Cleared & verified (click to mark as pending)"
          : "Mark this finding as cleared & verified";
      }
    }

    if (rec.row) {
      refreshRowVerifiedState(rec.row);
    }
  }

  function createInlineCheckButton(onToggle) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "teocg-check-btn";
    btn.textContent = "✓";
    btn.setAttribute("aria-label", "Mark finding as cleared and verified");
    btn.setAttribute("aria-pressed", "false");
    btn.title = "Mark this finding as cleared & verified";

    const stopOnly = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    btn.addEventListener("mousedown", stopOnly);
    btn.addEventListener("pointerdown", stopOnly);
    btn.addEventListener("click", (e) => {
      stopOnly(e);
      onToggle();
    });

    return btn;
  }

  function clearHighlightsOnly() {
    for (const item of insertedWraps) {
      const parent = item.wrap.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(item.originalText), item.wrap);
        parent.normalize();
      }
    }
    insertedWraps.length = 0;

    for (const info of modifiedInputs) {
      info.el.classList.remove("teocg-hl-input", "teocg-verified", "teocg-hl-pulse");
      info.el.removeAttribute("data-teocg-sku");
      if (info.checkBtn && info.checkBtn.parentNode) {
        info.checkBtn.remove();
      }
      if (info.hadTitle) {
        info.el.setAttribute("title", info.prevTitle);
      } else {
        info.el.removeAttribute("title");
      }
    }
    modifiedInputs.length = 0;

    for (const tr of highlightedRows) {
      tr.classList.remove("teocg-hl-row", "teocg-row-verified", "teocg-hl-pulse");
    }
    highlightedRows.clear();

    for (const el of unclippedElements) {
      el.classList.remove("teocg-unclip");
    }
    unclippedElements.clear();

    matchRecords.clear();
    matchCounter = 0;
  }

  function removeOverlay() {
    const host = document.getElementById(OVERLAY_HOST_ID);
    if (host) host.remove();
    overlayState.cycleIndexBySku.clear();
    overlayState.verifiedKeys.clear();
    overlayState.summary = null;
  }

  function clear() {
    clearHighlightsOnly();
    removeOverlay();
    removePageStyles();
  }

  function sendRuntimeMessage(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(payload, (resp) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(resp || { ok: false });
          }
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message });
      }
    });
  }

  function scan(skuList) {
    clearHighlightsOnly();

    if (!document.body || !Array.isArray(skuList) || skuList.length === 0) {
      return { matches: [] };
    }

    const skuMetaMap = new Map();
    for (const item of skuList) {
      const code = String(item?.code ?? "").trim();
      if (!code) continue;
      skuMetaMap.set(code.toUpperCase(), {
        code,
        description: String(item?.description ?? "").trim()
      });
    }

    if (skuMetaMap.size === 0) {
      return { matches: [] };
    }

    const regexes = buildChunkedRegexes(Array.from(skuMetaMap.keys()));
    const matches = [];

    // Pass 1: Collect matching visible text nodes first
    const textTargets = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) {
          return NodeFilter.FILTER_REJECT;
        }
        const parent = node.parentElement;
        if (!parent || !isElementVisible(parent)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (parent.closest(".teocg-hl-wrap")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let currentNode;
    while ((currentNode = walker.nextNode())) {
      const found = findTokenMatches(currentNode.nodeValue, regexes);
      if (found.length > 0) {
        textTargets.push({ node: currentNode, found });
      }
    }

    if (textTargets.length > 0) {
      ensurePageStyles();
    }

    for (const { node, found } of textTargets) {
      const parent = node.parentNode;
      if (!parent) continue;

      const text = node.nodeValue;
      const frag = document.createDocumentFragment();
      const row = parent instanceof Element ? highlightContainingRow(parent) : null;
      if (parent instanceof Element) {
        unclipContainingCell(parent);
      }
      let cursor = 0;

      for (const m of found) {
        if (m.start > cursor) {
          frag.appendChild(document.createTextNode(text.slice(cursor, m.start)));
        }

        const matchId = `m_${++matchCounter}`;
        const matchedSlice = text.slice(m.start, m.end);
        const skuMeta = skuMetaMap.get(m.skuKey);

        const wrap = document.createElement("span");
        wrap.className = "teocg-hl-wrap";
        wrap.dataset.teocgId = matchId;

        const mark = document.createElement("mark");
        mark.className = "teocg-hl-mark";
        mark.dataset.teocgId = matchId;
        mark.dataset.teocgSku = m.skuKey;
        mark.title = formatTooltip(skuMeta, false);
        mark.textContent = matchedSlice;

        const checkBtn = createInlineCheckButton(() => {
          const rec = matchRecords.get(matchId);
          if (!rec) return;
          const nextState = !rec.verified;
          applyMatchVerifiedVisual(matchId, nextState);
          sendRuntimeMessage({
            type: "TEOCG_MATCH_VERIFIED_CHANGED",
            matchId,
            verified: nextState
          });
        });

        wrap.append(mark, checkBtn);
        frag.appendChild(wrap);

        insertedWraps.push({ wrap, originalText: matchedSlice });
        matchRecords.set(matchId, {
          el: mark,
          checkBtn,
          row,
          skuMeta,
          sourceType: "text",
          verified: false
        });
        matches.push({ matchId, skuKey: m.skuKey, sourceType: "text" });

        cursor = m.end;
      }

      if (cursor < text.length) {
        frag.appendChild(document.createTextNode(text.slice(cursor)));
      }

      parent.replaceChild(frag, node);
    }

    // Pass 2: Scan visible form controls (input, textarea, select)
    const controls = document.body.querySelectorAll("input, textarea, select");
    for (const el of controls) {
      if (!isElementVisible(el)) continue;

      let valueToInspect = "";
      if (el.tagName === "INPUT") {
        const type = (el.getAttribute("type") || "text").toLowerCase();
        if (SKIP_INPUT_TYPES.has(type)) continue;
        valueToInspect = el.value || "";
      } else if (el.tagName === "TEXTAREA") {
        valueToInspect = el.value || "";
      } else if (el.tagName === "SELECT") {
        const opt = el.options?.[el.selectedIndex];
        valueToInspect = opt ? `${opt.value} ${opt.text}` : el.value || "";
      }

      if (!valueToInspect.trim()) continue;
      const found = findTokenMatches(valueToInspect, regexes);
      if (found.length === 0) continue;

      ensurePageStyles();

      const uniqueKeysInEl = [...new Set(found.map((f) => f.skuKey))];
      const hadTitle = el.hasAttribute("title");
      const prevTitle = el.getAttribute("title") || "";
      const row = highlightContainingRow(el);
      unclipContainingCell(el.parentElement);
      const inputMatchIds = [];

      const checkBtn = createInlineCheckButton(() => {
        const allCurrentlyVerified = inputMatchIds.every(
          (id) => matchRecords.get(id)?.verified
        );
        const nextState = !allCurrentlyVerified;
        for (const id of inputMatchIds) {
          applyMatchVerifiedVisual(id, nextState);
          sendRuntimeMessage({
            type: "TEOCG_MATCH_VERIFIED_CHANGED",
            matchId: id,
            verified: nextState
          });
        }
      });
      checkBtn.classList.add("teocg-check-input-btn");
      el.insertAdjacentElement("afterend", checkBtn);

      el.classList.add("teocg-hl-input");
      el.setAttribute("data-teocg-sku", uniqueKeysInEl.join(","));
      el.setAttribute(
        "title",
        uniqueKeysInEl.map((k) => formatTooltip(skuMetaMap.get(k), false)).join(" | ")
      );

      for (const skuKey of uniqueKeysInEl) {
        const matchId = `m_${++matchCounter}`;
        inputMatchIds.push(matchId);
        matchRecords.set(matchId, {
          el,
          checkBtn,
          row,
          skuMeta: skuMetaMap.get(skuKey),
          sourceType: "input",
          verified: false
        });
        matches.push({ matchId, skuKey, sourceType: "input" });
      }

      modifiedInputs.push({ el, checkBtn, hadTitle, prevTitle, matchIds: inputMatchIds });
    }

    return { matches };
  }

  function setMatchesVerified(matchIds, verified) {
    if (!Array.isArray(matchIds)) return;
    for (const id of matchIds) {
      applyMatchVerifiedVisual(id, Boolean(verified));
    }
  }

  function focusMatch(matchId) {
    const rec = matchRecords.get(matchId);
    const el = rec?.el;
    if (!el || !el.isConnected) return false;

    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });

    el.classList.remove("teocg-hl-pulse");
    void el.offsetWidth;
    el.classList.add("teocg-hl-pulse");

    if (rec.row && rec.row.isConnected) {
      rec.row.classList.remove("teocg-hl-pulse");
      void rec.row.offsetWidth;
      rec.row.classList.add("teocg-hl-pulse");
    }
    return true;
  }

  // Top-Right Shadow DOM Overlay (rendered in top frame only)
  function syncVerifiedFromFrame(frameId, matchId, verified) {
    if (!overlayState.summary) return;
    const key = `${frameId}:${matchId}`;
    if (verified) {
      overlayState.verifiedKeys.add(key);
    } else {
      overlayState.verifiedKeys.delete(key);
    }
    drawOverlayContent();
  }

  function renderOverlay(summary) {
    removeOverlay();
    overlayState.summary = summary;
    overlayState.verifiedKeys = new Set();
    drawOverlayContent();
  }

  function drawOverlayContent() {
    const summary = overlayState.summary;
    if (!summary) return;

    let host = document.getElementById(OVERLAY_HOST_ID);
    let shadow;

    if (!host) {
      host = document.createElement("div");
      host.id = OVERLAY_HOST_ID;
      host.style.position = "fixed";
      host.style.zIndex = "2147483647";
      host.style.margin = "0";
      host.style.padding = "0";

      if (overlayState.customPos) {
        host.style.left = `${overlayState.customPos.left}px`;
        host.style.top = `${overlayState.customPos.top}px`;
        host.style.right = "auto";
      } else {
        host.style.top = "16px";
        host.style.right = "16px";
      }

      shadow = host.attachShadow({ mode: "open" });
      document.documentElement.appendChild(host);
    } else {
      shadow = host.shadowRoot;
      shadow.innerHTML = "";
    }

    const totalHits = summary.totalHits || 0;
    const totalVerified = overlayState.verifiedKeys.size;
    const hasFindings = summary.uniqueMatchedCount > 0;
    const allVerified = hasFindings && totalHits > 0 && totalVerified >= totalHits;
    const isAlert = hasFindings && !allVerified;

    const scannedTime = new Date(summary.scannedAt || Date.now()).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
      }
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }
      .panel {
        width: 344px;
        max-width: calc(100vw - 24px);
        background: #ffffff;
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(22, 22, 29, 0.28), 0 2px 8px rgba(168, 85, 247, 0.14);
        border: 1px solid ${isAlert ? "#fecdd3" : "#86efac"};
        overflow: hidden;
        color: #1c1d24;
        font-size: 13px;
        user-select: none;
      }
      .header {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px 12px;
        background: ${
          isAlert
            ? "linear-gradient(135deg, #1b1724 0%, #4c1130 48%, #be123c 100%)"
            : "linear-gradient(135deg, #16161d 0%, #14362a 55%, #15803d 100%)"
        };
        color: #ffffff;
        cursor: grab;
      }
      .header::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 2.5px;
        background: ${
          isAlert
            ? "linear-gradient(90deg, #38bdf8 0%, #c026d3 50%, #f43f5e 100%)"
            : "linear-gradient(90deg, #38bdf8 0%, #a855f7 45%, #22c55e 100%)"
        };
      }
      .header:active {
        cursor: grabbing;
      }
      .header-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .badge-icon {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        background: ${isAlert ? "rgba(244, 63, 94, 0.28)" : "rgba(34, 197, 94, 0.28)"};
        border: 1px solid ${isAlert ? "rgba(253, 164, 175, 0.55)" : "rgba(134, 239, 172, 0.6)"};
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 800;
        font-size: 13px;
        flex-shrink: 0;
      }
      .title-wrap {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .title {
        font-size: 13px;
        font-weight: 700;
        line-height: 1.2;
      }
      .subtitle {
        font-size: 11px;
        color: ${isAlert ? "#fecdd3" : "#bbf7d0"};
        margin-top: 1px;
      }
      .header-btns {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .hbtn {
        width: 24px;
        height: 24px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.24);
        background: rgba(255, 255, 255, 0.12);
        color: #ffffff;
        font-size: 14px;
        font-weight: 700;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 0.15s ease;
      }
      .hbtn:hover {
        background: rgba(217, 70, 239, 0.35);
      }
      .body {
        display: flex;
        flex-direction: column;
      }
      .body.collapsed {
        display: none;
      }
      .hint {
        padding: 7px 12px;
        font-size: 11px;
        color: ${allVerified ? "#166534" : "#9f1239"};
        background: ${allVerified ? "#f0fdf4" : "#fff1f2"};
        border-bottom: 1px solid ${allVerified ? "#bbf7d0" : "#fecdd3"};
      }
      .list {
        list-style: none;
        max-height: 310px;
        overflow-y: auto;
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .finding-row {
        display: flex;
        align-items: stretch;
        gap: 6px;
      }
      .finding-check {
        width: 28px;
        flex-shrink: 0;
        border-radius: 8px;
        border: 1.5px solid #e2d8f0;
        background: #ffffff;
        color: #9ca3af;
        font-size: 14px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }
      .finding-check:hover {
        border-color: #16a34a;
        background: #f0fdf4;
        color: #16a34a;
      }
      .finding-check.checked {
        background: #16a34a;
        border-color: #15803d;
        color: #ffffff;
      }
      .finding-check.partial {
        background: #dcfce7;
        border-color: #22c55e;
        color: #15803d;
      }
      .finding-btn {
        flex: 1;
        min-width: 0;
        text-align: left;
        border: 1px solid #f3e8ff;
        background: #fdfcff;
        border-radius: 8px;
        padding: 8px 10px;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 3px;
        transition: background 0.15s ease, border-color 0.15s ease, transform 0.05s ease;
      }
      .finding-btn:hover {
        background: #faf5ff;
        border-color: #d946ef;
      }
      .finding-btn.verified {
        border-color: #86efac;
        background: #f0fdf4;
      }
      .finding-btn.verified:hover {
        background: #dcfce7;
        border-color: #22c55e;
      }
      .finding-btn:active {
        transform: translateY(1px);
      }
      .finding-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .sku-code {
        font-family: Consolas, "Cascadia Mono", ui-monospace, monospace;
        font-size: 12.5px;
        font-weight: 700;
        color: #9f1239;
        word-break: break-all;
      }
      .finding-btn.verified .sku-code {
        color: #166534;
      }
      .pills-wrap {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .hit-pill {
        font-size: 10.5px;
        font-weight: 700;
        background: linear-gradient(135deg, #9333ea 0%, #e11d48 100%);
        color: #ffffff;
        padding: 2px 7px;
        border-radius: 999px;
      }
      .verified-pill {
        font-size: 10px;
        font-weight: 700;
        background: #16a34a;
        color: #ffffff;
        padding: 2px 7px;
        border-radius: 999px;
      }
      .verified-pill.partial {
        background: #dcfce7;
        color: #166534;
        border: 1px solid #86efac;
      }
      .sku-desc {
        font-size: 11.5px;
        color: #4b5563;
        line-height: 1.35;
        user-select: text;
      }
      .clear-card-body {
        padding: 12px;
        font-size: 12px;
        color: #166534;
        background: #f0fdf4;
        line-height: 1.45;
      }
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        background: #f5f5fa;
        border-top: 1px solid #e3e1ed;
      }
      .timestamp {
        font-size: 10.5px;
        color: #646578;
      }
      .footer-actions {
        display: flex;
        gap: 6px;
      }
      .fbtn {
        border: 1px solid #ccc8dc;
        background: #ffffff;
        color: #1c1d24;
        border-radius: 6px;
        padding: 4px 9px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease;
      }
      .fbtn:hover {
        background: #faf5ff;
        border-color: #c084fc;
        color: #7e22ce;
      }
      .fbtn.danger {
        color: #be123c;
        border-color: #fecdd3;
        background: #fff1f2;
      }
      .fbtn.danger:hover {
        background: #ffe4e6;
      }
    `;

    const panel = document.createElement("div");
    panel.className = "panel";

    // Header
    const header = document.createElement("div");
    header.className = "header";
    header.title = "Drag to move";

    const headerLeft = document.createElement("div");
    headerLeft.className = "header-left";

    const badgeIcon = document.createElement("div");
    badgeIcon.className = "badge-icon";
    badgeIcon.textContent = isAlert ? "!" : "✓";

    const titleWrap = document.createElement("div");
    titleWrap.className = "title-wrap";

    const titleEl = document.createElement("div");
    titleEl.className = "title";
    if (!hasFindings) {
      titleEl.textContent = "All Clear — No OOS Found";
    } else if (allVerified) {
      titleEl.textContent = "All Findings Verified";
    } else {
      titleEl.textContent = "OOS SKU Findings";
    }

    const subEl = document.createElement("div");
    subEl.className = "subtitle";
    if (!hasFindings) {
      subEl.textContent = `Checked ${summary.totalSkusChecked} out-of-stock SKU${summary.totalSkusChecked === 1 ? "" : "s"}`;
    } else {
      subEl.textContent = `${summary.uniqueMatchedCount} SKU${summary.uniqueMatchedCount === 1 ? "" : "s"} · ${totalVerified}/${totalHits} verified`;
    }

    titleWrap.append(titleEl, subEl);
    headerLeft.append(badgeIcon, titleWrap);

    const headerBtns = document.createElement("div");
    headerBtns.className = "header-btns";

    const btnCollapse = document.createElement("button");
    btnCollapse.type = "button";
    btnCollapse.className = "hbtn";
    btnCollapse.title = overlayState.collapsed ? "Expand" : "Minimize";
    btnCollapse.textContent = overlayState.collapsed ? "+" : "−";

    const btnClose = document.createElement("button");
    btnClose.type = "button";
    btnClose.className = "hbtn";
    btnClose.title = "Clear highlights & close";
    btnClose.textContent = "×";

    headerBtns.append(btnCollapse, btnClose);
    header.append(headerLeft, headerBtns);

    // Body
    const body = document.createElement("div");
    body.className = overlayState.collapsed ? "body collapsed" : "body";

    if (hasFindings) {
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = allVerified
        ? "All out-of-stock findings on this page have been checked & verified."
        : "Click a SKU to jump to it. Click ✓ beside any finding (or left of a SKU) to mark cleared & verified.";
      body.appendChild(hint);

      const list = document.createElement("ul");
      list.className = "list";

      for (const item of summary.findings) {
        const verifiedCount = item.occurrences.filter((occ) =>
          overlayState.verifiedKeys.has(`${occ.frameId}:${occ.matchId}`)
        ).length;
        const itemAllVerified = verifiedCount === item.occurrences.length && item.occurrences.length > 0;
        const itemPartialVerified = verifiedCount > 0 && !itemAllVerified;

        const li = document.createElement("li");
        li.className = "finding-row";

        const checkBtn = document.createElement("button");
        checkBtn.type = "button";
        checkBtn.className = `finding-check${itemAllVerified ? " checked" : itemPartialVerified ? " partial" : ""}`;
        checkBtn.textContent = "✓";
        checkBtn.title = itemAllVerified
          ? `Unmark all ${item.totalCount} occurrences of ${item.code}`
          : `Mark all ${item.totalCount} occurrences of ${item.code} as cleared & verified`;

        checkBtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const nextState = !itemAllVerified;
          const byFrame = {};
          for (const occ of item.occurrences) {
            const key = `${occ.frameId}:${occ.matchId}`;
            if (nextState) {
              overlayState.verifiedKeys.add(key);
            } else {
              overlayState.verifiedKeys.delete(key);
            }
            if (!byFrame[occ.frameId]) byFrame[occ.frameId] = [];
            byFrame[occ.frameId].push(occ.matchId);
          }

          // Update top frame immediately if any occurrences are in frame 0
          if (byFrame[0]) {
            setMatchesVerified(byFrame[0], nextState);
            delete byFrame[0];
          }
          // Update child iframes via background
          if (Object.keys(byFrame).length > 0) {
            await sendRuntimeMessage({
              type: "TEOCG_SET_MATCHES_VERIFIED",
              itemsByFrame: byFrame,
              verified: nextState
            });
          }

          drawOverlayContent();
        });

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `finding-btn${itemAllVerified ? " verified" : ""}`;

        const top = document.createElement("div");
        top.className = "finding-top";

        const codeEl = document.createElement("span");
        codeEl.className = "sku-code";
        codeEl.textContent = item.code;

        const pillsWrap = document.createElement("span");
        pillsWrap.className = "pills-wrap";

        if (itemAllVerified) {
          const vPill = document.createElement("span");
          vPill.className = "verified-pill";
          vPill.textContent = `✓ ${verifiedCount}/${item.totalCount}`;
          pillsWrap.appendChild(vPill);
        } else {
          if (verifiedCount > 0) {
            const vPill = document.createElement("span");
            vPill.className = "verified-pill partial";
            vPill.textContent = `✓ ${verifiedCount}/${item.totalCount}`;
            pillsWrap.appendChild(vPill);
          }
          const key = item.code.toUpperCase();
          const curIdx = overlayState.cycleIndexBySku.has(key)
            ? overlayState.cycleIndexBySku.get(key)
            : -1;
          const hitPill = document.createElement("span");
          hitPill.className = "hit-pill";
          hitPill.textContent =
            curIdx >= 0 && item.occurrences.length > 1
              ? `${curIdx + 1}/${item.occurrences.length}`
              : `×${item.totalCount}`;
          pillsWrap.appendChild(hitPill);
        }

        top.append(codeEl, pillsWrap);
        btn.appendChild(top);

        if (item.description) {
          const descEl = document.createElement("div");
          descEl.className = "sku-desc";
          descEl.textContent = item.description;
          btn.appendChild(descEl);
        }

        btn.addEventListener("click", async () => {
          const key = item.code.toUpperCase();
          const prevIdx = overlayState.cycleIndexBySku.has(key)
            ? overlayState.cycleIndexBySku.get(key)
            : -1;
          const nextIdx = (prevIdx + 1) % item.occurrences.length;
          overlayState.cycleIndexBySku.set(key, nextIdx);

          const target = item.occurrences[nextIdx];
          const existingHitPill = pillsWrap.querySelector(".hit-pill");
          if (existingHitPill && item.occurrences.length > 1) {
            existingHitPill.textContent = `${nextIdx + 1}/${item.occurrences.length}`;
          }

          if (target.frameId === 0) {
            focusMatch(target.matchId);
          } else {
            await sendRuntimeMessage({
              type: "TEOCG_FOCUS_MATCH",
              frameId: target.frameId,
              matchId: target.matchId
            });
          }
        });

        li.append(checkBtn, btn);
        list.appendChild(li);
      }

      body.appendChild(list);
    } else {
      const clearBody = document.createElement("div");
      clearBody.className = "clear-card-body";
      clearBody.textContent =
        "None of your listed out-of-stock SKUs were detected on this page. Safe to proceed with confirmation.";
      body.appendChild(clearBody);
    }

    // Footer
    const footer = document.createElement("div");
    footer.className = "footer";

    const ts = document.createElement("span");
    ts.className = "timestamp";
    ts.textContent = `Scanned ${scannedTime}`;

    const footerActions = document.createElement("div");
    footerActions.className = "footer-actions";

    const btnRescan = document.createElement("button");
    btnRescan.type = "button";
    btnRescan.className = "fbtn";
    btnRescan.textContent = "Re-scan";

    const btnClearAll = document.createElement("button");
    btnClearAll.type = "button";
    btnClearAll.className = "fbtn danger";
    btnClearAll.textContent = "Clear";

    footerActions.append(btnRescan, btnClearAll);
    footer.append(ts, footerActions);
    body.appendChild(footer);

    panel.append(header, body);
    shadow.append(style, panel);

    // Interactions
    btnCollapse.addEventListener("click", (e) => {
      e.stopPropagation();
      overlayState.collapsed = !overlayState.collapsed;
      body.classList.toggle("collapsed", overlayState.collapsed);
      btnCollapse.textContent = overlayState.collapsed ? "+" : "−";
      btnCollapse.title = overlayState.collapsed ? "Expand" : "Minimize";
    });

    const triggerClear = async (e) => {
      e.stopPropagation();
      await sendRuntimeMessage({ type: "TEOCG_CLEAR_TAB" });
      clear();
    };

    btnClose.addEventListener("click", triggerClear);
    btnClearAll.addEventListener("click", triggerClear);

    btnRescan.addEventListener("click", async (e) => {
      e.stopPropagation();
      btnRescan.disabled = true;
      btnRescan.textContent = "Scanning...";
      const res = await sendRuntimeMessage({ type: "TEOCG_SCAN_TAB" });
      if (!res?.ok) {
        btnRescan.disabled = false;
        btnRescan.textContent = "Re-scan";
        if (res?.licenseBlocked) {
          clear();
        }
      }
    });

    // Draggable header
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    header.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      dragging = true;
      const rect = host.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      header.setPointerCapture(e.pointerId);
    });

    header.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const rect = host.getBoundingClientRect();
      const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
      const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
      const left = Math.min(maxLeft, Math.max(8, e.clientX - offsetX));
      const top = Math.min(maxTop, Math.max(8, e.clientY - offsetY));
      host.style.left = `${left}px`;
      host.style.top = `${top}px`;
      host.style.right = "auto";
      overlayState.customPos = { left, top };
    });

    header.addEventListener("pointerup", (e) => {
      if (!dragging) return;
      dragging = false;
      try {
        header.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    });
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!sender || sender.id !== chrome.runtime.id) return false;

    switch (message?.type) {
      case "TEOCG_CMD_SCAN": {
        sendResponse(scan(message.skus));
        return false;
      }
      case "TEOCG_CMD_RENDER_OVERLAY": {
        renderOverlay(message.summary);
        sendResponse({ ok: true });
        return false;
      }
      case "TEOCG_CMD_CLEAR": {
        clear();
        sendResponse({ ok: true });
        return false;
      }
      case "TEOCG_CMD_FOCUS": {
        sendResponse({ ok: focusMatch(message.matchId) });
        return false;
      }
      case "TEOCG_CMD_SET_VERIFIED": {
        setMatchesVerified(message.matchIds, message.verified);
        sendResponse({ ok: true });
        return false;
      }
      case "TEOCG_CMD_SYNC_VERIFIED": {
        syncVerifiedFromFrame(message.frameId, message.matchId, message.verified);
        sendResponse({ ok: true });
        return false;
      }
      default:
        return false;
    }
  });
})();
