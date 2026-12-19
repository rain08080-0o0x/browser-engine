# ゲームスクリプトと公開変数

オブジェクトのインスペクターで「ゲームスクリプト」を開きます。JavaScript、C++、C#を選び、「コードを開く」から直接入力できます。

`api.`、`engine::`、`Engine.` などを入力すると、言語に対応するAPI候補が表示されます。公開変数名、入力アクション、イベント名も補完できます。C++では `#include <` から標準ヘッダーを選べます。候補は上下キーで選び、Enter・Tabまたはタップで挿入します。Ctrl+Spaceか「補完候補」で手動でも開けます。

速度など編集時に変えたい値は「公開変数」に名前、型、値を追加します。数値、文字列、真偽値、Vector3（XYZ）を保存でき、同じスクリプトを使うオブジェクトごとに異なる値を設定できます。JavaScriptでは `properties.speed`、C++では `engine::number("speed", 3)`、C#では `Engine.Number("speed", 3)` のように読みます。タイマーや途中経過など実行中の状態はコード内の変数で管理します。

## サイト内でC++を書く

1. 「C++」を選び、「コードを開く」を押します。
2. コードを書いて「入力を反映」で閉じ、「再生」または「ビルド」を押します。自動適用を無効にしている場合は、先に「スクリプトを適用」を押します。
3. コンパイルエラーには `Script.cpp:行:列` が表示されます。対象のシーン名とオブジェクト名を確認して修正します。

```cpp
void onStart() {
  engine::log("C++ で開始");
}

void onUpdate(double seconds) {
  if (engine::isPressed("KeyD")) {
    engine::move(engine::number("speed", 3.0) * seconds, 0, 0);
  }
}
```

`browser_engine.hpp` は自動で読み込まれます。使える関数は `engine::log`、`engine::move`、`engine::setMoveVelocity`、`engine::number`、`engine::isPressed` などです。最初のコンパイルでは約28 MiBのコンパイラ関連ファイルを取得します。コードはブラウザ内でコンパイルされ、サーバーに送信されません。Windows ZIPとAndroid APKには実行用モジュールが入ります。

C++20の単一ソースで、Clang付属のヘッダーに加えて libc++ と wasi-libc のヘッダーを使えます。奈落塔のプロトタイプで使われている標準ヘッダーは `<algorithm>`、`<cctype>`、`<cmath>`、`<cstdint>`、`<cstdio>`、`<cstdlib>`、`<cstring>`、`<map>`、`<queue>`、`<set>`、`<sstream>`、`<string>`、`<vector>` です。これらに加えて共有コードの `<unordered_map>`、`<unordered_set>`、`<fstream>` などもコンパイルを確認しています。[奈落塔の確認対象](https://github.com/rain08080-0o0x/SurvivalRoguelike/tree/c0cd1eaf922bbe13566d147dbe2b0d3b511509f0/DX22_Project)

```cpp
#include <map>
#include <string>

std::map<std::string, int> crystalsByArea;

void onStart() {
  ++crystalsByArea["entrance"];
  auto message = "Crystals: " + std::to_string(crystalsByArea.at("entrance"));
  engine::log(message.c_str());
}
```

グローバル変数のコンストラクタはスクリプトの初期化時に1回実行されます。`engine::` のゲーム操作は `onStart` などのイベント内で呼びます。標準出力と標準エラー出力はエディタのConsoleへ届きます。例外とRTTIは対象外で、`<fstream>` から端末のファイルを開くことはできません。

### 外部ヘッダーを使う場合

エディタのC++コンパイラは入力欄の1ファイルを使います。自作の小さなヘッダーや移植可能なヘッダーオンリーライブラリは、ライセンスに従い、必要な定義をスクリプトにまとめて使えます。複数の `.hpp` / `.cpp` を使うライブラリには、外部で `wasm32-wasi` 向けに依存関係を含めてビルドし、下記ABIに合わせる方法があります。コンパイル済みモジュールは `kind: "wasm"` の素材とC++スクリプトの `assetId` を関連付けたプロジェクトZIPで読み込めます。既存のABI互換Wasmを使うプロジェクトも再生できます。

Windows SDK、DirectX、ImGuiのWin32／DX11バックエンド、Windows用の `.lib` はブラウザ向けにそのままリンクできません。奈落塔の移植時は、ゲームのルールやデータ処理を流用し、描画・入力・ファイル操作はブラウザ向けに組み直します。

## サイト内でC#を書く

1. 言語で「C#」を選び、「コードを開く」を押します。
2. コードを反映して「再生」または「ビルド」を押します。自動適用を無効にしている場合は「スクリプトを適用」を先に押します。
3. 構文エラーや未対応の構文は `Script.cs:行:列` とともに表示されます。

```csharp
public class Player
{
    private double speed;

    public void OnStart()
    {
        speed = Engine.Number("speed", 4);
        Engine.Log("C# で開始");
    }

    public void OnUpdate(double deltaTime)
    {
        var move = Engine.Input.Axis("Move");
        Engine.SetMoveVelocity(move[0] * speed, move[1] * speed);

        if (Engine.Input.JustPressed("Jump"))
        {
            Engine.Jump(0.8);
        }
    }

    public void OnTriggerEnter(string otherId)
    {
        Engine.Log($"接触 {otherId}");
    }
}
```

この例は、移動方式を「スクリプト」に設定したキャラクターコントローラーに付けます。イベントを1つのクラスにまとめるか、クラスを省いてイベント関数を直接書けます。`OnAction(string actionId)`、`OnSpawn(string objectId)`、`OnDestroy(string objectId)` も使えます。

公開変数は `Engine.Number`、`Engine.Text`、`Engine.Boolean`、`Engine.Vector` から読みます。`Engine.Input.Pressed`、`JustPressed`、`JustReleased`、`Axis` で入力を取得できます。オブジェクト操作は `Engine.GetPosition`、`Engine.SetPosition`、`Engine.Destroy` などを使います。`Engine.Spawn("template", Engine.Transform(new[] { 0.0, 1.0, 0.0 }))` でTransformを指定できます。

ゲーム用のC#サブセットです。基本型、変数、フィールド、関数、条件分岐、ループ、一次元配列、基本的な文字列補間と一部の `Math` 関数に対応します。数値計算にはJavaScriptの数値を使うため、整数除算など.NETとは異なる結果になる場合があります。.NETの標準ライブラリ全体、NuGet、Unity API、継承、ジェネリック、async、完全な静的型検査は対象外です。

変換はブラウザ内で行われます。編集用のプロジェクトZIPにはC#ソースが残り、Windows ZIPとAndroid APKには変換済みの実行コードが入ります。既存プロジェクトのコンパイル済み素材も再生できます。編集に移るにはそのスクリプトの「コード編集に切り替える」を使います。

## アニメーションと当たり判定

「戦闘サンプル」のプレイヤーに、敵を含む戦闘処理をまとめています。HPはゲーム側の変数で管理し、ゲームUIの `meter` を `setUiValue(id, 0〜1)` で更新します。ゲージの初期値はインスペクターで変更できます。

JavaScriptの `api.cameraMove(side, forward)` とC#の `Engine.CameraMove(side, forward)` は、画面右・奥に対する入力をワールド座標の `[x, z]` に変換します。カメラの上下角度は水平移動に影響せず、変換した成分は移動方向やキャラクターの向きに使えます。

- `api.playAnimation(id, clip, loop = false, speed = 1)` は、対象のGLBに含まれるクリップを再生します。再生中の同じクリップを同じ設定で指定しても先頭に戻りません。自然終了時は対象自身の `onAnimationEnd(clip)` が呼ばれます。`api.stopAnimation(id)` で停止できます。
- `api.raycast(requestId, origin, direction, distance, filter = 'all')` は、ワールド座標からレイを飛ばし、最初に当たった形状を返します。方向は正規化されます。`api.overlapSphere(requestId, center, radius, filter = 'all')` は球と重なる形状を、中心が近い順に最大16件返します。
- `filter` は `all`、`actors`、`solids` から選びます。`actors` は動的箱とキャラクター、`solids` は静的箱です。呼び出し元自身、無効なオブジェクト、トリガーは除外されます。対象は、箱コライダーとキャラクターのカプセルです。
- 結果は `onQueryResult(requestId)` に届きます。その中で `api.queryHitCount()`、`api.queryHitId(i)`、`api.queryHitDistance(i)`、`api.queryHitPoint(i)`、`api.queryHitNormal(i)` を使います。球の距離は対象の中心までの距離です。位置と法線を返すのはレイだけです。

```js
function onAnimationEnd(clip) {
  if (clip === 'Attack') api.raycast('attack', api.position, [0, 0, 1], 2);
}

function onQueryResult(requestId) {
  if (requestId === 'attack' && api.queryHitCount() > 0) api.log(api.queryHitId(0));
}
```

C#では `Engine.PlayAnimation`、`Engine.Raycast`、`OnAnimationEnd(string clip)`、`OnQueryResult(string requestId)` のように使います。C++では `engine::playAnimation`、`engine::raycast`、`engine::overlapSphere` を使います。座標はXYZの各成分を渡し、フィルターは `engine::QueryFilter::Actors` などで指定します。C++のイベントは引数なしで宣言し、クリップ名やリクエストIDは `engine::abi::event_text` で取得します。

## プレイヤーのセーブデータ

`api.saveData(key, text)` で文字列を保存し、`api.loadData(key)` で読み、`api.deleteData(key)` で削除します。オブジェクトを保存する場合は `JSON.stringify` で文字列にします。結果は `onSaveResult(key)` に届き、`api.saveStatus()` が `saved`、`loaded`、`missing`、`deleted`、`error` のいずれかを返します。`loaded` のときは `api.saveValue()` で値を取得できます。

保存先は実行環境のIndexedDBです。エディタ再生と出力したゲームは別々の領域を使い、同じプロジェクトのシーン間や次回起動時に値を引き継ぎます。1プロジェクト最大32件、1件4,096バイト、全体で約32 KiBです。戦闘サンプルは勝利数を保存します。C#の `Engine.SaveData` やC++の `engine::saveData` からも使えます。

## Wasm ABI

- モジュールの上限は4 MiB。ゲストがメモリを使う場合、`env.memory` をインポートします。最初は2ページ、最大64ページです。WASI Preview 1の実行環境は引数と環境変数が空で、標準入力はEOF、ファイル用のディレクトリとネットワーク接続は提供しません。
- `main` のないモジュールを使います。`__wasm_call_ctors` をエクスポートした場合、エンジンがライフサイクル開始前に一度呼び出します。
- `onSpawn()`、`onStart()`、`onUpdate(f64 seconds)`、`onTriggerEnter()`、`onAction()`、`onDestroy()`、`onAnimationEnd()`、`onQueryResult()`、`onSaveResult()` のうち使う関数を同名でエクスポートします。文字列引数は `event_text` で取得します。
- 以下のホスト関数は `engine` モジュールからインポートします。ポインターと長さは `i32`、文字列はUTF-8です。

| 関数 | 引数と結果 |
|---|---|
| `jump` | `(f64 height)`。動的コライダーが接地中にジャンプ。高さは0より大きく100以下。 |
| `is_grounded` | `() -> i32`。接地中なら1、それ以外は0。 |
| `set_move_velocity` | `(f64 x, f64 z)`。動的コライダーを使う水平速度。各軸 ±20 以内。 |
| `move` | `(f64 x, f64 y, f64 z)`。相対移動 |
| `log`、`play_sound`、`load_scene` | `(i32 ptr, i32 len)`。文字列、素材ID、シーンID |
| `set_text` | `(i32 idPtr, i32 idLen, i32 textPtr, i32 textLen)` |
| `object_id` | `(i32 outPtr, i32 capacity) -> i32`。自分のIDを書き出す。 |
| `spawn` | `(i32 templatePtr, i32 templateLen, f64 px, f64 py, f64 pz, f64 rx, f64 ry, f64 rz, f64 sx, f64 sy, f64 sz, i32 outPtr, i32 capacity) -> i32`。生成予定のIDを書き出す。Transformは位置・回転（度）・拡縮の順。 |
| `destroy` | `(i32 idPtr, i32 idLen)`。IDのオブジェクトを削除。長さ0なら自身を削除。 |
| `object_position` | `(i32 idPtr, i32 idLen, i32 axis) -> f64`。現在のシーンのローカル座標。対象や軸が不正な場合はNaN。 |
| `set_object_position`、`move_object` | `(i32 idPtr, i32 idLen, f64 x, f64 y, f64 z)`。対象のローカル座標を設定、または指定量を加算。 |
| `position` | `(i32 axis) -> f64`。0、1、2でXYZ |
| `is_pressed` | `(i32 ptr, i32 len) -> i32`。例 `KeyW` |
| `property_number` | `(i32 ptr, i32 len, f64 fallback) -> f64` |
| `property_vector` | `(i32 ptr, i32 len, i32 axis, f64 fallback) -> f64`。軸0、1、2でXYZ。 |
| `property_bool` | `(i32 ptr, i32 len, i32 fallback) -> i32` |
| `property_text` | `(i32 namePtr, i32 nameLen, i32 outPtr, i32 capacity) -> i32` |
| `event_text` | `(i32 outPtr, i32 capacity) -> i32` |

文字列出力は書いたバイト数を返し、領域が足りない場合は必要バイト数を負で返します。終端NULは含みません。モジュールはWorkerで実行され、処理が時間制限を超えると停止します。
