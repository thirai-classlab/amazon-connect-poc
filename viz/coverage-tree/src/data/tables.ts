// 出典: docs/architecture/business-coverage-tree.md §2〜出典(原文どおり転記・省略なし)

// ── §2 組織階層 × 業務(経営 → アルバイト)────────────────────
// 求人票・職種調査(フロント F / 管理事務 J / リーシング L / 工事 K / 経理 G)に基づく実際の分担

export interface OrgRow {
  tier: string;
  duties: string;
  crmSupport: string;
  coverage: string;
  /** AI ボットが代替する主戦場(強調表示) */
  isAiTarget?: boolean;
}

export const ORG_INTRO =
  '求人票・職種調査(フロント F / 管理事務 J / リーシング L / 工事 K / 経理 G)に基づく実際の分担:';

export const ORG_ROWS: OrgRow[] = [
  {
    tier: '経営層',
    duties:
      '経営計画・管理戸数成長、収支・KPI 管理、業登録・業務管理者体制(法定)、大口オーナー折衝',
    crmSupport:
      '経営ダッシュボード(戸数推移・稼働率・純増・パイプライン)、KPI 月次スナップショット',
    coverage: '🟨 KPI は◎、法令体制管理は✕',
  },
  {
    tier: '管理職(マネージャ)',
    duties:
      '稼働率・滞納・点検遅延の管理、業者統制、送金・工事の承認、クレームエスカレーション対応、賃料改定判断',
    crmSupport:
      'マネージャダッシュボード(長期空室・媒体効率・審査 LT・点検超過・ボット完結率)、緊急キュー',
    coverage: '🟩 判断材料は揃う(承認フローは✕)',
  },
  {
    tier: '正社員: フロント(PM)',
    duties: 'オーナー報告・提案、入居者トラブル対応、巡回、受託営業同行、保険事故対応',
    crmSupport: 'Case(Path・履歴)、物件/建物タスク、Opportunity、収支報告(実装中)',
    coverage: '🟨',
  },
  {
    tier: '正社員: リーシング',
    duties: '募集条件設定、広告出稿、仲介対応(物確・内見・AD 交渉)、申込・審査',
    crmSupport: '部屋・広告掲載・内見予約・申込(Path・カンバン)、リーシングダッシュボード',
    coverage: '🟩',
  },
  {
    tier: '正社員: 管理事務',
    duties: '契約書類作成・発送、更新案内、解約受付、督促、データ入力、鍵台帳',
    crmSupport: '契約・請求・更新アラート・解約 Flow・督促対象ビュー',
    coverage: '🟨 書類生成・督促状は✕',
  },
  {
    tier: '正社員: 工事担当',
    duties: '原状回復見積・発注・工程管理、法定点検手配、修繕提案',
    crmSupport: '建物管理タスク(期限超過検出・費用・業者)',
    coverage: '🟩',
  },
  {
    tier: '正社員: 経理',
    duties: '入金消込、オーナー送金、会計仕訳、年間収支報告',
    crmSupport: '請求ステータス、収支報告自動集計(実装中)',
    coverage: '🟨 消込・仕訳・送金実行は✕',
  },
  {
    tier: 'アルバイト・パート',
    duties: '物確電話の一次応対、データ入力、書類封入・発送、鍵貸出受付、内見案内補助',
    crmSupport: '← AI ボットが代替する主戦場(物確自動応答は市場実績: 月間 70 万コール)',
    coverage: '🟨 CRM 受け皿完成、ボットは AWS フェーズ',
    isAiTarget: true,
  },
  {
    tier: '外注(市場が確立)',
    duties: '24h コールセンター、家賃保証・督促、巡回清掃、原状回復工事、退去立会',
    crmSupport: 'Case 記録・業者 Account・工事タスクで統制',
    coverage: '🟨',
    isAiTarget: true,
  },
];

// ── §3 カバレッジ集計と評価 ───────────────────────────────

export interface SummaryRow {
  category: string;
  ok: string;
  part: string;
  no: string;
  note: string;
  isTotal?: boolean;
}

export const SUMMARY_ROWS: SummaryRow[] = [
  { category: '経営レイヤー', ok: '2', part: '1', no: '1', note: 'KPI 経営は完備。法令遵守「体制」の管理(登録・資格・帳簿)が穴' },
  { category: '川上: 受託', ok: '2', part: '0', no: '2', note: '営業・台帳は完備。法定の受託契約書面と移管引継ぎが穴' },
  { category: '募集・リーシング', ok: '4', part: '2', no: '2', note: '中核 8 業務中 6 をカバー。電子契約・保証会社連携は PoC 外妥当' },
  { category: '収納管理', ok: '2', part: '0', no: '4', note: '法定の分別管理・FB 消込・督促状・代位弁済が未着手(会計領域)' },
  { category: '入居者サポート', ok: '5', part: '2', no: '2', note: '最も厚い(PoC 主目的)。保険事故・事故物件は運用でカバー可' },
  { category: '建物管理', ok: '3', part: '0', no: '2', note: 'タスク管理は完備。点検要否の自動判定・長期修繕計画が残' },
  { category: 'オーナーサービス', ok: '0', part: '3', no: '2', note: '収支報告・法 20 条定期報告を実装中(Task #19)。送金実行・年次は次段' },
  { category: '更新', ok: '1', part: '0', no: '2', note: '期日管理は完備。書面生成が残' },
  { category: '解約・退去', ok: '3', part: '0', no: '2', note: 'ループは完成。立会チェック・敷金精算が残' },
  { category: '横断・基盤', ok: '0', part: '3', no: '3', note: '帳簿保存・帳票・会計連携は専門領域' },
  { category: '合計(56 業務)', ok: '22', part: '11', no: '23', note: 'カバー率: 完全 39% / 部分含む 59%', isTotal: true },
];

// ── §4 ギャップの優先度評価(法定 × 頻度 × PoC 適合)──────────

export interface GapRow {
  priority: string;
  gap: string;
  basis: string;
  recommendation: string;
  isHigh?: boolean;
}

export const GAP_ROWS: GapRow[] = [
  {
    priority: '高',
    gap: '管理業法 20 条の定期報告(苦情対応状況を含む)',
    basis: '法定・年 1 回以上+契約終了時。Case 記録がそのまま法定報告事項③になる',
    recommendation:
      '実装中の収支報告書を「管理業務報告書」に拡張(維持保全実施状況 = 建物タスク実績、苦情対応状況 = Case 実績を自動転記)— 次タスク候補',
    isHigh: true,
  },
  {
    priority: '高',
    gap: '法定点検の要否自動判定',
    basis: '消防(6ヶ月/1年)・EV(1年)・受水槽(1年)等 14 種は物件属性で機械判定可能',
    recommendation: 'Property の属性(受水槽有無等)→ 点検タスク自動生成 Flow — 次タスク候補',
    isHigh: true,
  },
  {
    priority: '中',
    gap: '鍵の管理台帳',
    basis: '日管協 87 メソッド明記。現在は部屋のテキスト項目のみ',
    recommendation: 'KeyLedger__c(鍵 × 出納履歴)— 必要時',
  },
  {
    priority: '中',
    gap: '付随契約期日(火災保険・保証会社の更新)',
    basis: '更新漏れが事故に直結',
    recommendation: 'LeaseContract に期日項目 + アラート Flow — 必要時',
  },
  {
    priority: '低(PoC 外妥当)',
    gap: '電子契約・重説書面 / FB 消込・会計連携 / 保証会社 API / 敷金精算計算 / 長期修繕計画',
    basis: '専門 SaaS・会計システムの領域(調査で外注/専門システム化が確認済み)',
    recommendation: '本番化フェーズで連携方式を検討',
  },
];

// ── §5 本 PoC の位置づけ(調査からの裏付け)──────────────────

export const POC_POSITIONING: string[] = [
  'AI ボットが代替するのは「アルバイト・外注コールセンター層」の業務(物確一次応対・入居者一次受付)。月間 70 万コール規模の外注市場が存在 = 自動化価値の証拠',
  'Case 記録は法 20 条の法定報告事項(苦情の発生状況・対応状況)に直結。ボット受付 → Case → 定期報告書の自動生成、という「電話から法定報告まで」の一気通貫が本システムの独自価値になりうる',
  'システム内製化が進む中核事務(精算・報告・期日管理)は CRM が担い、現場労働・与信・法的専門性は外注統制(業者 Account + タスク)で扱う分業が業界標準',
];

// ── 出典 ─────────────────────────────────────────────

export const SOURCES_INTRO =
  '§1〜4 の各判定は以下の調査レポートに基づく(会話ログに全文・出典 URL):';

export const SOURCES: string[] = [
  '法定業務調査(賃貸住宅管理業法 e-Gov 条文・国交省解釈運用・標準管理受託契約書・法定点検 14 種)',
  '実在企業調査(日管協 87 メソッド、大東建託パートナーズ/東急住宅リース/ハウスメイト/旭化成/積水ハウス、求人票、繁閑カレンダー)',
  'システム機能逆引き(賃貸革命/いえらぶCLOUD/ESいい物件One/ITANDI/ReDocS、外注市場 9 分野、オーナー報告書の標準項目)',
];

// 文書メタ情報
export const DOC_META = {
  title: '管理会社 業務ツリー(経営→アルバイト × 川上→川下)と CRM カバレッジ',
  date: '作成日: 2026-08-08(rev.2: 実態調査 3 本に基づく全面改訂)',
  basis:
    '根拠調査: ①法定業務(賃貸住宅管理業法・宅建業法・法定点検 — e-Gov 条文原文確認)②実在企業の実務(日管協 87 メソッド・大手 5 社サービスメニュー・求人票)③管理システム 5 製品の機能逆引き',
};
