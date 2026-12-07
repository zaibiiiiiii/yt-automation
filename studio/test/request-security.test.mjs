import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const { hasSameOrigin } = await loadTypeScript(new URL("../lib/request-security.ts", import.meta.url));

function request(url, headers) {
  const parsedUrl = new URL(url);
  return {
    headers: new Headers({ host: parsedUrl.host, ...headers }),
    nextUrl: parsedUrl,
  };
}

test("accepts same-origin Origin header and rejects a different origin", () => {
  assert.equal(
    hasSameOrigin(request("http://studio.example/api", { origin: "http://studio.example" })),
    true
  );
  assert.equal(
    hasSameOrigin(request("http://studio.example/api", { origin: "https://attacker.example" })),
    false
  );
});

test("uses a same-host Referer when the browser omits Origin", () => {
  assert.equal(
    hasSameOrigin(request("http://127.0.0.1:3035/api", {
      host: "127.0.0.1:3035",
      referer: "http://127.0.0.1:3035/login",
    })),
    true
  );
  assert.equal(
    hasSameOrigin(request("http://127.0.0.1:3035/api", {
      host: "127.0.0.1:3035",
      referer: "http://localhost:3035/login",
    })),
    false
  );
});
