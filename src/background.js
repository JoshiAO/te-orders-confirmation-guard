// Copyright (c) 2026 Joshua Alforque Ocampo. All Rights Reserved.
import {
  STORAGE_KEYS,
  SESSION_KEYS,
  OFFLINE_RETRY_COOLDOWN_MS,
  normalizeActivationCode,
  sha256Hex,
  maskActivationCode,
  computeLicenseIntegrity,
  fetchLicenseStatusFromFirestore,
  getGraceRemainingMs,
  isLicenseUsable
} from "./config.js";

async function loadLicense() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.LICENSE);
  return data[STORAGE_KEYS.LICENSE] || null;
}

async function saveLicense(license) {
  const sig = await computeLicenseIntegrity(license, chrome.runtime.id);
  const signed = { ...license, integrity: sig };
  await chrome.storage.local.set({ [STORAGE_KEYS.LICENSE]: signed });
  return signed;
}

async function isLicenseIntegrityValid(license) {
  if (!license || !license.integrity) return false;
  const expected = await computeLicenseIntegrity(license, chrome.runtime.id);
  return license.integrity === expected;
}

function sanitizeLicenseForUI(license) {
  if (!license) return null;
  return {
    activated: Boolean(license.activated),
    codeMasked: license.codeMasked || "",
    status: license.status || "invalid",
    lastVerifiedAt: license.lastVerifiedAt || 0,
    lastError: license.lastError || null
  };
}

async function evaluateLocalGrace(license) {
  if (!license || !license.activated) return license;
  if (license.status === "grace" && getGraceRemainingMs(license) <= 0) {
    const updated = {
      ...license,
      status: "grace_expired",
      lastError: "7-day offline grace period has expired. Connect to the internet to re-verify."
    };
    await saveLicense(updated);
    return updated;
  }
  return license;
}

async function verifyStoredLicense({ force = false, reason = "check" } = {}) {
  let license = await loadLicense();
  if (!license || !license.activated || !license.codeHash) {
    return { license: null, checkedOnline: false };
  }

  // Detect manual tampering in chrome.storage.local
  const integrityOk = await isLicenseIntegrityValid(license);
  if (!integrityOk) {
    force = true;
    reason = "integrity_recheck";
  }

  license = await evaluateLocalGrace(license);

  if (!force) {
    const session = await chrome.storage.session.get([
      SESSION_KEYS.VERIFIED_THIS_BOOT,
      SESSION_KEYS.LAST_OFFLINE_ATTEMPT
    ]);

    if (session[SESSION_KEYS.VERIFIED_THIS_BOOT] === true) {
      return { license, checkedOnline: false };
    }

    // Avoid repeated blocking timeouts if we already failed offline within the cooldown window
    const lastOffline = session[SESSION_KEYS.LAST_OFFLINE_ATTEMPT] || 0;
    if (
      license.status === "grace" &&
      Date.now() - lastOffline < OFFLINE_RETRY_COOLDOWN_MS &&
      getGraceRemainingMs(license) > 0
    ) {
      return { license, checkedOnline: false };
    }
  }

  const result = await fetchLicenseStatusFromFirestore(license.codeHash);
  const now = Date.now();

  if (result.ok) {
    const updated = {
      ...license,
      status: "active",
      lastVerifiedAt: now,
      lastAttemptAt: now,
      lastCheckReason: reason,
      lastError: null
    };
    await saveLicense(updated);
    await chrome.storage.session.set({
      [SESSION_KEYS.VERIFIED_THIS_BOOT]: true,
      [SESSION_KEYS.LAST_OFFLINE_ATTEMPT]: 0
    });
    return { license: updated, checkedOnline: true };
  }

  if (result.reason === "network") {
    // Do not grant offline grace if local storage integrity was tampered with
    const remainingMs = integrityOk ? getGraceRemainingMs(license) : 0;
    const updated = {
      ...license,
      status: remainingMs > 0 ? "grace" : "grace_expired",
      lastAttemptAt: now,
      lastCheckReason: reason,
      lastError: !integrityOk
        ? "License state requires online re-verification. Please connect to the internet and retry."
        : remainingMs > 0
          ? result.message
          : "7-day offline grace period has expired. Please connect to the internet and retry."
    };
    const saved = await saveLicense(updated);
    await chrome.storage.session.set({
      [SESSION_KEYS.LAST_OFFLINE_ATTEMPT]: now
    });
    return { license: saved, checkedOnline: true };
  }

  // Explicit denial from Firestore (active === false, doc deleted, wrong project, etc.)
  // Immediately lock with NO grace period.
  const updated = {
    ...license,
    status: result.reason === "inactive" ? "inactive" : "invalid",
    lastAttemptAt: now,
    lastCheckReason: reason,
    lastError: result.message
  };
  await saveLicense(updated);
  await chrome.storage.session.set({
    [SESSION_KEYS.VERIFIED_THIS_BOOT]: true
  });
  return { license: updated, checkedOnline: true };
}

async function activateWithCode(rawCode) {
  const normalized = normalizeActivationCode(rawCode);
  if (!normalized) {
    return { ok: false, reason: "empty", message: "Please enter an activation code." };
  }

  const codeHash = await sha256Hex(normalized);
  const result = await fetchLicenseStatusFromFirestore(codeHash, normalized);

  if (!result.ok) {
    return {
      ok: false,
      reason: result.reason,
      message: result.message,
      showContact: result.reason !== "network"
    };
  }

  const now = Date.now();
  const license = {
    activated: true,
    codeHash,
    codeMasked: maskActivationCode(normalized),
    status: "active",
    activatedAt: now,
    lastVerifiedAt: now,
    lastAttemptAt: now,
    lastError: null
  };

  await saveLicense(license);
  await chrome.storage.session.set({
    [SESSION_KEYS.VERIFIED_THIS_BOOT]: true,
    [SESSION_KEYS.LAST_OFFLINE_ATTEMPT]: 0
  });

  return { ok: true, license };
}

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("edge://") ||
    url.startsWith("about:") ||
    url.startsWith("devtools://") ||
    url.startsWith("https://chrome.google.com/webstore") ||
    url.startsWith("https://chromewebstore.google.com")
  );
}

function sendTabMessage(tabId, payload, frameId = undefined) {
  return new Promise((resolve) => {
    const options = typeof frameId === "number" ? { frameId } : undefined;
    const cb = (resp) => {
      if (chrome.runtime.lastError) {
        resolve(null);
      } else {
        resolve(resp ?? null);
      }
    };
    if (options) {
      chrome.tabs.sendMessage(tabId, payload, options, cb);
    } else {
      chrome.tabs.sendMessage(tabId, payload, cb);
    }
  });
}

async function runScanOnTab(tabId) {
  const { license } = await verifyStoredLicense({ force: false, reason: "scan" });
  if (!isLicenseUsable(license)) {
    return {
      ok: false,
      licenseBlocked: true,
      license: sanitizeLicenseForUI(license),
      error: "Extension is not active. Please verify or activate your license."
    };
  }

  const tab = await chrome.tabs.get(tabId);
  if (isRestrictedUrl(tab?.url)) {
    return {
      ok: false,
      error: "Cannot scan browser system or Chrome Web Store pages. Open an order webpage first."
    };
  }

  const stored = await chrome.storage.local.get(STORAGE_KEYS.SKUS);
  const skus = Array.isArray(stored[STORAGE_KEYS.SKUS]) ? stored[STORAGE_KEYS.SKUS] : [];
  if (skus.length === 0) {
    return {
      ok: false,
      error: "Your out-of-stock SKU list is empty. Add or import SKUs first."
    };
  }

  // Inject content script across the main frame and accessible iframes (idempotent)
  let injectedFrames = [];
  try {
    injectedFrames = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["src/content.js"]
    });
  } catch (err) {
    // Fallback to top frame only if a sandboxed/restricted iframe caused an injection error
    try {
      injectedFrames = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        files: ["src/content.js"]
      });
    } catch (topErr) {
      return {
        ok: false,
        error: `Unable to access this page: ${topErr?.message || err?.message || "Permission denied"}`
      };
    }
  }

  const frameIds = [
    ...new Set(
      (injectedFrames || [])
        .map((entry) => entry?.frameId)
        .filter((id) => typeof id === "number")
    )
  ];
  if (frameIds.length === 0) {
    frameIds.push(0);
  }

  const frameResults = await Promise.all(
    frameIds.map(async (frameId) => ({
      frameId,
      result: await sendTabMessage(tabId, { type: "TEOCG_CMD_SCAN", skus }, frameId)
    }))
  );

  // Aggregate findings across all scanned frames
  const skuLookup = new Map();
  for (const item of skus) {
    const key = item.code.trim().toUpperCase();
    skuLookup.set(key, {
      code: item.code.trim(),
      description: item.description ? item.description.trim() : "",
      totalCount: 0,
      occurrences: []
    });
  }

  let totalHits = 0;
  let scannedFrames = 0;

  for (const entry of frameResults) {
    const res = entry?.result;
    if (!res) continue;
    scannedFrames += 1;
    const frameId = entry.frameId;
    for (const match of res.matches || []) {
      const key = match.skuKey;
      const bucket = skuLookup.get(key);
      if (!bucket) continue;
      bucket.totalCount += 1;
      bucket.occurrences.push({
        frameId,
        matchId: match.matchId,
        sourceType: match.sourceType
      });
      totalHits += 1;
    }
  }

  const findings = Array.from(skuLookup.values())
    .filter((item) => item.totalCount > 0)
    .sort((a, b) => b.totalCount - a.totalCount || a.code.localeCompare(b.code));

  const summary = {
    scannedAt: Date.now(),
    totalSkusChecked: skus.length,
    uniqueMatchedCount: findings.length,
    totalHits,
    scannedFrames,
    findings
  };

  // Render the Top-Right Findings panel in the top frame only
  await sendTabMessage(tabId, { type: "TEOCG_CMD_RENDER_OVERLAY", summary }, 0);

  return { ok: true, summary };
}

async function clearHighlightsOnTab(tabId) {
  await sendTabMessage(tabId, { type: "TEOCG_CMD_CLEAR" });
  return { ok: true };
}

async function focusMatchInTab(tabId, targetFrameId, matchId) {
  const res = await sendTabMessage(
    tabId,
    { type: "TEOCG_CMD_FOCUS", matchId },
    Number(targetFrameId) || 0
  );
  return { ok: Boolean(res?.ok) };
}

async function setMatchesVerifiedInTab(tabId, itemsByFrame, verified) {
  const entries = Object.entries(itemsByFrame || {});
  await Promise.all(
    entries.map(([frameIdStr, matchIds]) =>
      sendTabMessage(
        tabId,
        { type: "TEOCG_CMD_SET_VERIFIED", matchIds, verified: Boolean(verified) },
        Number(frameIdStr)
      )
    )
  );
  return { ok: true };
}

async function notifyTopFrameVerifiedChange(tabId, sourceFrameId, matchId, verified) {
  await sendTabMessage(
    tabId,
    {
      type: "TEOCG_CMD_SYNC_VERIFIED",
      frameId: sourceFrameId,
      matchId,
      verified: Boolean(verified)
    },
    0
  );
  return { ok: true };
}

// Re-verify active status in Firestore every time Chrome boots
chrome.runtime.onStartup.addListener(() => {
  verifyStoredLicense({ force: true, reason: "startup" }).catch(() => {});
});

// Also check when extension is installed or updated
chrome.runtime.onInstalled.addListener(() => {
  verifyStoredLicense({ force: true, reason: "installed" }).catch(() => {});
});

function isExtensionPageSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const extOrigin = chrome.runtime.getURL("");
  return typeof sender.url === "string" && sender.url.startsWith(extOrigin);
}

function resolveAuthorizedTabId(message, sender) {
  // Only extension pages (popup) may specify an arbitrary tabId;
  // content scripts are strictly confined to their own sender.tab.id.
  if (isExtensionPageSender(sender)) {
    return typeof message?.tabId === "number" ? message.tabId : null;
  }
  return typeof sender?.tab?.id === "number" ? sender.tab.id : null;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!sender || sender.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: "Unauthorized sender." });
    return false;
  }

  (async () => {
    switch (message?.type) {
      case "TEOCG_GET_LICENSE": {
        if (!isExtensionPageSender(sender)) {
          sendResponse({ ok: false, error: "Forbidden." });
          break;
        }
        const res = await verifyStoredLicense({
          force: Boolean(message.force),
          reason: message.force ? "manual_verify" : "popup_open"
        });
        sendResponse({ ok: true, license: sanitizeLicenseForUI(res.license), checkedOnline: res.checkedOnline });
        break;
      }

      case "TEOCG_ACTIVATE": {
        if (!isExtensionPageSender(sender)) {
          sendResponse({ ok: false, error: "Forbidden." });
          break;
        }
        const res = await activateWithCode(message.code);
        sendResponse(res.ok ? { ...res, license: sanitizeLicenseForUI(res.license) } : res);
        break;
      }

      case "TEOCG_DEACTIVATE_LOCAL": {
        if (!isExtensionPageSender(sender)) {
          sendResponse({ ok: false, error: "Forbidden." });
          break;
        }
        await chrome.storage.local.remove(STORAGE_KEYS.LICENSE);
        await chrome.storage.session.remove([
          SESSION_KEYS.VERIFIED_THIS_BOOT,
          SESSION_KEYS.LAST_OFFLINE_ATTEMPT
        ]);
        sendResponse({ ok: true });
        break;
      }

      case "TEOCG_SCAN_TAB": {
        const tabId = resolveAuthorizedTabId(message, sender);
        if (typeof tabId !== "number") {
          sendResponse({ ok: false, error: "No active tab found." });
          break;
        }
        const res = await runScanOnTab(tabId);
        sendResponse(res);
        break;
      }

      case "TEOCG_CLEAR_TAB": {
        const tabId = resolveAuthorizedTabId(message, sender);
        if (typeof tabId !== "number") {
          sendResponse({ ok: false, error: "No active tab found." });
          break;
        }
        const res = await clearHighlightsOnTab(tabId);
        sendResponse(res);
        break;
      }

      case "TEOCG_FOCUS_MATCH": {
        const tabId = resolveAuthorizedTabId(message, sender);
        if (typeof tabId !== "number") {
          sendResponse({ ok: false, error: "No active tab found." });
          break;
        }
        const res = await focusMatchInTab(tabId, message.frameId ?? 0, message.matchId);
        sendResponse(res);
        break;
      }

      case "TEOCG_SET_MATCHES_VERIFIED": {
        const tabId = resolveAuthorizedTabId(message, sender);
        if (typeof tabId !== "number") {
          sendResponse({ ok: false, error: "No active tab found." });
          break;
        }
        const res = await setMatchesVerifiedInTab(tabId, message.itemsByFrame, message.verified);
        sendResponse(res);
        break;
      }

      case "TEOCG_MATCH_VERIFIED_CHANGED": {
        const tabId = sender?.tab?.id;
        const sourceFrameId = sender?.frameId ?? 0;
        if (typeof tabId !== "number") {
          sendResponse({ ok: false });
          break;
        }
        const res = await notifyTopFrameVerifiedChange(
          tabId,
          sourceFrameId,
          message.matchId,
          message.verified
        );
        sendResponse(res);
        break;
      }

      default:
        sendResponse({ ok: false, error: "Unknown message type." });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || "Unexpected extension error." });
  });

  return true; // keep message channel open for async response
});

