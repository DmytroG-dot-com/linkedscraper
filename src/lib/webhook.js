export function buildWebhookPayload(record, metadata) {
  return {
    event: "linkedin_post_match",
    observedAt: new Date().toISOString(),
    source: metadata.source,
    match: {
      terms: metadata.match?.matchedTerms ?? [],
      score: metadata.match?.score ?? 0
    },
    post: {
      id: record.recordId,
      url: record.postUrl,
      authorName: record.authorName,
      authorHeadline: record.authorHeadline,
      publishedLabel: record.publishedLabel,
      text: record.text
    }
  };
}

export function buildWebhookBatchPayload(records, metadata) {
  return {
    event: "linkedin_post_match_batch",
    observedAt: new Date().toISOString(),
    source: metadata.source,
    count: records.length,
    posts: records.map((record) => ({
      id: record.recordId,
      url: record.postUrl,
      authorName: record.authorName,
      authorHeadline: record.authorHeadline,
      publishedLabel: record.publishedLabel,
      text: record.text,
      match: {
        terms: record.match?.matchedTerms ?? [],
        score: record.match?.score ?? 0
      }
    }))
  };
}

export async function deliverMatch(config, payload, targetOverride) {
  const target = targetOverride || config.delivery.target;
  const webhookUrl = config.delivery.webhooks[target];

  if (!webhookUrl) {
    throw new Error(`No webhook configured for target "${target}".`);
  }

  if (config.delivery.dryRun) {
    return {
      target,
      webhookUrl,
      dryRun: true
    };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  const responseBody = await response.text();

  if (!response.ok) {
    throw new Error(
      `Webhook request failed (${response.status} ${response.statusText}): ${responseBody}`
    );
  }

  return {
    target,
    webhookUrl,
    dryRun: false,
    status: response.status,
    responseBody
  };
}
