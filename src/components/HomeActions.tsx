"use client";

// ホームの入り口：「何をしに来たか」を3つの大きなボタンから選ぶ。
//   予定を入れる／印刷する／送る
// スマホ：押すと下から選ぶ画面（ボトムシート）が出る。
// PC：3つの面に、行き先をそのまま並べる（押す回数を減らす）。

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";

type Dest = { href: string; title: string; desc: string };
type Act = { key: "in" | "print" | "send"; verb: string; sub: string; icon: string; dests: Dest[] };

const ACTS: Act[] = [
  {
    key: "in",
    verb: "予定を入れる",
    sub: "まとめて・1日ずつ",
    icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M12 13v5M9.5 15.5h5",
    dests: [
      { href: "/activities/bulk", title: "まとめて入れる", desc: "部活あり・練習試合・休養日を1か月分、押すだけ" },
      { href: "/activities/new", title: "1日ずつ入れる", desc: "大会・練習試合の会場、集合、持ち物まで" },
      { href: "/activities", title: "予定を見る・直す", desc: "月ごとの一覧から選んで直す" },
    ],
  },
  {
    key: "print",
    verb: "印刷する",
    sub: "予定表・メンバー表",
    icon: "M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z",
    dests: [
      { href: "/print", title: "保護者配布の予定表", desc: "学校ごとの月間予定表（A4縦）" },
      { href: "/lineups", title: "メンバー表", desc: "守備位置と打順（A4縦）" },
    ],
  },
  {
    key: "send",
    verb: "送る",
    sub: "試合の連絡・LINE",
    icon: "M21 3 3 10.5l7 2.5 2.5 7zM10 13l11-10",
    dests: [
      { href: "/notices", title: "試合の連絡", desc: "相手チームへの送付書と、保護者へのLINE文" },
      { href: "/print", title: "予定表をLINEで送る", desc: "月間予定表の画像と、LINEに貼る文章" },
      { href: "/ops", title: "大会運営に送る", desc: "リーグ戦の順位と結果" },
    ],
  },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function DestList({ act, onPick }: { act: Act; onPick?: () => void }) {
  return (
    <ul className="ha-dests">
      {act.dests.map((d) => (
        <li key={d.href + d.title}>
          <Link href={d.href} className="ha-dest" onClick={onPick}>
            <span className="ha-dest__main">
              <span className="ha-dest__title">{d.title}</span>
              <span className="ha-dest__desc">{d.desc}</span>
            </span>
            <span className="row__chev" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function HomeActions() {
  const [open, setOpen] = useState<Act | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <section className="ha" aria-label="やることを選ぶ">
      <p className="ha__title">きょうは何をしますか？</p>
      <div className="ha__grid">
        {ACTS.map((a) => (
          <div key={a.key} className={`ha-card ha-card--${a.key}`}>
            <button type="button" className="ha-card__btn" onClick={() => setOpen(a)} aria-haspopup="dialog">
              <span className="ha-card__icon">
                <Icon d={a.icon} />
              </span>
              <span className="ha-card__verb">{a.verb}</span>
              <span className="ha-card__sub">
                {a.sub.split("・").map((w, i) => (
                  <Fragment key={i}>
                    {i > 0 && "・"}
                    <wbr />
                    {w}
                  </Fragment>
                ))}
              </span>
            </button>
            {/* PC では行き先をここに並べる */}
            <div className="ha-card__inline">
              <DestList act={a} />
            </div>
          </div>
        ))}
      </div>

      {open &&
        createPortal(
        <div className="ha-sheet" role="presentation" onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
          <div className="ha-sheet__box" role="dialog" aria-modal="true" aria-label={open.verb}>
            <div className="ha-sheet__grip" aria-hidden />
            <div className="ha-sheet__head">
              <span className={`ha-card__icon ha-card__icon--${open.key}`}>
                <Icon d={open.icon} />
              </span>
              <p className="ha-sheet__title">{open.verb}</p>
              <button type="button" className="ha-sheet__close" onClick={() => setOpen(null)}>
                閉じる
              </button>
            </div>
            <DestList act={open} onPick={() => setOpen(null)} />
          </div>
        </div>,
          document.body,
        )}
    </section>
  );
}
