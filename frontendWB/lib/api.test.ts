import assert from "node:assert/strict";
import { after, before, test } from "node:test";

const originalFetch = globalThis.fetch;
const originalApiUrl = process.env.NEXT_PUBLIC_API_URL;

before(() => {
  process.env.NEXT_PUBLIC_API_URL = "http://localhost:8000";
});

after(() => {
  globalThis.fetch = originalFetch;
  if (originalApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = originalApiUrl;
});

test("getProduct sends the selected location and preserves the base-price request", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return new Response("{}", { status: 200 });
  };

  const { getProduct } = await import("./api.ts");
  await getProduct("7506499532457", "gid://shopify/Location/88312348857");
  await getProduct("7506499532457");

  assert.deepEqual(urls, [
    "http://localhost:8000/products/7506499532457?location_id=gid%3A%2F%2Fshopify%2FLocation%2F88312348857",
    "http://localhost:8000/products/7506499532457",
  ]);
});
