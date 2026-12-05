# 特売チェック

近くのスーパーとドラッグストアのチラシを毎朝自動で集めて、AI(Claude)で商品と価格を読み取り、
「どの店が一番安いか」「今日・明日で終わる特売」「いつもより安い品」をスマホで見られる、自分専用のアプリです。

- アプリ本体: `index.html`(GitHub Pages で公開。ホーム画面に追加して使えます)
- 毎朝の取得: `.github/workflows/daily.yml` → `scripts/run.mjs`(GitHub Actions で毎朝 5:43 に実行)
- 取得するお店: `config.json`(初期設定は行徳駅周辺の4店)

## しくみ

1. **チラシを集める**: くふう トクバイの店舗ページからチラシ画像(原寸)と期間を取得。トクバイに無い店は公式サイトから(今は西友に対応)
2. **読み取る**: 画像を重なり付きのタイルに切って Claude API に渡し、商品名・本体価格・税込価格・内容量・区画ごとの日付・まとめ買い・条件を読み取る。トクバイの店舗ページに文字で載っている特売も読む
3. **そろえる**: 税込にそろえ、100g・100ml・1個あたりの単価を計算し、重複を除く。自信がない品は「要確認」にする
4. **記録する**: 品ごとに毎日の最安値を残して底値ノートに使う(180日分)
5. **暗号化して保存**: `data/latest.enc.json` に AES-256-GCM で暗号化して保存。アプリで合言葉を入れたときだけ開ける

GitHub Pages を公開設定にしても、置いてあるのは暗号化されたデータだけなので、合言葉を知らない人には中身が見えません。

## はじめての設定(15分くらい)

### 1. リポジトリを作る
GitHub で新しいリポジトリ(例: `toku-check`)を作り、このフォルダの中身をすべてアップロードします。
`seed/` フォルダと CSV は `.gitignore` で除外されているので、アップロードしなくて大丈夫です。

### 2. 秘密の値を登録する
リポジトリの **Settings → Secrets and variables → Actions → New repository secret** で2つ登録します。

| 名前 | 中身 |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API のキー(https://console.anthropic.com で作成) |
| `DATA_PASSPHRASE` | データを暗号化する合言葉。8文字以上の、推測されにくいもの |

必要なら **Variables** タブで次も設定できます(なくても動きます)。

| 名前 | 中身 |
|---|---|
| `CLAUDE_MODEL` | 読み取りに使うモデル。初期値 `claude-sonnet-5-5`。安くしたいときは `claude-haiku-5-5`(読み取り精度は下がります) |
| `MAX_TILES_PER_RUN` | 1回に読み取るタイルの上限。初期値 160。料金の上限代わり |

### 3. GitHub Pages を有効にする
**Settings → Pages** で「Deploy from a branch」、ブランチ `main`、フォルダ `/ (root)` を選んで保存します。
数分後に `https://hysyuk21-glitch.github.io/toku-check/` で開けるようになります。

### 4. 初回の取得を手動で実行する
**Actions → 毎朝のチラシ取得 → Run workflow** を押します。10〜20分ほどで終わり、`data/latest.enc.json` と `data/status.json` が追加されます。
`data/status.json` には、店ごとの取得結果・エラー・使ったトークン数が書かれています(商品の中身は含みません)。

### 5. スマホで開く
Pages のURLをスマホで開き、合言葉を入れます。Safari なら「共有 → ホーム画面に追加」、Chrome なら「ホーム画面に追加」でアプリのように使えます。
合言葉はその端末にだけ保存されます。

> 先に画面だけ試したいときは、最初の画面の「デモデータで試す」を押すと、架空のお店と価格で動きを見られます。

## 地域・お店を変える

`config.json` の `stores` を書き換えます。

```json
{
  "id": "maruetsu-gyotoku-ekimae",       // 半角英数の好きな名前(重複しないように)
  "name": "マルエツ 行徳駅前店",
  "short": "マルエツ",                    // アプリで短く表示する名前
  "kind": "super",                        // super(スーパー) または drug(ドラッグストア)
  "source": "auto",                       // auto / tokubai / official
  "tokubai": { "chain": "マルエツ", "shopId": "3523" }
}
```

- `tokubai.shopId` は、トクバイの店舗ページのURL `https://tokubai.co.jp/マルエツ/3523` の最後の数字です
- `source` が `auto` なら、トクバイにチラシがあればトクバイから、なければ公式サイトから取ります(公式サイトは今は西友だけ対応)
- 西友は `"official": { "type": "seiyu", "keyword": "行徳" }` のように、西友のチラシページの対象店舗一覧に書かれている店名を入れます
- `area` は表示用です。駅を変えたら名前も変えてください

お店を増やすほど読み取る画像が増え、時間と料金がかかります。5〜6店くらいまでがおすすめです。

## 料金の目安

料金は Claude API の使用量(主に画像のタイル枚数)で決まります。チラシの枚数と大きさで毎日変わるので、
最初の数日は `data/status.json` の `usage`(トークン数)と、Anthropic Console の使用量を確認してください。
抑えたいときは次の順で調整します。

1. `config.json` の `maxLeafletsPerStore` を減らす(1店あたりのチラシ枚数)
2. Variables の `MAX_TILES_PER_RUN` を下げる
3. `CLAUDE_MODEL` を `claude-haiku-5-5` にする

## 12/5の試験データで先に動かす(任意)

試しに読み取った75品のCSV(`seed/2026-12-05.csv`)を、アプリで開けるデータに変換できます。

```sh
npm install
DATA_PASSPHRASE=あなたの合言葉 npm run seed
```

できた `data/latest.enc.json` をアップロードすると、Actions を動かす前でもアプリで中身を見られます(価格は12/5時点のものです)。

## 開発用

```sh
npm install
npm test                       # 取得・整形・暗号化・通しの流れのテスト(ネットやAPIは使わない)
ANTHROPIC_API_KEY=... DATA_PASSPHRASE=... npm run fetch   # 手元で1回取得
python3 -m http.server         # http://localhost:8000 でアプリを確認
```

## 注意

- 自分だけで使う前提です。取得したチラシやデータを他の人に公開・配布しないでください
- 取得は1日1回、1件ずつ数秒あけて行います。回数や間隔を増やさないでください
- チラシの作りが変わると取得や読み取りがうまくいかないことがあります。その日は `data/status.json` にエラーが出ます
- AI の読み取りには間違いがありえます。「要確認」の品や気になる価格は、アプリの「チラシで見る」から元のチラシで確かめてください
- 合言葉を変えると、それまでの記録(底値ノート)は読めなくなり、次の朝から記録し直しになります
