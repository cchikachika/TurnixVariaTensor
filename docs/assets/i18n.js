// Landing page language switcher (EN / 日本語 / 繁體中文（香港）). No dependencies.
(() => {
  'use strict';
  const T = {
    ja: {
      navHow: '使い方', navFeatures: '機能', navShots: 'スクリーンショット',
      eyebrow: '単一HTMLファイル · 完全オフライン · 外部依存ゼロ',
      subtitle: 'ノードベースのプレーンテキスト・テンソルビルダー',
      lede: 'プレーンテキストのリストをノードでつなぐだけで、すべての組み合わせ（1Dリスト・2Dマトリクス・3Dテンソル）を生成。重ね合わせ（Superposition）でリストをそのまま連結することもできます。各項目を ON / OFF で切り替え、件数無制限で書き出せます。',
      ctaDemo: 'ライブデモを開く', ctaDownload: '.html をダウンロード', ctaSource: 'GitHub でソースを見る',
      demoNote: 'デモはすべてブラウザー内で動作します。作成したノードはこのブラウザーにのみ保存され、どこにもアップロードされません。',
      altHero: 'TurnixVariaTensor の作業画面：左にノードツリー、キャンバス上に接続された2D・3Dテンソルノード',
      discTitle: 'バイブコーディングで作られたプロジェクト — 保証なし',
      discBody: 'TurnixVariaTensor は AI 支援による「バイブコーディング」で作られ、一切の保証なし（現状有姿）で提供されます。自己責任でご利用のうえ、重要な .txt ファイルは必ずご自身でバックアップしてください。',
      howTitle: '使い方',
      step1T: 'テキストのリストを書く', step1B: '各ノードはテキスト項目のシンプルなリストで、個別の .txt ファイルとして保存されます。Tab または改行区切りで複数項目をまとめて追加できます。',
      step2T: 'ノードをつなぐ', step2B: 'ノードの縁から別のノードへドラッグ。Tensor モード（⊗）は最大3入力のすべての組み合わせを生成し、Superposition モード（⊕）は2つ以上のリストを順番に連結します。',
      step3T: '切り替えて書き出す', step3B: 'ノードをダブルクリックして項目を ON（1）/ OFF（0）に切り替え、ファイル全体または有効な項目のみをサイズ無制限で書き出します。',
      featTitle: '機能',
      f1T: 'Tensor モード', f1B: '最大3つのリストを任意の区切り文字で結合し、1D・2D・3Dテンソルを生成。スライスをページ切り替え、または Plain View で一覧表示。',
      f2T: 'Superposition モード', f2B: '2つ以上のリストを掛け合わせずに1本のリストへ連結。入力はドラッグで並べ替え可能。',
      f3T: '書き出し上限なし', f3B: '数百万行でも処理し、.txt を直接ディスクへストリーミング書き出し。ファイル全体・有効項目のみ・クリップボードに対応。',
      f4T: 'プレーンテキストファイル', f4B: '各ノードは短いヘッダーと 1/0 行からなる読みやすい .txt ファイル。ディスク上のフォルダーを独立したワークスペースとして開けます。',
      f5T: '内蔵バージョン管理', f5B: '変更メモを書いて New Version を保存し、行単位で変更を比較、Use Selected Version で復元。',
      f6T: 'どのサイズでも鮮明', f6B: 'WebGPU キャンバスとズームしても鮮明なベクターテキスト、1.0x〜2.0x の UI 倍率、Noto CJK HK / JP フォントの自動選択。',
      shotsTitle: 'スクリーンショット',
      s2: 'ノードをダブルクリックして、各組み合わせを ON / OFF に切り替え。',
      s3: '3Dノード：3 × 3 × 3 = 27 通りの組み合わせと、All ON / All OFF / Invert の一括操作。',
      s5: 'Plain View で3Dノードの全スライスをキャンバス上に直接展開。',
      s4: '右クリックで Superposition Mode、Plain View、フルスクリーンパネル、Export Active Item to txt。',
      s9: 'Tensor Grid で各スライスを表として表示。C1 / C2 / C3 でページ切り替え。',
      s7: '行単位の変更確認と Use Selected Version を備えたバージョン履歴。',
      ctaTitle: 'インストールも登録も不要 — 今すぐ試す',
      footDisc: 'バイブコーディングで作られたプロジェクトです。一切の保証なし（現状有姿）で提供されます。',
      fontsTitle: 'フォント',
      fontsBody: 'TurnixVariaTensor はフォントファイルを同梱・ダウンロードしません。システムにインストールされている場合に限り、名前で指定した以下のフォントを使用します：Noto Sans CJK（HK / JP）、Inter、JetBrains Mono（いずれも SIL Open Font License 1.1）。Noto は Google LLC の商標です。インストールされていない場合はシステム標準フォントが使われます。',
      fontsLink: 'SIL Open Font License 1.1'
    },
    'zh-HK': {
      navHow: '運作方式', navFeatures: '功能', navShots: '截圖',
      eyebrow: '單一 HTML 檔案 · 100% 離線 · 零外部依賴',
      subtitle: '節點式純文字張量建構工具',
      lede: '將純文字列表以節點連接，即可產生所有組合 —— 1D 列表、2D 矩陣、3D 張量 —— 或以疊加模式把列表首尾相連。每個項目都可切換啟用 / 停用，並可無上限匯出。',
      ctaDemo: '開啟線上示範', ctaDownload: '下載 .html', ctaSource: '在 GitHub 查看原始碼',
      demoNote: '示範完全在你的瀏覽器內運行。你建立的節點只會儲存在此瀏覽器內，不會上載到任何地方。',
      altHero: 'TurnixVariaTensor 工作區：左方為節點樹，畫布上為已連接的 2D 及 3D 張量節點',
      discTitle: 'Vibe Coding 作品 —— 不提供任何保證',
      discBody: 'TurnixVariaTensor 以 AI 輔助的「Vibe Coding」方式開發，按「現狀」提供，不附帶任何保證。使用風險概由用戶自行承擔，請自行備份重要的 .txt 檔案。',
      howTitle: '運作方式',
      step1T: '編寫純文字列表', step1B: '每個節點都是一個簡單的文字項目列表，並各自儲存為 .txt 檔案。以 Tab 或換行分隔即可一次過貼上多個項目。',
      step2T: '連接節點', step2B: '從節點邊緣拖曳至另一節點。張量模式（⊗）會產生最多 3 個輸入的所有組合；疊加模式（⊕）則把 2 個或以上的列表首尾相連。',
      step3T: '切換並匯出', step3B: '雙擊節點即可將項目切換為啟用（1）或停用（0），然後匯出完整檔案或只匯出啟用項目 —— 無大小上限。',
      featTitle: '功能',
      f1T: '張量模式', f1B: '以自訂分隔符把最多 3 個列表組合成 1D、2D 或 3D 張量。可逐頁切換切片，或以 Plain View 一次過展開。',
      f2T: '疊加模式', f2B: '把 2 個或以上的列表合併成單一列表，而不會相乘。可拖曳輸入調換次序。',
      f3T: '匯出無上限', f3B: '可處理數百萬行，並把 .txt 直接串流寫入磁碟 —— 完整檔案、只限啟用項目，或直接複製到剪貼簿。',
      f4T: '純文字檔案', f4B: '每個節點都是易讀的 .txt 檔案，只有簡短標頭及 1/0 資料列。可把磁碟上的資料夾開啟為獨立工作區。',
      f5T: '內建版本紀錄', f5B: '輸入變更備註並儲存 New Version，逐行比較變更，再以 Use Selected Version 還原。',
      f6T: '任何尺寸都清晰', f6B: 'WebGPU 畫布配合縮放後依然清晰的向量文字、1.0x 至 2.0x 介面縮放，並自動選用 Noto CJK HK / JP 字型。',
      shotsTitle: '截圖',
      s2: '雙擊節點即可逐一切換每個組合的啟用 / 停用狀態。',
      s3: '3D 節點：3 × 3 × 3 = 27 個組合，並可一鍵 All ON / All OFF / Invert。',
      s5: 'Plain View 會把 3D 節點的所有切片直接展開在畫布上。',
      s4: '按右鍵即可使用 Superposition Mode、Plain View、全螢幕面板及 Export Active Item to txt。',
      s9: 'Tensor Grid 以表格顯示每個切片，並可用 C1 / C2 / C3 翻頁。',
      s7: '版本紀錄可逐行檢視變更，並以 Use Selected Version 還原。',
      ctaTitle: '免安裝、免註冊 —— 立即試用',
      footDisc: 'Vibe Coding 作品。按「現狀」提供，不附帶任何保證。',
      fontsTitle: '字型',
      fontsBody: 'TurnixVariaTensor 不會內附或下載任何字型檔案，只會以名稱向系統要求以下字型，並在已安裝時使用：Noto Sans CJK（HK / JP）、Inter 及 JetBrains Mono（全部採用 SIL Open Font License 1.1）。Noto 為 Google LLC 的商標。如未安裝，則會使用系統預設字型。',
      fontsLink: 'SIL Open Font License 1.1'
    }
  };

  const STORE_KEY = 'tvt-site-lang';
  const SUPPORTED = ['en', 'ja', 'zh-HK'];
  const EN = {};
  document.querySelectorAll('[data-i18n]').forEach(el => { EN[el.dataset.i18n] = el.textContent.trim(); });
  document.querySelectorAll('[data-i18n-alt]').forEach(el => {
    const k = el.dataset.i18nAlt;
    if (!(k in EN) || el.alt) EN[k] = el.alt || EN[k];
  });

  function detect() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (SUPPORTED.includes(saved)) return saved;
    } catch { /* storage unavailable */ }
    for (const l of navigator.languages || [navigator.language || 'en']) {
      const low = String(l).toLowerCase();
      if (low.startsWith('ja')) return 'ja';
      if (low.startsWith('zh')) return 'zh-HK';
      if (low.startsWith('en')) return 'en';
    }
    return 'en';
  }

  function apply(lang) {
    const dict = lang === 'en' ? EN : { ...EN, ...T[lang] };
    document.documentElement.lang = lang;
    document.title = `TurnixVariaTensor — ${dict.subtitle}`;
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = dict[el.dataset.i18n] ?? el.textContent; });
    document.querySelectorAll('[data-i18n-alt]').forEach(el => { el.alt = dict[el.dataset.i18nAlt] ?? el.alt; });
    document.querySelectorAll('.lang-switch [data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  }

  document.querySelectorAll('.lang-switch [data-lang]').forEach(b => {
    b.addEventListener('click', () => {
      const lang = b.dataset.lang;
      try { localStorage.setItem(STORE_KEY, lang); } catch { /* ignore */ }
      apply(lang);
    });
  });

  apply(detect());
})();
