import type { Solution } from './types';

/**
 * 業務ノード → 解決手段の対応表。
 * 割当根拠: business-coverage-tree.md(§2 CRM での支え / §4 ギャップ推奨 / §5 PoC の位置づけ)と
 * その根拠調査(外注市場 9 分野・管理システム 5 製品の機能逆引き・AWS フェーズ計画)。
 * 分類:
 * - crm : Salesforce のオブジェクト / Flow / ダッシュボードで解決(済み・実装中・次タスク候補)
 * - bot : AWS フェーズ(Amazon Connect / Lex)の AI ボットで解決予定
 * - saas: 調査で外注市場・専門システムが確認された業務(本番化フェーズで連携方式を検討)
 * - tbd : 解決手段が決まっていないギャップ
 */
export const SOLUTIONS: Record<string, Solution[]> = {
  // ── 経営レイヤー ──
  K1: [{ kind: 'crm', detail: '経営ダッシュボード(戸数推移・稼働率・純増・パイプライン)+ KPI 月次スナップショット' }],
  K2: [{ kind: 'crm', detail: 'Opportunity ベースのパイプライン管理 + 経営ダッシュボード' }],
  K3: [{ kind: 'tbd', detail: '業登録・業務管理者・帳簿 5 年保存の体制管理は手段未定(現状の穴)' }],
  K4: [
    { kind: 'crm', detail: '業者 Account + 工事タスクによる外注統制' },
    { kind: 'tbd', detail: '送金・工事の承認フローは未実装・手段未定' },
  ],

  // ── 川上: 受託 ──
  A1: [{ kind: 'crm', detail: 'Opportunity(受託パイプライン)+ 経営ダッシュボード' }],
  A2: [{ kind: 'saas', detail: '電子契約・重説書面は専門 SaaS の領域(§4 低優先・本番化フェーズで連携方式を検討)' }],
  A3: [{ kind: 'crm', detail: '物件・部屋オブジェクト + 生活ルールのデータモデル' }],
  A4: [{ kind: 'tbd', detail: '台帳・鍵・敷金の移管引継ぎは手段未定(川上の穴)' }],

  // ── 募集・リーシング ──
  B1: [{ kind: 'crm', detail: '広告掲載オブジェクト(媒体×反響×費用)+ リーシングダッシュボード(媒体効率)' }],
  B2: [
    { kind: 'saas', detail: 'ITANDI BB(業者間流通サイト)との連携' },
    { kind: 'crm', detail: '連携の受け皿(部屋・広告掲載オブジェクト)は実装済み' },
  ],
  B3: [
    { kind: 'crm', detail: '部屋ステータス(空室確認)の照会' },
    { kind: 'bot', detail: 'Lex 物確自動応答フロー(AWS フェーズ)。市場実績: 月間 70 万コール' },
  ],
  B4: [{ kind: 'crm', detail: '内見予約オブジェクト(Path・カンバン)' }],
  B5: [{ kind: 'crm', detail: '申込オブジェクト(Path・カンバン)+ 審査 LT ダッシュボード' }],
  B6: [{ kind: 'saas', detail: '保証会社 API・反社チェックサービスの領域(PoC 外妥当)' }],
  B7: [{ kind: 'saas', detail: '電子契約 SaaS・宅建重説の専門領域(PoC 外妥当)' }],
  B8: [{ kind: 'crm', detail: '入居手続きの項目・タスク(鍵交換/チェック表/ライフライン)— 一部実装' }],

  // ── 収納管理 ──
  C1: [{ kind: 'crm', detail: '請求オブジェクト(月次・請求ステータス)' }],
  C2: [{ kind: 'saas', detail: 'FB 消込・口座振替は会計システムの領域(本番化フェーズで連携)' }],
  C3: [{ kind: 'crm', detail: '督促対象ビュー + 滞納ダッシュボード' }],
  C4: [
    { kind: 'saas', detail: '督促は外注市場が確立(家賃保証・督促)。督促状の帳票生成も専門領域' },
    { kind: 'tbd', detail: '自社発行する場合の帳票基盤は未定' },
  ],
  C5: [{ kind: 'saas', detail: '保証会社 API(代位弁済連携)の領域' }],
  C6: [{ kind: 'saas', detail: '分別管理(業法16条)は会計システム・口座管理の領域' }],

  // ── 入居者サポート ──
  D1: [
    { kind: 'crm', detail: 'Case(7 分類・Path・受付番号・履歴)' },
    { kind: 'bot', detail: 'ボット受付 → Case 自動起票(AWS フェーズ)。法 20 条報告への自動転記に直結' },
  ],
  D2: [{ kind: 'crm', detail: 'Case → 業者 Account・修繕タスク' }],
  D3: [{ kind: 'crm', detail: '緊急キュー(自動割当)' }],
  D4: [
    { kind: 'bot', detail: 'Amazon Connect + Lex による 24h 電話/ボット応対(AWS フェーズ)' },
    { kind: 'saas', detail: '24h コールセンターの外注市場が確立(併用可)' },
    { kind: 'crm', detail: 'Case 受け皿は完成' },
  ],
  D5: [
    { kind: 'crm', detail: '生活ルール FAQ(ゴミ出し/ペット/マニュアル)' },
    { kind: 'bot', detail: 'チャットボットの FAQ 自動応答(AWS フェーズ)' },
  ],
  D6: [{ kind: 'crm', detail: 'Case ベースの違反是正記録 — 一部実装' }],
  D7: [{ kind: 'tbd', detail: '保険事故対応は運用でカバー可(システム化は未定)' }],
  D8: [{ kind: 'tbd', detail: '事故物件・告知義務は運用でカバー可(システム化は未定)' }],

  // ── 建物管理 ──
  E1: [
    { kind: 'crm', detail: '物件/建物タスク(巡回・清掃)' },
    { kind: 'saas', detail: '巡回清掃の外注市場が確立(業者統制は CRM)' },
  ],
  E2: [{ kind: 'crm', detail: '建物管理タスク(期限超過検出・費用・業者)' }],
  E3: [{ kind: 'crm', detail: '推奨: Property の属性(受水槽有無等)→ 点検タスク自動生成 Flow — 次タスク候補(§4 優先度高)' }],
  E4: [
    { kind: 'crm', detail: '建物管理タスク(見積・発注・工程・費用・業者)' },
    { kind: 'saas', detail: '原状回復工事の外注市場が確立(業者統制は CRM)' },
  ],
  E5: [{ kind: 'saas', detail: '長期修繕計画は専門システムの領域(PoC 外妥当)' }],

  // ── オーナーサービス ──
  F1: [{ kind: 'crm', detail: '収支報告自動集計 — 実装中(Task #19)' }],
  F2: [{ kind: 'crm', detail: '推奨: 収支報告書を「管理業務報告書」に拡張(建物タスク実績 + Case 実績を自動転記)— 次タスク候補(§4 優先度高)' }],
  F3: [{ kind: 'saas', detail: '振込データ生成・送金実行は会計システムの領域(次段)' }],
  F4: [{ kind: 'tbd', detail: '年間収支報告(確定申告)は次段。会計連携を含め本番化フェーズで検討' }],
  F5: [{ kind: 'crm', detail: 'Opportunity・提案記録(賃料改定/リフォーム/AD)— 一部実装' }],

  // ── 更新 ──
  G1: [{ kind: 'crm', detail: '更新アラート(期日管理・案内自動化)' }],
  G2: [{ kind: 'tbd', detail: '更新契約書・合意書の帳票生成基盤は未定' }],
  G3: [{ kind: 'crm', detail: '推奨: LeaseContract に期日項目 + アラート Flow — 必要時(§4 優先度中)' }],

  // ── 解約・退去 ──
  H1: [{ kind: 'crm', detail: '解約 Flow(受付・予告期間管理)' }],
  H2: [{ kind: 'crm', detail: '解約理由項目・分析レポート' }],
  H3: [{ kind: 'saas', detail: '退去立会の外注市場が確立(Case・タスクで統制)' }],
  H4: [{ kind: 'saas', detail: '敷金精算計算は専門領域(PoC 外妥当)' }],
  H5: [{ kind: 'crm', detail: '工事タスク完了 → 部屋ステータス → 募集再開のループ' }],

  // ── 横断・基盤 ──
  I1: [{ kind: 'tbd', detail: '帳簿の備付け・5 年保存(業法18条)の手段未定(専門領域)' }],
  I2: [{ kind: 'crm', detail: 'FLS(項目レベルセキュリティ)/ 機微項目遮断 — 一部実装' }],
  I3: [{ kind: 'saas', detail: '帳票・電子契約は専門 SaaS の領域(本番化フェーズで連携方式を検討)' }],
  I4: [{ kind: 'saas', detail: '会計システムへの仕訳出力連携の領域' }],
  I5: [
    { kind: 'bot', detail: 'Amazon Connect + Lex(電話/チャット/SMS)— AWS フェーズ。アルバイト・外注コール層を代替' },
    { kind: 'crm', detail: 'Case への自動記録(受け皿完成)' },
  ],
  I6: [{ kind: 'crm', detail: '現状: 部屋のテキスト項目のみ。推奨: KeyLedger__c(鍵 × 出納履歴)— 必要時(§4 優先度中)' }],
};

export const getSolutions = (taskId: string): Solution[] => SOLUTIONS[taskId] ?? [];
