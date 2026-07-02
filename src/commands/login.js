import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import { launchLinkedInContext } from "../browser/persistent-context.js";
import { loadConfig } from "../config/load-config.js";

export async function runLogin() {
  const config = await loadConfig();
  const context = await launchLinkedInContext(config, { headless: false });

  try {
    const page = context.pages()[0] || (await context.newPage());

    await page.goto(config.scan.feedUrl, { waitUntil: "domcontentloaded" });

    console.log("");
    console.log("A Chrome session is open.");
    console.log("1. Log into LinkedIn manually.");
    console.log("2. Wait until your feed is fully visible.");
    console.log("3. Come back here and press Enter to save the session.");
    console.log("");

    const rl = createInterface({ input, output });
    await rl.question("");
    rl.close();

    await context.storageState();
    console.log("LinkedIn session saved in data/linkedin-profile.");
  } finally {
    await context.close();
  }
}
