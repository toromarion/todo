# Todo PWA 作業チェックポイント

## 2026-12-25 スケジュール画面を追加

- 試作で利用者の確認を取り、おすすめ案で実装：タスクだけを置く、1タスク1か所、月は「点と一覧」、CSV末尾に3列。
- タスクに `schedule` を追加。データベースの版は4のまま。キャッシュは `todo/sw-v23`。
- `scripts/test-schedule-browser.mjs` で、指の操作、取り消し、CSVの往復、以前のCSVの読み込みを確認。iPhone実機は未確認。

## 2026-11-28 GitHub Pages へ移行

- 公開先を ChatGPT Sites から GitHub Pages（https://toromarion.github.io/todo/）へ移した。`main` に取り込むと `.github/workflows/deploy-pages.yml` が公開する。
- 同じオリジンの kakeibo・practice-app とぶつからないよう、保存領域の名前を `todo/` 始まりに変更（IndexedDB `todo/data`、localStorage `todo/fast-start-v1`、BroadcastChannel `todo/changes`、キャッシュ `todo/sw-v22`）。今後は変えない。
- Service Worker が消すのは `todo/sw-` で始まる自分のキャッシュだけ。`tests/storage-names.test.mjs` で確認する。
- `.openai/hosting.json`（Sites の公開先設定）を削除。以下の Sites に関する記録は履歴として残す。
- 見た目・機能・CSV形式は変更なし。Sites版のデータはCSVで移す（手動の並び順と入力途中の下書きはCSVに含まれない）。
- 今後の作業ルールは `CLAUDE.md` を参照。

## 現在の依頼

- 分類は「すぐ」「期限」「あとで」のいずれか1つを必須にする
- やること／買い物／済の3画面にする
- 並び順、期限超過表示、長押し編集・削除、完了アニメーション、元に戻すを追加する
- CSVインポート／エクスポートとテンプレート機能を追加する

## 再開手順

1. `git status --short` とこのファイルを確認
2. `npm run check` と `npm test` を実行
   ソースを編集した場合は先に `npm run build` でインラインHTMLを再生成する。
3. 未完了項目から続行
4. 完了後にSitesへ保存・公開

## 進捗

- [x] データモデルとIndexedDB v2
- [x] 3画面と登録・編集UI
- [x] 並び順・期限超過・完了演出・元に戻す
- [x] テンプレート
- [x] CSV入出力
- [x] 構文チェックと自動テスト（15件）
- [x] Sitesへ公開（Version 5 / Deployment `appgdep_6aa6c6f3e5c081919d56ea5de588a752`）

## Sites

## 2026-09-15 調査と修正

- iPhoneでオフライン起動できないことをユーザーが確認。
- 公開先の `/index.html` は HTTP 307 で `/` へ転送される。旧Service Workerはこの転送を拒否し、キャッシュのインストール全体が失敗していた。
- 同じ転送条件の回帰テストで旧コードの失敗を再現。保存対象を正規URL `./` に統一する修正を実施。
- CSVインポートは全行に新規IDを発行し、addのみで保存する修正（dee42789de08ef709a60a4a247f8ec81c81fe976）も次回公開に含む。
- iPhoneの修正後起動時間は未実測。端末内DBとデータの移行・削除は行わない。

- Project ID: `appgprj_6aa66df33a148191be69f456c4a37a11`
- URL: https://hibi-todo-m7q4.cwzwjm9w6q.chatgpt.site
