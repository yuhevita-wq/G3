# 再現・検証・復元

対象はラボキューだけです。元ハルキュー、他サイト、原本の成績・オッズ・払戻を編集しません。

作業ディレクトリは `/workspace/work/laboq`。入力スナップショットは
`/workspace/work/laboq-v9/study.jsonl.gz`、全価格原文は同階層の
`raw-pages/` と旧 `../axis-audit/results/`、実際の取得日時・URL・原文SHAは
`checks/final-board-fetch.jsonl`。古い776件の取得時刻は未確認です。
`prepare.mjs` の固定時計は確定オッズ再生用の解析時計で、取得時刻の代用ではありません。

元データから作り直す場合は以下を順に実行します。`research` は新しい実験用ディレクトリを指定し、保存済み成果物を上書きしないでください。

```sh
python scripts/v9/prepare-payouts.py
python scripts/v9/fetch_final_boards.py
node scripts/v9/prepare.mjs
node scripts/v9/study.mjs /workspace/work/laboq-v9 /workspace/work/laboq-v9/research
python scripts/v9/v8-controls.py
python scripts/v9/audit.py /workspace/work/laboq-v9
node scripts/v9/study.mjs /workspace/work/laboq-v9 /workspace/work/laboq-v9/checks/model-early --model-only
node scripts/v9/verify-portfolio.mjs
node scripts/v9/probability-audit.mjs
node scripts/v9/worker-check.mjs
python scripts/v9/report.py
python scripts/v9/finish-report.py
```

既存の `study.jsonl.gz` を使う場合は、最初の3工程を省けます。
原本や入力、条件を変更した場合は別実験として記録します。
研究V2は全310ケース・1,004,090台帳行を照合済みです。
4月以降を完全に除いたモデルと、全期間から得たモデル18,513層が一致し、
4〜6月3,239Rのアプリ用候補組番も研究台帳と全件一致しています。

全信号データは巨大な単一JSON文字列の上限を超えるため、JSONL gzipでストリーム保存します。
V2の金融台帳完成後にこの出力方式へ修復しました。購入条件は変更せず、金融台帳も保持しました。
修復時のハッシュと理由は `research/report.json.gz` の provenance に記録しています。
V1試行は較正期間の混入と取得集合の偏りにより不採用です。

アプリの検証：

```sh
node --test tests/*.test.mjs
./node_modules/.bin/tsc --noEmit
node scripts/v9/worker-check.mjs
node scripts/verify-research-expansion.mjs --output /workspace/work/laboq-v9/checks/v8-regression
npm run build
```

V9は本番の購入推奨を見送りにします。価格選別後の確率較正が不成立なためです。
4月に選択した未採用研究候補の仮想買い目・使用価格・モデルハッシュは、
サーバーで再生成して結果照合前にD1へ追記します。
実購入推奨と仮想車券、発走前記録と締切後研究は別集計です。
同じレース・版・検証区分では最初の固定だけを評価し、更新記録を二重投資として数えません。
利用者本人のChatGPTサインインが必要です。サービス用アクセス権だけで本人の保存検証を代用しません。

V8復元用ソースは `../laboq-v9/backup/v8.bundle` と `v8-source.tar`。
完全履歴のbundle検証は成功しています。元のcommitは
`801a548122063fbb4154f01d0abddda82d938173`、Sites保存版は **8**。
同じラボキューの保存済み版8を再公開して復元できます。
V9の追記済み記録や旧研究、他サイトは削除しないでください。

ブラウザー操作ツールがないため、実クリック・モバイル実機の検証は未実施です。
Worker/D1のローカル統合テスト、サーバー描画、公開後HTTP/APIと配信資産を別途照合します。
