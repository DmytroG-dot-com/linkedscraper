import crypto from "node:crypto";

export function normalizeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizePhrase(value) {
  return normalizeText(value).toLowerCase();
}

export function normalizeUrl(value) {
  if (!value) return "";

  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return value.trim();
  }
}

export function toLinkedInRecentActivityUrl(value) {
  if (!value) return "";

  const normalized = normalizeUrl(value);

  try {
    const url = new URL(normalized);
    const profileMatch = url.pathname.match(/^\/in\/([^/]+)(?:\/.*)?$/i);

    if (!profileMatch) {
      return normalized;
    }

    url.pathname = `/in/${profileMatch[1]}/recent-activity/all/`;
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    const profileMatch = normalized.match(/(https:\/\/www\.linkedin\.com\/in\/[^/]+)(?:\/.*)?$/i);
    return profileMatch ? `${profileMatch[1]}/recent-activity/all/` : normalized;
  }
}

export function createStableId(parts) {
  const normalized = parts.map((part) => normalizeText(part)).join("|");
  return crypto.createHash("sha1").update(normalized).digest("hex");
}
