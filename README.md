# TurnixVariaTensor — Node-Based Plain-Text Tensor Builder

**[English](#en) · [日本語](#jp) · [繁體中文（香港）](#hk)**

**[▶ Live Demo / ライブデモ / 線上示範](https://cchikachika.github.io/TurnixVariaTensor/)** · **[⬇ Download / ダウンロード / 下載](https://github.com/cchikachika/TurnixVariaTensor/releases/latest)**

![TurnixVariaTensor overview](docs/screenshots/01_overview.png)

> [!WARNING]
> **This is a vibe-coded project.** It was built through AI-assisted "vibe coding" and is provided **AS IS, WITHOUT WARRANTY OF ANY KIND**, express or implied — including but not limited to merchantability, fitness for a particular purpose, and non-infringement. Use it at your own risk; the authors are not liable for any data loss, damage, or other consequences arising from its use. Keep your own backups of important `.txt` files.
>
> **本プロジェクトはバイブコーディング（AI支援による雰囲気駆動開発）で作られたものです。** 明示・黙示を問わず**一切の保証なし（現状有姿）**で提供されます。使用は自己責任でお願いします。データ損失その他いかなる損害についても作者は責任を負いません。重要な `.txt` ファイルは必ずご自身でバックアップしてください。
>
> **本項目屬「Vibe Coding」（AI 輔助隨感編程）作品。** 本軟件按「現狀」提供，**不附帶任何明示或隱含保證**。使用風險概由用戶自行承擔；如因使用本軟件引致任何資料遺失、損毀或其他後果，作者概不負責。請自行備份重要的 `.txt` 檔案。

---

<a id="en"></a>

## English

**TurnixVariaTensor** is a standalone, zero-bloat, 100% offline node-based GUI for building, filtering, combining, and streaming multi-dimensional plain-text combinations and lists. The entire application compiles into a **single self-contained HTML file** (`TurnixVariaTensor.html`) with WebGPU acceleration, plain-text `.txt` storage, isolated multi-workspace management, and built-in version history.

### Highlights

- **Single-File Offline Release**: Distributed as one standalone `TurnixVariaTensor.html` file (~358 KB). No installation, no server, no build runtime required to use, no external libraries or icon packs (100% inline SVG), no telemetry, no ads, and strictly **zero UI animation**.
- **WebGPU Canvas + Crisp Vector Text**: Hardware-accelerated node graph rendering (with automatic `Canvas2D Fallback`) paired with a synchronized vector `<svg>` text overlay that stays razor-sharp at any zoom level, automatic node collision avoidance, and shortest-path wire routing.
- **High-DPI & CJK Ready**: Optimized for `1080p`, `1440p`, and `2160p` (4K) displays. Click the `DPR` badge in the bottom status bar to cycle UI scaling (`1.0x` · `1.25x` · `1.5x` · `1.75x` · `2.0x`), alongside live `FPS` telemetry and automatic `Noto CJK HK` / `Noto CJK JP` font selection for Chinese and Japanese environments.

### Quick Start (GitHub Release)

1. Try the **[Live Demo](https://cchikachika.github.io/TurnixVariaTensor/)** in your browser, or download **`TurnixVariaTensor.html`** from the **Releases** page.
2. Open `TurnixVariaTensor.html` directly in any modern browser (Chromium-based browsers recommended for full WebGPU and local `Disk Folder` access).
3. Drag nodes from the left **Node `.txt` Tree** onto the canvas (or press `N` to create a node), drag from a node's outer border rim to another node to connect wires, and **double-click** any node to inspect and toggle entries.

### Usage at a Glance

**1. Workspace overview** — Left: plain-text `.txt` node tree grouped by folder. Center: node canvas. Wire `node L` + `node R` into `node LR` to get a 2D matrix; wire `node A` + `node B` + `node C` into `node ABC` to get a 3D tensor. Use the small arrows on a node's edge to page through slices.

![Workspace overview](docs/screenshots/01_overview.png)

**2. Inspect & toggle a 2D node** — Double-click `node LR`. The right panel lists every combination; click the green/red switch to turn an entry ON (`1`) or OFF (`0`). The summary shows `4 / 9 active`.

![Inspect & toggle a 2D node](docs/screenshots/02_tensor_2d.png)

**3. Inspect a 3D node** — Double-click `node ABC` to see all `3×3×3 = 27` combinations, its three inputs (drag the `⠿` handles to reorder), and bulk `All ON` / `All OFF` / `Invert`.

![Inspect a 3D node](docs/screenshots/03_tensor_3d.png)

**4. Right-click context menu** — Copy / Cut / Paste / Duplicate, switch to **Superposition Mode**, toggle **Plain View**, open the content panel (docked or full screen), copy active strings, or **Export Active Item to txt**.

![Right-click context menu](docs/screenshots/04_context_menu.png)

**5. Plain View** — Enable **Plain View for Node** to lay out every slice of a 2D/3D node directly on the canvas (here a `3×3` grid for `node ABC`).

![Plain View](docs/screenshots/05_plain_view.png)

**6. Full screen content panel** — Click the expand button in the panel header (or use the context menu) for a roomy full-screen editor. Press `Esc` to dock it back.

![Full screen content panel](docs/screenshots/06_fullscreen_panel.png)

**7. Tensor Grid (2D)** — Switch to the **Tensor Grid** tab to see a 2D node as a real matrix table (rows = `node R`, columns = `node L`); OFF entries are left blank.

![Tensor Grid (2D)](docs/screenshots/08_tensor_grid_2d.png)

**8. Tensor Grid (3D)** — For a 3D node, use the **C Page** buttons (`C1` / `C2` / `C3`) to step through each slice of the cube as a matrix table.

![Tensor Grid (3D)](docs/screenshots/09_tensor_grid_3d.png)

**9. Version history** — Type a note in **Change log...** and click **New Version** (bottom-left). Open **Versions** to review line-by-line changes and click **Use Selected Version** to restore.

![Version history](docs/screenshots/07_version_history.png)

### Core Features

#### 1. Dual Node Modes: Tensor (`⊗`) & Superposition (`⊕`)
- **Tensor Mode (`⊗`)**: Connects up to **3** input nodes (`Dim 1 × Dim 2 × Dim 3`) using a configurable **Join Sep** (`""`, space, `_`, `-`, `/`, `, `, or any custom string) to generate `1D` lists, `2D` paged matrices (horizontal `B` page arrows), or `3D` paged tensors (horizontal `B` + vertical `C` page arrows). Enable **`Plain View for Node`** from the right-click menu to display `1–3` horizontal slices (2D) or up to a `3×3` grid (3D) directly on the canvas without empty padding slots.
- **Superposition Mode (`⊕`)**: Joins **2 or more** input nodes (`2, 3, 4, 5+` unbounded inputs) sequentially into a flat `1D` list without Cartesian multiplication. Switch modes anytime in the `+ New Node` dialog, right-click context menu (`Superposition Mode`), or the Right Panel `Mode` toggle.

#### 2. Node Content Panel & Full Screen View
- **Double-click** any node (or right-click → `Open Content Panel` / `Open Content Panel Full Screen`) to inspect its contents; click the expand button in the panel header to toggle **Full Screen** (`Esc` to return to docked layout).
- Toggle individual rows between `1` (ON) and `0` (OFF), view total line counts, filter entries in real time, range-select with `Shift+Click`, apply bulk **`All ON` / `All OFF` / `Invert`**, and **batch-append** multiple items at once by separating text with `Tab` (or pasting multi-line text).
- Drag connected input rows inside the panel to reorder dimensions or superposition join order on the fly, and switch between **`List (0/1)`**, **`Tensor Grid`**, and **`Raw .txt`** tabs.
- Every node is tracked by an immutable **Unique ID** (`nd_...`), allowing safe duplication (`Duplicate` / `Ctrl+D`) even when nodes share identical display names. Node and folder names are strictly clamped under 128 characters (`127` max) for cross-platform OS filesystem safety.

#### 3. Unbounded Procedural Engine & Streaming Export
- **Procedural Virtual Evaluation**: Evaluates multi-million-row tensors (e.g. `4096 × 4096 = 16,777,216`+ rows and chained downstream nodes) procedurally in constant memory without freezing the UI.
- **Zero Export Upper Bound**: Streams UTF-8 chunks directly to disk with no row or file-size cap:
  - **`Export .txt`** (top bar) / **`Download .txt`** (`Raw .txt` tab): Exports full node `.txt` files with `@metadata` headers and complete `1`/`0` TSV rows.
  - **`Export Active Item to txt`** (right-click menu): Streams only active (`1`) items separated by newline (`\n`), with no metadata or state column.
  - **`Copy Active Tensor Strings`** (right-click menu): Copies active strings directly to the clipboard.

#### 4. Isolated Workspaces, Disk Folder Sync & Built-In Version History
- **Multi-Workspace Switcher**: Workspaces persist automatically in browser `IndexedDB`. Use the top-left workspace selector to create isolated browser workspaces (`+ New Workspace…`) or click **`Disk Folder`** to mount a local directory of `.txt` files as its own separate switchable workspace. An unsaved-changes guard warns before closing the tab if changes have not yet been saved as a version.
- **Plain-Language Version History**: Save snapshots of all `.txt` node files from the bottom-left bar by entering a **`Change log...`** note and clicking **`New Version`**. Open **`Versions`** in the top toolbar to inspect line-by-line plain-text diffs (`Current Changes`) and restore any snapshot via **`Use Selected Version`**.

### Plain-Text `.txt` Node File Format

Each node is stored as an individual UTF-8 `.txt` file (`<sanitized_name>__<id>.txt`). Metadata lines start with `@key<TAB>value` above `---`, followed by 2-column TSV (`1` = ON, `0` = OFF):

```text
# TensorBuilder Node Plain-Text Format v1
@id	nd_a1b2c3d4
@name	Prompt Prefix
@folder	lighting
@canvas	1
@pos	120,180
@inputs	nd_11223344,nd_55667788,-
@join	, 
@rot	-0.620,0.380,0.000
@page	0,0
---
1	cinematic rim light
1	soft volumetric fog
0	harsh midday sun
```

*(Nodes in Superposition Mode include `@mode	superposition` and accept an arbitrary comma-separated list of input IDs in `@inputs`.)*

### Controls & Shortcuts

| Action | Control / Shortcut |
| :--- | :--- |
| Pan canvas | Middle-mouse drag or drag empty canvas |
| Zoom canvas | Mouse wheel |
| Move node | Drag node title bar or center body |
| Connect / disconnect wire | Drag from a node's outer rim to another node |
| Switch 2D / 3D tensor pages | Click the `◀` `▶` (`B`) and `▲` `▼` (`C`) arrows around the node |
| Open Node Content Panel | Double-click node |
| Open Context Menu | Right-click node or canvas |
| Full Screen Right Panel | Panel header Full Screen button or context menu (`Esc` to exit) |
| New Node / Fit View / Toggle Grid | `N` / `F` / `G` |
| Copy / Cut / Paste / Duplicate | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Ctrl+D` |
| Delete selected node from canvas | `Delete` (`Backspace` is intentionally disabled to prevent accidental deletion) |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Y` |

### Build from Source

Requires **Node.js 18+** only (`0` npm packages):

```bash
node build.mjs
# Outputs: dist/TurnixVariaTensor.html (+ docs/app/index.html for the live demo)
```

### Fonts

TurnixVariaTensor does **not** bundle, embed, or download any font files. It only requests the following fonts by name and uses them if they are already installed on your system; otherwise your system's default fonts are used:

- **Noto Sans CJK HK / JP** — SIL Open Font License 1.1 (Noto is a trademark of Google LLC)
- **Inter** — SIL Open Font License 1.1
- **JetBrains Mono** — SIL Open Font License 1.1

License text: [SIL Open Font License 1.1](https://openfontlicense.org/)

### Disclaimer

**Vibe-coded project — NO WARRANTY.** This software is provided "AS IS", without warranty of any kind. Use at your own risk.

---

<a id="jp"></a>

## 日本語

**TurnixVariaTensor** は、多次元のプレーンテキスト組み合わせ（テンソル積）およびリスト結合（重ね合わせ）をノードベースで構築・フィルタリング・ストリーミング出力できる、**完全オフライン・単一HTMLファイル**（`TurnixVariaTensor.html`）のGUIアプリケーションです。WebGPU描画、プレーンテキスト（`.txt`）による個別ノード保存、独立ワークスペース切り替え、内蔵バージョン履歴を備えています。

### 主な特徴

- **単一HTMLファイル・ゼロブロート設計**: アプリ全体が1つの `TurnixVariaTensor.html`（約358 KB）にコンパイルされています。インストール不要、サーバー不要、外部ライブラリ・外部アイコン一切不使用（100%インラインSVG）、テレメトリー（通信）なし、広告なし、そして**UIアニメーション完全ゼロ**で軽快に動作します。
- **WebGPUキャンバス + 高精細ベクターテキスト**: WebGPUによる高速グラフ描画（非対応環境では自動的に `Canvas2D Fallback` へ切り替え）と、ズーム倍率を問わず常に鮮明な `<svg>` ベクターテキストレイヤーを同期描画。ノード生成・配置時の衝突回避エンジンおよび最短経路ワイヤー自動接続を搭載しています。
- **高DPIディスプレイ・日本語フォント最適化**: `1080p`・`1440p`・`2160p`（4K）解像度に最適化。下部ステータスバーの `DPR` ボタンをクリックしてUI表示倍率（`1.0x` · `1.25x` · `1.5x` · `1.75x` · `2.0x`）を即座に切り替え可能。リアルタイム `FPS` 表示に加え、日本語環境（言語設定および東京・大阪・福岡・沖縄・北海道などのタイムゾーン）を自動検出し `Noto CJK JP` フォントを適用します。

### クイックスタート（GitHub Release）

1. ブラウザーで **[ライブデモ](https://cchikachika.github.io/TurnixVariaTensor/)** を試すか、**Releases** ページから **`TurnixVariaTensor.html`** をダウンロードします。
2. モダンブラウザーで `TurnixVariaTensor.html` を直接開くだけで起動します（WebGPUおよびローカルの `Disk Folder` 連携には Chromium 系ブラウザーを推奨）。
3. 左側の **Node `.txt` Tree** からノードをキャンバスへドラッグ＆ドロップ（または `N` キーで新規作成）し、ノード外周リムをドラッグして他のノードへ接続、ノードを**ダブルクリック**すると右側の内容パネルが開きます。

### 使い方ガイド（スクリーンショット）

**1. ワークスペース全体** — 左：フォルダー別のプレーンテキスト `.txt` ノードツリー。中央：ノードキャンバス。`node L` と `node R` を `node LR` に接続すると2Dマトリクス、`node A`・`node B`・`node C` を `node ABC` に接続すると3Dテンソルになります。ノード端の小さな矢印でページ（スライス）を切り替えます。

![ワークスペース全体](docs/screenshots/01_overview.png)

**2. 2Dノードの確認と切り替え** — `node LR` をダブルクリック。右パネルに全組み合わせが並び、緑/赤のスイッチで ON（`1`）/ OFF（`0`）を切り替えます。概要に `4 / 9 active` と表示されます。

![2Dノードの確認と切り替え](docs/screenshots/02_tensor_2d.png)

**3. 3Dノードの確認** — `node ABC` をダブルクリックすると `3×3×3 = 27` 通りの組み合わせと3つの入力（`⠿` ハンドルをドラッグで並べ替え）が表示され、`All ON` / `All OFF` / `Invert` で一括操作できます。

![3Dノードの確認](docs/screenshots/03_tensor_3d.png)

**4. 右クリックメニュー** — コピー / 切り取り / 貼り付け / 複製、**Superposition Mode** への切り替え、**Plain View** の切り替え、内容パネル（通常 / フルスクリーン）、有効文字列のコピー、**Export Active Item to txt** が使えます。

![右クリックメニュー](docs/screenshots/04_context_menu.png)

**5. Plain View（平面表示）** — **Plain View for Node** を有効にすると、2D/3Dノードの全スライスをキャンバス上に直接展開します（例：`node ABC` の `3×3` グリッド）。

![Plain View（平面表示）](docs/screenshots/05_plain_view.png)

**6. フルスクリーン内容パネル** — パネル右上の拡大ボタン（または右クリックメニュー）で広いフルスクリーン編集画面に切り替え。`Esc` で元に戻ります。

![フルスクリーン内容パネル](docs/screenshots/06_fullscreen_panel.png)

**7. Tensor Grid（2D）** — **Tensor Grid** タブに切り替えると、2Dノードを実際のマトリクス表（行＝`node R`、列＝`node L`）として表示します。OFF の項目は空欄になります。

![Tensor Grid（2D）](docs/screenshots/08_tensor_grid_2d.png)

**8. Tensor Grid（3D）** — 3Dノードでは **C Page** ボタン（`C1` / `C2` / `C3`）でキューブの各スライスをマトリクス表として切り替えて確認できます。

![Tensor Grid（3D）](docs/screenshots/09_tensor_grid_3d.png)

**9. バージョン履歴** — 左下の **Change log...** にメモを入力して **New Version** をクリック。**Versions** で行単位の変更を確認し、**Use Selected Version** で復元できます。

![バージョン履歴](docs/screenshots/07_version_history.png)

### コア機能

#### 1. 2つのノード動作モード：Tensor（`⊗`）と Superposition（`⊕`）
- **Tensor モード（`⊗` / テンソル積）**: 最大 **3つ** の入力ノード（`Dim 1 × Dim 2 × Dim 3`）を任意の区切り文字（**Join Sep**：空文字 `""`、空白、`_`、`-`、`/`、`, `、またはカスタム文字列）で結合し、`1D` リスト、`2D` ページ切り替えマトリクス（左右の `B` 矢印）、`3D` ページ切り替えテンソル（左右の `B` 矢印＋上下の `C` 矢印）を生成します。右クリックメニューから **`Plain View for Node`** を有効にすると、2Dでは横 `1〜3` 列、3Dでは最大 `3×3` グリッド（余白なし最小1〜最大3）としてキャンバス上に一覧展開できます。
- **Superposition モード（`⊕` / 重ね合わせ結合）**: **2つ以上**（`2, 3, 4, 5...` 個数制限なし）の入力ノードを直積にせず、順番通りにそのまま1本の `1D` リストとして連結します。新規ノード作成ダイアログ、右クリックメニュー（`Superposition Mode`）、または右パネルの `Mode` スイッチからいつでも切り替え可能です。

#### 2. ノード内容パネル＆フルスクリーン表示
- ノードを**ダブルクリック**（または右クリック → `Open Content Panel` / `Open Content Panel Full Screen`）すると右パネルで内容を編集できます。パネル右上の拡大ボタンで**フルスクリーン表示**に切り替えられます（`Esc` キーで通常表示へ復帰）。
- 各項目の `1`（ON）/ `0`（OFF）切り替え、総行数表示、リアルタイム検索フィルター、`Shift+クリック` による範囲複数選択、一括 **`All ON` / `All OFF` / `Invert`** に対応。入力欄で **`Tab` 区切り**（または複数行ペースト）を使うと複数テキストを一括追加できます。
- パネル内の入力スロットをドラッグして次元や結合順序を自在に並べ替えられるほか、**`List (0/1)`**・**`Tensor Grid`**・**`Raw .txt`** の3タブでデータを確認・編集できます。
- すべてのノードは不変の **Unique ID**（`nd_...`）で管理されるため、同名ノードの複製（`Duplicate` / `Ctrl+D`）も安全に行えます。OSファイルシステムの不具合を防ぐため、ノード名とフォルダー名は128文字未満（最大 `127` 文字）に自動制限されます。

#### 3. 仮想プロシージャル評価＆上限なしのストリーミング書き出し
- **省メモリ仮想テンソル評価**: 数百万〜数千万行規模（例：`4096 × 4096 = 16,777,216` 行以上や多段接続ノード）でもメモリを展開せずプロシージャルに高速評価します。
- **出力サイズ上限なし（ストリーミング書き出し）**: UTF-8チャンクをディスクへ直接ストリーミング出力するため、行数やファイルサイズの上限はありません。
  - **`Export .txt`**（上部バー）/ **`Download .txt`**（`Raw .txt` タブ）：`@metadata` ヘッダーと全 `1`/`0` TSV行を含む完全な `.txt` ファイルを書き出します。
  - **`Export Active Item to txt`**（右クリックメニュー）：メタデータや状態列を含めず、有効（`1`）なテキスト項目のみを改行（`\n`）区切りでプレーンテキスト書き出しします。
  - **`Copy Active Tensor Strings`**（右クリックメニュー）：有効な文字列のみをクリップボードへコピーします。

#### 4. 独立ワークスペース切り替え・ローカルフォルダー連携・内蔵バージョン履歴
- **マルチワークスペース管理**: 作業内容はブラウザー内の `IndexedDB` に自動保存されます。左上のワークスペース選択メニューから新規ワークスペース（`+ New Workspace…`）を作成したり、**`Disk Folder`** ボタンからローカルPC上の `.txt` フォルダーを既存データと混ざらない**独立したワークスペース**として開いて切り替えることができます。未保存の変更がある状態でタブを閉じようとすると確認警告が表示されます。
- **わかりやすい内蔵バージョン履歴**: 左下の **`Change log...`** に変更メモを入力して **`New Version`** を押すと、全 `.txt` ファイルのスナップショットを保存できます。上部バーの **`Versions`** から現在の差分（**`Current Changes`**）を行単位で確認し、**`Use Selected Version`** で任意のバージョンへ瞬時に戻せます。

### プレーンテキスト `.txt` ノードファイル形式

各ノードは個別の UTF-8 `.txt` ファイル（`<ノード名>__<id>.txt`）として保存されます。先頭は `@キー<TAB>値` のメタデータ行、`---` の後に `1`（ON）または `0`（OFF）とテキストの2列TSVが続きます。

```text
# TensorBuilder Node Plain-Text Format v1
@id	nd_a1b2c3d4
@name	Prompt Prefix
@folder	lighting
@canvas	1
@pos	120,180
@inputs	nd_11223344,nd_55667788,-
@join	, 
@rot	-0.620,0.380,0.000
@page	0,0
---
1	cinematic rim light
1	soft volumetric fog
0	harsh midday sun
```

*（Superposition モードのノードには `@mode	superposition` が記録され、`@inputs` に任意の個数の入力ノードIDをカンマ区切りで保持します。）*

### 操作方法・ショートカット一覧

| 操作内容 | マウス操作 / ショートカットキー |
| :--- | :--- |
| キャンバスのパン（移動） | マウス中ボタンドラッグ、または空白領域をドラッグ |
| キャンバスのズーム | マウスホイール |
| ノードの移動 | ノードのタイトルバーまたは中央領域をドラッグ |
| ワイヤーの接続・切断 | ノード外周リムから別ノードへドラッグ |
| 2D / 3D ページ切り替え | ノード周囲の `◀` `▶`（`B` 軸）・`▲` `▼`（`C` 軸）矢印をクリック |
| ノード内容パネルを開く | ノードをダブルクリック |
| コンテキストメニューを開く | ノードまたはキャンバスを右クリック |
| 右パネルのフルスクリーン切り替え | パネル右上の拡大ボタン、または右クリックメニュー（`Esc` で解除） |
| 新規ノード / 全体フィット / グリッド切替 | `N` / `F` / `G` |
| コピー / 切り取り / 貼り付け / 複製 | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Ctrl+D` |
| 選択ノードをキャンバスから削除 | `Delete`（誤削除防止のため `Backspace` では削除されません） |
| 元に戻す / やり直し | `Ctrl+Z` / `Ctrl+Y` |

### ソースからのビルド

**Node.js 18以上**のみでビルド可能です（外部 npm パッケージ `0` 個）：

```bash
node build.mjs
# 出力先: dist/TurnixVariaTensor.html（ライブデモ用に docs/app/index.html も出力）
```

### フォント

TurnixVariaTensor はフォントファイルを**同梱・埋め込み・ダウンロードしません**。以下のフォントを名前で指定し、システムにインストール済みの場合のみ使用します（未インストールの場合はシステム標準フォントを使用）：

- **Noto Sans CJK HK / JP** — SIL Open Font License 1.1（Noto は Google LLC の商標です）
- **Inter** — SIL Open Font License 1.1
- **JetBrains Mono** — SIL Open Font License 1.1

ライセンス全文：[SIL Open Font License 1.1](https://openfontlicense.org/)

### 免責事項

**バイブコーディングで作られたプロジェクトです — 保証は一切ありません。** 本ソフトウェアは「現状有姿」で提供されます。自己責任でご利用ください。

---

<a id="hk"></a>

## 繁體中文（香港）

**TurnixVariaTensor** 是一款零臃腫、100% 離線運作的節點式（Node-Based）純文字多維張量與列表組合工具。整個應用程式編譯為**單一獨立 HTML 檔案**（`TurnixVariaTensor.html`），結合 WebGPU 硬件加速渲染、個別節點純文字 `.txt` 檔案儲存、獨立工作區切換，以及內建版本紀錄功能。

### 核心亮點

- **單一離線 HTML 檔案、極致精簡**：只須一個 `TurnixVariaTensor.html` 檔案（約 358 KB）即可運作。免安裝、免伺服器、零外部函式庫或圖示套件（100% 內嵌原生 SVG）、零遙測追蹤、零廣告，並採用**完全零動畫（Zero Animation）**介面設計，反應即時俐落。
- **WebGPU 畫布 + 銳利向量文字渲染**：透過 WebGPU 進行高速節點圖渲染（不支援時自動切換至 `Canvas2D Fallback`），配合同步 `<svg>` 真實向量文字圖層，無論放大或縮小均保持清晰銳利；內建節點碰撞迴避引擎及最短路徑自動連線計算。
- **高解像度顯示器與中文字型最佳化**：針對 `1080p`、`1440p` 及 `2160p`（4K）螢幕調校。點擊底部狀態列的 `DPR` 按鈕即可循環切換介面縮放比例（`1.0x` · `1.25x` · `1.5x` · `1.75x` · `2.0x`），並提供即時 `FPS` 顯示；在中文環境下會自動選用 `Noto CJK HK` 字型（日文環境則自動選用 `Noto CJK JP`）。

### 快速開始（GitHub Release）

1. 直接在瀏覽器試用 **[線上示範](https://cchikachika.github.io/TurnixVariaTensor/)**，或前往 **Releases** 頁面下載 **`TurnixVariaTensor.html`**。
2. 直接以任何現代瀏覽器開啟 `TurnixVariaTensor.html` 即可使用（建議使用 Chromium 核心瀏覽器以獲得完整 WebGPU 及本機 `Disk Folder` 資料夾讀寫支援）。
3. 從左方 **Node `.txt` Tree** 將節點拖放至畫布（或按 `N` 新增節點），從節點外框邊緣拖曳至另一節點即可建立連線，**雙擊（Double-click）**任何節點即可開啟右方內容面板編輯項目。

### 使用導覽（截圖示範）

**1. 工作區總覽** — 左方：按資料夾分類的純文字 `.txt` 節點樹。中央：節點畫布。將 `node L` 及 `node R` 連接至 `node LR` 即得 2D 矩陣；將 `node A`、`node B`、`node C` 連接至 `node ABC` 即得 3D 張量。點擊節點邊緣的小箭咀即可翻頁切換切片。

![工作區總覽](docs/screenshots/01_overview.png)

**2. 檢視及切換 2D 節點** — 雙擊 `node LR`，右方面板會列出所有組合；點擊綠色／紅色開關即可將項目設為啟用（`1`）或停用（`0`），摘要會顯示 `4 / 9 active`。

![檢視及切換 2D 節點](docs/screenshots/02_tensor_2d.png)

**3. 檢視 3D 節點** — 雙擊 `node ABC` 即可查看全部 `3×3×3 = 27` 個組合及三個輸入（拖曳 `⠿` 把手可調換次序），並可一鍵 `All ON` / `All OFF` / `Invert`。

![檢視 3D 節點](docs/screenshots/03_tensor_3d.png)

**4. 右鍵功能選單** — 複製／剪下／貼上／複製節點、切換 **Superposition Mode**、切換 **Plain View**、開啟內容面板（一般或全螢幕）、複製啟用字串，或 **Export Active Item to txt**。

![右鍵功能選單](docs/screenshots/04_context_menu.png)

**5. 平面檢視 Plain View** — 啟用 **Plain View for Node** 後，2D／3D 節點的所有切片會直接在畫布上展開（例如 `node ABC` 的 `3×3` 格）。

![平面檢視 Plain View](docs/screenshots/05_plain_view.png)

**6. 全螢幕內容面板** — 點擊面板標題列的放大按鈕（或使用右鍵選單）即可切換至寬敞的全螢幕編輯畫面，按 `Esc` 返回。

![全螢幕內容面板](docs/screenshots/06_fullscreen_panel.png)

**7. 張量表格 Tensor Grid（2D）** — 切換至 **Tensor Grid** 分頁，即可將 2D 節點以真實矩陣表格顯示（列＝`node R`、欄＝`node L`），停用項目會留空。

![張量表格 Tensor Grid（2D）](docs/screenshots/08_tensor_grid_2d.png)

**8. 張量表格 Tensor Grid（3D）** — 3D 節點可使用 **C Page** 按鈕（`C1` / `C2` / `C3`）逐一切換立方體的每個切片，以矩陣表格檢視。

![張量表格 Tensor Grid（3D）](docs/screenshots/09_tensor_grid_3d.png)

**9. 版本紀錄** — 在左下角 **Change log...** 輸入備註並點擊 **New Version**；開啟 **Versions** 可逐行檢視變更，並按 **Use Selected Version** 還原。

![版本紀錄](docs/screenshots/07_version_history.png)

### 主要功能

#### 1. 雙節點運算模式：張量模式 Tensor（`⊗`）與疊加模式 Superposition（`⊕`）
- **Tensor 張量模式（`⊗`）**：最多連接 **3 個**輸入節點（`Dim 1 × Dim 2 × Dim 3`），可自訂連接分隔符（**Join Sep**：無分隔 `""`、空格、`_`、`-`、`/`、`, ` 或任意自訂字串），自動建立 `1D` 列表、`2D` 分頁矩陣（左右 `B` 軸翻頁箭咀）或 `3D` 分頁張量（左右 `B` 軸＋上下 `C` 軸翻頁箭咀）。亦可於右鍵選單啟用 **`Plain View for Node`**，直接在畫布上展開 `1–3` 欄（2D）或最多 `3×3` 格（3D，最少 1 格、最多 3 格，不浪費多餘空白）的平面檢視。
- **Superposition 疊加模式（`⊕`）**：將 **2 個或以上**（`2, 3, 4, 5+` 無上限輸入節點）依序直接合併為單一 `1D` 列表，而不產生笛卡兒張量乘積。可隨時於新增節點對話框、右鍵選單（`Superposition Mode`）或右方面板的 `Mode` 按鈕切換。

#### 2. 右方節點內容面板與全螢幕檢視
- **雙擊**節點（或按右鍵 → `Open Content Panel` / `Open Content Panel Full Screen`）即可檢視及編輯內容；點擊面板標題列的放大圖示即可切換至**全螢幕檢視**（按 `Esc` 鍵返回原本版面）。
- 支援逐行切換 `1`（開啟 ON）與 `0`（關閉 OFF）狀態、顯示總行數、即時關鍵字篩選、`Shift+點擊` 範圍多選，以及一鍵批次 **`All ON` / `All OFF` / `Invert`**。在新增輸入欄以 **`Tab` 鍵分隔**（或貼上多行文字）即可一次過批次加入多筆字串。
- 可直接拖曳面板內的輸入插槽以即時調換維度或合併次序，並可切換 **`List (0/1)`**、**`Tensor Grid`** 及 **`Raw .txt`** 三個分頁。
- 每個節點均由獨立不變的 **Unique ID**（`nd_...`）追蹤，即使節點名稱相同亦可安全複製（`Duplicate` / `Ctrl+D`）。節點名稱及資料夾路徑長度均嚴格限制於 128 字元以內（最多 `127` 字元），避免跨平台作業系統檔案路徑錯誤。

#### 3. 虛擬程序化運算引擎與無上限串流匯出
- **低記憶體虛擬張量運算**：面對數百萬以至數千萬行的大型張量（例如 `4096 × 4096 = 16,777,216` 行以上及多層串接節點），引擎會以程序化虛擬軸即時計算，不會佔爆記憶體或令介面停頓。
- **無上限串流匯出（Zero Export Upper Bound）**：直接以 UTF-8 分塊串流寫入磁碟，無任何行數或檔案大小上限：
  - **`Export .txt`**（頂部工具列）／**`Download .txt`**（`Raw .txt` 分頁）：匯出包含完整 `@metadata` 標頭與全部 `1`/`0` TSV 資料列的 `.txt` 檔案。
  - **`Export Active Item to txt`**（右鍵選單）：只匯出狀態為啟用（`1`）的純文字項目，以換行符號（`\n`）分隔，不含標頭及 `0/1` 狀態欄。
  - **`Copy Active Tensor Strings`**（右鍵選單）：將所有啟用中的字串直接複製到剪貼簿。

#### 4. 獨立工作區切換、本機資料夾同步與內建版本紀錄
- **多工作區隔離與切換**：工作區資料會自動儲存於瀏覽器 `IndexedDB`。可透過左上角工作區選單建立獨立瀏覽器工作區（`+ New Workspace…`），或點擊 **`Disk Folder`** 將本機電腦的 `.txt` 資料夾掛載為**獨立工作區**並隨時切換，不會與原有工作區混淆。當尚有未儲存進度而關閉分頁時，系統會自動發出離開提示。
- **直觀易用的內建版本紀錄**：在左下角輸入 **`Change log...`** 變更備註並點擊 **`New Version`**，即可為所有 `.txt` 節點檔案建立版本快照。點擊頂部 **`Versions`** 可檢視逐行純文字差異（**`Current Changes`**），並隨時按 **`Use Selected Version`** 還原至所選版本。

### 純文字 `.txt` 節點檔案格式

每個節點均儲存為獨立的 UTF-8 `.txt` 純文字檔案（`<節點名稱>__<id>.txt`）。開首為 `@鍵<TAB>值` 格式的標頭資訊，`---` 分隔線下方則為雙欄式 TSV（`1` 代表啟用 ON，`0` 代表停用 OFF）：

```text
# TensorBuilder Node Plain-Text Format v1
@id	nd_a1b2c3d4
@name	Prompt Prefix
@folder	lighting
@canvas	1
@pos	120,180
@inputs	nd_11223344,nd_55667788,-
@join	, 
@rot	-0.620,0.380,0.000
@page	0,0
---
1	cinematic rim light
1	soft volumetric fog
0	harsh midday sun
```

*（處於疊加模式的節點會包含 `@mode	superposition` 標頭，並於 `@inputs` 以逗號分隔記錄任意數量的輸入節點 ID。）*

### 操作方式與快捷鍵

| 操作項目 | 滑鼠操作 / 鍵盤快捷鍵 |
| :--- | :--- |
| 平移畫布 | 按住滑鼠中鍵拖曳，或拖曳畫布空白位置 |
| 縮放畫布 | 滑鼠滾輪 |
| 移動節點 | 拖曳節點標題列或中央內容區 |
| 建立 / 移除節點連線 | 從節點外框邊緣拖曳至目標節點 |
| 切換 2D / 3D 張量分頁 | 點擊節點四周的 `◀` `▶`（`B` 軸）及 `▲` `▼`（`C` 軸）箭咀 |
| 開啟右方節點內容面板 | 雙擊節點 |
| 開啟右鍵功能選單 | 在節點或畫布上按滑鼠右鍵 |
| 右方面板全螢幕檢視 | 點擊面板右上角全螢幕按鈕或右鍵選單（按 `Esc` 退出） |
| 新增節點 / 置中顯示全部 / 切換格線 | `N` / `F` / `G` |
| 複製 / 剪下 / 貼上 / 複製節點 | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Ctrl+D` |
| 從畫布移除所選節點 | `Delete`（為防誤刪，已刻意停用 `Backspace` 刪除節點） |
| 復原 / 重做 | `Ctrl+Z` / `Ctrl+Y` |

### 從原始碼編譯

只需 **Node.js 18+**（零外部 npm 套件依賴）：

```bash
node build.mjs
# 輸出檔案: dist/TurnixVariaTensor.html（另輸出 docs/app/index.html 作線上示範）
```

### 字型

TurnixVariaTensor **不會**內附、嵌入或下載任何字型檔案，只會以名稱指定以下字型，並僅在系統已安裝時使用（如未安裝則使用系統預設字型）：

- **Noto Sans CJK HK / JP** — SIL Open Font License 1.1（Noto 為 Google LLC 的商標）
- **Inter** — SIL Open Font License 1.1
- **JetBrains Mono** — SIL Open Font License 1.1

授權條款全文：[SIL Open Font License 1.1](https://openfontlicense.org/)

### 免責聲明

**本項目為 Vibe Coding 作品 — 不提供任何保證。** 本軟件按「現狀」提供，使用風險概由用戶自行承擔。
