# 桜・浅羽野・住吉 予定・活動管理アプリ（bukatu）

桜中・浅羽野中・住吉中の連合チームの活動予定と、準備状況（グラウンド・指導者・審判・テスト休みなど）を管理するWebアプリです。

## 使っているもの

| 名前 | 役割 |
| --- | --- |
| Next.js / TypeScript | アプリ本体のプログラム |
| Firebase（プロジェクト名：bukatu） | データの保存（Firestore）とGoogleログイン（Authentication） |
| GitHub | プログラムの保管庫（このページ） |
| Vercel | アプリをインターネットに公開 |

## 設定について

Firebaseの接続設定は `src/lib/firebase-config.ts` に書いてあります。これはアプリの住所のようなもので、パスワードではありません（データはFirebaseのセキュリティルールで守ります）。本当の秘密情報（パスワードなど）はGitHubに保存しません。

## 開発の進み具合

- [x] STEP1 基本環境（公開・Firebase設定の確認）
- [x] STEP2 Googleログイン（画面側）
- [x] STEP3 スタッフ名簿（登録した人だけログイン可。権限の区別はなし）
- [x] STEP4 学校（合同チーム）名簿（桜中・浅羽野中・住吉中を初期登録）
- [x] STEP5〜6 活動日の登録（連合チーム／トップ／アカデミーを月で自動選択）

## 出欠アプリ（/shukketsu/index.html）

保護者（専用リンク・ログインなし）、先生、外部コーチの出欠を集めるアプリです。予定はこのアプリの `activities` をそのまま使います。

- 画面：`public/shukketsu/index.html`
- Firebaseとのつなぎ目：`tools/shukketsu/fb.js`（直したら `cd tools/shukketsu && npm install && npm run build`）
- 予定の写し：`src/lib/attBoard.ts`（予定を保存すると保護者の画面に届く）
- 守る決まり：`firestore.rules` の「出欠アプリ」の部分
