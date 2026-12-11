# ゲームスクリプトと公開変数

オブジェクトのインスペクターで「ゲームスクリプト」を開き、JavaScript、C++、C#から選びます。JavaScriptは直接入力できます。C++とC#の選択肢は、以下のABIに合う単体のコンパイル済み `.wasm` を使います。「素材を追加」で読み込み、スクリプト欄でその素材を選んで適用します。

速度など編集時に変えたい値は「公開変数」に名前、型、値を追加します。数値、文字列、真偽値、Vector3（XYZ）を保存でき、同じスクリプトを使うオブジェクトごとに異なる値を設定できます。JavaScriptでは `properties.speed` のように読み、Wasmでは下記APIを使います。タイマーや途中経過など実行中の状態はコード内の変数で管理します。

## C++のビルド例

```sh
clang++ --target=wasm32-unknown-unknown -Oz -nostdlib \
  -Wl,--no-entry -Wl,--import-memory -Wl,--initial-memory=131072 -Wl,--max-memory=4194304 \
  -o wasmdemo.wasm examples/wasm-script.cpp
```

LLVMのClangとwasm-ldが必要です。コンパイル済みの例もダウンロードできます。[wasmdemo.wasm](https://rain08080-0o0x.github.io/browser-engine/examples/wasmdemo.wasm)取り込んだモジュールの公開変数に数値の `speed` と文字列の `message` を設定すると、再生時にメッセージをログに出し、X方向へ移動します。

C#の選択肢でも同じWasm ABIを使います。C#ツールチェーンがこのABIの単体モジュールを出力できる場合に読み込めます。通常の .NET ブラウザ出力、DLL、UnityのC#スクリプトはこの形式と異なります。.NETランタイム一式を読み込む機能と `.cs`／`.cpp` の自動コンパイルは未実装です。

## Wasm ABI

- モジュールの上限は4 MiB。ゲストがメモリを使う場合、`env.memory` をインポートします。最初は2ページ、最大64ページです。独自メモリとWASIのインポートは使えません。
- `onSpawn()`、`onStart()`、`onUpdate(f64 seconds)`、`onTriggerEnter()`、`onAction()`、`onDestroy()` のうち使う関数を同名でエクスポートします。トリガーの相手IDとUIのアクションIDは `event_text` で取得します。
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
