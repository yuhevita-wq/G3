# ラボキュー v56 の収支再現

2026年12月3日に [ラボキュー](https://laboq.kuwawa01.chatgpt.site/) の公開版を確認しました。公開先のスクリーンショット参照先と最新の成功した公開記録はいずれも v56 でした。

- Sites 原本のコミット `202d33f073ca89d89eb0bf6de30108ad2497635a`
- Sites の公開日時 2026年11月28日 18:24:59 JST
- `source-sha256.txt` で保存した原本ファイルを照合できます。原本コードと学習済みパラメータはバイト単位で保存しています。

## 実行

GitHub のチェックアウト直後に `G3/laboq` で1回展開します。Node.js 22.15 以降、tar、xz を使用します。CLI の npm パッケージのインストールは不要です。

```sh
git clone --branch laboq-current-source --single-branch https://github.com/yuhevita-wq/G3.git
cd G3/laboq
cat data/part-*.xz > /tmp/laboq-v56-data.tar.xz
sha256sum /tmp/laboq-v56-data.tar.xz
tar -xJf /tmp/laboq-v56-data.tar.xz
node replay/run.mjs replay/example.json > result.json
```

展開前の SHA-256 は `fcd0bd2cc2d4573d4621cb85d2ff517664c18303d5a3d203fc97734c0c4f4e0f` です。Linux では `sha256sum -c replay/source-sha256.txt` で原本ファイルを検証できます。

```sh
# 収録済み出走表から、当日の全レースをオフライン再現
node replay/run.mjs 2026-06-30 > races.json

# 手持ちの出走表を入力。同ライン追加オンの画面設定で計算
node replay/run.mjs /path/to/cards.json --same-line > races-expanded.json

# 同じ取得関数で Kドリームスの現時点の出走表・オッズ・結果を補完
node replay/run.mjs 2026-10-31 --fetch-public > races-with-public-inputs.json
```

## 入出力

- 出走表は原本の `Race` JSON を1件、配列、または `{ "cards": [...] }` で受け付けます。実例は [example.json](example.json) にあります。`-` を指定すると標準入力を読みます。
- 同じ組番を再現するために、当時の欠場、並び予想、脚質の `tactics` を出走表に入れてください。`rows` に公開版の `/api/wide-day` が返す `rows` を渡すと、当該レースの公開出走表・オッズ・払戻を補完します。同じレースIDの入力行を取得結果より優先します。
- `purchaseBooks` には保存済みの `/api/markets` レスポンスを配列で渡します。締切5分前を基準とする原本の時間窓・全組番・車番照合に合うオッズで、2車単・2車複・3連複のML購入判定を再現します。該当時点のデータがなければ `no_qualifying_odds`、ワイド・3連単の当該ML判定は `not_defined` です。
- `markets` に通常の全5券種の組番、1点あたりの投資額、オッズ、払戻、収支を出力します。ワイドの★は `recommendation` です。2車単・2車複の実験的な見送り候補は `experimentalVeto` に記録します。v56 の画面と同様、★や実験的な見送り候補で通常の仮想収支を絞り込みません。払戻を照合できたレースだけを開催場・開催日別の確定収支に含めます。
- ワイドは `base` と `sameLineExtra` を出力します。v56 の候補分析画面に独立した「買わない参考ワイド」の生成・表示はなく、`reference` は `null` です。同ライン追加は画面と同様、オンにしたときに仮想投資に入ります。
- 確定オッズは `final` として保持します。`--fetch-public` が取得する値は実行時点で取得可能な情報です。当時の締切前オッズを再現するには保存した `purchaseBooks` が必要です。

## 原本の対応箇所

| 内容 | 原本 |
| --- | --- |
| 独自3連対率・ワイド・同ライン追加 | `lib/wide-dokan/portfolio.ts`、`streak.ts` |
| ★おすすめ・候補画面の計算順 | `components/wide-workspace.tsx`、`lib/wide-dokan/mark-features.ts`、`research/wide_mark_recommendation_results.json` |
| 2車単・2車複・3連複・3連単 | `lib/wide-dokan/linked-tickets.ts`、`trifecta-order.ts`、`trifecta-scenarios.ts` |
| 機械学習の予測・購入判定・見送り候補 | `lib/laboq-ml/`、`components/learned-purchase-panel.tsx`、`components/learned-veto-panel.tsx`、`lib/wide-dokan/veto-*` |
| オッズ・公式払戻の取得と処理 | `app/api/{wide-day,markets,market-results}/`、`lib/live.ts`、`lib/seven-markets.ts` |
| 投資・払戻・収支 | `lib/wide-dokan/{replay,official}.ts`、`lib/seven-markets.ts` |

選手履歴・収録済み出走表・ワイド払戻・カタログは原本の `public/data/` を展開します。公開版の本番設定識別子が含まれるホスティング設定、取得先の生HTMLテスト素材、補助研究用の `public/research/` の出力データは収支再現用の保存対象から外しています。アプリの依存定義とロックファイルは原本のものです。
