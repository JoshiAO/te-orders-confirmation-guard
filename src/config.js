// Copyright (c) 2026 Joshua Alforque Ocampo. All Rights Reserved.
// Runtime credentials are injected at build time from gitignored config.local.json
// via `node scripts/build-dist.mjs`. Do NOT hardcode real keys in source control.
const RUNTIME_PAYLOAD = "__TEOCG_RUNTIME_PAYLOAD__";
const RUNTIME_SALT = "__TEOCG_RUNTIME_SALT__";

function decodeRuntimeConfig() {
  if (
    !RUNTIME_PAYLOAD ||
    RUNTIME_PAYLOAD.startsWith("__TEOCG_") ||
    !RUNTIME_SALT ||
    RUNTIME_SALT.startsWith("__TEOCG_")
  ) {
    throw new Error(
      "Extension is not built for distribution. Run `node scripts/build-dist.mjs` and load `dist/unpacked`."
    );
  }
  const binary = atob(RUNTIME_PAYLOAD);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i) ^ RUNTIME_SALT.charCodeAt(i % RUNTIME_SALT.length);
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

const RUNTIME = Object.freeze(decodeRuntimeConfig());

export const ENGRAVED_PROJECT_NAME = RUNTIME.projectName;
export const FIRESTORE_COLLECTION = RUNTIME.collection;
export const AUTHOR_CONTACT_URL = RUNTIME.contactUrl;

export const GRACE_PERIOD_DAYS = 7;
export const GRACE_PERIOD_MS = GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;
export const VERIFY_TIMEOUT_MS = 8000;
export const OFFLINE_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

export const STORAGE_KEYS = Object.freeze({
  LICENSE: "teocg_license",
  SKUS: "teocg_skus",
  IMPORT_MODE: "teocg_import_mode"
});

export const SESSION_KEYS = Object.freeze({
  VERIFIED_THIS_BOOT: "teocg_verified_this_boot",
  LAST_OFFLINE_ATTEMPT: "teocg_last_offline_attempt"
});

export function normalizeActivationCode(code) {
  return String(code ?? "").trim().toUpperCase();
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function maskActivationCode(code) {
  const norm = normalizeActivationCode(code);
  if (norm.length <= 8) {
    return "••••" + norm.slice(-4);
  }
  const parts = norm.split("-");
  if (parts.length >= 3) {
    return `${parts[0]}-••••-••••-${parts[parts.length - 1]}`;
  }
  return `${norm.slice(0, 4)}••••${norm.slice(-4)}`;
}

/**
 * Generates an integrity signature for locally cached license records so manual
 * edits in chrome.storage.local trigger an immediate online re-verification.
 */
export async function computeLicenseIntegrity(license, runtimeId = "") {
  const payload = [
    ENGRAVED_PROJECT_NAME,
    runtimeId,
    license.codeHash || "",
    license.status || "",
    String(license.activatedAt || 0),
    String(license.lastVerifiedAt || 0),
    RUNTIME_SALT
  ].join("|");
  return sha256Hex(payload);
}

function readStringField(fields, key) {
  const f = fields?.[key];
  if (!f) return null;
  if (typeof f.stringValue === "string") return f.stringValue;
  return null;
}

function readBooleanField(fields, key) {
  const f = fields?.[key];
  if (!f) return null;
  if (typeof f.booleanValue === "boolean") return f.booleanValue;
  return null;
}

/**
 * Verifies an activation document in Firestore by its SHA-256 document ID.
 * Checks:
 *  1) Document exists under collection `projectid`
 *  2) `projectname` === ENGRAVED_PROJECT_NAME ("gchExtTEOCG")
 *  3) `projectcode` (if present) hashes to `codeHash` (and matches `expectedCode` when supplied)
 *  4) `active` === true
 */
export async function fetchLicenseStatusFromFirestore(codeHash, expectedNormalizedCode = null) {
  if (!/^[a-f0-9]{64}$/.test(String(codeHash || ""))) {
    return { ok: false, reason: "invalid_hash", message: "Invalid activation code format." };
  }

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(RUNTIME.projectId)}` +
    `/databases/(default)/documents/${encodeURIComponent(FIRESTORE_COLLECTION)}/${encodeURIComponent(codeHash)}` +
    `?key=${encodeURIComponent(RUNTIME.apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal
    });

    if (response.status === 404) {
      return { ok: false, reason: "not_found", message: "Activation code not found." };
    }

    if (response.status === 403) {
      return {
        ok: false,
        reason: "permission_denied",
        message: "Verification denied by server rules."
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        reason: "network",
        message: `Verification server returned HTTP ${response.status}.`
      };
    }

    const doc = await response.json();
    const fields = doc?.fields;
    if (!fields) {
      return { ok: false, reason: "invalid_doc", message: "Malformed activation record." };
    }

    const projectName = readStringField(fields, "projectname");
    const projectCode = readStringField(fields, "projectcode");
    const active = readBooleanField(fields, "active");

    if (projectName !== ENGRAVED_PROJECT_NAME) {
      return {
        ok: false,
        reason: "wrong_project",
        message: "This activation code does not belong to TE Orders Confirmation Guard."
      };
    }

    if (projectCode !== null) {
      const docCodeNorm = normalizeActivationCode(projectCode);
      const docCodeHash = await sha256Hex(docCodeNorm);
      if (docCodeHash !== codeHash) {
        return {
          ok: false,
          reason: "code_mismatch",
          message: "Activation code record mismatch."
        };
      }
      if (expectedNormalizedCode && docCodeNorm !== expectedNormalizedCode) {
        return {
          ok: false,
          reason: "code_mismatch",
          message: "Activation code does not match."
        };
      }
    }

    if (active !== true) {
      return {
        ok: false,
        reason: "inactive",
        message: "This extension license is currently inactive."
      };
    }

    return {
      ok: true,
      reason: "active",
      projectName,
      active: true
    };
  } catch (err) {
    return {
      ok: false,
      reason: "network",
      message: err?.name === "AbortError"
        ? "Verification request timed out."
        : "Unable to reach the license server. Check your internet connection."
    };
  } finally {
    clearTimeout(timer);
  }
}

export function getGraceRemainingMs(license) {
  if (!license?.lastVerifiedAt) return 0;
  // Guard against future clock-tampering
  if (license.lastVerifiedAt > Date.now() + 60 * 60 * 1000) return 0;
  const elapsed = Date.now() - license.lastVerifiedAt;
  return Math.max(0, GRACE_PERIOD_MS - elapsed);
}

export function isLicenseUsable(license) {
  if (!license || !license.activated) return false;
  if (license.status === "active") return true;
  if (license.status === "grace") {
    return getGraceRemainingMs(license) > 0;
  }
  return false;
}
