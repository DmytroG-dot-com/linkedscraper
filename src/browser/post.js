import { normalizeText, normalizeUrl } from "../lib/text.js";

async function expandPostText(page) {
  await page.evaluate(() => {
    const labels = ["see more", "show more", "…more", "...more", "more", "ещё", "еще"];

    for (const button of Array.from(document.querySelectorAll("button"))) {
      const text = button.innerText?.trim().toLowerCase();
      if (!text) continue;
      if (text.length > 20) continue;
      if (button.getAttribute("aria-haspopup") === "menu") continue;
      if (!labels.includes(text) && !labels.some((label) => text.endsWith(label))) continue;
      if (!button.closest("article, main, .feed-shared-update-v2")) continue;

      button.click();
    }
  });
}

export async function parsePostPage(context, postUrl, pauseMs) {
  const page = await context.newPage();

  try {
    await page.goto(postUrl, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(pauseMs);
    await expandPostText(page);

    const parsed = await page.evaluate(() => {
      const pickText = (root, selectors) => {
        for (const selector of selectors) {
          const element = root.querySelector(selector);
          const value = element?.innerText?.replace(/\s+/g, " ").trim();
          if (value) return value;
        }
        return null;
      };

      const root = document.querySelector("main") || document.body;
      const canonicalUrl =
        document.querySelector('link[rel="canonical"]')?.getAttribute("href") || location.href;

      const fullText =
        pickText(root, [
          ".update-components-text",
          ".feed-shared-update-v2__description",
          "[data-test-id='main-feed-activity-card__commentary']",
          ".attributed-text-segment-list__content"
        ]) || root.innerText;

      return {
        canonicalUrl,
        authorName: pickText(root, [
          ".update-components-actor__title",
          ".feed-shared-actor__name",
          "[data-test-id='actor-name']"
        ]),
        authorHeadline: pickText(root, [
          ".update-components-actor__description",
          ".feed-shared-actor__description",
          "[data-test-id='actor-description']"
        ]),
        publishedLabel: pickText(root, [
          ".update-components-actor__sub-description",
          ".feed-shared-actor__sub-description"
        ]),
        text: fullText
      };
    });

    return {
      postUrl: normalizeUrl(parsed.canonicalUrl || postUrl),
      authorName: normalizeText(parsed.authorName),
      authorHeadline: normalizeText(parsed.authorHeadline),
      publishedLabel: normalizeText(parsed.publishedLabel),
      text: normalizeText(parsed.text)
    };
  } finally {
    await page.close();
  }
}
