## Kiroku v3.7.8

完全ローカル動作・オフライン完結のAI古写真復元＆2.5D AI立体動画化デスクトップアプリ

### 主な修正・更新内容
- **Windows起動エラー（`onnxruntime_binding.node` / `The specified module could not be found`）を完全修正**：
  - Microsoft Visual C++ ランタイムDLL（`vcruntime140.dll`, `vcruntime140_1.dll`, `msvcp140.dll`, `concrt140.dll` 等）をアプリ本体および `onnxruntime-node` フォルダへ自動同梱（別途ランタイム導入不要）
  - 起動最優先でネイティブDLL検索パスを自動登録し、万が一のネイティブ読み込み失敗でもアプリ起動が落ちない保護ガードを実装
- **Windows 完全インストーラー（`.exe`）＆ ZIP 版の両方を出力**：
  - `Kiroku-3.7.8-win-x64-Setup.exe` をダブルクリックするだけで即インストール＆起動
- **更新ボタンからのワンクリック自動更新（ZIP解凍不要）**：
  - Windows は `.exe`、macOS は `.dmg` を直接取得して自動更新・再起動
- **修復写真のローカル無料AI動画化（内蔵 2.5D AI立体シネマティック動画）**：追加設定ゼロ・完全ローカル無料

### ダウンロード
- **Windows (完全インストーラー・おすすめ)**: `Kiroku-3.7.8-win-x64-Setup.exe`
- **Windows (ZIP版)**: `Kiroku-3.7.8-win-x64.zip`
- **macOS (Apple Silicon)**: `Kiroku-3.7.8-mac-arm64.dmg`
- **macOS (Intel)**: `Kiroku-3.7.8-mac-x64.dmg`
