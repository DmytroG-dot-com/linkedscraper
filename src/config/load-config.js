import fs from "node:fs/promises";
import path from "node:path";

function ensureArray(value, key) {
  if (!Array.isArray(value)) {
    throw new Error(`Config field ${key} must be an array.`);
  }
  return value;
}

function parseOptionalPositiveNumber(value, fallback = null) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function loadConfig() {
  const configPath = path.resolve(process.cwd(), "config/app.json");
  let raw;

  try {
    raw = await fs.readFile(configPath, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      throw new Error(
        "Missing config/app.json. Start from config/app.example.json and add your own webhook URLs."
      );
    }

    throw error;
  }

  const parsed = JSON.parse(raw);

  if (!parsed.browser?.profileDir) throw new Error("Config field browser.profileDir is required.");
  if (!parsed.scan?.feedUrl) throw new Error("Config field scan.feedUrl is required.");
  if (!parsed.delivery?.webhooks?.test) throw new Error("Config field delivery.webhooks.test is required.");
  if (!parsed.delivery?.webhooks?.prod) throw new Error("Config field delivery.webhooks.prod is required.");

  return {
    browser: {
      profileDir: parsed.browser.profileDir,
      headless: Boolean(parsed.browser.headless),
      slowMoMs: Number(parsed.browser.slowMoMs ?? 0)
    },
    scan: {
      feedUrl: parsed.scan.feedUrl,
      sendAllVisiblePosts: Boolean(parsed.scan.sendAllVisiblePosts),
      scrolls: Number(parsed.scan.scrolls ?? 90),
      pauseMs: Number(parsed.scan.pauseMs ?? 1800),
      pauseJitterMs: Number(parsed.scan.pauseJitterMs ?? 400),
      minCycleDurationMs: Number(parsed.scan.minCycleDurationMs ?? 0),
      minScrollsBeforeCycleEnd: Number(parsed.scan.minScrollsBeforeCycleEnd ?? 90),
      stopAfterConsecutiveNoNewScrolls: Number(
        parsed.scan.stopAfterConsecutiveNoNewScrolls ?? 3
      ),
      scrollDistancePx: Number(parsed.scan.scrollDistancePx ?? 2200),
      refreshCycles: Number(parsed.scan.refreshCycles ?? 1),
      refreshPauseMs: Number(parsed.scan.refreshPauseMs ?? 10000),
      stopAfterConsecutiveNoNewCycles: Number(
        parsed.scan.stopAfterConsecutiveNoNewCycles ?? 1
      ),
      maxCandidates: Number(parsed.scan.maxCandidates ?? 400),
      maxMatchesPerRun: parseOptionalPositiveNumber(parsed.scan.maxMatchesPerRun)
    },
    filters: {
      startsWithAny: ensureArray(parsed.filters?.startsWithAny ?? [], "filters.startsWithAny"),
      containsAny: ensureArray(parsed.filters?.containsAny ?? [], "filters.containsAny"),
      authorHeadlineContainsAny: ensureArray(
        parsed.filters?.authorHeadlineContainsAny ?? [],
        "filters.authorHeadlineContainsAny"
      ),
      excludeIfContainsAny: ensureArray(
        parsed.filters?.excludeIfContainsAny ?? [],
        "filters.excludeIfContainsAny"
      ),
      minimumScore: Number(parsed.filters?.minimumScore ?? 2)
    },
    delivery: {
      mode: parsed.delivery.mode === "immediate" ? "immediate" : "bulk",
      target: parsed.delivery.target === "prod" ? "prod" : "test",
      dryRun: Boolean(parsed.delivery.dryRun),
      webhooks: {
        test: parsed.delivery.webhooks.test,
        prod: parsed.delivery.webhooks.prod
      }
    },
    storage: {
      stateFile: parsed.storage?.stateFile ?? "./data/state.json"
    }
  };
}
