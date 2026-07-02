import {
  createStableId,
  normalizeText,
  normalizeUrl,
  toLinkedInRecentActivityUrl
} from "../lib/text.js";

function getHumanizedPauseMs(baseMs, jitterMs = 0) {
  const normalizedBaseMs = Math.max(250, Number(baseMs) || 0);
  const normalizedJitterMs = Math.max(0, Number(jitterMs) || 0);

  if (normalizedJitterMs === 0) {
    return normalizedBaseMs;
  }

  const offsetMs = Math.round((Math.random() * 2 - 1) * normalizedJitterMs);
  return Math.max(250, normalizedBaseMs + offsetMs);
}

async function waitForFeed(page, pauseMs, pauseJitterMs) {
  await page.waitForLoadState("domcontentloaded");
  await page
    .waitForSelector("main, div.feed-shared-update-v2, div[data-urn*='urn:li:activity'], article", {
      timeout: Math.max(5000, pauseMs * 4)
    })
    .catch(() => {});
  await page.waitForTimeout(getHumanizedPauseMs(pauseMs, pauseJitterMs));
}

async function scrollFeed(page, distancePx) {
  const movedByDomScroll = await page.evaluate((distance) => {
    const candidates = [
      document.querySelector("main"),
      document.querySelector(".scaffold-layout__content"),
      document.scrollingElement,
      document.documentElement,
      document.body
    ].filter(Boolean);

    const getTop = (element) => {
      if (
        element === document.scrollingElement ||
        element === document.documentElement ||
        element === document.body
      ) {
        return window.scrollY;
      }

      return element.scrollTop;
    };

    for (const element of candidates) {
      const before = getTop(element);

      if (
        element === document.scrollingElement ||
        element === document.documentElement ||
        element === document.body
      ) {
        window.scrollBy(0, distance);
      } else {
        element.scrollTop += distance;
      }

      const after = getTop(element);
      if (after > before) {
        return {
          moved: true,
          before,
          after
        };
      }
    }

    return {
      moved: false,
      before: window.scrollY,
      after: window.scrollY
    };
  }, distancePx);

  if (movedByDomScroll.moved) {
    return movedByDomScroll;
  }

  await page.locator("body").click({ position: { x: 40, y: 40 } }).catch(() => {});
  const beforeKeyboard = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("PageDown").catch(() => {});
  await page.waitForTimeout(300);
  const afterKeyboard = await page.evaluate(() => window.scrollY);

  return {
    moved: afterKeyboard > beforeKeyboard,
    before: beforeKeyboard,
    after: afterKeyboard
  };
}

async function expandVisiblePostText(page) {
  await page.evaluate(() => {
    const labels = ["see more", "show more", "…more", "...more", "more", "ещё", "еще"];

    for (const button of Array.from(document.querySelectorAll("button"))) {
      const text = button.innerText?.trim().toLowerCase();
      if (!text) continue;
      if (text.length > 20) continue;
      if (button.getAttribute("aria-haspopup") === "menu") continue;
      if (!labels.includes(text) && !labels.some((label) => text.endsWith(label))) continue;
      if (!button.closest("[role='listitem'], article, .feed-shared-update-v2, div[data-urn*='urn:li:activity']")) continue;

      button.click();
    }
  });
}

async function extractVisibleCards(page) {
  return page.evaluate(() => {
    const cleanText = (value) => value?.replace(/\s+/g, " ").trim() || "";

    const escapeForRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const extractBodyText = (fullText, publishedLabel) => {
      let bodyText = cleanText(fullText);

      if (publishedLabel) {
        const labelIndex = bodyText.indexOf(publishedLabel);
        if (labelIndex >= 0) {
          bodyText = bodyText.slice(labelIndex + publishedLabel.length);
        }
      }

      bodyText = bodyText
        .replace(/^(?:[•\s]+)+/, "")
        .replace(/^(?:follow|following)\b\s*/i, "")
        .replace(/^(?:…|\.\.\.)\s*more\b\s*/i, "")
        .replace(/\s+(?:all reactions|like|comment|repost|send|share)\b[\s\S]*$/i, "")
        .replace(/(?:\s+\d[\d,]*){2,}\s*$/i, "")
        .replace(/\s+(?:follow)\b\s*$/i, "");

      return cleanText(bodyText);
    };

    const scoreUrl = (href) => {
      if (/\/feed\/update\//i.test(href)) return 5;
      if (/\/posts\//i.test(href)) return 4;
      if (/\/company\/[^/]+\/posts\/?/i.test(href)) return 3;
      if (/\/in\//i.test(href)) return 2;
      if (/\/feed\/?$/i.test(href)) return 1;
      return 0;
    };

    const cards = Array.from(document.querySelectorAll("main [role='listitem']"));

    return cards
      .map((card, cardIndex) => {
        const fullText = cleanText(card.innerText);
        if (!fullText) return null;

        const looksLikePost =
          fullText.includes("Feed post") ||
          (fullText.includes("Comment") && fullText.includes("Repost")) ||
          (fullText.includes("Comment") && fullText.includes("Like"));

        if (!looksLikePost) return null;

        const links = Array.from(card.querySelectorAll("a[href]"))
          .map((anchor) => anchor.href)
          .filter(Boolean);
        const sortedLinks = links
          .map((href) => ({ href, score: scoreUrl(href) }))
          .sort((a, b) => b.score - a.score);
        const bestUrl = sortedLinks.find((entry) => entry.score > 0)?.href || "";

        const profileLink = links.find((href) => /linkedin\.com\/(in|company)\//i.test(href)) || "";
        const authorAnchor =
          Array.from(card.querySelectorAll("a[href]")).find((anchor) => {
            const anchorText = cleanText(anchor.innerText);

            return (
              /linkedin\.com\/(in|company)\//i.test(anchor.href) &&
              anchorText &&
              anchorText.length <= 90 &&
              !/\bfollow(?:ed)?\b/i.test(anchorText) &&
              !/shared connection/i.test(anchorText)
            );
          }) ||
          Array.from(card.querySelectorAll("a[href]")).find((anchor) =>
            /linkedin\.com\/(in|company)\//i.test(anchor.href)
          );
        const authorName = cleanText(authorAnchor?.innerText).replace(/\s*•\s*(?:1st|2nd|3rd\+?)\s*$/i, "");

        const publishedMatch = fullText.match(
          /\b(\d+\s?(?:s|m|h|d|w|mo|yr))(?![\w+])\b|\b(just now|now|promoted)\b/i
        );
        const publishedLabel = publishedMatch?.[1] || publishedMatch?.[2] || "";
        if (!publishedLabel) return null;
        let snippet = extractBodyText(fullText, publishedLabel);

        if (!snippet && publishedLabel) {
          snippet = cleanText(
            fullText.replace(new RegExp(`^[\\s\\S]*?${escapeForRegExp(publishedLabel)}\\s*`, "i"), "")
          );
        }

        if (!snippet) {
          snippet = fullText;
        }

        return {
          cardIndex,
          postUrl: bestUrl,
          fallbackUrl: profileLink,
          authorName,
          authorHeadline: "",
          publishedLabel,
          snippet
        };
      })
      .filter(Boolean);
  });
}

export async function inspectVisibleFeedCards(page) {
  await expandVisiblePostText(page);
  return extractVisibleCards(page);
}

function hasExactPostUrl(url) {
  return /linkedin\.com\/feed\/update\//i.test(url) || /linkedin\.com\/posts\/[^/?#]+/i.test(url);
}

async function findVisibleLocator(locators) {
  for (const locator of locators) {
    const count = await locator.count().catch(() => 0);

    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index);
      const visible = await candidate.isVisible().catch(() => false);

      if (visible) {
        return candidate;
      }
    }
  }

  return null;
}

export async function resolveFeedPostUrl(page, post, config) {
  const fallbackUrl = normalizeUrl(post.postUrl) || toLinkedInRecentActivityUrl(post.sourceUrl);

  if (hasExactPostUrl(post.sourceUrl) || hasExactPostUrl(fallbackUrl)) {
    return normalizeUrl(post.sourceUrl) || fallbackUrl;
  }

  if (!Number.isInteger(post.cardIndex)) {
    return fallbackUrl;
  }

  const card = page.locator("main [role='listitem']").nth(post.cardIndex);
  const menuButton = await findVisibleLocator([
    card.getByRole("button", { name: /open control menu for post/i }),
    card.locator("button[aria-label*='Open control menu for post']"),
    card.locator("button[aria-label*='control menu']")
  ]);

  if (!menuButton) {
    return fallbackUrl;
  }

  await page
    .evaluate(async () => {
      try {
        await navigator.clipboard.writeText("");
      } catch {
        // Ignore clipboard reset failures and try to read after the click.
      }
    })
    .catch(() => {});

  await menuButton.scrollIntoViewIfNeeded().catch(() => {});
  await menuButton.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(getHumanizedPauseMs(350, Math.min(config.scan.pauseJitterMs, 150)));

  const copyItem = await findVisibleLocator([
    page.getByRole("menuitem", { name: /copy link to post|copy link/i }),
    page.getByRole("button", { name: /copy link to post|copy link/i }),
    page.locator("text=/^Copy link to post$/i"),
    page.locator("text=/^Copy link$/i")
  ]);

  if (!copyItem) {
    await page.keyboard.press("Escape").catch(() => {});
    return fallbackUrl;
  }

  await copyItem.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(getHumanizedPauseMs(300, Math.min(config.scan.pauseJitterMs, 150)));

  const copiedUrl = await page
    .evaluate(async () => {
      try {
        return await navigator.clipboard.readText();
      } catch {
        return "";
      }
    })
    .catch(() => "");

  await page.keyboard.press("Escape").catch(() => {});

  return normalizeUrl(copiedUrl) || fallbackUrl;
}

export async function collectFeedCandidates(page, config, onDiscoveredPost) {
  await page.goto(config.scan.feedUrl, { waitUntil: "domcontentloaded" });
  await page.bringToFront().catch(() => {});
  await waitForFeed(page, config.scan.pauseMs, config.scan.pauseJitterMs);

  const candidatesByUrl = new Map();
  let consecutiveNoNewScrolls = 0;
  const startedAt = Date.now();
  const minStepsForDuration = Math.ceil(
    config.scan.minCycleDurationMs / Math.max(config.scan.pauseMs, 250)
  );
  const maxScrollSteps = Math.max(config.scan.scrolls, minStepsForDuration + 5);

  for (let step = 0; step < maxScrollSteps; step += 1) {
    await expandVisiblePostText(page);

    const batch = await extractVisibleCards(page);
    let newCandidatesThisStep = 0;

    for (const item of batch) {
      const postUrl = normalizeUrl(item.postUrl);
      const fallbackUrl = normalizeUrl(item.fallbackUrl);
      const bestUrl = postUrl || fallbackUrl;
      const snippet = normalizeText(item.snippet);
      const authorName = normalizeText(item.authorName);
      if (!snippet) continue;
      const deliveryUrl = toLinkedInRecentActivityUrl(bestUrl);

      const discoveredPost = {
        recordId: `feed-item:${createStableId([authorName, snippet])}`,
        cardIndex: item.cardIndex,
        postUrl: deliveryUrl,
        sourceUrl: bestUrl,
        authorName: normalizeText(item.authorName),
        authorHeadline: normalizeText(item.authorHeadline),
        publishedLabel: normalizeText(item.publishedLabel),
        snippet
      };

      if (candidatesByUrl.has(discoveredPost.recordId)) continue;

      candidatesByUrl.set(discoveredPost.recordId, discoveredPost);
      if (onDiscoveredPost) {
        await onDiscoveredPost(discoveredPost);
      }
      newCandidatesThisStep += 1;
    }

    if (newCandidatesThisStep === 0) {
      consecutiveNoNewScrolls += 1;
    } else {
      consecutiveNoNewScrolls = 0;
    }

    const scrolledEnough = step + 1 >= config.scan.minScrollsBeforeCycleEnd;
    const hitCandidateCap = candidatesByUrl.size >= config.scan.maxCandidates;
    const feedLooksStale =
      consecutiveNoNewScrolls >= config.scan.stopAfterConsecutiveNoNewScrolls;
    const elapsedMs = Date.now() - startedAt;
    const minDurationReached = elapsedMs >= config.scan.minCycleDurationMs;

    console.log(
      `Feed scroll ${step + 1}/${maxScrollSteps}: ${newCandidatesThisStep} new candidates, ${candidatesByUrl.size} total, elapsed ${Math.round(elapsedMs / 1000)}s.`
    );

    if (minDurationReached && scrolledEnough && (hitCandidateCap || feedLooksStale)) {
      console.log(
        `Ending feed cycle after ${Math.round(elapsedMs / 1000)}s because the feed looks stale or the candidate cap was reached.`
      );
      break;
    }

    const scrollResult = await scrollFeed(page, config.scan.scrollDistancePx);
    console.log(
      `Scrolled feed: moved=${scrollResult.moved} from ${scrollResult.before} to ${scrollResult.after}.`
    );
    await page.waitForTimeout(
      getHumanizedPauseMs(config.scan.pauseMs, config.scan.pauseJitterMs)
    );
  }

  return Array.from(candidatesByUrl.values()).slice(0, config.scan.maxCandidates);
}
