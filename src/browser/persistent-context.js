import fs from "node:fs/promises";
import path from "node:path";

function resolveProjectPath(relativePath) {
  return path.resolve(process.cwd(), relativePath);
}

export async function launchLinkedInContext(config, overrides = {}) {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= "0";
  const { chromium } = await import("playwright");
  const profileDir = resolveProjectPath(config.browser.profileDir);

  await fs.mkdir(profileDir, { recursive: true });

  const context = await chromium.launchPersistentContext(profileDir, {
    headless: overrides.headless ?? config.browser.headless,
    slowMo: config.browser.slowMoMs,
    viewport: { width: 1440, height: 1100 }
  });

  const origins = new Set(["https://www.linkedin.com"]);

  try {
    origins.add(new URL(config.scan.feedUrl).origin);
  } catch {
    // Ignore invalid config here and let normal navigation fail later.
  }

  for (const origin of origins) {
    await context
      .grantPermissions(["clipboard-read", "clipboard-write"], { origin })
      .catch(() => {});
  }

  return context;
}

export async function ensureLoggedIn(page) {
  const loginForm = page.locator('input[name="session_key"]');

  if (page.url().includes("/login")) {
    throw new Error("LinkedIn session is not logged in. Run `npm run login` first.");
  }

  if ((await loginForm.count()) > 0) {
    throw new Error("LinkedIn session looks logged out. Run `npm run login` first.");
  }
}
