// 活動予定（Firestoreの「activities」コレクション）を読み書きする部品です。
//
// activities = 活動日の基本情報（1日分の箱）
//   date   = 日付（"2026-10-10" の形）
//   note   = 備考
//   groups = その日の区分ごとの予定（連合チーム、または トップ／アカデミー）
//            会場・試合・集合・移動・指導者・審判・持ち物は、後のSTEPでこの中に追加していきます。

import { isHoliday } from "./holidays";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import { syncAttBoard } from "./attBoard";
import { firebaseApp } from "./firebase";

// ---- 区分（連合チーム／トップ／アカデミー） ----

export type DivisionKey =
  | "main"
  | "top"
  | "academy"
  | "sakura"
  | "sumiyoshi"
  | "asabano_sumiyoshi";

export const DIVISIONS: { key: DivisionKey; label: string }[] = [
  { key: "main", label: "連合チーム" },
  { key: "top", label: "トップ" },
  { key: "academy", label: "アカデミー" },
  { key: "sakura", label: "桜のみ" },
  { key: "sumiyoshi", label: "住吉のみ" },
  { key: "asabano_sumiyoshi", label: "浅羽野・住吉" },
];

// 平日に練習がある区分（それ以外の合同チームなどは、平日は基本なし。たまに合同練習）
export const WEEKDAY_DIVISIONS: DivisionKey[] = ["sumiyoshi"];
export function hasWeekdayPractice(key: DivisionKey): boolean {
  return WEEKDAY_DIVISIONS.includes(key);
}

export function divisionLabel(key: DivisionKey): string {
  return DIVISIONS.find((d) => d.key === key)?.label ?? key;
}

// 12〜4月はトップとアカデミー、5〜11月は連合チーム
// 平日（月〜金）は「住吉のみ」、土日は月によって連合チーム／トップ・アカデミー
export function defaultDivisions(date: string): DivisionKey[] {
  if (date && !isWeekend(date)) return ["sumiyoshi"];
  const month = Number(date.slice(5, 7));
  return month >= 12 || month <= 4 ? ["top", "academy"] : ["main"];
}

// ---- 活動種別 ----

export const ACTIVITY_TYPES = [
  "部活あり",
  "部活なし",
  "練習",
  "練習試合",
  "公式戦",
  "大会",
  "合同練習",
  "練習なし",
  "その他",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

// 活動しない日（会場・時間などの欄を出さない）
export function isOffType(type: string): boolean {
  return type === "練習なし" || type === "部活なし";
}

// 平日の簡単入力（部活あり／なし＋再登校）
export function isSimpleType(type: string): boolean {
  return type === "部活あり" || type === "部活なし";
}

// ---- データの形 ----

// 試合（第1試合・第2試合…）
export type Game = {
  opponent: string; // 対戦相手（例：坂戸中）
  startTime: string; // 試合開始 "09:00"
  // 3チーム以上の日の「他チーム同士」の試合（うちは出ない）。home = 片方のチーム名
  others?: boolean;
  home?: string;
  // 先に書いたチーム（うちの試合なら「うち」、他チーム同士なら「チーム1」）のベンチ。ふつうは1塁
  bench?: "1塁" | "3塁";
  afterLunch?: boolean; // 開始を「昼食後○分後」にする
  lunchMin?: number;
  afterPrev?: boolean; // 開始を「1試合目終了○分後」にする（2試合目から）
  prevMin?: number;
  // 審判（大会）。空なら自動（3試合の日：2試合目＝第1試合の勝者、3試合目＝第1試合の敗者）
  ump?: string;
  // 結果（リーグ戦の計算用）。sh＝先に書いたチーム（うち／チーム1）の得点、sa＝相手の得点。未入力は null
  sh?: number | null;
  sa?: number | null;
  // 出塁数（同点が並んだとき用・任意）
  oh?: number | null;
  oa?: number | null;
  // STORM杯：コールドゲームか・試合の回数（失点率の計算用。空ならふつうの7回）
  called?: boolean;
  inn?: number | null;
  // ランニングスコア（回ごとの点）。lh＝先に書いたチーム、la＝相手。null は「まだ・やっていない（X）」
  lh?: (number | null)[];
  la?: (number | null)[];
  first?: "l" | "r"; // 先攻（l＝先に書いたチーム、r＝相手）。ランニングスコアの上下に使う
  bat?: "l" | "r"; // 先攻を決めたとき（l＝先に書いたチーム＝うち／チーム1）。空＝未定
  // 新聞の記事のような「投手－捕手」と長打（l＝先に書いたチーム、r＝相手）。名前は「、」区切り
  box?: Box;
};

export type Box = {
  lp: string; // 投手（継投は「石野、高橋」）
  lc: string; // 捕手
  l2: string; // 二塁打
  l3: string; // 三塁打
  lhr: string; // 本塁打
  rp: string;
  rc: string;
  r2: string;
  r3: string;
  rhr: string;
};
export const BOX_KEYS = ["lp", "lc", "l2", "l3", "lhr", "rp", "rc", "r2", "r3", "rhr"] as const;
export function emptyBox(): Box {
  return { lp: "", lc: "", l2: "", l3: "", lhr: "", rp: "", rc: "", r2: "", r3: "", rhr: "" };
}
function toBox(x: unknown): Box | undefined {
  if (!x || typeof x !== "object") return undefined;
  const o = x as Record<string, unknown>;
  const b = emptyBox();
  BOX_KEYS.forEach((k) => (b[k] = typeof o[k] === "string" ? (o[k] as string) : ""));
  return BOX_KEYS.some((k) => b[k].trim()) ? b : undefined;
}

// 「石野、高橋　石野」→ ["石野","高橋","石野"]
export function namesOf(s: string): string[] {
  return (s ?? "").split(/[、,，・\s　\/／]+/).map((x) => x.trim()).filter(Boolean);
}
// 1人ずつの枠の並び（空の枠も残す）：「石野、、高橋」→ ["石野","","高橋"]
export function slotsOf(s: string): string[] {
  return s ? s.split(/[、,，]/).map((x) => x.replace(/^[\s　]+|[\s　]+$/g, "")) : [];
}
// 投手－捕手の組み合わせ（上から順に）：「石野－知久、知久－石野」
//   空の枠は、ひとつ前の人のまま（ピッチャーだけ代わった、など）
export function batteryText(p: string, c: string): string {
  const ps = slotsOf(p);
  const cs = slotsOf(c);
  const n = Math.max(ps.length, cs.length);
  const out: string[] = [];
  let lp = "";
  let lc = "";
  for (let i = 0; i < n; i++) {
    lp = ps[i] || lp;
    lc = cs[i] || lc;
    if (!lp && !lc) continue;
    const t = `${lp || "？"}－${lc || "？"}`;
    if (out[out.length - 1] !== t) out.push(t);
  }
  return out.join("、");
}
// 長打：「二塁打（石野）（知久）　本塁打（高橋2）」。同じ人が2本以上なら数を付ける
export function xbhText(b2: string, b3: string, hr: string): string {
  const one = (label: string, s: string) => {
    const names = namesOf(s);
    if (!names.length) return "";
    const order: string[] = [];
    const cnt: Record<string, number> = {};
    names.forEach((n) => {
      if (!cnt[n]) order.push(n);
      cnt[n] = (cnt[n] ?? 0) + 1;
    });
    return label + order.map((n) => `（${n}${cnt[n] > 1 ? cnt[n] : ""}）`).join("");
  };
  return [one("二塁打", b2), one("三塁打", b3), one("本塁打", hr)].filter(Boolean).join("　");
}

// ---- 「第1試合の勝者」のような、まだ決まっていない相手 ----
// 手で「対 1試合目負け」「1試合目勝ち」などと書かれていても、同じ形にそろえる
export function normalizeTeam(t: string): string {
  const s = (t ?? "").replace(/^\s*(対|vs\.?)\s*/i, "").trim();
  const m = s.match(/^第?\s*([0-9０-９]+)\s*試合目?\s*の?\s*(勝ち|勝者|勝|負け|敗者|負|敗)$/);
  if (m) {
    const n = Number(m[1].replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
    return `第${n}試合の${/勝/.test(m[2]) ? "勝者" : "敗者"}`;
  }
  return s;
}

export function parseRef(t: string): { game: number; win: boolean } | null {
  const m = normalizeTeam(t).match(/^第(\d+)試合の(勝者|敗者)$/);
  return m ? { game: Number(m[1]), win: m[2] === "勝者" } : null;
}

// この日のチーム（「第1試合の勝者」などは数えない）
export function dayTeamNames(games: Game[], our: string): string[] {
  return [
    ...new Set(
      [our, ...games.flatMap((x) => [x.others ? x.home ?? "" : our, x.opponent])]
        .map((t) => (t ?? "").trim())
        .filter((t) => t && !parseRef(t)),
    ),
  ];
}

// 審判の自動（大会で、チームが3つ・3試合の日：2試合目＝第1試合の勝者、3試合目＝第1試合の敗者）
export function autoUmpire(type: string, games: Game[], i: number): string {
  if (type === "練習試合" || games.length < 3) return "";
  if (dayTeamNames(games, "\u0000us").length !== 3) return "";
  return i === 1 ? "第1試合の勝者" : i === 2 ? "第1試合の敗者" : "";
}

// ---- 審判の組み合わせ ----
//   items＝出すチーム（「第1試合の敗者」も可）、n＝各チームから何名（0＝書かない）、fed＝連盟から何名
export type UmpSet = { items: string[]; n: number; fed: number };
export function parseUmp(u: string, games: Game[], our: string): UmpSet {
  const s = (u ?? "").trim();
  if (!s) return { items: [], n: 0, fed: 0 };
  if (s.startsWith("@s")) {
    try {
      const o = JSON.parse(s.slice(2)) as { t?: unknown; n?: unknown; f?: unknown };
      return {
        items: Array.isArray(o.t) ? o.t.map(String).filter(Boolean) : [],
        n: Number(o.n) || 0,
        fed: Number(o.f) || 0,
      };
    } catch {
      return { items: [], n: 0, fed: 0 };
    }
  }
  // 前の形「第2試合のチームから2名ずつ」
  const c = parseCross(s);
  if (c) {
    const g = games[c.game - 1];
    const items = g ? [g.others ? g.home ?? "" : our, g.opponent].map((t) => t.trim()).filter(Boolean) : [];
    return { items, n: c.n, fed: 0 };
  }
  return { items: [s], n: 0, fed: 0 };
}
export function encodeUmp(x: UmpSet): string {
  if (x.items.length <= 1 && !x.n && !x.fed) return x.items[0] ?? "";
  return `@s${JSON.stringify({ t: x.items, n: x.n, f: x.fed })}`;
}
// 「第1・第2試合の敗者より1名ずつ、連盟より2名」。name でチーム名に読みかえる（結果が出ていれば）
export function umpText(x: UmpSet, name: (t: string) => string = (t) => t): string {
  const names = x.items.map(name);
  // 読みかえられなかった「第○試合の敗者」が並んだら、まとめる
  const refs = names.map((t) => parseRef(t));
  let who: string;
  if (names.length >= 2 && refs.every((r) => r) && refs.every((r) => r!.win === refs[0]!.win)) {
    who = `${refs.map((r) => `第${r!.game}`).join("・")}試合の${refs[0]!.win ? "勝者" : "敗者"}`;
  } else who = names.join("・");
  const parts: string[] = [];
  if (who) parts.push(x.n ? `${who}より${x.n}名${names.length >= 2 ? "ずつ" : ""}` : who);
  if (x.fed) parts.push(`連盟より${x.fed}名`);
  return parts.join("、");
}
// 「第2試合のチームから2名ずつ」の印（審判の欄に入れる）："@g2x2"
export function crossUmp(game: number, n: number): string {
  return `@g${game}x${n}`;
}
export function parseCross(u: string): { game: number; n: number } | null {
  const m = (u ?? "").match(/^@g(\d+)x(\d+)$/);
  return m ? { game: Number(m[1]), n: Number(m[2]) } : null;
}
// その試合の2チーム（name で「第1試合の勝者」などを読みかえる）
export function crossText(games: Game[], game: number, n: number, our: string, name: (t: string) => string = (t) => t): string {
  const g = games[game - 1];
  if (!g) return "";
  const teams = [g.others ? name(g.home ?? "") : our, name(g.opponent)].map((t) => t.trim()).filter(Boolean);
  if (!teams.length) return `第${game}試合のチームより${n}名ずつ`;
  return `${teams.join("・")}より${n}名ずつ`;
}

// この試合の審判（手で入れたもの、なければ自動）
export function umpireOf(type: string, games: Game[], i: number): string {
  return (games[i]?.ump ?? "").trim() || autoUmpire(type, games, i);
}

export function isRef(t: string): boolean {
  return parseRef(t) !== null;
}

// 1つの欄に「富士見 対 入間メッツ」と書かれていたら、2チームに分ける
export function splitVs(t: string): [string, string] | null {
  const parts = (t ?? "").split(/\s*(?:対|vs\.?)\s*/i).map((x) => x.trim());
  if (parts.length === 2 && parts[0] && parts[1]) return [parts[0], parts[1]];
  return null;
}

// 試合の書き方をそろえる（上の2つをまとめて）
export function normalizeGame(x: Game): Game {
  let g = { ...x, home: x.home ?? "", others: x.others === true };
  if (!g.others) {
    const sp = splitVs(g.opponent);
    if (sp) g = { ...g, others: true, home: sp[0], opponent: sp[1] };
  }
  return { ...g, home: normalizeTeam(g.home ?? ""), opponent: normalizeTeam(g.opponent) };
}

// 「第1試合の勝者」→「富士見中と入間METSの勝者」（その試合の2チームが分かるとき）
//   pair = 試合ごとの2チーム（[1塁側, 3塁側] など）
export function describeRef(t: string, pairs: [string, string][]): string | null {
  const r = parseRef(t);
  if (!r) return null;
  const p = pairs[r.game - 1];
  if (!p || !p[0] || !p[1]) return null;
  const name = (x: string) => (isRef(x) ? x.replace(/^第(\d+)試合の/, "第$1試合") : x);
  return `${name(p[0])}と${name(p[1])}の${r.win ? "勝者" : "敗者"}`;
}

// 大会の日程（何日目・決勝など）
export const STAGES = ["1日目", "2日目", "3日目", "準決勝", "決勝", "準決・決勝"];

// 「秋季新人大会 2日目」のような大会の見出し
export function tournamentTitle(g: Pick<ActivityGroup, "tournamentName" | "stage">): string {
  return [g.tournamentName, g.stage].filter(Boolean).join(" ");
}

// ---- 大会の予備日 ----
// 大会・公式戦の予定に「予備日」が入っていると、その日は
//   ・大会が延期になったら → 大会（予備日）
//   ・大会が実施されたら   → その日の予定（休み・練習など）
// になる。予備日の日に、どちらになるかを分かるように出す。
export type ReserveInfo = {
  activityId: string;
  date: string;
  title: string; // 「JJBF 準決・決勝」
  name: string; // 「JJBF大会」（大会名。「大会」「杯」などで終わらなければ「大会」を付ける）
  venue: string;
  second?: boolean; // 予備日の予備日
};

// 「JJBF」→「JJBF大会」、「STORM杯」「秋季新人大会」はそのまま
export function tournamentName(g: Pick<ActivityGroup, "tournamentName" | "type">): string {
  const n = g.tournamentName.trim();
  if (!n) return g.type === "公式戦" ? "公式戦" : "大会";
  return /(大会|杯|戦|リーグ|カップ|選手権|予選|本戦)$/.test(n) ? n : `${n}大会`;
}

export function reservesByDate(list: Activity[]): Map<string, ReserveInfo[]> {
  const map = new Map<string, ReserveInfo[]>();
  for (const a of list) {
    for (const g of a.groups) {
      if (!g.reserveDate) continue;
      const info: ReserveInfo = {
        activityId: a.id,
        date: a.date,
        title: tournamentTitle(g) || g.type,
        name: tournamentName(g),
        venue: g.reserveVenue || g.venue,
      };
      map.set(g.reserveDate, [...(map.get(g.reserveDate) ?? []), info]);
      // 予備日の予備日
      if (g.reserveDate2 && g.reserveDate2 !== g.reserveDate) {
        const second: ReserveInfo = { ...info, venue: g.reserveVenue2 || info.venue, second: true };
        map.set(g.reserveDate2, [...(map.get(g.reserveDate2) ?? []), second]);
      }
    }
  }
  return map;
}

// 予備日だけで、その日に予定が入っていない日の「仮の予定」（一覧・印刷に出すため）
export function reserveOnlyDays(list: Activity[], from: string, to: string): Activity[] {
  const map = reservesByDate(list);
  const out: Activity[] = [];
  map.forEach((infos, date) => {
    if (date < from || date > to) return;
    if (list.some((a) => a.date === date)) return;
    out.push({ id: `reserve-${date}`, date, note: "", groups: [] });
    void infos;
  });
  return out;
}

// 画面・印刷での種類の書き方。「部活なし」「練習なし」は「休養日」と書く
export function typeLabel(type: string): string {
  return type === "部活なし" || type === "練習なし" ? "休養日" : type;
}

// 予備日の日に「大会が実施されたとき」の予定を1行で（休みなら「休養日」）
export function heldPlanText(groups: ActivityGroup[]): string {
  const active = groups.filter((g) => !isOffType(g.type));
  if (!active.length) return "休養日";
  const hm = (t: string) => (t ? `${Number(t.split(":")[0])}:${t.split(":")[1]}` : "");
  return active
    .map((g) =>
      [g.type, g.venue, g.startTime || g.endTime ? `${hm(g.startTime)}〜${hm(g.endTime)}` : ""]
        .filter(Boolean)
        .join("　"),
    )
    .join("／");
}

// ---- 大会しだいの予定（予備日の日に、大会がどうなったかを選ぶ） ----
//   確認中       → 「延期のとき／実施のとき」を両方出す
//   実施される   → この日の予定（休養日・練習）
//   実施されない → この日の予定（休養日・練習）
//   延期         → この日に大会
export type ReserveStatus = "" | "held" | "cancelled" | "postponed";

export function toReserveStatus(v: unknown): ReserveStatus {
  return v === "held" || v === "cancelled" || v === "postponed" ? v : "";
}

export type ReserveView =
  | { mode: "both" }
  | { mode: "plan" | "tournament"; head: string; rest: boolean; reason: string; venue?: string };

// 予備日のもとの大会の名前（「JJBF大会」など）。予定に入っている大会名から読み取る
export function reserveSubject(rs: ReserveInfo[]): string {
  const names = [...new Set(rs.map((r) => r.name || "大会"))];
  return names.join("・") || "大会";
}

// 決まった予定の前に付ける言葉（「JJBF大会が実施された場合」など）
export function reservePrefix(status: ReserveStatus | undefined, rs: ReserveInfo[]): string {
  const who = reserveSubject(rs);
  return status === "held" ? `${who}が実施された場合` : status === "cancelled" ? `${who}が実施されなかった場合` : "";
}

export function reserveView(status: ReserveStatus | undefined, reserves: ReserveInfo[], groups: ActivityGroup[]): ReserveView {
  const titles = reserves.map((r) => r.title).join("・");
  if (status === "postponed") {
    const venue = reserves.map((r) => r.venue).filter(Boolean).join("・");
    const kind = reserves.some((r) => r.second) ? "予備日の予備日" : "予備日";
    return {
      mode: "tournament",
      head: `${titles}（${kind}）`,
      rest: false,
      venue,
      reason: `${reserveSubject(reserves)}が延期になったため、この日に行います。`,
    };
  }
  if (status === "held" || status === "cancelled") {
    const plan = heldPlanText(groups);
    const rest = plan === "休養日";
    const why = status === "held" ? "実施される" : "実施されない";
    return {
      mode: "plan",
      head: plan,
      rest,
      reason: `${titles}が${why}ため、${rest ? "この日の練習はありません" : "この日は練習です"}。`,
    };
  }
  return { mode: "both" };
}

// 「10/12 JJBF大会 1日目」の短い書き方
export function reserveLabel(r: ReserveInfo): string {
  return `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8))} ${r.title}`;
}

// 「10/12 JJBF 1日目 の予備日」「… の予備日の予備日」
export function reserveTitle(rs: ReserveInfo[]): string {
  return rs.map((r) => `${reserveLabel(r)} の${r.second ? "予備日の予備日" : "予備日"}`).join("・");
}

// ---- 勝ち上がり次第の日 ----
const hmText = (t: string) => (t ? `${Number(t.split(":")[0])}:${t.split(":")[1]}` : "");

// 敗退したときの予定を1行で（「練習　浅羽野中　6:45〜12:00」または「休養日」）
export function losePlanText(g: ActivityGroup): string {
  if (g.ifLose !== "練習") return "休養日";
  const time = g.loseStart || g.loseEnd ? `${hmText(g.loseStart)}〜${hmText(g.loseEnd)}` : "";
  return ["練習", g.loseVenue, time].filter(Boolean).join("　");
}

// 「10月24日（土）に」／日付が未入力なら「前の試合で」
export function advanceDayText(g: Pick<ActivityGroup, "decideDate">): string {
  if (!g.decideDate) return "前の試合で";
  const d = parseDate(g.decideDate);
  return `${d.getMonth() + 1}月${d.getDate()}日（${weekday(g.decideDate)}）に`;
}

export type AdvanceView =
  | { mode: "none" }
  | { mode: "both"; day: string; win: string; lose: string; loseRest: boolean }
  | { mode: "lose"; head: string; rest: boolean; reason: string };

export function advanceView(g: ActivityGroup): AdvanceView {
  if (!isMatchType(g.type) || !g.ifLose || g.advance === "win") return { mode: "none" };
  const title = tournamentTitle(g) || g.type;
  const lose = losePlanText(g);
  const rest = g.ifLose !== "練習";
  const day = advanceDayText(g);
  if (g.advance === "lose")
    return {
      mode: "lose",
      head: lose,
      rest,
      reason: `${g.decideDate ? day : ""}${g.tournamentName || "大会"}で敗退したため、${rest ? "この日の練習はありません" : "この日は練習です"}。`,
    };
  return { mode: "both", day, win: title, lose, loseRest: rest };
}

// うちの試合の「先攻」「後攻」（決めていなければ ""）
export function batLabel(x: Game): string {
  if (x.others || !x.bat) return "";
  return x.bat === "l" ? "先攻" : "後攻";
}

// 開始が時刻ではなく「昼食後」「前の試合の後」か
export function isRelStart(x: Game, i: number): boolean {
  return (x.afterPrev === true && i > 0) || x.afterLunch === true;
}

// 試合の開始の書き方（「9:00」「昼食後40分後」「1試合目終了20分後」）。i＝この試合の順番（0から）
export function gameStart(x: Game, i?: number): string {
  if (x.afterPrev && i !== 0) return `${i ? `${i}試合目` : "前の試合"}終了${x.prevMin || 20}分後`;
  if (x.afterLunch) return `昼食後${x.lunchMin || 40}分後`;
  return x.startTime;
}

// うちが出ない試合（他チーム同士）か
export function isOthersGame(x: Game): boolean {
  return x.others === true;
}

// 試合の表示名：「坂戸中」または「坂戸中 対 鶴ヶ島中」
export function gameLabel(x: Game): string {
  if (isOthersGame(x)) return `${normalizeTeam(x.home ?? "") || "未定"} 対 ${normalizeTeam(x.opponent) || "未定"}`;
  return normalizeTeam(x.opponent);
}

// うちの対戦相手だけ（重なりは1つに）
export function ourOpponents(games: Game[]): string[] {
  return [...new Set(games.filter((x) => !isOthersGame(x)).map((x) => normalizeTeam(x.opponent)).filter(Boolean))];
}

// 試合がある種別
export function isMatchType(type: string): boolean {
  return type === "練習試合" || type === "公式戦" || type === "大会";
}

export type ActivityGroup = {
  division: DivisionKey;
  type: ActivityType;
  tournamentName: string; // 大会名（公式戦・大会のとき）
  stage: string; // 大会の何日目か（1日目・2日目・3日目・準決勝・決勝・準決・決勝）
  // この日の試合の形式（"" = 自動：JJBF・STORM杯は1日目がリーグ戦、2日目からはトーナメント）
  format: "" | "league" | "tournament";
  venue: string; // 会場
  venueAddress: string; // 会場の住所
  venueStation: string; // 最寄駅（駅からの時間も）
  reserveDate: string; // 予備日（試合のとき）
  reserveVenue: string; // 予備日の会場（ちがう場合）
  reserveVenueAddress: string;
  reserveVenueStation: string;
  reserveDate2: string; // 予備日の予備日
  reserveVenue2: string; // 予備日の予備日の会場（ちがう場合）
  // 勝ち上がり次第の日（大会の2日目など）。ifLose が "" なら使わない
  leagueRule: "" | "jjbf" | "diff"; // リーグ戦の順位の決め方（"" はJJBF埼玉）
  ifLose: "" | "練習" | "休養日"; // 敗退したときの予定
  decideDate: string; // どの日の試合の結果で決まるか（例：1日目の日付）
  loseVenue: string; // 敗退→練習のときの会場
  loseStart: string;
  loseEnd: string;
  advance: "" | "win" | "lose"; // 結果（"" = 確認中）
  startTime: string; // 開始時間 "09:00"
  endTime: string; // 終了時間 "12:00"
  meetTime: string; // 集合時間 "08:30"
  meetPlace: string; // 集合場所（例：若葉駅、現地）
  packing: string[]; // 持ち物（選んだものだけ）
  returnToSchool: boolean; // 再登校あり（平日の部活ありのとき）
  returnTime: string; // 再登校の時間 "14:00"
  games: Game[]; // 試合（練習試合・公式戦・大会のとき）
  partners: string[]; // 合同練習の相手（合同練習のとき）
  note: string; // この区分の備考
};

export type Activity = {
  id: string;
  date: string; // "YYYY-MM-DD"
  note: string;
  groups: ActivityGroup[];
  // この日がほかの大会の予備日のとき、その大会がどうなったか（"" = 確認中）
  reserveStatus?: ReserveStatus;
  updatedMs?: number; // 最後に保存した時刻（読み込み専用。保存はしない）
};

// Firestore の時刻 → ミリ秒
export function msOf(v: unknown): number {
  const t = v as { toMillis?: () => number } | null;
  return t && typeof t.toMillis === "function" ? t.toMillis() : 0;
}

export function newGroup(division: DivisionKey, date = ""): ActivityGroup {
  return {
    division,
    type: date && !isWeekend(date) ? "部活あり" : "練習",
    tournamentName: "",
    stage: "",
    format: "",
    venue: "",
    venueAddress: "",
    venueStation: "",
    reserveDate: "",
    reserveVenue: "",
    reserveVenueAddress: "",
    reserveVenueStation: "",
    reserveDate2: "",
    reserveVenue2: "",
    leagueRule: "",
    ifLose: "",
    decideDate: "",
    loseVenue: "",
    loseStart: "",
    loseEnd: "",
    advance: "",
    startTime: "",
    endTime: "",
    meetTime: "",
    meetPlace: "",
    packing: [],
    returnToSchool: false,
    returnTime: "",
    games: [],
    partners: [],
    note: "",
  };
}

// ---- 日付の表示 ----

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function parseDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function weekday(date: string): string {
  return WEEKDAYS[parseDate(date).getDay()];
}

// "10/10（土）" の形
export function formatDate(date: string): string {
  const d = parseDate(date);
  return `${d.getMonth() + 1}/${d.getDate()}（${weekday(date)}）`;
}

// "2026年10月10日（土）" の形
export function formatDateLong(date: string): string {
  const d = parseDate(date);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${weekday(date)}）`;
}

export function todayString(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// 土曜は青、日曜は赤で表示するための色
export function weekdayColor(date: string): string {
  const w = parseDate(date).getDay();
  if (w === 0) return "text-ng";
  if (w === 6) return "text-[#1d4ed8]";
  return "";
}

// ---- 読み書き ----

function db(): Firestore {
  return getFirestore(firebaseApp());
}

// 点数：数字なら数字、空なら null
function scoreOf(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function toActivity(id: string, data: Record<string, unknown>): Activity {
  const groups = Array.isArray(data.groups) ? (data.groups as Partial<ActivityGroup>[]) : [];
  return {
    id,
    date: String(data.date ?? ""),
    note: String(data.note ?? ""),
    reserveStatus: toReserveStatus(data.reserveStatus),
    updatedMs: msOf(data.updatedAt),
    groups: groups.map((g) => ({
      ...newGroup((g.division as DivisionKey) ?? "main"),
      ...g,
      packing: Array.isArray(g.packing) ? g.packing : [],
      games: Array.isArray(g.games)
        ? g.games.map((x) =>
            normalizeGame({
              opponent: String(x.opponent ?? ""),
              startTime: String(x.startTime ?? ""),
              home: String(x.home ?? ""),
              others: x.others === true,
              bench: x.bench === "3塁" ? "3塁" : "1塁",
              afterLunch: x.afterLunch === true,
              lunchMin: Number(x.lunchMin) || 40,
              afterPrev: x.afterPrev === true,
              prevMin: Number(x.prevMin) || 20,
              ump: String(x.ump ?? ""),
              sh: scoreOf(x.sh),
              sa: scoreOf(x.sa),
              oh: scoreOf(x.oh),
              oa: scoreOf(x.oa),
              called: x.called === true,
              inn: scoreOf(x.inn),
              lh: Array.isArray(x.lh) ? x.lh.map(scoreOf) : [],
              la: Array.isArray(x.la) ? x.la.map(scoreOf) : [],
              first: x.first === "r" ? "r" : "l",
              ...(x.bat === "l" || x.bat === "r" ? { bat: x.bat } : {}),
              ...(toBox(x.box) ? { box: toBox(x.box) } : {}),
            }),
          )
        : [],
      returnToSchool: g.returnToSchool === true,
      partners: Array.isArray(g.partners) ? g.partners : [],
    })) as ActivityGroup[],
  };
}

// 今日以降の活動（日付の早い順）
export async function listUpcoming(): Promise<Activity[]> {
  const q = query(
    collection(db(), "activities"),
    where("date", ">=", todayString()),
    orderBy("date"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => toActivity(d.id, d.data()));
}

// 指定した期間の活動（日付の早い順）。from・to は "YYYY-MM-DD"
export async function listRange(from: string, to: string): Promise<Activity[]> {
  const q = query(
    collection(db(), "activities"),
    where("date", ">=", from),
    where("date", "<=", to),
    orderBy("date"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => toActivity(d.id, d.data()));
}

// 土曜・日曜・祝日かどうか（祝日も土日と同じく「練習」「練習なし」が基本）
export function isWeekend(date: string): boolean {
  const w = parseDate(date).getDay();
  return w === 0 || w === 6 || isHoliday(date);
}

// 過去の活動（新しい順）
export async function listPast(): Promise<Activity[]> {
  const q = query(
    collection(db(), "activities"),
    where("date", "<", todayString()),
    orderBy("date", "desc"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => toActivity(d.id, d.data()));
}

export async function getActivity(id: string): Promise<Activity | null> {
  const snap = await getDoc(doc(db(), "activities", id));
  return snap.exists() ? toActivity(snap.id, snap.data()) : null;
}

export async function createActivity(a: Omit<Activity, "id">): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { updatedMs, ...data } = a;
  const ref = await addDoc(collection(db(), "activities"), {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  syncAttBoard();
  return ref.id;
}

export async function saveActivity(a: Activity): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, updatedMs, ...rest } = a;
  await updateDoc(doc(db(), "activities", id), { ...rest, updatedAt: serverTimestamp() });
  syncAttBoard();
}

export async function deleteActivity(id: string): Promise<void> {
  await deleteDoc(doc(db(), "activities", id));
  syncAttBoard();
}

// 過去に入力した会場・集合場所・相手チーム（入力欄の候補に使う）
export async function recentPlaces(): Promise<{
  venues: string[];
  meetPlaces: string[];
  opponents: string[];
  tournaments: string[];
}> {
  const snap = await getDocs(query(collection(db(), "activities"), orderBy("date", "desc")));
  const venues = new Set<string>();
  const meetPlaces = new Set<string>();
  const opponents = new Set<string>();
  const tournaments = new Set<string>();
  snap.docs.forEach((d) => {
    const groups = (d.data().groups ?? []) as Partial<ActivityGroup>[];
    groups.forEach((g) => {
      if (g.venue) venues.add(g.venue);
      if (g.meetPlace) meetPlaces.add(g.meetPlace);
      if (g.tournamentName) tournaments.add(g.tournamentName.trim());
      (g.games ?? []).forEach((x) => {
        if (x.opponent) opponents.add(x.opponent);
        if (x.home) opponents.add(x.home);
      });
      (g.partners ?? []).forEach((x) => x && opponents.add(x));
    });
  });
  return {
    venues: [...venues].slice(0, 30),
    meetPlaces: [...meetPlaces].slice(0, 30),
    opponents: [...opponents].slice(0, 50),
    tournaments: [...tournaments].slice(0, 12),
  };
}

// まだ決まっていない項目（ホームの「要確認」に使う）
export function missingFields(g: ActivityGroup): string[] {
  if (isOffType(g.type)) return [];
  if (g.type === "部活あり") {
    if (!g.returnToSchool) return [];
    return [!g.returnTime && "再登校の時間", !g.venue && "会場"].filter(Boolean) as string[];
  }
  const out: string[] = [];
  if (isMatchType(g.type) && ourOpponents(g.games).length === 0) out.push("対戦相手");
  if (g.type === "合同練習" && g.partners.length === 0) out.push("合同練習の相手");
  if (!g.venue) out.push("会場");
  if (!g.meetTime && !g.meetPlace) out.push("集合");
  return out;
}
