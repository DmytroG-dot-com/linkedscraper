import { inspectVisibleFeedCards, resolveFeedPostUrl } from "../browser/feed.js";
import { ensureLoggedIn, launchLinkedInContext } from "../browser/persistent-context.js";
import { loadConfig } from "../config/load-config.js";
import { normalizeUrl, toLinkedInRecentActivityUrl } from "../lib/text.js";

export async function runInspectFeed() {
  const config = await loadConfig();
  const context = await launchLinkedInContext(config);

  try {
    const page = context.pages()[0] || (await context.newPage());
    await page.goto(config.scan.feedUrl, { waitUntil: "domcontentloaded" });
    await ensureLoggedIn(page);
    await page.waitForTimeout(Math.max(3000, config.scan.pauseMs * 2));

    for (let i = 0; i < 5; i += 1) {
      await page.evaluate(() => window.scrollBy(0, 2200));
      await page.waitForTimeout(1200);
    }

    const extractedPreview = [];

    for (const card of (await inspectVisibleFeedCards(page)).slice(0, 5)) {
      const sourceUrl = normalizeUrl(card.postUrl || card.fallbackUrl);
      const fallbackUrl = toLinkedInRecentActivityUrl(sourceUrl);
      const resolvedUrl = await resolveFeedPostUrl(
        page,
        {
          cardIndex: card.cardIndex,
          postUrl: fallbackUrl,
          sourceUrl
        },
        config
      ).catch(() => fallbackUrl);

      extractedPreview.push({
        cardIndex: card.cardIndex,
        authorName: card.authorName,
        publishedLabel: card.publishedLabel,
        sourceUrl,
        fallbackUrl,
        resolvedUrl,
        snippet: card.snippet
      });
    }

    const inspection = await page.evaluate((preview) => {
      const selectors = {
        articles: "article",
        activityUrns: "[data-urn*='urn:li:activity']",
        feedShared: ".feed-shared-update-v2",
        textBlocks:
          ".update-components-text, .feed-shared-update-v2__description, [data-test-id='main-feed-activity-card__commentary'], .attributed-text-segment-list__content",
        dataUrn: "[data-urn]",
        dataId: "[data-id]",
        feedUpdateLinks: "a[href*='/feed/update/']",
        postLinks: "a[href*='/posts/']",
        roleArticles: "[role='article']"
      };

      const sample = (nodes) =>
        Array.from(nodes)
          .slice(0, 5)
          .map((node) => ({
            tag: node.tagName,
            className: node.className,
            dataUrn: node.getAttribute("data-urn"),
            dataId: node.getAttribute("data-id"),
            text: node.innerText?.replace(/\s+/g, " ").trim().slice(0, 300),
            hrefs: Array.from(node.querySelectorAll("a[href]"))
              .slice(0, 5)
              .map((anchor) => anchor.href)
          }));

      const likelyCards = Array.from(document.querySelectorAll("main *"))
        .filter((node) => node instanceof HTMLElement)
        .filter((node) => {
          const text = node.innerText?.trim() || "";
          if (text.length < 40) return false;
          const hrefCount = node.querySelectorAll("a[href]").length;
          return hrefCount >= 1;
        })
        .slice(0, 10)
        .map((node) => ({
          tag: node.tagName,
          className: node.className,
          dataUrn: node.getAttribute("data-urn"),
          dataId: node.getAttribute("data-id"),
          text: node.innerText.replace(/\s+/g, " ").trim().slice(0, 300)
        }));

      const permalinkContexts = Array.from(
        document.querySelectorAll("a[href*='/feed/update/'], a[href*='/posts/']")
      )
        .slice(0, 10)
        .map((anchor) => ({
          href: anchor.href,
          text: anchor.innerText?.replace(/\s+/g, " ").trim().slice(0, 120),
          parentText: anchor.parentElement?.innerText?.replace(/\s+/g, " ").trim().slice(0, 220),
          grandParentText:
            anchor.parentElement?.parentElement?.innerText
              ?.replace(/\s+/g, " ")
              .trim()
              .slice(0, 220)
        }));

      const socialBlocks = Array.from(document.querySelectorAll("main *"))
        .filter((node) => node instanceof HTMLElement)
        .filter((node) => {
          const text = node.innerText?.replace(/\s+/g, " ").trim() || "";
          return text.includes("Like") && text.includes("Comment");
        })
        .slice(0, 10)
        .map((node) => ({
          tag: node.tagName,
          className: node.className,
          dataUrn: node.getAttribute("data-urn"),
          dataId: node.getAttribute("data-id"),
          text: node.innerText.replace(/\s+/g, " ").trim().slice(0, 300),
          hrefs: Array.from(node.querySelectorAll("a[href]"))
            .slice(0, 5)
            .map((anchor) => anchor.href)
        }));

      const feedPostBlocks = Array.from(document.querySelectorAll("main *"))
        .filter((node) => node instanceof HTMLElement)
        .filter((node) => {
          const text = node.innerText?.replace(/\s+/g, " ").trim() || "";
          return text.includes("Feed post");
        })
        .slice(0, 5)
        .map((node) => ({
          tag: node.tagName,
          className: node.className,
          role: node.getAttribute("role"),
          ariaLabel: node.getAttribute("aria-label"),
          dataUrn: node.getAttribute("data-urn"),
          dataId: node.getAttribute("data-id"),
          text: node.innerText.replace(/\s+/g, " ").trim().slice(0, 400),
          hrefs: Array.from(node.querySelectorAll("a[href]"))
            .slice(0, 10)
            .map((anchor) => anchor.href),
          buttons: Array.from(node.querySelectorAll("button"))
            .slice(0, 10)
            .map((button) => ({
              text: button.innerText?.replace(/\s+/g, " ").trim(),
              ariaLabel: button.getAttribute("aria-label")
            })),
          outerHtmlStart: node.outerHTML.slice(0, 1500)
        }));

      return {
        title: document.title,
        url: location.href,
        counts: Object.fromEntries(
          Object.entries(selectors).map(([key, selector]) => [
            key,
            document.querySelectorAll(selector).length
          ])
        ),
        samples: {
          articles: sample(document.querySelectorAll(selectors.articles)),
          activityUrns: sample(document.querySelectorAll(selectors.activityUrns)),
          feedShared: sample(document.querySelectorAll(selectors.feedShared)),
          textBlocks: sample(document.querySelectorAll(selectors.textBlocks))
        },
        extractedPreview: preview,
        likelyCards,
        permalinkContexts,
        socialBlocks,
        feedPostBlocks
      };
    }, extractedPreview);

    console.log(JSON.stringify(inspection, null, 2));
  } finally {
    await context.close();
  }
}
