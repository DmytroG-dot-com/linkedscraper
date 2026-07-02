import { collectFeedCandidates, resolveFeedPostUrl } from "../browser/feed.js";
import { ensureLoggedIn, launchLinkedInContext } from "../browser/persistent-context.js";
import { loadConfig } from "../config/load-config.js";
import { evaluateMatch } from "../lib/matcher.js";
import { loadState, saveState, touchPostRecord } from "../lib/state-store.js";
import { buildWebhookBatchPayload, buildWebhookPayload, deliverMatch } from "../lib/webhook.js";

function parseTargetOverride(args) {
  const targetArg = args.find((arg) => arg.startsWith("--target="));
  return targetArg ? targetArg.split("=")[1] : null;
}

export async function runScan(args) {
  const config = await loadConfig();
  const targetOverride = parseTargetOverride(args);
  const state = await loadState(config.storage.stateFile);
  const context = await launchLinkedInContext(config);

  const summary = {
    visiblePostsCollected: 0,
    deliveredPosts: 0,
    skippedSeen: 0,
    refreshCyclesRun: 0
  };
  const pendingBatch = [];

  try {
    const page = context.pages()[0] || (await context.newPage());
    await page.goto(config.scan.feedUrl, { waitUntil: "domcontentloaded" });
    await ensureLoggedIn(page);

    let consecutiveNoNewCycles = 0;

    for (let cycle = 1; cycle <= config.scan.refreshCycles; cycle += 1) {
      summary.refreshCyclesRun = cycle;

      if (cycle > 1) {
        console.log(
          `Waiting ${config.scan.refreshPauseMs}ms before refresh cycle ${cycle}/${config.scan.refreshCycles}...`
        );
        await page.waitForTimeout(config.scan.refreshPauseMs);
      }

      console.log(`Scanning feed cycle ${cycle}/${config.scan.refreshCycles}...`);
      let cycleUnseenPosts = 0;
      const posts = await collectFeedCandidates(page, config, async (post) => {
        const queuedOrDeliveredCount =
          config.delivery.mode === "bulk" ? pendingBatch.length : summary.deliveredPosts;
        if (
          config.scan.maxMatchesPerRun !== null &&
          queuedOrDeliveredCount >= config.scan.maxMatchesPerRun
        ) {
          return;
        }

        try {
          const stateKey = post.recordId || post.postUrl;
          const existing = state.posts[stateKey];
          if (existing?.delivered) {
            summary.skippedSeen += 1;
            touchPostRecord(state, stateKey, existing);
            return;
          }

          cycleUnseenPosts += 1;

          const match = config.scan.sendAllVisiblePosts
            ? {
                passes: true,
                score: 1,
                matchedTerms: ["__all_visible_posts__"],
                excludedTerms: []
              }
            : evaluateMatch(
                {
                  text: post.snippet,
                  authorHeadline: post.authorHeadline
                },
                config.filters
              );

          if (!match.passes) {
            touchPostRecord(state, stateKey, {
              postUrl: post.postUrl,
              recordId: stateKey,
              authorName: post.authorName,
              authorHeadline: post.authorHeadline,
              publishedLabel: post.publishedLabel,
              text: post.snippet,
              match,
              delivered: false
            });
            return;
          }

          console.log(
            `${config.scan.sendAllVisiblePosts ? "Send-all mode" : "Match found"}: ${post.postUrl || stateKey} terms=${match.matchedTerms.join(", ")}`
          );

          const resolvedPostUrl = await resolveFeedPostUrl(page, post, config).catch((error) => {
            console.error(`Failed to resolve exact post URL for ${post.postUrl || stateKey}`);
            console.error(error instanceof Error ? error.message : String(error));
            return post.postUrl;
          });

          const record = {
            recordId: stateKey,
            postUrl: resolvedPostUrl,
            authorName: post.authorName,
            authorHeadline: post.authorHeadline,
            publishedLabel: post.publishedLabel,
            text: post.snippet,
            match,
            delivered: false
          };

          if (config.delivery.mode === "bulk") {
            pendingBatch.push(record);
            touchPostRecord(state, stateKey, {
              ...record,
              delivered: false,
              queued: true
            });
            console.log(`Queued for bulk delivery: ${record.postUrl || stateKey}`);
          } else {
            const payload = buildWebhookPayload(record, {
              match,
              source: {
                type: "linkedin-feed",
                feedUrl: config.scan.feedUrl
              }
            });

            const delivery = await deliverMatch(config, payload, targetOverride);

            touchPostRecord(state, stateKey, {
              ...record,
              delivered: true,
              delivery
            });

            summary.deliveredPosts += 1;
            console.log(`Delivered match: ${record.postUrl || stateKey}`);
          }
        } catch (error) {
          const stateKey = post.recordId || post.postUrl;
          touchPostRecord(state, stateKey, {
            postUrl: post.postUrl,
            recordId: stateKey,
            authorName: post.authorName,
            authorHeadline: post.authorHeadline,
            publishedLabel: post.publishedLabel,
            text: post.snippet,
            delivered: false,
            error: error instanceof Error ? error.message : String(error)
          });
          console.error(`Failed post: ${post.postUrl || stateKey}`);
          console.error(error instanceof Error ? error.message : String(error));
        }
      });
      summary.visiblePostsCollected += posts.length;

      if (cycleUnseenPosts === 0) {
        consecutiveNoNewCycles += 1;
      } else {
        consecutiveNoNewCycles = 0;
      }

      const queuedOrDeliveredCount =
        config.delivery.mode === "bulk" ? pendingBatch.length : summary.deliveredPosts;
      if (
        config.scan.maxMatchesPerRun !== null &&
        queuedOrDeliveredCount >= config.scan.maxMatchesPerRun
      ) {
        console.log("Stopping early because maxMatchesPerRun was reached.");
        break;
      }

      if (
        consecutiveNoNewCycles >= config.scan.stopAfterConsecutiveNoNewCycles
      ) {
        console.log("Stopping early because refresh cycles are no longer yielding new posts.");
        break;
      }
    }

    if (config.delivery.mode === "bulk" && pendingBatch.length > 0) {
      console.log(`Sending bulk payload with ${pendingBatch.length} posts...`);
      const payload = buildWebhookBatchPayload(pendingBatch, {
        source: {
          type: "linkedin-feed",
          feedUrl: config.scan.feedUrl
        }
      });

      const delivery = await deliverMatch(config, payload, targetOverride);

      for (const record of pendingBatch) {
        touchPostRecord(state, record.recordId, {
          ...record,
          delivered: true,
          queued: false,
          delivery
        });
      }

      summary.deliveredPosts = pendingBatch.length;
      console.log(`Delivered bulk payload with ${pendingBatch.length} posts.`);
    }
  } finally {
    await saveState(config.storage.stateFile, state);
    await context.close();
  }

  console.log("");
  console.log("Scan complete");
  console.log(`Visible posts collected: ${summary.visiblePostsCollected}`);
  console.log(`Seen already: ${summary.skippedSeen}`);
  console.log(`Delivered to webhook: ${summary.deliveredPosts}`);
  console.log(`Refresh cycles run: ${summary.refreshCyclesRun}`);
}
