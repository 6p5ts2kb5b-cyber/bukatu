// 出欠アプリ（/shukketsu）の保護者・コーチの画面に、予定の写しを送る部品です。
// 予定を保存・削除したあとに呼びます。必要な項目だけを送ります（審判・指導者などは送りません）。
// 出欠アプリをまだ使い始めていないとき（attConfig/main が無いとき）は、何もしません。

import { collection, doc, getDoc, getDocs, getFirestore, orderBy, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { firebaseApp } from "./firebase";

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : "");

function shift(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 出欠アプリ（public/shukketsu/index.html の view）と同じ形
function view(g: Row) {
  const lose = !!g.ifLose && g.advance === "lose";
  const games = Array.isArray(g.games) ? (g.games as Row[]) : [];
  const vs = [...new Set(games.filter((x) => !x.others).map((x) => s(x.opponent)).filter(Boolean))].join("・");
  return {
    v: 1,
    division: s(g.division) || "main",
    type: lose ? (g.ifLose === "休養日" ? "練習なし" : "練習") : s(g.type) || "その他",
    name: lose ? "" : [s(g.tournamentName), s(g.stage)].filter(Boolean).join(" "),
    vs: lose ? "" : vs,
    maybe: !!g.ifLose && !g.advance,
    venue: s(lose ? g.loseVenue : g.venue),
    startTime: s(lose ? g.loseStart : g.startTime),
    endTime: s(lose ? g.loseEnd : g.endTime),
    meetTime: lose ? "" : s(g.meetTime),
    meetPlace: lose ? "" : s(g.meetPlace),
    packing: Array.isArray(g.packing) ? g.packing : [],
    note: s(g.note),
  };
}

async function send(): Promise<void> {
  const db = getFirestore(firebaseApp());
  const conf = await getDoc(doc(db, "attConfig", "main"));
  const board = s(conf.data()?.board);
  if (!board) return;
  const snap = await getDocs(
    query(collection(db, "activities"), where("date", ">=", shift(-14)), where("date", "<=", shift(150)), orderBy("date")),
  );
  const days: Record<string, { groups: unknown[] }> = {};
  snap.docs.forEach((d) => {
    const x = d.data();
    if (!days[x.date]) days[x.date] = { groups: (Array.isArray(x.groups) ? x.groups : []).map(view) };
  });
  await setDoc(doc(db, "attBoard", board), { days, updatedAt: serverTimestamp() });
}

// まとめて保存したときは、最後に1回だけ送る。失敗しても、予定の保存には影響しない
let timer: ReturnType<typeof setTimeout> | undefined;
export function syncAttBoard(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void send().catch((e) => console.error("出欠アプリへの予定の写し", e)), 800);
}
