// Run inside firebase emulators:exec --only auth --project demo-saenuree3.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "vite";

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
process.env.VITE_FIREBASE_AUTH_EMULATOR = "true";
const server = await createServer({ server: { host: "127.0.0.1", port: 0, open: false } });
let browser;
try {
  await server.listen();
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 820 }, serviceWorkers: "block" });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (![origin, "http://127.0.0.1:19099"].includes(url.origin) || url.pathname.startsWith("/api/")) {
      errors.push(url.origin + url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  const email = "test-" + crypto.randomUUID() + "@example.invalid";
  const password = crypto.randomUUID();
  const fill = (name, value) => page.locator('input[name="' + name + '"]').fill(value);
  const submit = () => page.locator("form button[type=submit]").click();
  const logout = page.getByRole("button", { name: "로그아웃" });
  const login = page.locator('a[href="#login"]');
  await page.goto(origin);
  await page.locator('a[href="#signup"]').click();
  await fill("email", email);
  await fill("password", password);
  await fill("confirm", "test-mismatch");
  await submit();
  await page.getByText("비밀번호가 일치하지 않습니다.").waitFor();
  await fill("confirm", password);
  await submit();
  await logout.waitFor();
  await page.reload();
  await logout.click();
  await login.click();
  await fill("email", email);
  await fill("password", "incorrect");
  await submit();
  await page.getByRole("alert").waitFor();
  await fill("password", password);
  await submit();
  await logout.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({width:1280, height:850});
  await page.getByText(email, {exact:true}).waitFor();
  await logout.click();
  await login.waitFor();
  await page.reload();
  await login.waitFor();
  assert.deepEqual(errors, []);
  console.log("Auth emulator: signup, password mismatch, reload, logout, bad and good login passed");
} finally {
  await browser?.close();
  await server.close();
}
