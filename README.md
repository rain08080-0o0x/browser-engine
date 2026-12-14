# Browser Engine

ブラウザで小さな3Dゲームを制作し、Windows x64・Android向けに出力するゲームエンジンです。

- [開発計画とタスク一覧](docs/plan.md)
- [Prefab・デバッグ・キャラクター操作の仕様・設計・工数](docs/engine-expansion/implementation-plan.md)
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

画面に表示されたURLを開き、X/Y/Zを変更して「座標を適用」します。「再生」中はWASDまたは矢印キーで移動し、「停止」で編集時の座標に戻ります。「プロジェクトを保存」でZIPを取得し、「プロジェクトを読み込む」で復元できます。旧版のJSONも読み込めます。

Windows x64用プレイヤーを作成します。梱包にはGoが必要です。Linuxで実行する場合は `zip` も必要です。初回の梱包ではElectronのダウンロードにネット接続を使います。

```sh
npm run package:win
npm run package:win -- path/to/game.zip
```

第2の例では編集画面から保存したZIPを指定します。出力は `out/BrowserEngineDemo-win-x64.zip` です。別のWindows 11 x64 PCでZIPをすべて展開し、ネットを切って `BrowserEngineDemo.exe` を起動します。編集時と同じ初期位置、キーによる移動、再起動時の初期化を確認します。GitHub Actionsの「Prototype build」でも同じZIPを生成できます。

編集画面とWindows版は同じBabylon.jsランタイムとバージョン付きシーンデータを使います。今回の形式は試作用であり、GLB・音声・物理・作者スクリプトは縦通し試作の検証残件です。Windows実機での起動をもってA01の合格とします。

## タスク3〜5 — ランタイムとシーン編集

階層または3Dビューからオブジェクトを選択します。Fで選択へフォーカスし、Alt＋左ドラッグで回り込みます。中ドラッグ、またはQで手のひらを選んで左ドラッグすると平行移動できます。右ドラッグで視点の向きを変え、右ボタンを押したままWASDで前後左右、Q/Eで上下に移動できます。ホイールで拡大・縮小します。インスペクターの数値欄または移動・回転・拡縮ギズモで変形できます。W / E / Rでギズモを切り替え、Escでドラッグ中の変更を破棄します。

階層から、オブジェクトを追加・複製・削除できます。複製と削除は子孫も含みます。インスペクターで親を変えるとローカル座標が保たれます。有効なゲームカメラを含む枝は削除できません。Ctrl+Zで元に戻し、Ctrl+Shift+ZまたはCtrl+Yでやり直します。

## タスク6〜8 — 素材、描画、ゲーム機能

- **素材**でGLB、PNG／JPEG、WAV／OGGを取り込みます。GLBは「配置」でシーンに追加できます。プロジェクトはブラウザに自動保存されます。別の端末へ移すときは素材付きZIPを使います。
- **インスペクター → コンポーネント設定**で設定例を追加し、JSONを編集して適用します。カメラの視野角、指向性ライトの影、マテリアルの色・テクスチャ、GLBのクリップを設定できます。素材IDは同じ欄の一覧に表示されます。
- **シーン追加**でタイトルや本編を分けられます。「開始に指定」したシーンから再生します。UIボタンやトリガーのアクションで別のシーンへ切り替えられます。

箱型の当たり判定は60Hzで更新し、ルートノードに設定します。衝突箱はワールド軸に沿った明示サイズを使います。 3Dビューではインスペクターの「当たり判定」で、非表示・選択中のみ・すべて表示を切り替えられます。緑はコライダー、橙はトリガーです。例えば移動する箱に、以下のコンポーネントを設定します。

```json
[
  {"type":"mesh","primitive":"box"},
  {"type":"keyboardMovement","speed":4},
  {"type":"collider","mode":"dynamic","size":[1,1,1]}
]
```

床や壁には `static`、アイテムには `trigger` を指定します。トリガーの `once: true` は最初の接触でオブジェクトを消します。アクションは `{"type":"score","amount":1}`、`{"type":"sound","assetId":"素材ID"}`、`{"type":"scene","sceneId":"シーンID","minimumScore":3}` が使えます。UIテキストの `{score}` は現在のシーンのスコアに置き換わります。動的箱は重力と接触を扱います。回転する剛体、反発、球形コライダーはこの実装の範囲外です。

ブラウザ版は [GitHub Pages](https://rain08080-0o0x.github.io/browser-engine/) から開けます。

## タスク9 — JavaScript

オブジェクトを選び、インスペクターの「ゲームスクリプト」で言語とコードを選び、「公開変数」に数値・文字列・真偽値を追加します。保存と再生で同じプロジェクトに含まれます。

```js
function onStart() {
  api.log(properties.message);
}

function onUpdate() {
  api.setMoveVelocity(api.isPressed("KeyD") ? 4 : 0, 0);
}
```

公開プロパティを `{"message":"開始"}` にすると、再生時にログへ表示されます。ほかに `onAction(uiNodeId)`、`onTriggerEnter(otherNodeId)`、`onDestroy()` が使えます。APIには `api.position`、`api.setText(nodeId, text)`、`api.playSound(assetId)`、`api.loadScene(sceneId)` があります。フレーム更新はWorkerが空いているときに送られます。`api.setMoveVelocity(x, z)` は、動的コライダーの水平速度を指定し、壁との衝突を反映します。各軸の指定範囲は -20〜20 です。ゲームUIのボタンなどから速度を設定でき、停止するときは両方を0にします。`api.move(x, y, z)` は座標を直接変更します。

スクリプトはQuickJS WASM内で実行し、Workerとの間でデータだけを渡します。スクリプトからDOM・ネットワーク・ファイルに直接アクセスするAPIはありません。例外や時間制限を超えたスクリプトは停止し、エディタにエラーを表示します。

## Windows・Androidへの出力

[エディタ](https://rain08080-0o0x.github.io/browser-engine/)の「出力先」で「Windows ZIP」か「Android APK」を選び、「ビルド」を押します。作成後に「ZIPを保存」または「APKを保存」を押します。

- **Windows ZIP** をすべて展開し、直下の `BrowserEngineDemo.exe` を開きます。実行環境は `runtime`、ライセンスは `licenses` に入っています。
- **Android APK** をAndroid 7.0以降の端末で開き、必要に応じてダウンロード元アプリからのインストールを許可します。移動用の画面スティックはWASD、ジャンプとダッシュはSpaceと左Shiftとしてスクリプトに渡ります。ボタンの動作はゲーム側の実装に従います。
- Android版は試遊用の共通アプリIDを使います。別ゲームも同じアプリとして扱われるため、1本ずつインストールしてください。APKの署名鍵はビルドしたブラウザに保存されます。同じブラウザデータで再ビルドすれば上書き更新できます。鍵が変わった場合は旧APKのアプリをアンインストールするとインストールできます。

GitHub Actionsがテンプレートを作り、GitHub Pagesで配信します。プロジェクトと素材の結合、APKの署名はブラウザ内で行います。出力対象はビルドボタンを押した時点の内容です。

ローカルでWindows出力経路を検証する場合は `npm run build`、`node scripts/package-win.mjs --template`、`node scripts/publish-template.mjs` の順に実行し、`npx vite preview` で配信します。

## タスク11・12 — サンプルと検証

「サンプルを開く」から『島のビーコン』を制作・再生できます。遊び方、編集、Windows配布手順は [サンプルガイド](docs/island-beacon.md)、残っている受入検証と改善項目は [残タスク](docs/backlog.md) を参照してください。

現在の機能と制作例は [作れるゲーム一覧](docs/game-capabilities.md) を参照してください。

階層パネルは縦横にスクロールでき、親行の矢印で子を開閉できます。カメラを選ぶと描画範囲を線で確認できます。インスペクターの「選択カメラの範囲」で表示を切り替えます。「ゲームUIをプレビュー」がオンなら、設定を適用した時点でテキスト・ボタン・画像がシーンビューに表示されます。プレビュー中のボタンにはゲーム内アクションは発生しません。

C++・C#の互換WebAssemblyと公開変数の使い方は [スクリプトガイド](docs/wasm-scripts.md) を参照してください。

ヒエラルキーの行をドラッグし、別の行の上端／下端へ落とすとその前後に並びます。行の中央に落とすとその子になり、「ルートに移動」に落とすと最上位へ戻ります。親を変更したときのローカル座標の扱いはインスペクターで親を変える場合と同じです。

ゲームスクリプトからUIを作る場合は `api.addUi(id, kind, text, left, top, assetId?)` を使います。位置は左・上からの百分率で、種類は `text`・`button`・`image` です。ボタンは `onAction(id)` を呼び、`api.setText(id, text)` で表示を更新できます。`api.setEnabled(nodeId, false)` で対応する3Dノードと当たり判定を無効にできます。

### 別オブジェクトの座標を操作する

対象を選び、インスペクター上部の「オブジェクトID」をコピーして、呼び出し元の公開変数（文字列）に `targetId` として設定します。

```js
function onStart() {
  const id = properties.targetId;
  const position = api.getPosition(id);
  if (position === null) return;
  api.setPosition(id, position[0], position[1] + 1, position[2]);
}
```

`getPosition` はコールバック開始時点の `[x, y, z]` のコピーを返します。`setPosition` は指定座標へ、`moveObject(id, dx, dy, dz)` は現在の位置から指定した差分だけ移動します。書き込みはコールバック後に適用され、同じコールバック内で読み直しても値は変わりません。

対象は現在のシーンのIDで、座標はインスペクターのTransformと同じローカル座標です。親がない場合はワールド座標と同じです。存在しないIDの読み取りは `null`、書き込みは無視します。直接座標を書き換えるAPIなので、移動経路の衝突判定は行いません。再生を停止すると編集時の座標へ戻ります。

### 再生中にオブジェクトを生成・削除する

シーン内でひな形にするオブジェクトを作り、インスペクターの「オブジェクトID」をコピーします。生成する側の公開変数 `templateId` にそのIDを入れます。

```js
let createdId;

function onStart() {
  createdId = api.spawn(properties.templateId, {
    position: [0, 1, 3],
    rotation: [0, 90, 0],
    scale: [1, 1, 1],
  });
}

function onUpdate() {
  if (createdId && api.isPressed("KeyX")) {
    api.destroy(createdId);
    createdId = null;
  }
}
```

`spawn` はひな形とその子を複製し、指定したTransformを複製のルートに適用します。回転は度数。子は元のローカル座標を引き継ぎます。ひな形は現在のシーンに保存されているオブジェクトで、カメラ・UI・音声コンポーネントを含められません。戻り値は生成予定のIDです。生成・削除はコールバック終了後に適用され、生成失敗はスクリプトログで確認できます。

生成された側の「ゲームスクリプト」では、`onSpawn(id)` に初期化を書けます。その後、通常の `onStart()` も呼ばれます。`api.objectId` で自分のIDを読めます。`api.destroy(id)` は子も削除し、引数を省くと自分を削除します。使用中のカメラを含むオブジェクトは削除できません。

```js
function onDestroy(id) {
  // 明示的な削除なら、最後の位置にエフェクト用の複製を生成できる。
  api.spawn(properties.effectTemplateId, {
    position: api.position,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  });
}
```

`onDestroy(id)` では削除時点の位置を読めます。上の位置はローカル座標なので、エフェクト例は親がないオブジェクト向けです。再生停止・シーン切替時にも破棄処理は呼ばれますが、終了するシーンに生成や位置変更は反映されません。再生中の生成・削除は編集データに保存されません。

### ジャンプと接地判定

プレイヤーには `mode: "dynamic"` のコライダー、床には `mode: "static"` のコライダーを設定します。床の高さは自由です。公開変数に数値 `jumpHeight` を追加します。

```js
let wasSpacePressed = false;

function onUpdate() {
  const space = api.isPressed("Space");
  const height = Math.max(0, Math.min(100, properties.jumpHeight ?? 0));
  if (space && !wasSpacePressed && height > 0) api.jump(height);
  wasSpacePressed = space;
}
```

`api.jump(height)` は接地している場合に、その地点から指定の高さを目標に跳びます。床と天井にはエンジンの当たり判定が働き、空中での呼び出しは無視されます。`api.isGrounded()` で現在のコールバック開始時の接地状態を確認できます。水平移動は別に `api.setMoveVelocity(vx, vz)` で設定します（各軸は±20まで）。

### コライダーのサイズを拡縮・公開変数から設定する

コライダー付きのオブジェクトを選び、「コンポーネント設定」→「コライダーのサイズ」で参照元を選びます。

- **固定値**ではXYZに入力した幅を使います。既存のプロジェクトはこの設定のまま動きます。
- **Transformの拡縮**では、TransformのXYZスケールをそのまま箱型コライダーの全幅として使います。モデルの境界サイズとの掛け算は行いません。
- **公開変数（Vector3）**では、同じオブジェクトの「ゲームスクリプト」→「公開変数」で作成して適用したVector3を選びます。サイズに使うXYZはすべて正の値が必要です。

Vector3はJavaScriptで `properties.hitbox` または `const [x, y, z] = properties.hitbox;` のように読み取れます。配列は読み取り専用です。

### スマホで編集する

画面上部の **階層** と **設定** でヒエラルキーとインスペクターを開けます。3Dビューでオブジェクトをタップして選び、**移動／回転／拡縮**を切り替えて、表示された矢印・リング・ハンドルを指でドラッグします。指を離すと確定し、Undoで戻せます。

ギズモ以外を1本指でドラッグすると視点が回り込みます。**手のひら**を選ぶと1本指で平行移動します。2本指のドラッグは平行移動、ピンチは拡大／縮小です。**フォーカス**で選択中のオブジェクトに寄れます。座標を正確に指定するには、**設定 → Transform** の数値をタップして入力します。親子関係は手順が短い「親オブジェクト」の選択欄から変更できます。

JavaScriptは「ゲームスクリプト」から「コードを開く」で編集します。スマホでは全画面で入力できます。「入力を反映」でインスペクターに戻り、「スクリプトを適用」でプロジェクトに保存します。


### Prefab

1. ヒエラルキーでオブジェクトを選び、「素材 → 選択をPrefabとして登録」を押します。子階層も登録され、元のオブジェクトが最初のインスタンスになります。
2. 素材のPrefab一覧から「配置」を押します。ルートか、選択した通常オブジェクトの下に配置できます。
3. 「Prefabを編集」で定義を更新すると、同じPrefabの全配置に反映されます。インスペクターで個別に変えた値は上書きとして表示され、項目単位で戻せます。配置ルートのTransformは上書きの一括リセット後も保たれます。
4. 配置したインスタンスの子階層を独立して編集する場合は「リンクを解除」を使います。その場にあるオブジェクトと参照IDは維持されます。

スクリプトの公開変数を「オブジェクト参照」にすると、Prefab内の対象を選べます。実行中は対応する配置のオブジェクトIDとして取得できます。編集用のプロジェクトZIPには定義と上書きが含まれ、ゲームのWindows ZIP・Android APKには展開済みの配置が含まれます。
