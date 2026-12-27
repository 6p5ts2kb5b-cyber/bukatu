// Firebase とのつなぎ目。画面側（index.html）からは window.startLive(FB) で渡した下の関数だけを使う。
import { initializeApp } from "firebase/app";
import { browserLocalPersistence, browserPopupRedirectResolver, browserSessionPersistence, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { _getInstance } from "@firebase/auth/internal";
import { collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getDocs, getFirestore, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import qrcode from "./qrcode.js";

// 今の部活アプリと同じ Firebase プロジェクト「bukatu」。住所のようなもので、秘密の情報ではない（守るのはセキュリティルール）
const app = initializeApp({
  apiKey: "AIzaSyBPaDdJTJ4DogE1L4mjhJTPD52ERxjfygs",
  authDomain: "bukatu-febd5.firebaseapp.com",
  projectId: "bukatu-febd5",
  storageBucket: "bukatu-febd5.firebasestorage.app",
  messagingSenderId: "626341695654",
  appId: "1:626341695654:web:ffe21cb2ae46fd8182a467",
});
// getAuth() は、iPhoneではGoogleログインの準備（別ページの読み込み）が終わるまで全部を待たせるので使わない。
// ログインの準備は、ログインのボタンを出すときに裏で始める（warm）。保護者の画面では何も読み込まない。
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] });
let warmed = null;
const warm = () => (warmed ??= Promise.resolve().then(() => _getInstance(browserPopupRedirectResolver)._initialize(auth)).then(() => true).catch((e) => { warmed = null; throw e; }));
const db = getFirestore(app);
const now = () => ({ updatedAt: serverTimestamp() });
const plain = (d) => {
  const { updatedAt, createdAt, ...x } = d.data();
  return { ...x, id: d.id };
};

const FB = {
  user: (cb) => onAuthStateChanged(auth, (u) => cb(u && u.email ? { email: u.email.toLowerCase(), name: u.displayName || "" } : null)),
  warm,
  login: () => {
    const p = new GoogleAuthProvider();
    p.setCustomParameters({ prompt: "select_account" });
    return signInWithPopup(auth, p, browserPopupRedirectResolver);
  },
  logout: () => signOut(auth),
  get: async (path) => {
    const s = await getDoc(doc(db, path));
    return s.exists() ? plain(s) : null;
  },
  doc: (path, cb, err) => onSnapshot(doc(db, path), (s) => { if (s.exists() || !s.metadata.fromCache) cb(s.exists() ? plain(s) : null); }, err),
  col: (path, from, cb, err) =>
    onSnapshot(from ? query(collection(db, path), where("date", ">=", from), orderBy("date")) : collection(db, path), (s) => cb(s.docs.map(plain), s.metadata.fromCache), err),
  set: (path, x) => setDoc(doc(db, path), { ...x, ...now() }),
  merge: (path, x) => { const { id, ...y } = x; return setDoc(doc(db, path), { ...y, ...now() }, { merge: true }); },
  del: (path) => deleteDoc(doc(db, path)),
  day: (path, d, v) => updateDoc(doc(db, path), new FieldPath("days", d), v || deleteField(), "updatedAt", serverTimestamp()),
  // 予定の写しの番号。最初に開いた先生が1回だけ作る
  board: (fresh) =>
    runTransaction(db, async (t) => {
      const ref = doc(db, "attConfig/main");
      const s = await t.get(ref);
      if (s.exists() && s.data().board) return s.data().board;
      t.set(ref, { board: fresh, ...now() });
      return fresh;
    }),
  // 今の部活アプリの選手名簿・スタッフ名簿
  roster: async () => {
    const [players, staff, teams] = await Promise.all(["players", "staff", "teams"].map((c) => getDocs(collection(db, c))));
    const key = { sakura: "sakura", asabano: "asabano", sumiyoshi: "sumiyoshi" };
    teams.docs.forEach((t) => {
      const n = String(t.data().name || "") + String(t.data().shortName || "");
      key[t.id] = n.includes("浅羽野") ? "asabano" : n.includes("住吉") ? "sumiyoshi" : n.includes("桜") ? "sakura" : key[t.id] || "";
    });
    return [
      ...players.docs.filter((d) => d.data().active !== false && d.data().name).map((d) => ({ kind: "player", name: d.data().name, kana: d.data().kana || "", school: key[d.data().teamId] || "", squad: "", src: "players-" + d.id })),
      ...staff.docs.filter((d) => d.data().active !== false).map((d) => ({ kind: "teacher", name: d.data().name || d.id, kana: "", school: "", squad: "", email: d.id })),
    ];
  },
  qr: (text) => {
    const q = qrcode(0, "M");
    q.addData(text, "Byte");
    q.make();
    return q;
  },
};
window.startLive(FB);
