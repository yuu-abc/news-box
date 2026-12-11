// Run with Node 22+ and Chromium. Optional: CHROME_BIN and NEWS_BOX_SCREENSHOTS directories.
const assert = require("node:assert/strict");
const { mkdtemp, readFile, readdir, writeFile, mkdir } = require("node:fs/promises");
const { createServer } = require("node:http");
const { spawn } = require("node:child_process");
const { tmpdir } = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const fixtureIcon = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKZsAAAAASUVORK5CYII=", "base64");
const mime = { html: "text/html", css: "text/css", js: "text/javascript", webmanifest: "application/manifest+json", png: "image/png" };
const publicFiles = new Set(["index.html", "styles.css", "model.js", "news-box.js", "sw.js", "manifest.webmanifest", "news-box-icon.png"]);
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/setup") return response.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><title>Test setup</title>");
  const name = url.pathname.slice(1) || "index.html";
  if (!publicFiles.has(name)) return response.writeHead(404).end();
  let body;
  try { body = await readFile(path.join(root, name)); }
  catch (error) {
    if (name !== "news-box-icon.png" || error.code !== "ENOENT") return response.writeHead(404).end();
    body = fixtureIcon; // The unchanged binary may be absent from a source-only test checkout.
  }
  response.writeHead(200, { "Content-Type": mime[name.split(".").at(-1)], "Cache-Control": "no-cache" });
  response.end(body);
});

const old = {
  id: "legacy", title: "市立図書館が平日の開館を延長", category: "暮らし", favorite: true, importance: "high",
  status: "確認済み", confidence: "medium", summary: "試験的に夜8時まで開館し、仕事帰りにも利用できる時間を広げます。",
  background: "夕方以降に来館したいという希望がありました。", analysis: "帰宅時間帯の来館者数が判断材料になります。",
  uncertainty: "試行後も続くかは未定。", watch_next: ["試行期間中の利用者数"],
  impact: "仕事の帰りに本を返しやすくなる可能性があります。", memo: "次の発表も見ておく。",
  timeline: [{ date: "2026-12-01", event: "試行開始" }], related_news: [{ title: "開館時間のアンケート" }],
  holdings: [{ ticker: "0000", note: "テスト用" }], sources: [{ title: "市の発表", url: "https://example.com/", page: 2 }],
  images: [{ name: "旧画像.png", type: "image/png", data: "data:image/png;base64," + fixtureIcon.toString("base64") }],
  custom: { untouched: ["yes"] }, created_at: "2026-12-02T06:00:00Z", updated_at: "2026-12-02T06:00:00Z"
};
const second = { id: "second", title: "駅前の広場に新しい緑地", category: "まちづくり",
  summary: "広場の一角に植栽とベンチが追加され、通勤や買い物の途中で休めるようになります。", favorite: false,
  created_at: "2026-12-01T06:00:00Z" };
const key = "news-box-items";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, label) {
  let last;
  for (let i = 0; i < 100; i++) {
    try { if (await fn()) return; } catch (error) { last = error; }
    await wait(100);
  }
  throw new Error("Timed out: " + label + (last ? " (" + last.message + ")" : ""));
}

async function run() {
  const temp = await mkdtemp(path.join(tmpdir(), "news-box-test-"));
  const profile = path.join(temp, "chrome");
  const download = path.join(temp, "download");
  await mkdir(download);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const chrome = process.env.CHROME_BIN || (process.platform === "win32"
    ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
  const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--no-first-run",
    "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: "ignore" });
  let spawnError;
  child.on("error", (error) => { spawnError = error; });
  let ws;
  try {
    let debugPort;
    await until(async () => {
      if (spawnError) throw spawnError;
      debugPort = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0].trim();
      return debugPort;
    }, "Chrome debugging port");
    const pages = await (await fetch("http://127.0.0.1:" + debugPort + "/json/list")).json();
    ws = new WebSocket(pages.find((page) => page.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    let id = 0;
    const requests = new Map();
    const exceptions = [];
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const pending = requests.get(message.id);
      if (pending) {
        requests.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      }
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails);
    });
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      requests.set(++id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const js = async (expression) => {
      const out = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
      return out.result.value;
    };
    const nav = (url) => cdp("Page.navigate", { url: base + url });
    const viewport = (width, height, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    const click = (query) => js("document.querySelector(" + JSON.stringify(query) + ").click()");
    const setValue = (query, value) => js("document.querySelector(" + JSON.stringify(query) + ").value = " + JSON.stringify(value));
    const stash = () => js("localStorage.getItem(" + JSON.stringify(key) + ")");
    const saved = async () => JSON.parse(await stash());
    const go = async (hash) => {
      await js("location.hash = " + JSON.stringify(hash));
      await until(() => js("location.hash === " + JSON.stringify("#" + hash) + " && document.activeElement?.tagName === 'H1'"), hash);
    };
    const capture = async (name) => {
      if (!process.env.NEWS_BOX_SCREENSHOTS) return;
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      await writeFile(path.join(process.env.NEWS_BOX_SCREENSHOTS, name + ".png"), Buffer.from(shot.data, "base64"));
    };
    const noOverflow = async (width) => {
      const metrics = await js("({ view: innerWidth, client: document.documentElement.clientWidth, document: document.documentElement.scrollWidth })");
      assert.equal(metrics.view, width);
      assert.equal(metrics.document, metrics.client, "the page should not scroll horizontally");
    };

    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await viewport(1366, 900);
    await nav("/setup");
    await until(() => js("location.pathname === '/setup'"), "test origin");
    const legacySnapshot = JSON.stringify([old, second]);
    await js("localStorage.setItem(" + JSON.stringify(key) + ", " + JSON.stringify(legacySnapshot) + ")");
    await nav("/");
    await until(() => js("document.querySelectorAll('#recentItems .card').length === 2"), "legacy articles load");
    assert.equal(await stash(), legacySnapshot, "read-only startup");
    assert.equal(await js("document.querySelectorAll('nav a').length"), 4);
    await noOverflow(1366);
    await capture("news-box-desktop");

    await click("#recentItems .card-link");
    await until(() => js("document.querySelectorAll('.article-sections .answer').length === 4"), "reading view");
    assert.equal(await js("document.querySelector('.detail-more').open"), false);
    assert.ok(!(await js("document.querySelector('.article-sections').textContent")).includes("未登録"));
    assert.ok(!(await js("document.querySelector('.article-sections').textContent")).includes(old.analysis));
    await click(".detail-more summary");
    assert.ok((await js("document.querySelector('.detail-more').innerText")).includes(old.analysis));

    await click("[data-action=edit]");
    await until(() => js("document.getElementById('editDialog').open"), "editing");
    await setValue("input[name=title]", old.title + "（更新）");
    await setValue("textarea[name=plain_language]", "平日の夕方にも立ち寄りやすくなる、ということです。");
    await click("#editSave");
    await until(() => js("!document.getElementById('editDialog').open"), "save");
    const edited = (await saved())[0];
    assert.equal(edited.title, old.title + "（更新）");
    assert.equal(edited.created_at, old.created_at);
    for (const field of ["custom", "sources", "images", "favorite", "category", "memo", "timeline"]) assert.deepEqual(edited[field], old[field]);
    await capture("news-box-detail");

    await go("favorites");
    assert.equal(await js("document.querySelectorAll('#collectionItems .card').length"), 1);
    await click("#collectionItems [data-action=favorite]");
    assert.equal((await saved())[0].favorite, false);
    await go("list");
    await click("#filterPanel summary");
    await setValue("input[name=keyword]", "緑地");
    await js("document.querySelector('input[name=keyword]').dispatchEvent(new Event('input', {bubbles:true}))");
    assert.equal(await js("document.querySelectorAll('#collectionItems .card').length"), 1);
    assert.equal(await js("document.querySelector('.filter-form').getBoundingClientRect().width"), await js("document.querySelector('.collection-tools').getBoundingClientRect().width"));
    await click('#filterForm button[type="reset"]');
    assert.equal(await js("document.querySelector('input[name=keyword]').value"), "");
    assert.equal(await js("document.querySelectorAll('#collectionItems .card').length"), 2);

    await viewport(390, 844, true);
    await go("home");
    await noOverflow(390);
    assert.equal(await js("getComputedStyle(document.querySelector('nav')).position"), "fixed");
    await capture("news-box-mobile");
    assert.equal(await js("document.querySelector('label[for=pasteInput]').textContent"), "ChatGPTの回答");
    await click(".paste-help summary");
    await click("#sampleButton");
    assert.ok((await js("document.querySelector('#pasteInput').value")).includes("入力例"));
    const chatAnswer = "もちろんです。\n# 市役所の利用時間\n【分類】行政\n### 📌 要約\n受付時間が変わります。\n### 今後どうなる？\n試行後に見直す予定です。\n### 補足\n原文で残す注記。";
    await setValue("#pasteInput", chatAnswer);
    await click("#importButton");
    await until(() => js("document.querySelector('#detailTitle')?.textContent === '市役所の利用時間'"), "ChatGPT text import");
    assert.equal((await saved()).length, 3);
    assert.ok((await js("document.querySelector('.article-sections').textContent")).includes("見通し・予測"));
    await click(".raw-fold summary");
    assert.equal(await js("document.querySelector('.raw-fold .prose').textContent"), chatAnswer);
    assert.equal((await saved())[0].outlook, "試行後に見直す予定です。");
    assert.equal((await saved())[0].category, "行政");
    await noOverflow(390);
    await capture("news-box-mobile-detail");
    await js("window.confirm = () => true");
    await click("#detailPage [data-action=delete]");
    await until(async () => (await saved()).length === 2, "delete imported news");
    await until(() => js("location.hash === '#home'"), "return home after delete");
    await click("#main > .message.actions button");
    assert.equal((await saved())[0].raw_text, chatAnswer);

    const rawText = "本文だけのニュース\n\n" + "記事本文をそのまま残します。".repeat(30) + "\n\n記事の末尾です。";
    await setValue("#pasteInput", rawText);
    await click("#importButton");
    await until(() => js("document.querySelector('#detailTitle')?.textContent === '本文だけのニュース'"), "plain input");
    assert.deepEqual(await js("[...document.querySelectorAll('.article-sections h2')].map(el => el.textContent)"), ["貼り付けた内容"]);
    assert.equal(await js("document.querySelector('.article-sections .prose').textContent"), rawText);
    const rawSaved = (await saved())[0];
    await noOverflow(390);
    await click("[data-action=prompt]");
    assert.equal(await js("document.querySelector('#promptDialog').open"), true);
    assert.ok((await js("document.querySelector('#promptPreview').textContent")).endsWith(rawText));
    await setValue("#analysisInput", "この記事の本文です。");
    await click("#saveAnalysis");
    assert.equal(await js("document.querySelector('#promptMessage').classList.contains('error')"), true);
    assert.deepEqual((await saved())[0], rawSaved);
    await setValue("#analysisInput", "何が起きたの？\n受付時間が変わります。\n\nなぜ重要なの？\n利用できる時間が変わるためです。");
    await click("#saveAnalysis");
    assert.equal(await js("document.querySelector('#promptDialog').open"), false);
    assert.deepEqual(await js("[...document.querySelectorAll('.article-sections h2')].map(el => el.textContent)"), ["何が起きたの？", "なぜ重要なの？"]);
    const withAnalysis = await saved();
    assert.equal(withAnalysis.length, 4);
    assert.equal(withAnalysis[0].id, rawSaved.id);
    assert.equal(withAnalysis[0].title, rawSaved.title);
    assert.equal(withAnalysis[0].raw_text, rawSaved.raw_text);
    assert.equal(withAnalysis[0].significance, "利用できる時間が変わるためです。");
    assert.ok(withAnalysis[0].response_text.startsWith("何が起きたの？"));

    await go("home");
    await setValue("#pasteInput", '{"title":');
    await click("#importButton");
    assert.equal(await js("document.querySelector('#pasteInput').value"), '{"title":');
    assert.equal((await saved()).length, 4);
    assert.equal(await js("document.querySelector('#importMessage').classList.contains('error')"), true);

    await go("settings");
    await setValue("#theme", "dark");
    await js("document.querySelector('#theme').dispatchEvent(new Event('change'))");
    assert.equal(await js("document.documentElement.dataset.theme"), "dark");
    await capture("news-box-mobile-dark");
    await viewport(320, 760, true);
    await go("home");
    await noOverflow(320);
    await go("settings");
    await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: download });
    await click("#exportButton");
    let exportPath;
    await until(async () => {
      const file = (await readdir(download)).find((entry) => entry.endsWith(".json"));
      if (file) exportPath = path.join(download, file);
      return file;
    }, "downloaded JSON");
    assert.deepEqual(JSON.parse(await readFile(exportPath, "utf8")), await saved());
    const fixture = JSON.stringify({ items: [{ ...old, title: "これは上書きされない" }, { id: "file-test", title: "JSONから追加", category: "経済", favorite: true }] });
    await js("(() => { const dt=new DataTransfer(); dt.items.add(new File([" + JSON.stringify(fixture)
      + "], 'backup.json', {type:'application/json'})); const i=document.querySelector('#fileInput'); i.files=dt.files; i.dispatchEvent(new Event('change')); })()");
    await until(async () => (await saved()).length === 5, "JSON file import");
    assert.equal(await js("document.querySelector('#dataMessage').textContent.includes('変更していません')"), true);
    assert.deepEqual((await saved()).find((item) => item.id === "legacy").custom, old.custom);

    await until(() => js("navigator.serviceWorker.controller !== null"), "offline worker active");
    await cdp("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await cdp("Page.reload");
    await until(() => js("document.querySelector('#offlineStatus')?.textContent.includes('動作中')"), "offline reload");
    assert.equal((await saved()).length, 5);
    assert.equal(await js("document.documentElement.dataset.theme"), "dark");
    await cdp("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

    await js("localStorage.setItem('news-box-items', '{malformed')");
    await cdp("Page.reload");
    await until(() => js("document.querySelector('#storageWarning')?.textContent.includes('読み取れない')"), "unreadable save blocked");
    await go("home");
    await setValue("#pasteInput", "壊れたデータを上書きしない");
    await click("#importButton");
    assert.equal(await stash(), "{malformed");
    assert.deepEqual(exceptions, [], "no uncaught browser errors");
    console.log("PASS: desktop, mobile (390/320px), dark mode, legacy data, edits, favorites, filter, prose + JSON, backup, offline, invalid storage");
  } finally {
    ws?.close();
    child.kill();
    server.close();
  }
}

run().catch((error) => { console.error(error); server.close(); process.exitCode = 1; });
