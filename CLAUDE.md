# CLAUDE.md

## 守ること（利用者との約束）

- 見た目、機能、画面、バックアップの書き出し・読み込み形式（CSV）は一切変えない。
- 保存領域の名前は、GitHub Pages へ移したとき（2026年11月）に `todo/` で始まる名前へ変えた。**今後は変えない**（変えると、利用者の端末にあるデータが見えなくなる）。
- 応答は日本語で書き、専門用語には短い補足をつける。

## アプリの概要

「Todo」は、iPhone のホーム画面に追加して自分だけが使う ToDo の PWA（ホーム画面に追加できるWebアプリ）。オフラインで動く。サーバー、ログイン、外部API、外部ライブラリは無い。

- 画面：やること／買い物／済。右上のメニューから、テンプレート、ルーティーン（やること・買い物）、ほしいもの、CSVのインポート・エクスポート、ホーム画面への追加方法。
- 分類：「緊急」「すぐ」「期限」「あとで」のどれか1つ。並べ替えはドラッグで行い、並び順も保存する。
- ルーティーン：決めた日数・曜日・日付で、やること／買い物に自動登録する。完了履歴は直近10回分。
- データ：ブラウザの IndexedDB（ブラウザ内のデータベース）に保存する。起動を速くするため、同じ内容の写しを localStorage にも置く。端末やURLを替えるときは、CSVで書き出して読み込む（手動の並び順と入力途中の下書きはCSVに含まれない）。
- 公開：https://toromarion.github.io/todo/（GitHub Pages）。main に取り込むと `.github/workflows/deploy-pages.yml` がテストのあと `dist/` を公開する。
- 以前は ChatGPT Sites で公開していた。経緯は `WORKLOG.md`（作業記録）を読む。

## 構成

依存パッケージは無い。**`dist/` は手書きのソースそのもの**で、削除しない。

- `dist/app.js`：起動、全画面の描画と操作、CSVの入出力
- `dist/db.js`：IndexedDB の読み書き、ルーティーンの自動登録
- `dist/task-model.js`・`routine-model.js`・`wish-model.js`：タスク・ルーティーン・ほしいものの作成と並び順
- `dist/reorder.js`：ドラッグでの並べ替え
- `dist/styles.css`：見た目
- `dist/index.html`：全画面と編集ダイアログ。**CSS と上の JS は `npm run build`（`scripts/build-inline.mjs`）でここに埋め込む**。実際に読み込まれるのは埋め込んだ方なので、JS や CSS を直したら必ず `npm run build` する（忘れると公開時のチェックで止まる）
- `dist/sw.js`：Service Worker（オフラインで動かすため、アプリのファイルを端末に保存する仕組み）
- `dist/manifest.webmanifest`、`dist/icons/`：ホーム画面に追加するときの設定とアイコン
- `tests/`：Node だけで動くテスト。`scripts/test-*-browser.mjs`：Playwright（ブラウザ自動操作）での確認

CSV の列名、列順、BOM、改行、引用符の扱い、ファイル名（`todo-日付.csv`）はすべて形式の一部なので変えない。

## 同じオリジンの他アプリと共存するためのルール

`toromarion.github.io` には kakeibo、practice-app などの他のアプリも置く。オリジン（ブラウザが保存領域を分ける単位）を共有するので、次を守る。

| 種類 | 名前 |
|---|---|
| IndexedDB | `todo/data`（store `tasks`・`templates`・`routines`・`wishes`・`meta`） |
| localStorage（ブラウザの簡易保存） | `todo/fast-start-v1` |
| BroadcastChannel（タブ間の通知） | `todo/changes` |
| Cache Storage（Service Worker のキャッシュ） | `todo/sw-v<番号>`（今は `todo/sw-v22`） |

- 新しく保存領域を使うときも、名前は `todo/` で始める。
- Service Worker は相対パス `./sw.js` で、scope（担当範囲）`./`（＝ `/todo/`）に登録する。サイトの一番上（`/`）には登録しない。
- Service Worker が消してよいのは、`todo/sw-` で始まる自分のキャッシュだけ。`caches.keys()` を全部消すような処理や、全キャッシュから探す `caches.match()` は書かない。
- Service Worker の fetch 処理は、同じオリジンで `/todo/` より下の URL だけを扱う。
- `/` で始まる絶対パスを書かない。すべて `./` で始まる相対パスにする。
- `dist/` のファイルを変えたら、`dist/sw.js` のキャッシュ番号を1つ進める（進めないと、利用者の端末に古いファイルが残る）。

## コマンド

```sh
npm run build   # styles.css と各 JS を index.html に埋め込む
npm run check   # 構文チェック
npm test        # 期限、並び順、ルーティーン、オフラインキャッシュ、保存、保存領域の名前
npm start       # http://localhost:4173 で確認（一番上に配信する。/todo/ でも相対パスなので同じく動く）
```

`file://` では動かない。確認は必ず http で配信して行う。

## 変更するときの注意

- 変更後は `npm run build`、`npm run check`、`npm test` を実行する。見た目に関わる変更では、変更前後のスクリーンショットを比べる。
- 保存データの形を変えるときは、古いデータと CSV の読み込みが壊れないことを確かめる。
- 利用者の実データや CSV をリポジトリに入れない。このリポジトリは公開する。
