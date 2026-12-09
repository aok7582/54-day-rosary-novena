# 54일 묵주기도（五十四天玫瑰經九日敬禮）PWA 網頁應用程式

這是一個專為 iPhone、iPad 與 Mac 瀏覽器設計的純前端離線網頁應用程式（PWA），介面、經文與奧蹟名稱皆為韓語（한국어），風格安靜簡潔、字體舒適易讀，並支援「加入主畫面」像 App 一樣使用。

## 專案檔案結構

- `index.html`：主頁面與 PWA 設定（含 iOS 主畫面設定與圖示）
- `styles.css`：溫和安靜風格樣式、字體大小切換、響應式版面
- `app.js`：54 天計算、奧蹟輪流、念經引導與珠子計數、打卡與補記、`.ics` 行事曆匯出、備份還原
- `prayers.json`：集中管理的韓語經文與奧蹟資料檔（以韓國天主教主教會議《가톨릭 기도서》現行官方版本為準），方便核對與修改
- `prayers-fallback.js`：當直接以本機檔案（`file://`）雙擊開啟 `index.html` 時使用的離線備援資料（與 `prayers.json` 同步）
- `manifest.webmanifest`：PWA 應用程式資訊檔
- `sw.js`：Service Worker，支援離線快取使用
- `icons/`：主畫面與應用程式圖示（`apple-touch-icon.png`、`icon-192.png`、`icon-512.png`）

## 如何在本機執行與測試

### 方法一：使用本機簡易伺服器（推薦，可完整測試 PWA 與 `prayers.json`）

在終端機進入本專案資料夾後執行：

```bash
cd /Users/jooyoun/.gemini/antigravity/scratch/54-day-rosary-novena
python3 -m http.server 8080
```

接著在瀏覽器打開：

```text
http://localhost:8080
```

### 方法二：直接開啟檔案

直接雙擊 `index.html` 即可在瀏覽器開啟（若未透過伺服器開啟，瀏覽器不會啟用 Service Worker 離線快取，會改用內建備援經文）。

## 如何部署到靜態網站（免費）

由於本專案為純前端靜態檔案，不需要後端伺服器，可直接部署至以下任一平台：

### 選項 A：GitHub Pages
1. 在 GitHub 建立一個新的 Repository（例如 `54-day-rosary-novena`）。
2. 將本資料夾中的所有檔案上傳並推送到 `main` 分支。
3. 前往 Repository 的 **Settings → Pages**。
4. 在 **Source** 選擇 **Deploy from a branch**，分支選 `main`、資料夾選 `/ (root)`，點擊 **Save**。
5. 約 1–2 分鐘後即可透過 `https://<你的帳號>.github.io/54-day-rosary-novena/` 開啟使用。

### 選項 B：Cloudflare Pages / Netlify（最快速，支援拖曳上傳）
1. 登入 Cloudflare Pages 或 Netlify。
2. 選擇直接上傳（Direct Upload / Deploy manually），將整個 `54-day-rosary-novena` 資料夾拖曳上傳。
3. 立即取得 HTTPS 網址，即可在手機與電腦開啟並安裝至主畫面。

## 如何在 iPhone / iPad / Mac 加入主畫面

### iPhone / iPad（請務必使用 Safari）
1. 用 **Safari** 開啟部署好的 HTTPS 網址。
2. 點選畫面下方（或上方）的 **分享按鈕**（方框加向上箭頭）。
3. 往下滑並點選 **「加入主畫面」**。
4. 確認名稱為 `54일 묵주기도`，點選右上角 **「新增」**。
5. 回到主畫面點擊圖示即可全螢幕開啟，並支援離線使用。

### Mac（Safari）
1. 用 **Safari** 開啟部署好的網址。
2. 點選上方選單列的 **「檔案」→「加入 Dock」**，即可像獨立 App 一樣從 Dock 開啟。

## 如何核對或修改經文

所有經文與奧蹟名稱皆集中在 `prayers.json` 中，您可以直接以文字編輯器開啟核對或修改。
- 若您是部署到網站或使用本機伺服器，修改 `prayers.json` 即可生效。
- 54 天祈禱的開頭與結尾奉獻詞（청원기도／감사기도）亦可直接在 App 的 **설정 → 봉헌 기도문 편집** 中自由修改。
