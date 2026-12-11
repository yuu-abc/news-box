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
    title: ["タイトル", "見出し", "ニュースタイトル", "記事タイトル", "title"],
    category: ["カテゴリー", "カテゴリ", "分類", "ジャンル", "category"],
    published_at: ["日付", "掲載日", "公開日", "報道日", "published_at"],
    main_point: ["何が起きたの", "何が起きた", "何が起きたか", "何が起きたのか", "起きたこと", "事実", "本題", "main_point"],
    summary: ["要約", "短い要約", "ニュースの要約", "概要", "一言でいうと", "一言で言うと", "ざっくり言うと", "結論", "ポイント", "要点", "3行要約", "summary", "one_line_summary", "TL;DR"],
    plain_language: ["つまり、どういうこと", "つまり", "どういうこと", "要するに", "かみ砕くと", "簡単に言うと", "わかりやすく言うと", "わかりやすい説明", "やさしい説明", "かんたん解説", "plain_language"],
    significance: ["なぜ重要なの", "なぜ重要", "なぜ重要か", "なぜ重要なのか", "なぜ注目されているのか", "何が重要か", "重要な理由", "重要性", "significance"],
    outlook: ["これからどうなるの", "これからどうなる", "今後どうなる", "今後どうなるか", "今後どうなるのか", "今後の見通し", "今後", "見通し", "今後の展開", "outlook"],
    impact: ["私にはどんな影響があるの", "私にはどんな影響がある", "私にはどんな影響があるのか", "自分への影響", "私への影響", "あなたへの影響", "私たちへの影響", "生活への影響", "投資への影響", "生活・仕事・投資への影響", "影響メモ", "影響", "impact"],
    background: ["背景", "ニュースの背景", "background"],
    analysis: ["AI分析", "AIの分析", "分析", "analysis"],
    memo: ["自分の見解", "私の見解", "自分用メモ", "メモ", "memo"],
    uncertainty: ["不確実な点", "不明な点", "まだ分からないこと", "uncertainty"],
    watch_next: ["注目ポイント", "今後の注目点", "次に見るべきこと", "次に注目すること", "watch_next"],
    related_news: ["関連ニュース", "related_news"],
    timeline: ["時系列", "タイムライン", "timeline"],
    sources: ["出典", "参考", "参考資料", "参考リンク", "sources"],
    holdings: ["保有銘柄", "関連銘柄", "保有銘柄への影響", "関連銘柄への影響", "保有銘柄・関連銘柄", "holdings"]
  };
  const normalizeLabel = (value) => value.normalize("NFKC").toLowerCase().replace(/[、,。!?\s]/g, "");
  const aliases = new Map(Object.entries(labels).flatMap(([key, names]) => names.map((name) => [normalizeLabel(name), key])));
  const headingPrefix = /^#{1,6}(?:\s+|(?=\S))/;
  const listPrefix = /^(?:[-+*•・]\s+|[0-9０-９]+[.．、)）:：]\s*|[①②③④⑤⑥⑦⑧⑨⑩]\s*)/;
  const unbold = (value) => value.replace(/(\*\*|__)(.+?)\1/g, "$2");
  function headingText(line) {
    let value = line.trim().replace(headingPrefix, "").replace(/\s+#+$/, "");
    while (listPrefix.test(value)) value = value.replace(listPrefix, "");
    return value.replace(/^(?:📌|📰|📊|📈|💡|🔍|🔎|✅|➡️?|🔑|🗞️?|❓|⚠️?|👀|📍|🧭|📝)\s*/u, "").trim();
  }
  function headingInfo(line) {
    const value = headingText(line);
    const plain = unbold(value).replace(/^【([^】]+)】/, "$1");
    const colon = plain.match(/^([^：:]+?)[：:]\s*(.*)$/);
    let key = colon && aliases.get(normalizeLabel(colon[1]));
    if (key) return { key, value: colon[2] };
    key = aliases.get(normalizeLabel(plain));
    if (key) return { key, value: "" };
    const question = plain.match(/^(.+?[？?])\s*(.+)$/);
    key = question && aliases.get(normalizeLabel(question[1]));
    if (key) return { key, value: question[2] };
    const bracket = value.match(/^【([^】]+)】\s*(.*)$/);
    key = bracket && aliases.get(normalizeLabel(bracket[1]));
    return key ? { key, value: unbold(bracket[2]) } : null;
  }
  const cleanLabelValue = (line) => unbold(headingText(line)).trim();
  const textTitle = (line) => cleanLabelValue(line).replace(/^【(.+)】$/, "$1");
  const isPreamble = (line) => /^(?:以下|もちろん|承知しました|わかりました|了解です|ご質問の|はい[、。]|(?:.+を)?整理すると[、。:：])/.test(line);
  const isDivider = (line) => /^(?:-{3,}|\*{3,}|_{3,})$/.test(line.trim());
  const extraHeading = (line) => /^(?:参考情報|補足|補足情報|おまけ|余談|最後に)[：:]?$/.test(cleanLabelValue(line));

  function parseProse(value) {
    const lines = value.replace(/\r\n?/g, "\n").split("\n");
    const raw = { raw_text: value };
    const sections = new Map();
    let key = "";
    let fence = "";
    let firstHeading = -1;
    let firstLabel = -1;
    for (const [index, line] of lines.entries()) {
      const trimmed = line.trim();
      const marker = trimmed.match(/^(`{3,}|~{3,})/);
      if (fence || marker) {
        if (key) sections.get(key).push(line);
        if (marker && (!fence || (marker[1][0] === fence[0] && marker[1].length >= fence.length && trimmed === marker[1]))) {
          fence = fence ? "" : marker[1];
        }
        continue;
      }
      const next = headingInfo(line);
      if (next) {
        if (firstLabel < 0) firstLabel = index;
        key = next.key;
        if (!sections.has(key)) sections.set(key, []);
        sections.get(key).push(next.value);
        continue;
      }
      if (headingPrefix.test(trimmed)) {
        if (firstLabel < 0 && firstHeading < 0 && !extraHeading(line)) firstHeading = index;
        key = "";
      } else if (isDivider(line) || extraHeading(line)) key = "";
      else if (key) sections.get(key).push(line);
    }
    for (const [name, body] of sections) {
      const text = body.join("\n").trim();
      if (!text) continue;
      if (["title", "category", "published_at"].includes(name)) raw[name] = unbold(text.split("\n")[0]).trim();
      else if (name === "watch_next") raw[name] = list(text).map(cleanLabelValue);
      else if (name === "sources") raw[name] = sources(list(text).map(cleanLabelValue));
      else raw[name] = text;
    }
    if (!raw.title) {
      const candidates = lines.slice(0, firstLabel < 0 ? lines.length : firstLabel);
      const meaningful = (line) => {
        const title = textTitle(line);
        return title && !isDivider(line) && !extraHeading(line) && !isPreamble(title) && !/^(?:https?:\/\/|`{3,}|~{3,})/.test(title);
      };
      const leadingLines = candidates.filter(meaningful);
      const boldTitle = leadingLines.find((line) => /^\s*(?:\*\*[^*]+\*\*|【[^】]+】)\s*$/.test(line));
      const markdownTitle = firstHeading >= 0 && meaningful(lines[firstHeading]) ? lines[firstHeading] : "";
      raw.title = shortText(textTitle(markdownTitle || boldTitle || leadingLines[0] || ""), 65) || "タイトル未登録";
    }
    return raw;
  }

  function parseInput(value, { jsonOnly = false } = {}) {
    const text = value.replace(/^\uFEFF/, "").trim();
    if (!text) throw new Error("ChatGPTの回答を貼り付けてください。");
    const blocks = [...text.matchAll(/\x60{3}(json)?[ \t]*\r?\n([\s\S]*?)\x60{3}/gi)];
    const jsonBlocks = blocks.filter((block) => block[1] || /^[\[{]/.test(block[2].trim()));
    if (!jsonOnly && jsonBlocks.length && !/^(?:[\[{]|`{3})/.test(text)) {
      const prose = parseProse(text);
      if (Object.keys(prose).some((key) => !["title", "raw_text"].includes(key))) return [prose];
    }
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
