const HELP_TEXT = `
Commands:
  npm run login
    Open a persistent LinkedIn browser session and save your login locally.

  npm run scan
    Scan your LinkedIn feed, parse matching recruiter posts, and send them to the configured webhook target.

  npm run scan:test
    Same as scan, but force the test webhook.

  npm run scan:prod
    Same as scan, but force the prod webhook.
`;

async function main() {
  const [, , command = "help", ...args] = process.argv;

  if (command === "help" || command === "--help" || command === "-h") {
    console.log(HELP_TEXT.trim());
    return;
  }

  if (command === "login") {
    const { runLogin } = await import("./commands/login.js");
    await runLogin();
    return;
  }

  if (command === "scan") {
    const { runScan } = await import("./commands/scan.js");
    await runScan(args);
    return;
  }

  if (command === "inspect-feed") {
    const { runInspectFeed } = await import("./commands/inspect-feed.js");
    await runInspectFeed();
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
