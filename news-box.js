(() => {
  "use strict";

  const M = window.NewsBox;
  const $ = (id) => document.getElementById(id);
  const THEMES = ["auto", "light", "dark"];
  const THEME_KEY = "news-box-theme";
  const systemTheme = matchMedia("(prefers-color-scheme: dark)");
  const state = {
    items: [], snapshot: null, blocked: false, keys: new WeakMap(), keyCounter: 0,
    page: "home", back: "home", activeKey: "", editing: null, installEvent: null
  };
  const pages = { home: "homePage", list: "collectionPage", favorites: "collectionPage", settings: "settingsPage", detail: "detailPage" };
  const filters = $("filterForm").elements;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const icon = (name, className = "") => '<svg class="icon ' + className + '" aria-hidden="true"><use href="#icon-' + name + '"/></svg>';
  const textMessage = (element, message = "", error = false) => {
    element.textContent = message;
    element.classList.toggle("error", error);
    element.hidden = !message;
  };
  const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

  function load() {
    try {
      state.snapshot = localStorage.getItem(M.STORAGE_KEY);
      state.items = M.readSnapshot(state.snapshot);
    } catch {
      state.blocked = true;
      textMessage($("storageWarning"), "保存データを読み取れないため、新しい保存を止めています。設定から取り出せる場合は、元のデータを書き出してください。", true);
    }
  }

  function persist(next) {
    if (state.blocked) throw new Error("保存データを読み取れないため、変更は保存されません。");
    try {
      if (localStorage.getItem(M.STORAGE_KEY) !== state.snapshot) {
        throw new Error("changed");
      }
      const serialized = JSON.stringify(next);
      localStorage.setItem(M.STORAGE_KEY, serialized);
      state.snapshot = serialized;
      state.items = next;
    } catch (error) {
      if (error.message === "changed") {
        textMessage($("storageWarning"), "別のタブでニュースが変更されました。入力中の内容を控えてから、このページを再読み込みしてください。", true);
        throw new Error("データが更新されているため、変更を保存していません。");
      }
      if (error.name === "QuotaExceededError") throw new Error("ブラウザの保存容量が足りません。画像を減らすか、元のデータを書き出してください。");
      throw new Error("ブラウザに保存できませんでした。元のニュースは変更していません。");
    }
  }

  function keyFor(item) {
    if (state.keys.has(item)) return state.keys.get(item);
    const id = M.str(item.id);
    const key = id && state.items.filter((other) => M.str(other.id) === id).length === 1
      ? "id:" + id : "row:" + ++state.keyCounter;
    state.keys.set(item, key);
    return key;
  }
  const detailHref = (item) => "#news/" + encodeURIComponent(keyFor(item));
  const findItem = (key) => state.items.find((item) => keyFor(item) === key);

  function dateText(value) {
    if (!value) return "未記録";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value
      : new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tokyo" }).format(date);
  }
  const meta = (view, detail = false) => '<div class="meta">'
    + (view.category === "カテゴリー未登録" ? "" : '<span class="category">' + esc(view.category) + '</span>')
    + '<span aria-label="' + view.dateLabel + ' ' + esc(dateText(view.date)) + '">' + (detail ? view.dateLabel + " " : "") + esc(dateText(view.date)) + '</span></div>';

  function favoriteButton(item, detail = false) {
    const marked = M.favorite(item);
    return '<button type="button" class="' + (detail ? 'button favorite' : 'icon-button') + '" data-action="favorite" data-key="' + esc(keyFor(item))
      + '" aria-label="' + (marked ? "お気に入りから外す" : "お気に入りに追加") + '：' + esc(M.display(item).title)
      + '" aria-pressed="' + marked + '">' + icon("star") + (detail ? (marked ? "お気に入り済み" : "お気に入り") : "") + '</button>';
  }

  let lastDeleted = null;
  const undoBar = document.createElement("div");
  undoBar.className = "message actions";
  undoBar.hidden = true;
  undoBar.style.display = "none";
  undoBar.setAttribute("role", "status");
  $("main").prepend(undoBar);
  function showUndo() {
    undoBar.hidden = false;
    undoBar.style.display = "flex";
    undoBar.replaceChildren(document.createTextNode("記事を削除しました。"));
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button";
    button.textContent = "元に戻す";
    button.addEventListener("click", () => {
      if (!lastDeleted) return;
      try {
        const next = [...state.items];
        next.splice(Math.min(lastDeleted.index, next.length), 0, lastDeleted.item);
        persist(next);
        lastDeleted = null;
        undoBar.hidden = true;
        undoBar.style.display = "none";
        renderPage();
      } catch (error) { showActionError(error.message); }
    });
    undoBar.append(button);
  }
  function deleteButton(item) {
    return '<button type="button" class="button quiet danger" data-action="delete" data-key="' + esc(keyFor(item)) + '" aria-label="削除：' + esc(M.display(item).title) + '">' + icon("trash") + '削除</button>';
  }

  function card(item) {
    const view = M.display(item);
    return '<article class="card"><a class="card-link" href="' + esc(detailHref(item)) + '">' + meta(view)
      + '<h3>' + esc(view.title) + '</h3><p class="excerpt">' + (view.rawExcerpt ? "原文の抜粋 · " : "")
      + esc(view.excerpt || "本文・要約なし") + '</p></a>' + favoriteButton(item) + '<div class="card-actions">' + deleteButton(item) + '</div></article>';
  }

  function renderHome() {
    const recent = [...state.items].sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)).slice(0, 6);
    $("recentItems").innerHTML = recent.map(card).join("") || '<div class="empty"><p>まだニュースはありません。上の欄に貼り付けると、ここに表示されます。</p></div>';
  }
  function optionRows(values, placeholder) {
    return '<option value="">' + esc(placeholder) + '</option>' + Object.entries(values).map(([value, label]) =>
      '<option value="' + esc(value) + '">' + esc(label) + '</option>').join("");
  }
  function renderCollection() {
    const favorites = state.page === "favorites";
    const old = filters.category.value;
    const categories = [...new Set(state.items.map((item) => M.str(item.category)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ja"));
    filters.category.innerHTML = '<option value="">すべて</option>' + categories.map((value) => '<option>' + esc(value) + '</option>').join("");
    filters.category.value = categories.includes(old) ? old : "";
    $("collectionTitle").textContent = favorites ? "お気に入り" : "ニュース一覧";
    $("collectionIntro").textContent = favorites ? "読み返したいニュースを、ひとつの場所に。" : "保存したニュースを読み返す。";
    const keyword = filters.keyword.value.trim().normalize("NFKC").toLowerCase();
    const active = [keyword, filters.category.value, filters.status.value, filters.importance.value, filters.confidence.value].filter(Boolean).length;
    const rows = state.items.filter((item) => {
      const view = M.display(item);
      const search = [view.title, item.category, item.main_point, item.summary, item.one_line_summary, view.explanation,
        item.analysis, item.background, item.memo, item.raw_text, item.response_text].map(M.str).join(" ").normalize("NFKC").toLowerCase();
      return (!favorites || M.favorite(item)) && (!keyword || search.includes(keyword))
        && ["category", "status", "importance", "confidence"].every((field) => !filters[field].value || filters[field].value === item[field]);
    });
    $("resultCount").textContent = rows.length + "件";
    $("activeFilters").textContent = active ? "（" + active + "）" : "";
    const empty = active ? "条件に合うニュースがありません。絞り込みを変えてみてください。"
      : favorites ? "まだお気に入りはありません。カードの星を押すと、ここに表示されます。"
        : "まだニュースはありません。";
    $("collectionItems").innerHTML = rows.map(card).join("") || '<div class="empty"><p>' + empty + '</p>'
      + (!active ? '<a class="text-action" href="' + (favorites ? '#list">ニュース一覧へ' : '#home">ホームで取り込む') + '</a>' : '') + '</div>';
  }

  function safeLink(value) {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  }
  function safeImage(image) {
    return M.isRecord(image) && /^data:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|heic|heif|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(M.str(image.data));
  }
  const paragraph = (value) => M.str(value) ? '<p class="prose">' + esc(M.str(value)) + '</p>' : "";
  function sourceRows(rows) {
    if (!rows.length) return "";
    return '<ul class="refs">' + rows.map((row) => {
      const url = safeLink(row.url);
      const title = row.title || row.url || "出典";
      return '<li>' + (url ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(title) + '</a>' : esc(title))
        + (row.published_at ? '<small>' + esc(row.published_at) + '</small>' : "") + '</li>';
    }).join("") + '</ul>';
  }
  function structured(value, depth = 0) {
    if (depth > 3) return paragraph(JSON.stringify(value));
    if (Array.isArray(value)) {
      const rows = value.map((row) => structured(row, depth + 1)).filter(Boolean);
      return rows.length ? '<ul class="lines">' + rows.map((row) => '<li>' + row + '</li>').join("") + '</ul>' : "";
    }
    if (M.isRecord(value)) {
      const head = M.first(value.date, value.published_at);
      const title = M.first(value.title, value.name, value.label, value.symbol, value.ticker, value.url);
      const desc = M.first(value.description, value.summary, value.detail, value.event, value.note, value.impact);
      const url = safeLink(value.url);
      const used = new Set(["date", "published_at", "title", "name", "label", "symbol", "ticker", "url",
        "description", "summary", "detail", "event", "note", "impact"]);
      const more = Object.entries(value).filter(([key, item]) => !used.has(key) || typeof item === "object" && item !== null)
        .map(([key, item]) => {
          const part = structured(item, depth + 1);
          return part ? '<li>' + esc(key) + ' ' + part + '</li>' : "";
        }).join("");
      return (head ? '<small>' + esc(head) + '</small> ' : "")
        + (title ? url ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(title) + '</a>' : '<strong>' + esc(title) + '</strong>' : "")
        + paragraph(desc) + (more ? '<ul class="lines">' + more + '</ul>' : "");
    }
    return paragraph(value);
  }
  function imageRows(images, editing = false) {
    return (Array.isArray(images) ? images : []).map((image, index) => {
      if (!image || !M.isRecord(image)) return "";
      return '<figure>' + (safeImage(image) ? '<img loading="lazy" src="' + esc(image.data) + '" alt="' + esc(M.str(image.name) || "ニュース画像") + '">' : '<p>プレビューできない画像</p>')
        + '<figcaption>' + esc(M.str(image.name) || "画像") + '</figcaption>'
        + (editing ? '<button type="button" class="button quiet" data-remove-image="' + index + '">画像を外す</button>' : '') + '</figure>';
    }).join("");
  }
  function answer(title, html, small = false) {
    const tag = small ? "h3" : "h2";
    return html ? '<section class="answer"><' + tag + '>' + title + '</' + tag + '>' + html + '</section>' : "";
  }
  function renderDetail({ keepOpen = false } = {}) {
    const item = findItem(state.activeKey);
    const page = $(pages.detail);
    const back = '<a class="button quiet back" href="#' + state.back + '">' + icon("back")
      + ({ home: "ホームへ戻る", list: "ニュース一覧へ戻る", favorites: "お気に入りへ戻る", settings: "設定へ戻る" }[state.back]) + '</a>';
    if (!item) {
      page.innerHTML = back + '<h1 id="detailTitle" tabindex="-1">ニュースが見つかりません</h1>';
      return;
    }
    const view = M.display(item);
    const oldOpen = keepOpen && page.querySelector(".detail-more")?.open;
    const next = M.list(item.watch_next);
    const forecast = paragraph(view.outlook);
    const uncertainty = paragraph(item.uncertainty);
    const outlook = (forecast ? '<h3>見通し・予測</h3>' + forecast : "") + (uncertainty ? '<h3>まだ分からないこと</h3>' + uncertainty : "")
      + (next.length ? '<h3>次に注目すること</h3>' + structured(next) : "");
    const holdings = structured(view.holdings);
    const impact = structured(view.impact) + (holdings ? '<h3>保有銘柄・関連銘柄</h3>' + holdings : "");
    const raw = paragraph(item.raw_text);
    const response = paragraph(item.response_text);
    const sections = answer("何が起きたの？", paragraph(view.facts))
      + answer("つまり、どういうこと？", paragraph(view.explanation))
      + answer("なぜ重要なの？", paragraph(view.significance))
      + answer("これからどうなるの？", outlook)
      + answer("私にはどんな影響があるの？", impact);
    const rawOnly = raw && !sections && !M.str(item.analysis);
    const info = [["重要度", M.choices.importance[item.importance] || M.str(item.importance)],
      ["信頼度", M.choices.confidence[item.confidence] || M.str(item.confidence)], ["状態", M.str(item.status)], ["作成元", M.str(item.created_by)],
      ["登録日", item.created_at ? dateText(item.created_at) : ""]].filter(([, value]) => value)
      .map(([label, value]) => esc(label + " " + value)).join(" · ");
    const images = imageRows(item.images);
    const more = [["元の要点", view.facts !== M.str(item.main_point) ? paragraph(item.main_point) : ""], ["分析メモ", paragraph(item.analysis)], ["自分の見解", structured(item.memo || item.opinion || item.personal_view)],
      ["背景", view.significance !== M.str(item.background) ? paragraph(item.background) : ""],
      ["関連ニュース", structured(item.related_news || item.related)],
      ["時系列", structured(item.timeline)], ["出典", sourceRows(view.refs)],
      ["画像", images ? '<div class="images">' + images + '</div>' : ""], ["ChatGPTの回答全文", response],
      ["管理情報", info ? '<p>' + info + '</p>' : ""]].filter(([, html]) => html);
    const rawFold = sections && raw
      ? '<details class="fold raw-fold"><summary>貼り付けた内容をすべて表示 ' + icon("chevron", "chevron") + '</summary><div class="fold-body">' + raw + '</div></details>'
      : "";
    page.innerHTML = back + '<article><header class="article-head">' + meta(view, true) + '<h1 id="detailTitle" tabindex="-1">' + esc(view.title)
      + '</h1><div class="actions">' + favoriteButton(item, true)
      + '<button class="button quiet" type="button" data-action="edit">編集</button>' + deleteButton(item) + '</div></header>'
      + (rawOnly ? '<div class="actions article-next"><button class="button" type="button" data-action="prompt">ChatGPTで分析を追加</button></div>' : '')
      + (sections || raw ? '<div class="article-sections">' + (sections || answer("貼り付けた内容", raw)) + '</div>' : '')
      + rawFold + '<details class="fold detail-more"' + (oldOpen ? ' open' : '') + '><summary>もっと詳しく見る ' + icon("chevron", "chevron") + '</summary>'
      + '<div class="fold-body">' + more.map(([title, html]) => answer(title, html, true)).join("")
      + '<div class="actions"><button type="button" class="button" data-action="json">JSONを表示・コピー</button>'
      + '</div></div></details></article>'
      + '<p id="detailMessage" class="message" role="status" hidden></p>';
  }

  function renderPage(focus = false) {
    const hash = location.hash.slice(1);
    const key = hash.startsWith("news/") ? hash.slice(5) : "";
    if (key && state.page !== "detail") state.back = state.page;
    const next = key ? "detail" : ["home", "list", "favorites", "settings"].includes(hash) ? hash : "home";
    if (["list", "favorites"].includes(state.page) && ["list", "favorites"].includes(next) && state.page !== next) {
      $("filterForm").reset();
      $("filterPanel").open = false;
    }
    state.page = next;
    try { state.activeKey = key ? decodeURIComponent(key) : ""; } catch { state.activeKey = ""; }
    for (const id of new Set(Object.values(pages))) $(id).hidden = id !== pages[next];
    document.querySelectorAll("[data-nav]").forEach((link) => {
      if (link.dataset.nav === (next === "detail" ? state.back : next)) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    if (next === "home") renderHome();
    if (next === "list" || next === "favorites") renderCollection();
    if (next === "detail") renderDetail();
    if (focus && hash !== "main") {
      $(pages[next]).querySelector("h1")?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  function navigate(hash) {
    if (location.hash === hash) renderPage(true);
    else location.hash = hash;
  }

  function ingest(value, jsonOnly = false) {
    const rows = M.parseInput(value, { jsonOnly });
    const result = M.mergeItems(state.items, rows, uid, new Date().toISOString());
    if (result.added.length) persist(result.items);
    return result;
  }
  const importResult = (result) => result.added.length + "件を保存しました。"
    + (result.skipped ? "同じIDの" + result.skipped + "件は変更していません。" : "");

  $("importForm").addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      if (!M.str($("pasteInput").value)) throw new Error("ChatGPTの回答を貼り付けてください。");
      const result = ingest($("pasteInput").value);
      textMessage($("importMessage"), importResult(result));
      if (!result.added.length) return;
      $("pasteInput").value = "";
      if (result.added.length === 1 && !result.skipped) navigate(detailHref(result.added[0]));
      else renderHome();
    } catch (error) {
      textMessage($("importMessage"), error.message, true);
      $("pasteInput").focus();
    }
  });

  $("fileButton").addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", async () => {
    const file = $("fileInput").files[0];
    if (!file) return;
    try { textMessage($("dataMessage"), importResult(ingest(await file.text(), true))); }
    catch (error) { textMessage($("dataMessage"), error.message || "ファイルを読み取れませんでした。", true); }
    finally { $("fileInput").value = ""; }
  });
  $("exportButton").addEventListener("click", () => {
    let data;
    try {
      const raw = localStorage.getItem(M.STORAGE_KEY);
      if (raw === null && state.blocked) throw new Error("No data");
      try { data = JSON.stringify(M.readSnapshot(raw), null, 2); }
      catch { data = raw; }
    } catch {
      textMessage($("dataMessage"), "ブラウザからデータを取得できませんでした。", true);
      return;
    }
    const url = URL.createObjectURL(new Blob([data], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "news-box-" + dateText(new Date().toISOString()).replaceAll("/", "-") + ".json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    textMessage($("dataMessage"), "JSONの書き出しを開始しました。");
  });

  const coreFields = [
    ["title", "タイトル", "text", true], ["category", "カテゴリー", "text"],
    ["published_at", "掲載日", "text"], ["main_point", "何が起きたの？（要点）", "area", true],
    ["summary", "要約", "area", true], ["plain_language", "つまり、どういうこと？", "area", true],
    ["significance", "なぜ重要なの？", "area", true], ["outlook", "これからどうなるの？（見通し）", "area", true],
    ["impact", "私にはどんな影響があるの？", "area", true]
  ];
  const extraFields = [
    ["background", "背景", "area", true], ["analysis", "分析メモ", "area", true], ["memo", "自分の見解", "area", true],
    ["uncertainty", "不確実な点", "area", true], ["watch_next", "次に注目すること", "list", true],
    ["sources", "出典（出典名 | URL | 日付、またはJSON）", "json", true],
    ["related_news", "関連ニュース", "area", true], ["timeline", "時系列", "area", true], ["holdings", "保有銘柄・関連銘柄", "area", true],
    ["raw_text", "貼り付けた原文", "area", true],
    ["status", "状態", "choice"], ["importance", "重要度", "choice"], ["confidence", "信頼度", "choice"], ["created_by", "作成元", "text"]
  ];
  const isComplex = (value) => Array.isArray(value) || M.isRecord(value);
  function fieldMarkup(item, definition) {
    const [name, label, kind, wide] = definition;
    const value = item[name];
    const tag = kind === "choice" ? '<select name="' + name + '">' + optionRows(M.choices[name], "未登録")
      + (value && !Object.hasOwn(M.choices[name], value) ? '<option>' + esc(value) + '</option>' : "") + '</select>'
      : kind === "text" ? '<input name="' + name + '"' + (name === "title" ? ' required' : '') + '>'
        : '<textarea name="' + name + '" rows="3"></textarea>';
    return '<label' + (wide ? ' class="wide"' : '') + '>' + label + (isComplex(value) && kind !== "list" && kind !== "json" ? "（JSON）" : "") + tag + '</label>';
  }
  function openEditor(item) {
    state.editing = { item, images: Array.isArray(item.images) ? [...item.images] : [], imagesChanged: false, reading: false, initial: new Map() };
    $("editCore").innerHTML = coreFields.map((definition) => fieldMarkup(item, definition)).join("");
    $("editMore").innerHTML = extraFields.map((definition) => fieldMarkup(item, definition)).join("");
    $("editExtra").open = false;
    $("editImage").value = "";
    for (const [name, , kind] of [...coreFields, ...extraFields]) {
      const value = item[name];
      const input = $("editForm").elements.namedItem(name);
      input.value = kind === "list" && Array.isArray(value) && value.every((line) => typeof line === "string") ? value.join("\n")
        : isComplex(value) ? JSON.stringify(value, null, 2) : M.str(value);
      if (name === "title" && !input.value) input.value = M.display(item).title;
      state.editing.initial.set(name, input.value);
    }
    $("editImages").innerHTML = imageRows(state.editing.images, true);
    $("editSave").disabled = false;
    textMessage($("editMessage"));
    $("editDialog").showModal();
  }
  $("closeEdit").addEventListener("click", () => $("editDialog").close());
  $("editDialog").addEventListener("close", () => { state.editing = null; });
  $("editImages").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-image]");
    if (!button || !state.editing) return;
    state.editing.images.splice(Number(button.dataset.removeImage), 1);
    state.editing.imagesChanged = true;
    $("editImages").innerHTML = imageRows(state.editing.images, true);
    $("editImage").focus();
  });
  function readImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const image = { name: file.name, type: file.type, data: reader.result };
        if (safeImage(image)) resolve(image);
        else reject(new Error("PNG、JPEG、WebPなどの画像ファイルを選んでください。"));
      };
      reader.onerror = () => reject(new Error("画像を読み込めませんでした。"));
      reader.readAsDataURL(file);
    });
  }
  $("editImage").addEventListener("change", async (event) => {
    const editing = state.editing;
    const files = Array.from(event.target.files);
    if (!editing || !files.length || editing.reading) return;
    editing.reading = $("editSave").disabled = true;
    try {
      const images = await Promise.all(files.map(readImage));
      if (state.editing !== editing) return;
      editing.images.push(...images);
      editing.imagesChanged = true;
      $("editImages").innerHTML = imageRows(editing.images, true);
      textMessage($("editMessage"));
    } catch (error) {
      if (state.editing === editing) textMessage($("editMessage"), error.message, true);
    } finally {
      if (state.editing === editing) {
        editing.reading = $("editSave").disabled = false;
        event.target.value = "";
      }
    }
  });
  function editedValue(name, label, kind, old, value) {
    if (name === "title" && !value) throw new Error("タイトルを入力してください。");
    if (kind === "list" && (!isComplex(old) || Array.isArray(old) && old.every((row) => typeof row === "string"))) return M.list(value);
    if (kind === "json" || isComplex(old)) {
      if (!value) return Array.isArray(old) || kind === "json" ? [] : "";
      if (kind === "json" && !/^[\[{]/.test(value)) return value;
      try {
        const data = JSON.parse(value);
        if (kind === "json" ? !Array.isArray(data) : !isComplex(data)) throw new Error();
        return data;
      } catch { throw new Error(label + "のJSONを確認してください。"); }
    }
    return value;
  }
  $("editForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const editing = state.editing;
    if (!editing || editing.reading) return;
    try {
      const patch = {};
      for (const [name, label, kind] of [...coreFields, ...extraFields]) {
        const value = $("editForm").elements.namedItem(name).value;
        if (value !== editing.initial.get(name)) patch[name] = editedValue(name, label, kind, editing.item[name], value.trim());
      }
      if (editing.imagesChanged) patch.images = editing.images;
      if (Object.keys(patch).length) updateItem(editing.item, patch);
      $("editDialog").close();
      renderDetail({ keepOpen: true });
      $("detailPage").querySelector('[data-action="edit"]')?.focus({ preventScroll: true });
      textMessage($("detailMessage"), "変更を保存しました。");
    } catch (error) { textMessage($("editMessage"), error.message, true); }
  });

  function updateItem(item, patch) {
    const replacement = { ...item, ...patch, updated_at: new Date().toISOString() };
    state.keys.set(replacement, keyFor(item));
    persist(state.items.map((row) => row === item ? replacement : row));
  }

  function showActionError(message) {
    const detail = $("detailMessage");
    if (state.page === "detail" && detail) textMessage(detail, message, true);
    else textMessage($("storageWarning"), message, true);
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    const key = button.dataset.key || state.activeKey;
    const item = findItem(key);
    if (!item) return;
    try {
      if (action === "prompt") openPrompt(item);
      else if (action === "favorite") {
        updateItem(item, { favorite: !M.favorite(item) });
        if (state.page === "detail") renderDetail({ keepOpen: true });
        else if (state.page === "home") renderHome();
        else renderCollection();
        const next = [...$(pages[state.page]).querySelectorAll('[data-action="favorite"]')].find((entry) => entry.dataset.key === key);
        (next || $("collectionItems").querySelector(".card-link") || $(pages[state.page]).querySelector("h1"))?.focus({ preventScroll: true });
      } else if (action === "edit") openEditor(item);
      else if (action === "json") {
        $("jsonPreview").value = JSON.stringify(item, null, 2);
        textMessage($("jsonMessage"));
        $("jsonDialog").showModal();
      } else if (action === "delete" && confirm("「" + M.display(item).title + "」を削除しますか？")) {
        const removed = { item, index: state.items.indexOf(item) };
        persist(state.items.filter((row) => row !== item));
        lastDeleted = removed;
        if (state.page === "detail") navigate("#" + state.back);
        else renderPage();
        showUndo();
      }
    } catch (error) { showActionError(error.message); }
  });

  const formatRequest = "News Boxに保存するので、回答はJSONではなく、次の見出しごとに短くまとめてください。"
    + "\n事実と予測は分け、分からない項目は省略してください。保有銘柄や出典は推測しないでください。"
    + "\n\nタイトル\nカテゴリー\n何が起きたの？\nつまり、どういうこと？\nなぜ重要なの？\nこれからどうなるの？\n私にはどんな影響があるの？";
  let promptItem = null;
  function promptText(source) {
    return formatRequest + "\n\n対象の記事\n" + source;
  }
  function openPrompt(item) {
    if (promptItem?.item !== item) $("analysisInput").value = "";
    promptItem = { item, key: state.activeKey };
    $("promptPreview").textContent = promptText(M.str(item.raw_text));
    $("promptPreview").closest("details").open = false;
    textMessage($("promptMessage"));
    $("promptDialog").showModal();
  }
  async function copy(text, field) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const input = field || document.createElement("textarea");
      const container = document.querySelector("dialog[open]") || document.body;
      if (!field) {
        input.value = text;
        input.style.cssText = "position:fixed;opacity:0;left:0;top:0";
        input.readOnly = true;
        container.append(input);
      }
      try {
        input.focus({ preventScroll: true });
        input.select();
        return document.execCommand("copy");
      } catch { return false; }
      finally { if (!field) input.remove(); }
    }
  }
  $("copyFormat").addEventListener("click", async () => {
    const ok = await copy(formatRequest);
    textMessage($("formatMessage"), ok ? "コピーしました。ChatGPTで質問するときに添えてください。" : formatRequest, !ok);
  });
  $("copyPrompt").addEventListener("click", async () => {
    const ok = await copy($("promptPreview").textContent);
    if (!ok) $("promptPreview").closest("details").open = true;
    textMessage($("promptMessage"), ok ? "コピーしました。ChatGPTに貼り付けてください。" : "コピーできませんでした。「依頼文を表示」から選択してコピーしてください。", !ok);
  });
  $("saveAnalysis").addEventListener("click", () => {
    if (!promptItem) return;
    try {
      const item = findItem(promptItem.key);
      if (!item || item !== promptItem.item) throw new Error("記事が変更されました。記事を開き直してください。");
      if (!M.str($("analysisInput").value)) throw new Error("ChatGPTの回答を貼り付けてください。");
      const [answer, ...rest] = M.parseInput($("analysisInput").value);
      const patch = Object.fromEntries(["main_point", "summary", "plain_language", "significance", "outlook", "impact", "uncertainty", "watch_next"]
        .filter((key) => key === "watch_next" ? M.list(answer[key]).length : Boolean(M.str(answer[key])))
        .map((key) => [key, answer[key]]));
      if (rest.length || !Object.keys(patch).length) throw new Error("見出し付きのChatGPTの回答を貼り付けてください。");
      updateItem(item, { ...patch, response_text: $("analysisInput").value.trim() });
      $("analysisInput").value = "";
      promptItem = null;
      $("promptDialog").close();
      renderDetail({ keepOpen: true });
      $("detailTitle").focus();
      textMessage($("detailMessage"), "この記事に分析を追加しました。");
    } catch (error) { textMessage($("promptMessage"), error.message, true); }
  });
  $("copyJson").addEventListener("click", async () => {
    const ok = await copy($("jsonPreview").value, $("jsonPreview"));
    textMessage($("jsonMessage"), ok ? "JSONをコピーしました。" : "自動でコピーできませんでした。JSON欄からコピーしてください。", !ok);
  });
  $("sampleButton").addEventListener("click", () => {
    if (!$("pasteInput").value.trim()) {
      $("pasteInput").value = [
        "タイトル：まちの図書館が開館時間を延長（入力例）", "カテゴリー：暮らし",
        "何が起きたの？：市立図書館が平日の閉館を午後8時にする試行を始めます。",
        "つまり、どういうこと？：平日は、仕事や学校の帰りにも立ち寄りやすくなります。",
        "なぜ重要なの？：昼間に利用しにくい人にも、本を借りる時間が増えます。",
        "これからどうなるの？：試行後に、延長を続けるか判断される見込みです。"
      ].join("\n\n");
    } else textMessage($("importMessage"), "貼り付け中の内容があるため、入力例で置き換えていません。");
    $("pasteInput").focus();
  });

  function chooseTheme() {
    const theme = THEMES.includes($("theme").value) ? $("theme").value : "auto";
    const applied = theme === "auto" ? (systemTheme.matches ? "dark" : "light") : theme;
    document.documentElement.dataset.theme = applied;
    document.querySelector('meta[name="theme-color"]').content = applied === "dark" ? "#151c27" : "#f7f8fa";
  }
  try { $("theme").value = localStorage.getItem(THEME_KEY) || "auto"; } catch { $("theme").value = "auto"; }
  if (!THEMES.includes($("theme").value)) $("theme").value = "auto";
  chooseTheme();
  $("theme").addEventListener("change", () => {
    chooseTheme();
    try { localStorage.setItem(THEME_KEY, $("theme").value); } catch { /* Theme still applies in this tab. */ }
  });
  systemTheme.addEventListener("change", chooseTheme);

  function offlineStatus() {
    $("offlineStatus").textContent = navigator.serviceWorker?.controller
      ? (navigator.onLine ? "オフラインでも利用できます。" : "オフラインで動作中です。")
      : "オフライン利用を準備中";
  }
  if ("serviceWorker" in navigator && /^https?:/.test(location.protocol)) {
    navigator.serviceWorker.register("./sw.js").then(offlineStatus).catch(() => {
      $("offlineStatus").textContent = "オフライン利用の準備ができませんでした。";
    });
    navigator.serviceWorker.addEventListener("controllerchange", offlineStatus);
    addEventListener("online", offlineStatus);
    addEventListener("offline", offlineStatus);
  } else $("offlineStatus").textContent = "この環境ではオフライン利用を準備できません。";
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.installEvent = event;
    $("installButton").hidden = false;
  });
  $("installButton").addEventListener("click", async () => {
    if (!state.installEvent) return;
    try { await state.installEvent.prompt(); } catch { /* Browser dismissed the install request. */ }
    state.installEvent = null;
    $("installButton").hidden = true;
  });
  addEventListener("appinstalled", () => { $("installButton").hidden = true; state.installEvent = null; });

  for (const field of ["status", "importance", "confidence"]) filters[field].innerHTML = optionRows(M.choices[field], "すべて");
  $("filterForm").addEventListener("input", renderCollection);
  $("filterForm").addEventListener("submit", (event) => event.preventDefault());
  $("filterForm").addEventListener("reset", (event) => {
    event.preventDefault();
    for (const field of ["keyword", "category", "status", "importance", "confidence"]) filters[field].value = "";
    if (state.page === "list" || state.page === "favorites") renderCollection();
  });
  $("pasteInput").addEventListener("input", () => textMessage($("importMessage")));
  addEventListener("hashchange", () => renderPage(true));
  addEventListener("storage", (event) => {
    if ((event.key === M.STORAGE_KEY || event.key === null) && event.newValue !== state.snapshot) {
      textMessage($("storageWarning"), "別のタブでニュースが変更されました。最新の一覧を見るには再読み込みしてください。", true);
    }
  });

  load();
  renderPage();
})();
