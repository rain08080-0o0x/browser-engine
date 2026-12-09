# Browser Engine

ブラウザで小さな3Dゲームを制作し、Windows x64向けに出力するゲームエンジンです。

- [開発計画とタスク一覧](docs/plan.md)
- [設計書](docs/design.md)
- [検証・運用手順書](docs/verification.md)
- [タスク1の確定仕様と残項目](docs/task-01.md)

各タスクの成果物はタスクIDを含むコミットで記録します。現在はタスク1の設計成果物を記録しています。Windows実機の検証枠は未確保です。

## タスク2 — 箱の試作

Node.js 24 と npm を使用します。

```sh
npm ci
npm run dev
```

画面に表示されたURLを開き、X/Y/Zを変更して「座標を適用」します。「再生」中はWASDまたは矢印キーで移動し、「停止」で編集時の座標に戻ります。「JSONを保存」で編集結果を取得でき、「JSONを読み込む」で復元できます。

Windows x64用プレイヤーを作成します。Linuxで実行する場合は `zip` が必要です。初回の梱包ではElectronのダウンロードにネット接続を使います。

```sh
npm run package:win
npm run package:win -- path/to/game.json
```

第2の例では編集画面から保存したJSONを指定します。出力は `out/BrowserEngineDemo-win-x64.zip` です。別のWindows 11 x64 PCでZIPをすべて展開し、ネットを切って `BrowserEngineDemo.exe` を起動します。編集時と同じ初期位置、キーによる移動、再起動時の初期化を確認します。GitHub Actionsの「Prototype build」でも同じZIPを生成できます。

編集画面とWindows版は同じBabylon.jsランタイムとバージョン付きシーンデータを使います。今回の形式は試作用であり、GLB・音声・物理・作者スクリプトは縦通し試作の検証残件です。Windows実機での起動をもってA01の合格とします。
