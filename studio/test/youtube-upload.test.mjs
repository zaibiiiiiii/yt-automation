import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const { createResumableUploadSession, parseUploadMetadata } = await loadTypeScript(
  new URL("../lib/youtubeUpload.ts", import.meta.url)
);

test("keeps the made-for-kids selection in YouTube upload status", async () => {
  const metadata = parseUploadMetadata({
    title: "Luna's Color Garden",
    madeForKids: true,
    privacyStatus: "private",
  });
  const originalFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(String(init?.body));
    return new Response(null, {
      status: 200,
      headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable" },
    });
  };
  try {
    await createResumableUploadSession("test-token", 1024, metadata);
    assert.equal(requestBody.status.selfDeclaredMadeForKids, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("defaults uploads to not made for kids unless explicitly selected", () => {
  assert.equal(parseUploadMetadata({ title: "Documentary" }).madeForKids, false);
});
