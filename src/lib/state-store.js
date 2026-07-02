import fs from "node:fs/promises";
import path from "node:path";

function resolveStatePath(stateFile) {
  return path.resolve(process.cwd(), stateFile);
}

export async function loadState(stateFile) {
  const absolutePath = resolveStatePath(stateFile);

  try {
    const raw = await fs.readFile(absolutePath, "utf8");
    const parsed = JSON.parse(raw);

    return {
      posts: parsed.posts ?? {}
    };
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return { posts: {} };
    }
    throw error;
  }
}

export async function saveState(stateFile, state) {
  const absolutePath = resolveStatePath(stateFile);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, JSON.stringify(state, null, 2));
}

export function touchPostRecord(state, postUrl, record) {
  const existing = state.posts[postUrl] ?? {};
  const now = new Date().toISOString();

  state.posts[postUrl] = {
    ...existing,
    ...record,
    firstSeenAt: existing.firstSeenAt ?? now,
    lastSeenAt: now
  };

  return state.posts[postUrl];
}
