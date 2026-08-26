# デモサイト 分かりにくさ解消 修正提案書

> 出典: マルチエージェント UX レビュー(2026-08-26・6レンズ+統合)。主訴「LINE がデモだと分かりにくい」。
> ステータス: **提案(未着手)**。P0(すべて工数S・主訴を直接解消)から着手推奨。

---

# 賃貸管理 AI 受付デモ — 分かりにくさ解消 実装提案書

対象来訪者は「管理会社の意思決定者」と「客先でデモを見せる営業」。6 レンズ(初見・LINE導線・チャネル整合・情報設計・コピー・モバイル)を統合し、実装単位に落とした。主訴は **「LINE がデモだと分かりにくい」**。根本原因は 3 チャネル(電話・Web チャット・LINE)が「同一 AI の 3 つの入口」として設計されておらず、LINE だけが本番の入居者窓口の体裁で孤立している点にある。

---

## 1. 現状の分かりにくさ TOP3

### TOP1 — LINE だけ「デモ」ではなく「本登録」に見える(最優先/主訴の核)
LINE 導線は 3 チャネルで唯一「体験」として設計されていない。
- Hero 副 CTA『LINE で相談』は、電話 CTA(`#phone` へスクロールし説明を読ませる)と違い、**クリック即・実アカウント `@154jnuqg` の友だち追加を外部タブで開く**。説明を読む前にページ外へ出る。
- 電話には国際通話注記、音声には「合成音声で再現」注記があるのに、**LINE だけデモ明示がゼロ**。見出し「LINE で AI に相談」/ラベル「入居者様 LINE 窓口」/ボタン「友だち追加して相談する」がすべて本番窓口の文体。
- 結果、営業は「客前で本物の入居者回線を友だち追加させていいのか」で止まり、意思決定者は「これは自分が触る導線ではない」と誤読して離脱する。

### TOP2 — 「3 チャネルで同一 AI」という核が上部で提示されない
- Hero サブコピーも UsageSteps STEP1 も **「電話とチャット」しか語らず LINE を落としている**。核心「電話・Web チャット・LINE は同一 AI を共有」を明言するのは最下部近くの CapabilityMatrix(section 06)の説明文だけ。
- そのため緑の LINE ボタンだけが文脈なく浮き「これは何?デモと関係あるのか?」となる。
- さらに `HowItWorks` step1 は「入居者ダイヤル/仲介ダイヤル/Web チャットの 3 チャネル」= LINE 非含、`CapabilityMatrix` は「電話・チャット・LINE」= 別物。**同じページで「3 チャネル」の定義が矛盾**している。

### TOP3 — セクション通し番号が壊れて見える + LINE が構造的に格下げ
- DOM 順に対し可視番号が **01, 02, (無), (無), 06, 03, 04, 05** と乱れる。電話・LINE だけ `SectionHeading` を使わず番号なしで、ページ全体が未完成・バグに見える。
- ヘッダーナビ・MobileCtaBar のどちらからも LINE へ到達できず、主訴のチャネルが最も見つけにくい。

---

## 2. LINE 導線の改善案(独立章・主訴)

LINE を「電話・チャットと同じ AI を、無料で、その場で試せるデモ入口」に作り替える。**方針は 5 点: (A) デモだと framing する / (B) 同一 AI を明示する / (C) 送信例を見せる / (D) PC・スマホ両対応にする / (E) 友だち追加ハードルを下げる。**

### 2-A. Hero 副 CTA の挙動を電話と統一する(最優先・S)
`hero.tsx` / `line-cta.tsx (LineCta)`。今の「即・外部離脱」をやめ、**まず説明セクション `#line` へスクロールさせ、友だち追加はセクション内の 1 ボタンに集約**する。`LineCta` に `variant`(既定=scroll / セクション内=external)を追加するだけ。

| | Before | After |
|---|---|---|
| href | `LINE_ADD_URL`(外部即離脱) | `#${LINE_SECTION_ID}`(ページ内スクロール) |
| ラベル | `LINE で相談` | `LINE で試す` |

### 2-B. デモ明示・同一 AI・無料を本文に入れる(S)
`line-cta.tsx (LineInlineSection)`。電話の `INTERNATIONAL_CALL_NOTE` と同格の `LINE_DEMO_NOTE` 定数を新設し、電話の弱点(通話料)を LINE の強み(無料)で回収する。

**Before**
> ### LINE で AI に相談
> 公式アカウントを友だち追加すると、電話・チャットと同じ AI がトークでそのまま応対します。
> `入居者様 LINE 窓口 @154jnuqg`
> [ 友だち追加して相談する ]

**After**
> ### LINE でも試す — 電話・チャットと同じ AI
> `[デモ体験用アカウント]`
> このデモの AI を、そのまま LINE で試せます。**通話料はかからず**、スマホから最短で体験できます。友だち追加しても営業連絡は届きません。
> `デモ用 LINE 窓口 — どなたでも試せます`
> [ 友だち追加して試す ]
> ※ デモ用の公式アカウントです。個人情報の登録は不要、**ブロック/削除でいつでも解除**できます。

### 2-C. コピー可能な送信例 + AI 返信モックを足す(M)
`line-cta.tsx (LINE_STEPS / LINE_CAPABILITIES)`。友だち追加という最も重い操作の直後、ブランクのトーク画面で「何を送れば?」となるのが離脱の山場。`ScenarioSection` の `scenarios`(`audience=tenant`)を流用し、**LINE トークバブル風の会話プレビューを 1〜2 例**、コピー可能な例文チップ付きで置く。「追加しなくても、送るとこう返る」を先に見せてから友だち追加へ繋ぐ。

- 例文チップ:`「サンライズ渋谷、空いてる部屋ある?」` / `「エアコンが効かないので直してほしい」`
- 返信モック:`入居者:サンライズ渋谷の家賃引き落とし状況は? → AI:◯◯です(受付番号 XXXX)`
- `LINE_STEPS` STEP2:`トークで知りたいことを送信` → `トークに例文を送信(例:サンライズ渋谷の空室は?)`

### 2-D. PC / スマホ両対応(QR の視覚階層修正)(M)
`line-cta.tsx`。今は `flex-col sm:flex-row` で、スマホで **自分では読み取れない QR(144px)が最上位・実行ボタンは最下部** という逆転構造。
- `figure` に `hidden sm:block`(または `order` 指定)で、**スマホは緑ボタンを先頭・QR は非表示/PC 専用の補助**に格下げ。
- `figcaption` を条件付きに:`PC でご覧の方はスマホで QR を読み取り、スマホの方は下のボタンから友だち追加`。

### 2-E. モバイル固定バーに LINE を追加(S)
`mobile-cta-bar.tsx`。スマホで最も到達性の高い下部固定バーが「チャット/電話」の 2 ボタンのみで LINE が欠落。**最もモバイルネイティブなチャネルを、最も見える場所から落としている。** 電話は米国番号=国際通話料の摩擦があるため、スマホでは LINE を優先。
- 主=チャット(`flex-1`, teal)、LINE(緑 `#06C755`, `MessageCircle`, リンク先は文脈を経由する `#line`)、電話(アウトライン/幅が厳しければアイコンのみ+`aria-label`)。

### 2-F. LINE のラベルを全箇所「試す」に統一(S)
`相談` は有人対応を連想させ、3 チャネルの並列関係を崩す。

| 箇所 | Before | After |
|---|---|---|
| Hero 副 CTA | LINE で相談 | LINE で試す |
| セクション h2 | LINE で AI に相談 | LINE でも試す — 電話・チャットと同じ AI |
| 主ボタン | 友だち追加して相談する | 友だち追加して試す |

---

## 3. デモページ全体の改善ロードマップ

工数は S(〜0.5日)/M(1〜2日)/L(3日〜)。まず重複を排除してから着手する。

### 重複排除(先に潰す)
- **UsageSteps と HowItWorks が同一の 3 ステップ**(冒頭と末尾で二度提示)。→ 冒頭 `UsageSteps`=「来訪者の操作手順(どのボタンで何が起きるか)」、末尾 `HowItWorks`=「裏側アーキテクチャ(Connect が受け→AI がデータ参照→Salesforce 起票)」に役割分化。分化できなければ `HowItWorks` を削り一本化。
- **機能一覧が 3 箇所に重複**(`LINE_CAPABILITIES` / PhoneCard `coverage` / `CapabilityMatrix FEATURES`)。→ 網羅一覧は `CapabilityMatrix` に一本化。LINE/電話セクションは**チャネル固有差分だけ**に絞る(LINE=多言語・折り返し電話・カード送付)。

### P0(今すぐ / 主訴を直接解消)

| # | 内容 | 対象コンポーネント | 工数 | 変更内容 / 推奨コピー |
|---|---|---|---|---|
| P0-1 | Hero LINE CTA を `#line` スクロールに統一 | `hero.tsx` / `line-cta.tsx (LineCta)` | S | href→`#line`、`variant` prop 追加、ラベル→『LINE で試す』(§2-A) |
| P0-2 | LINE セクションにデモ framing・無料・可逆性を追加 | `line-cta.tsx` | S | `LINE_DEMO_NOTE` 新設。見出し/ラベル/注記を §2-B に差替 |
| P0-3 | Hero サブコピー・UsageSteps を 3 チャネル化 | `hero.tsx` / `usage-steps.tsx` | S | サブコピー→『問い合わせを AI が **電話・Web チャット・LINE の 3 つの窓口** で受け付け、CRM へ自動記録するデモです。』 STEP1→『電話・チャット・LINE で質問』 |
| P0-4 | 「3 チャネル」定義の矛盾を統一 | `how-it-works.tsx` | S | step1→『電話(入居者・仲介の 2 ダイヤル)・Web チャット・LINE の 3 チャネルを AI が 24 時間受付。』2 ダイヤルは内訳に従属 |
| P0-5 | LINE の CTA 動詞を『試す』に統一 | `hero.tsx` / `line-cta.tsx` | S | §2-F の 3 箇所 |
| P0-6 | MobileCtaBar に LINE を追加(3 ボタン) | `mobile-cta-bar.tsx` | S | §2-E。リンク先は `#line` |
| P0-7 | セクション通し番号を DOM 順に振り直し | `section-heading.tsx` 各 index | S | 電話・LINE にも `SectionHeading` を付与し番号入りに格上げ。歯抜けを解消(§4) |

### P1(次に / 一貫性と信頼)

| # | 内容 | 対象コンポーネント | 工数 | 変更内容 / 推奨コピー |
|---|---|---|---|---|
| P1-1 | LINE に送信例・返信モックを追加 | `line-cta.tsx` | M | §2-C。`scenarios`(tenant)を流用 |
| P1-2 | QR の視覚階層をモバイル最適化 | `line-cta.tsx` | M | §2-D |
| P1-3 | 電話・LINE を `SectionHeading` 採用しチャネルカラーで対等化 | `phone-cta.tsx` / `line-cta.tsx` | M | lead に『電話・チャット・LINE は同一 AI』を 1 行。アイコンチップ色のみチャネル別に残す |
| P1-4 | 内部用語を顧客語に置換 | `capability-matrix.tsx` | S | `入居者/仲介(channelMode)`→`入居者/仲介`、`SES メールで送付`→`メールで送付`、`Flex カードで送付`→`カード形式で送付`、脚注→『LINE の中国語・韓国語は自動翻訳で対応(受付番号やリンクはそのまま保持)。』 |
| P1-5 | 公開語を『デモ』に一本化(PoC を表に出さない) | `hero.tsx` / `stats-bar.tsx` / `phone-cta.tsx` | S | Hero バッジ→『触って試せるデモ|Amazon Connect + CRM』、StatsBar『回帰テスト(PoC 実測)』→『全シナリオ動作確認済み』、注記の『(PoC 検証用)』削除 |
| P1-6 | 国際通話注記を離脱防止+無料チャネル誘導に | `phone-cta.tsx (INTERNATIONAL_CALL_NOTE)` | S | 『※ デモ回線が米国番号のため、日本から発信すると国際通話料がかかります。**無料で試すにはチャットまたは LINE をご利用ください。**』+末尾に逃がしリンク |
| P1-7 | ナビにチャネル導線を追加 | `site-header.tsx (NAV_ITEMS)` / `use-active-section` | S | 『電話・LINEで試す』(`#phone`/`#line`)追加、`SECTION_IDS` 追随 |
| P1-8 | StatsBar に『3 チャネル/同一 AI』の 1 項目 | `stats-bar.tsx (FACTS)` | S | 数値で 3 チャネル体制を可視化 |

### P2(仕上げ / 構成と細部)

| # | 内容 | 対象コンポーネント | 工数 | 変更内容 |
|---|---|---|---|---|
| P2-1 | **3 チャネル統合ハブ**を Hero 直下に新設 | `landing-page.tsx` 新セクション | L | 電話/Web チャット/LINE のカード 3 枚を横並び+中央に「同一 AI」を示す図。各ボタンは `openChatWidget`/`#phone`/`#line` へ。以降の体験セクションの目次を兼ねる(§4) |
| P2-2 | セクション順序を「掴み→体験→成果→裏付け→仕組み」に | `landing-page.tsx` | L | CRM(payoff)を体験直後に前倒し(§4) |
| P2-3 | Hero CTA の優先度整理 | `hero.tsx` / `line-cta.tsx` | M | 主 CTA(チャット)を単独行で 1 段大きく。LINE・電話は『他のチャネルでも試せます:』下にアウトラインでグルーピングし緑ベタの競合を回避 |
| P2-4 | 『デモ再生』の入れ子命名を解消 | `usage-steps.tsx`/`hero.tsx`/`mobile-cta-bar.tsx` | S | CRM 録画再生は『録画で見る/録画を再生』に。ページ=デモ、要素=録画で分離 |
| P2-5 | 再現音声注記の自己矛盾を修正 | `audio-demo.tsx` | S | 『※ 音声はすべて合成音声による再現です(AI 側はデモの電話と同じ声を使用)。実際の通話録音ではありません。』先に言い切る順序に。`Amazon Polly` は削除 |

### 「3 チャネルを 1 つの体験として見せる」構成案(P2-1 中核)
- **統合ハブ**: Hero 直下(StatsBar 付近)に `3 つの入口 → 同じ AI → CRM 記録` を 1 枚で見せる三面比較ブロックを新設。電話/Web チャット/LINE のカード 3 枚を横並びにし、中央に「同一 AI エージェント」を配置。各カードの CTA が既存導線(`openChatWidget` / `#phone` / `#line`)に飛ぶ集約ハブとする。
- `PhoneInlineSection` と `LineInlineSection` は「詳細」として残す。最小代替案は、`CapabilityMatrix` の 3 チャネル・サマリカードを Hero 直後へ前倒しし、「同一の AI エージェントを共有」を Hero 近傍へ昇格。

---

## 4. 推奨セクション構成(改訂版)

### Before(DOM 順 / 可視番号が乱れる)
```
Hero
StatsBar
UsageSteps
01 ScenarioSection      (体験)
02 PropertySection      (裏付け) ← ここで体験が途切れる
   PhoneInlineSection   (番号なし)
   LineInlineSection    (番号なし)
06 CapabilityMatrix     ← 番号飛び
03 FaqSection
04 CrmSection           (payoff が後半に沈む)
05 HowItWorks
```
問題: 番号が `01,02,-,-,06,03,04,05` と乱れ、体験が Property で分断、payoff(CRM 自動記録)が最後尾に沈む。

### After(掴み→体験→成果→裏付け→仕組み)
```
Hero(3 チャネル明記)
StatsBar(「3 チャネル/同一 AI」追加)
UsageSteps(操作手順に特化)
★ 3チャネル統合ハブ「同じ AI・入口違い」  ← 新設(P2-1)
01 試せる機能(ScenarioSection)          ┐
02 電話で試す(PhoneInlineSection)         │ 体験を連続
03 LINE で試す(LineInlineSection)         ┘
04 CRM 自動記録(CrmSection)              ← payoff を体験直後に前倒し(#crm fallback とも整合)
05 対応マトリクス(CapabilityMatrix)       ← 全体像の一覧
06 物件・空室(PropertySection)           ┐ 裏付けデータ
07 FAQ(FaqSection)                        ┘
08 仕組み(HowItWorks / アーキテクチャに特化)
```
効果: 番号が 01→08 で連続、電話・LINE が正規チャネルとして番号入りに格上げ、「問い合わせるとこう記録される」の因果が体験直後に繋がる。工数 L(順序変更+番号再付与の影響確認が必要なため P2 で実施。P0-7 の番号振り直しは現順のままでも先行可能)。

---

## 5. 着手順の推奨
1. **P0 を 1 スプリントで一括**(すべて S / 主訴を直接解消)。特に P0-1〜P0-3 で「LINE が本登録に見える」「3 チャネルが上部に無い」を同時に潰す。
2. **重複排除 → P1**(一貫性・信頼)。内部語の除去(P1-4)と公開語統一(P1-5)は非技術の意思決定者の不信を消す即効策。
3. **P2 は構成の作り替え**。統合ハブ(P2-1)と順序変更(P2-2)は効果大だが影響範囲が広いので、P0/P1 で個別最適した後に構造を仕上げる。

参照した実装ファイル(すべて `/Users/t.hirai/develop/amazon-connect-poc/viz/demo-site/src/components/` 配下想定): `hero.tsx` / `line-cta.tsx` / `phone-cta.tsx` / `usage-steps.tsx` / `how-it-works.tsx` / `capability-matrix.tsx` / `mobile-cta-bar.tsx` / `site-header.tsx` / `stats-bar.tsx` / `section-heading.tsx` / `scenario-section.tsx` / `audio-demo.tsx` / `landing-page.tsx`(順序・番号定義)。