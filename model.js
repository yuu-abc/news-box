(function (root) {
  "use strict";

  const STORAGE_KEY = "news-box-items";
  const choices = {
    importance: { high: "高", medium: "中", low: "低" },
    confidence: { high: "高", medium: "中", low: "低" },
    status: { "AI生成": "AI生成", "確認済み": "確認済み", "人間が編集済み": "人間が編集済み", "要再確認": "要再確認" }
  };
  const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const str = (value) => typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  const first = (...values) => values.map(str).find(Boolean) || "";
  const list = (value) => (Array.isArray(value) ? value : str(value).split(/\n+/)).map(str).filter(Boolean);
  const checked = (value) => value === true || value === 1 || value === "true" || value === "1";
  const favorite = (item) => checked(item.favorite ?? item.isFavorite);
  const source = (value) => {
    if (typeof value === "string") {
      const [title, second, third] = value.split("|").map(str);
      const markdown = title.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i);
      if (markdown) return { title: markdown[1], url: markdown[2], published_at: second || "" };
      if (/^https?:\/\//i.test(title)) return { title: "", url: title, published_at: second || "" };
      return { title, url: /^https?:\/\//i.test(second || "") ? second : "", published_at: third || (!/^https?:\/\//i.test(second || "") ? second : "") || "" };
    }
    if (!isRecord(value)) return null;
    return { ...value, title: first(value.title, value.name), url: str(value.url), published_at: first(value.published_at, value.date) };
  };
  const sources = (value) => (Array.isArray(value) ? value : list(value)).map(source)
    .filter((row) => row && (row.title || row.url || row.published_at));

  const labels = {
    title: ["タイトル", "見出し", "ニュースタイトル", "title"],
    category: ["カテゴリー", "カテゴリ", "分類", "category"],
    published_at: ["日付", "掲載日", "公開日", "報道日", "published_at"],
    main_point: ["何が起きたの", "何が起きた", "起きたこと", "事実", "本題", "main_point"],
    summary: ["要約", "短い要約", "ニュースの要約", "概要", "summary", "one_line_summary"],
    plain_language: ["つまり、どういうこと", "つまりどういうこと", "かみ砕くと", "わかりやすい説明", "やさしい説明", "plain_language"],
    significance: ["なぜ重要なの", "なぜ重要", "なぜ重要か", "何が重要か", "重要な理由", "significance"],
    outlook: ["これからどうなるの", "これからどうなる", "今後の見通し", "見通し", "今後の展開", "outlook"],
    impact: ["私にはどんな影響があるの", "私にはどんな影響がある", "自分への影響", "私への影響", "生活・仕事・投資への影響", "影響メモ", "影響", "impact"],
    background: ["背景", "background"],
    analysis: ["AI分析", "AIの分析", "分析", "analysis"],
    memo: ["自分の見解", "私の見解", "自分用メモ", "メモ", "memo"],
    uncertainty: ["不確実な点", "不明な点", "uncertainty"],
    watch_next: ["注目ポイント", "次に見るべきこと", "watch_next"],
    related_news: ["関連ニュース", "related_news"],
    timeline: ["時系列", "タイムライン", "timeline"],
    sources: ["出典", "参考", "参考資料", "sources"],
    holdings: ["保有銘柄", "関連銘柄", "holdings"]
  };
  const aliases = new Map(Object.entries(labels).flatMap(([key, names]) => names.map((name) => [name.toLowerCase(), key])));
  function unmark(line) {
    return line.trim()
      .replace(/^(?:#{1,6}\s*|[-+•]\s+|\d+[.．)）]\s*|[①②③④⑤⑥⑦⑧⑨]\s*)+/, "")
      .replace(/\*\*|__/g, "").trim();
  }

  function parseProse(value) {
    const content = value.replace(/\r\n?/g, "\n");
    const raw = { raw_text: content };
    let key = "";
    let hits = 0;
    const lines = content.split("\n");
    for (const line of lines) {
      const clean = unmark(line);
      const heading = clean.match(/^([^：:]+?)(?:[？?])?(?:[：:]\s*(.*))?$/);
      const next = heading && aliases.get(heading[1].trim().toLowerCase());
      if (next) {
        key = next;
        hits++;
        if (heading[2]) raw[key] = [raw[key], heading[2]].filter(Boolean).join("\n");
        continue;
      }
      if (/^#{1,6}\s/.test(line.trim())) key = "";
      if (key) raw[key] = (raw[key] || "") + "\n" + line;
    }
    if (hits) {
      Object.keys(raw).forEach((name) => { raw[name] = raw[name].trim(); });
      for (const name of ["title", "category", "published_at"]) {
        if (raw[name]) raw[name] = unmark(raw[name].split("\n")[0]);
      }
      if (raw.watch_next) raw.watch_next = list(raw.watch_next).map(unmark);
      if (raw.sources) raw.sources = sources(list(raw.sources).map(unmark));
    }
    const firstLine = lines.find((line) => line.trim()) || "";
    const title = unmark(firstLine);
    if (!raw.title) {
      raw.title = title && !(hits && aliases.has(title.replace(/[？?]$/, "").toLowerCase()))
        && !/^(?:以下|もちろん|承知しました|わかりました)/.test(title)
        ? (Array.from(title).length > 65 ? Array.from(title).slice(0, 65).join("") + "…" : title)
        : "タイトル未登録";
    }
    return raw;
  }

  function parseInput(value, { jsonOnly = false } = {}) {
    const text = value.replace(/^\uFEFF/, "").trim();
    if (!text) throw new Error("ニュース本文かJSONを貼り付けてください。");
    const blocks = [...text.matchAll(/\x60{3}(json)?[ \t]*\r?\n([\s\S]*?)\x60{3}/gi)];
    const jsonBlocks = blocks.filter((block) => block[1] || /^[\[{]/.test(block[2].trim()));
    if (jsonBlocks.length > 1) throw new Error("JSONが複数あります。ひとつのJSON配列にまとめるか、分けて取り込んでください。");
    const json = jsonBlocks.length === 1 ? jsonBlocks[0][2] : text;
    if (!jsonOnly && !jsonBlocks.length && !/^(?:\{|\[\s*(?:\{|\]|["\d-]|true\b|false\b|null\b|$)|\x60{3}json)/i.test(text)) {
      return [parseProse(text)];
    }
    let data;
    try { data = JSON.parse(json); }
    catch { throw new Error("JSONを読み取れませんでした。括弧やカンマを確認してください。貼り付けた内容はそのまま残っています。"); }
    const rows = Array.isArray(data) ? data : isRecord(data) && Array.isArray(data.items) ? data.items : [data];
    if (!rows.length || rows.some((row) => !isRecord(row) || !first(row.title, row.headline))) {
      throw new Error("タイトル（title）のあるニュースを1件以上含むJSONを選んでください。");
    }
    return rows.map((row) => ({ ...row, title: first(row.title, row.headline) }));
  }

  function readSnapshot(value) {
    if (value === null) return [];
    const rows = JSON.parse(value);
    if (!Array.isArray(rows) || !rows.every(isRecord)) throw new Error("Saved data is not a list of records");
    return rows;
  }

  function mergeItems(existing, incoming, makeId, now) {
    const ids = new Set(existing.map((item) => str(item.id)).filter(Boolean));
    const added = [];
    let skipped = 0;
    for (const item of incoming) {
      const id = str(item.id);
      if (id && ids.has(id)) {
        skipped++;
        continue;
      }
      let newId = id;
      while (!newId || ids.has(newId)) newId = makeId();
      ids.add(newId);
      added.push({ ...item, id: id ? item.id : newId, created_at: first(item.created_at) || now, updated_at: first(item.updated_at) || now });
    }
    return { items: [...added, ...existing], added, skipped };
  }

  function shortText(value, max = 115) {
    const chars = Array.from(str(value).replace(/\s+/g, " "));
    return chars.length <= max ? chars.join("") : chars.slice(0, max).join("") + "…";
  }

  function display(item) {
    const refs = sources(item.sources);
    const date = first(item.published_at, item.date, refs.find((row) => row.published_at)?.published_at);
    return {
      title: first(item.title, item.headline) || "タイトル未登録",
      category: str(item.category) || "カテゴリー未登録",
      date: date || str(item.created_at),
      dateLabel: date ? "掲載日" : "登録日",
      excerpt: shortText(first(item.summary, item.one_line_summary, item.main_point, item.raw_text)),
      rawExcerpt: !first(item.one_line_summary, item.summary, item.main_point) && Boolean(str(item.raw_text)),
      facts: first(item.summary, item.main_point, item.one_line_summary),
      rawFacts: shortText(item.raw_text, 220),
      explanation: first(item.plain_language, item.simple_explanation),
      significance: first(item.significance, item.why_it_matters, item.background),
      outlook: first(item.outlook, item.future_outlook),
      impact: item.impact || item.personal_impact || item.impact_notes || "",
      holdings: item.holdings || item.related_stocks || "",
      refs
    };
  }

  const api = { STORAGE_KEY, choices, str, first, list, isRecord, favorite, parseInput, readSnapshot, mergeItems, display };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.NewsBox = api;
})(globalThis);
