const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../model.js");

const legacy = {
  id: "previous-1", title: "以前のニュース", category: "経済", importance: "high", confidence: "low",
  status: "確認済み", favorite: true, summary: "当時の事実メモ", main_point: "当時の要点",
  background: "当時の背景", analysis: "当時の分析", uncertainty: "その後は未確認",
  sources: [{ title: "出典", url: "https://example.com/", published_at: "2024-03-14", archive: true }],
  images: [{ name: "画像", data: "data:image/png;base64,aGVsbG8=", type: "image/png" }],
  memo: "改変しない", custom: { anything: [1, null, false] },
  created_at: "2024-03-14T01:00:00.000Z", updated_at: "2024-04-16T15:00:00.000Z"
};
const timestamp = "2026-12-10T00:00:00.000Z";

test("旧版の配列と未知属性を読み込み時や追加時に変更しない", () => {
  const previous = M.readSnapshot(JSON.stringify([legacy]));
  const merged = M.mergeItems(previous, [{ title: "新規" }], () => "next", timestamp);
  assert.deepEqual(merged.items[1], legacy);
  assert.deepEqual(previous, [legacy]);
  assert.equal(M.favorite(previous[0]), true);
  assert.equal(M.favorite({ isFavorite: true }), true);
  assert.equal(M.favorite({ isFavorite: true, favorite: false }), false);
});

test("表示では事実と分析・予測を別扱いし、欠落を埋めない", () => {
  const view = M.display(legacy);
  assert.equal(view.facts, "当時の事実メモ");
  assert.equal(view.significance, "当時の背景");
  assert.equal(view.explanation, "");
  assert.equal(view.outlook, "");
  assert.equal(view.impact, "");
  assert.equal(view.date, "2024-03-14");
  assert.equal(view.refs[0].archive, true);
  assert.equal(M.display({ title: "タイトル", one_line_summary: "旧フィールド" }).excerpt, "旧フィールド");
});

test("旧JSON、配列、バックアップ、Markdownコードブロックを受け付ける", () => {
  for (const value of [legacy, [legacy], { items: [legacy] }]) {
    assert.deepEqual(M.parseInput(JSON.stringify(value)), [legacy]);
  }
  const fence = String.fromCharCode(96).repeat(3);
  assert.deepEqual(M.parseInput("結果です\n" + fence + "json\n" + JSON.stringify(legacy) + "\n" + fence + "\n以上です"), [legacy]);
  assert.deepEqual(M.parseInput("\uFEFF" + JSON.stringify(legacy), { jsonOnly: true }), [legacy]);
  assert.throws(() => M.parseInput(fence + "json\n{}\n" + fence + "\n" + fence + "json\n{}\n" + fence), /複数/);
});

test("不完全なJSON・空配列・タイトルのない項目を文字記事として保存しない", () => {
  for (const value of ['{"title":', '[{"title": "OK"}, {}]', "[]", '[1]', "", '"string"']) {
    assert.throws(() => M.parseInput(value, { jsonOnly: true }));
  }
  assert.throws(() => M.parseInput('{"title":'));
  assert.throws(() => M.parseInput("[1]"));
  assert.throws(() => M.readSnapshot("{broken"));
  assert.throws(() => M.readSnapshot('[{"title":"OK"},null]'));
  assert.deepEqual(M.readSnapshot(null), []);
});

test("ChatGPTの見出し付き文章を項目別に読み分け、原文を保持する", () => {
  const input = "# タイトル：図書館の開館時間\n\n**カテゴリー**：暮らし\n### 1. 何が起きたの？\n時間が延びました。\n"
    + "\n**つまり、どういうこと？**\n平日の帰りにも間に合います。\n### なぜ重要なの？\n利用機会が増えます。\n"
    + "### これからどうなるの？\n試行後に判断される見込みです。\n**私にはどんな影響があるの？**：仕事帰りに立ち寄れます。\n"
    + "### 注目ポイント\n- 試行期間\n- 利用者の反応\n### 出典\n- [市の発表](https://example.com/)\n";
  const [item] = M.parseInput(input);
  assert.equal(item.title, "図書館の開館時間");
  assert.equal(item.category, "暮らし");
  assert.equal(item.main_point, "時間が延びました。");
  assert.equal(item.plain_language, "平日の帰りにも間に合います。");
  assert.equal(item.significance, "利用機会が増えます。");
  assert.equal(item.outlook, "試行後に判断される見込みです。");
  assert.equal(item.impact, "仕事帰りに立ち寄れます。");
  assert.equal(item.sources[0].url, "https://example.com/");
  assert.deepEqual(item.watch_next, ["試行期間", "利用者の反応"]);
  assert.equal(item.raw_text, input.trim());
});

test("本文だけの入力を保存し、原文の抜粋と要約を区別する", () => {
  const input = "ニュースの見出し\n\nこれは紹介記事です。" + "長文です。".repeat(90);
  const [item] = M.parseInput(input);
  const view = M.display(item);
  assert.equal(item.title, "ニュースの見出し");
  assert.equal(item.raw_text, input);
  assert.equal(view.facts, "");
  assert.equal(view.explanation, "");
  assert.equal(view.rawExcerpt, true);
  assert.ok(Array.from(view.excerpt).length <= 116);
});

test("通常の回答の表記揺れを受け付け、補足は原文に残す", () => {
  const input = [
    "もちろんです。記事を整理すると次のとおりです。",
    "# 市役所の利用時間を変更",
    "【ジャンル】行政",
    "### １） 📌 **ざっくり言うと**",
    "受付時間が変わります。",
    "---",
    "② **要するに**：仕事帰りに立ち寄りやすくなります。",
    "### なぜ注目されているのか？",
    "これまでは夕方に利用できませんでした。",
    "**今後どうなる？** 試行後に見直す予定です。",
    "【あなたへの影響】夕方にも窓口に行けます。",
    "### 補足",
    "予約に関する問い合わせは窓口へ。"
  ].join("\r\n");
  const [item] = M.parseInput(input);
  assert.equal(item.title, "市役所の利用時間を変更");
  assert.equal(item.category, "行政");
  assert.equal(item.summary, "受付時間が変わります。");
  assert.equal(item.plain_language, "仕事帰りに立ち寄りやすくなります。");
  assert.equal(item.significance, "これまでは夕方に利用できませんでした。");
  assert.equal(item.outlook, "試行後に見直す予定です。");
  assert.equal(item.impact, "夕方にも窓口に行けます。");
  assert.equal(item.raw_text, input);
});

test("見出しのない回答を分析済みとみなさない", () => {
  const input = "以下、記事についての回答です。\n\n電車の運行本数が変更されるそうです。\n詳細は来月発表されます。";
  const [item] = M.parseInput(input);
  assert.equal(item.title, "電車の運行本数が変更されるそうです。");
  assert.equal(item.raw_text, input);
  assert.equal(M.display(item).facts, "");
  assert.equal(item.category, undefined);
  assert.equal(item.outlook, undefined);
});

test("回答に埋め込まれたコード例をニュースのJSONと混同しない", () => {
  const input = "# 会員記録の公開\n## 要約\n仕様が公開されました。\n## 補足\n"
    + "```json\n{\"title\":\"データ例\"}\n```";
  const [item] = M.parseInput(input);
  assert.equal(item.title, "会員記録の公開");
  assert.equal(item.summary, "仕様が公開されました。");
  assert.equal(item.raw_text, input);
});

test("既存も同じファイル内の重複も上書きしない", () => {
  const input = [{ id: legacy.id, title: "上書きしない" }, { id: 101, title: "新規1", created_at: "旧日時" },
    { id: "101", title: "重複" }, { title: "新規2" }];
  const result = M.mergeItems([legacy], input, () => "next", timestamp);
  assert.equal(result.skipped, 2);
  assert.deepEqual(result.added.map((item) => item.id), [101, "next"]);
  assert.equal(result.added[0].created_at, "旧日時");
  assert.equal(result.added[1].created_at, timestamp);
  assert.deepEqual(result.items[2], legacy);
});
