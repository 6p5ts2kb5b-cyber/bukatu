"use client";

// データの書き出し（スタッフ）：アプリに入っている全部のデータを、1つのファイル（JSON）に保存します。
// Muse や GAS など、別の作り方でアプリを作り直すときに「今までのデータ」として渡すためのものです。
// 読むだけで、アプリのデータは何も変えません。

import { collection, getDocs, getFirestore } from "firebase/firestore";
import { useState } from "react";
import { Card, ErrorText, PageHead, PrimaryButton } from "@/components/ui";
import { firebaseApp } from "@/lib/firebase";

// 書き出すもの（Firestore の入れ物の名前 → 日本語の名前）
const COLLECTIONS: [string, string][] = [
  ["teams", "学校"],
  ["players", "選手名簿"],
  ["staff", "スタッフ名簿"],
  ["activities", "予定"],
  ["directory", "名簿（人・FAX・会場）"],
  ["packingItems", "持ち物"],
  ["notices", "試合の連絡（送付書）"],
  ["lineups", "メンバー表"],
  ["opsTournaments", "大会運営（リーグ戦）"],
  ["opsStaff", "大会運営の名簿"],
  ["doseiTerms", "動静表（休みごと）"],
  ["doseiEntries", "動静表の記入"],
  ["doseiNotes", "動静表の先生の記入欄"],
];

// Firestore の日時などを、ふつうの文字に直す
function plain(v: unknown): unknown {
  if (v === null || v === undefined) return v ?? null;
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v === "object") {
    const o = v as { toDate?: () => Date };
    if (typeof o.toDate === "function") return o.toDate().toISOString();
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = plain(x);
    return out;
  }
  return v;
}

export default function ExportPage() {
  const [withPrivate, setWithPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<[string, number][] | null>(null);

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const db = getFirestore(firebaseApp());
      const data: Record<string, unknown[]> = {};
      const got: [string, number][] = [];
      for (const [name, label] of COLLECTIONS) {
        try {
          const snap = await getDocs(collection(db, name));
          let rows = snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as Record<string, unknown>) }));
          // 動静表の緊急連絡先・体調・保護者名は、選んだときだけ入れる
          if (name === "doseiEntries" && !withPrivate)
            rows = rows.map((r) => ({ ...r, contacts: [], health: "", parentName: "" }));
          data[name] = rows;
          got.push([label, rows.length]);
        } catch {
          data[name] = [];
          got.push([`${label}（読めませんでした）`, 0]);
        }
      }
      const file = {
        app: "桜・浅羽野・住吉 連合チーム 部活アプリ",
        source: "https://bukatu-eight.vercel.app",
        exportedAt: new Date().toISOString(),
        format: 1,
        note: withPrivate
          ? "動静表の緊急連絡先・体調・保護者名を含みます。取り扱いに注意してください。"
          : "動静表の緊急連絡先・体調・保護者名は入れていません。",
        collections: data,
      };
      const blob = new Blob([JSON.stringify(file, null, 1)], { type: "application/json" });
      const d = new Date();
      const name = `部活アプリのデータ_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setCounts(got);
    } catch {
      setError("書き出せませんでした。電波の良い場所で、もう一度お試しください。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead
        kicker="EXPORT"
        title="データの書き出し"
        lead="アプリに入っている全部のデータを、1つのファイルに保存します。Muse など別の作り方でアプリを作るときに渡します。"
      />
      <Card>
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm leading-relaxed">
            学校・選手名簿・スタッフ名簿・予定・名簿（人・FAX・会場）・持ち物・試合の連絡・メンバー表・大会運営・動静表を書き出します。
            <b>アプリのデータは何も変わりません。</b>
          </p>
          <button
            type="button"
            className="pick"
            aria-pressed={withPrivate}
            onClick={() => setWithPrivate(!withPrivate)}
          >
            {withPrivate ? "✓ 動静表の緊急連絡先・体調も入れる" : "動静表の緊急連絡先・体調も入れる（ふだんは入れない）"}
          </button>
          <p className="f-hint m-0">
            緊急連絡先などは大事な個人情報です。ほかのサービスに渡すときは、入れないことをおすすめします。
          </p>
          <PrimaryButton onClick={run} disabled={busy}>
            {busy ? "書き出しています…" : "全部のデータを書き出す（JSONファイル）"}
          </PrimaryButton>
          {error && <ErrorText>{error}</ErrorText>}
          {counts && (
            <div className="rounded-xl border border-rule bg-[#f7f9f5] p-3 text-sm">
              <p className="m-0 mb-1 font-extrabold text-ok">✓ 保存しました（「ファイル」アプリやダウンロードに入っています）</p>
              <ul className="m-0 list-none p-0">
                {counts.map(([label, n]) => (
                  <li key={label} className="flex justify-between border-t border-rule py-1">
                    <span>{label}</span>
                    <b>{n}件</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>
    </>
  );
}
