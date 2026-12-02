# カガリビ

夜ごとに押し寄せる屍から、ひとつの篝火を守る。見下ろし型のサバイバルゲーム。

ブラウザで遊べる（Windows / Mac。Chrome か Edge を推奨）。

## 流れ

- **夜** 篝火を守りきれば夜が明ける。倒した屍はコインを落とす。
- **夜明け** 籤を回して力を伸ばし、カードを一枚持っていく。
- **昼** 武器を買って鍛え、柵やタレットを建てて次の夜に備える。設計図を買えば、火吹き台・迫撃砲・放電塔・作業台なども建てられる。
- 夜ごとに天候が変わる。霧、雨、満月、雷雨、強風、雪、蛍。得なことと損なことは、昼の予報に書いてある。
- 五夜ごとに、山の主が下りてくる。ヌシ、大口、群体。
- 力尽きると「火種」が残る。火種で次の生存者を迎え、力を継げる。
- 「山の日誌」に書き込むたびに（実績）、火種がもらえる。

何夜まで生き延びられるか。

## 操作

| 操作 | キー |
| --- | --- |
| 移動 | W A S D |
| 狙う・撃つ | マウス・左クリック |
| ダッシュ | Space |
| 装填 | R |
| 武器の持ち替え | 1〜7 / ホイール |
| 手榴弾 | 右クリック / G |
| 一時停止 | Esc |

昼は、下の棚から施設を選んで地面をクリックすると建てられる（数字キー 1〜9・0 でも選べる）。「夜を迎える」は長押し。

## 開発

```sh
npm install
npm run dev      # 開発サーバー
npm run build    # 型チェックとビルド
npm run deploy   # Cloudflare Workers へ公開
```

- `node tools/shot.mjs [title night fight boss results slot cards day over camp legacy zoo towers weather]` 画面を撮って `screenshots/` に保存する（`BOSS=ooguchi` でボスの種類、`ALL_BP=1` で設計図を全部、`TOWER_VIEW=520` で施設を近くから、`WEATHER=storm` で天候を決める。`journal` は日誌、`feat` は書き込みの知らせ）
- `node tools/sim.mjs [夜の数] [回数]` 自動操縦で夜を早回しし、難しさの推移を見る（`node tools/sim.mjs boss 10` でボス戦だけ）

TypeScript と Canvas 2D だけで作っている（ゲームエンジンなし）。

## 素材

絵・効果音・音楽はすべてプログラムで生成している。

フォントは Google Fonts から読み込んでいる。いずれも SIL Open Font License 1.1。

- Dela Gothic One
- Zen Kaku Gothic New
- Klee One
