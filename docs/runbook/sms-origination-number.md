# SMS 発信番号(origination identity)取得・登録 Runbook

- 対象: 管理者(AWS アカウント所有者)と作業委譲先(Claude)
- 目的の全体像: ボット(Q in Connect AI エージェント)が資料送付を求められたとき、Lambda(mcp-server)の `send-doc` が `materialUrl = https://pmc-poc-demo.vercel.app/u/<unitId>` を返す。**電話チャネルではこの URL を SMS で発信者(=発信者の携帯)へ送る**。SMS の実送信には AWS **End User Messaging SMS**(旧 Pinpoint SMS / API: `pinpoint-sms-voice-v2`)の**発信元(origination identity)**が必要。本 runbook は**その番号・Sender ID の取得・登録・本番移行の手動手順**に集中する(SMS 送信コード・IAM・env 宣言はリポジトリ側で実装済み。Lambda から直接送るため Connect フロー配線は不要。§5 参照)。
- リージョン: **ap-northeast-1(東京)** / アカウント: **350655711289**(プロファイル `person-aws`)
- 関連: 電話番号そのものの取得(Connect の着信番号 = 米国番号 / 050)は [`aws-phase0-setup.md` §2-5・§3-4](./aws-phase0-setup.md) を参照。本書は**Connect の着信番号ではなく、SMS を送るための発信元**を扱う(別リソース)。
- 最終更新: **2026-08-17(§5・§7 更新)** — `send-doc` の SMS 実送信コード・IAM(`sms-voice:SendTextMessage`)・env(`ORIGINATION_NUMBER` / `SMS_CONFIGURATION_SET`)がリポジトリ側で実装済みになったため、§5(本番投入手順)と §7(チェックリスト)を実態に更新。全手順を「**目的 / 場所 / 実行 / 完了確認**」の 4 点セットで記載し、末尾で「実施済み(リポジトリ側)」と「ユーザ手動残作業」を分離

> **このドキュメントの読み方**
> - **§1 前提と設計**: なぜ SMS 発信元が要るか・リージョンと宛先国で手順が分岐する点(まず読む)
> - **§2 サンドボックス vs 本番**: 初期制約・宛先検証・本番移行申請
> - **§3 発信 identity の取得・登録**: 米国宛(10DLC / Toll-Free)/ 日本宛(Sender ID)/ プール・設定セット・opt-out
> - **§4 CLI 例**: `pinpoint-sms-voice-v2` の疎通手順(プレースホルダは `<...>`)
> - **§5 リポジトリ側との接続**: 取得した値を Lambda env へ入れる場所
> - **§6 コスト / コンプライアンス**
> - **§7 チェックリスト(実施済み / ユーザ手動残作業)**

---

## 1. 前提と設計

### 1-1. なぜ Connect の着信番号とは別に「SMS 発信元」が要るか

- **目的**: Connect の電話番号(着信・音声用)と、SMS を送るための発信元は**別サービス・別リソース**であることを最初に理解する
- **場所**: 概念整理(操作なし)
- **実行(事実)**:
  - Connect の着信番号(現行 `+1 402-810-7536` ほか)は**受話・音声ボット**のためのもの。**そこから SMS は送れない**
  - SMS 送信は **AWS End User Messaging SMS**(`pinpoint-sms-voice-v2`)が担い、**別途 origination identity**(電話番号 or Sender ID)を用意する必要がある([出典: sandbox](https://docs.aws.amazon.com/sms-voice/latest/userguide/sandbox.html))
- **完了確認**: 「Connect 着信番号 ≠ SMS 発信元」を理解し、以降の手順を End User Messaging SMS コンソール / `pinpoint-sms-voice-v2` API で行うと認識できていること

### 1-2. リージョン選定(宛先国で手順が分岐)

- **目的**: SMS 発信元は**リージョン別 + サンドボックス別**。本 PoC のどのリージョンに、どの宛先国向けに作るかを確定する
- **場所**: 概念整理 + End User Messaging SMS コンソール([https://console.aws.amazon.com/sms-voice/](https://console.aws.amazon.com/sms-voice/))
- **実行(判断基準)**:
  - **リージョンは Connect と同じ `ap-northeast-1` に統一する**(運用・IAM・監視を一本化)。サンドボックス / 本番アクセスは**リージョンごとに独立**(複数リージョンで送るなら各リージョンで本番申請が要る — [出典](https://docs.aws.amazon.com/sms-voice/latest/userguide/sandbox.html))
  - **宛先(受信者 = 発信者の携帯)の国で発信 identity が分岐する**:

  | 宛先(発信者の携帯) | 現状の該当 | 使う発信 identity | 節 |
  |---|---|---|---|
  | **米国 +1** | 現行 Connect 番号が米国のため、PoC の発信者はほぼ米国携帯 | **10DLC**(ブランド/キャンペーン登録)または **Toll-Free 番号検証** | §3-1 |
  | **日本 +81** | 050 移行後([phase0 §3-4](./aws-phase0-setup.md))は日本の携帯が発信者になる | **登録済み Sender ID**(日本は long code / short code をこの用途で自前取得する経路がない) | §3-2 |

  - **重要(日本宛の制約・公式表で裏取り)**: 公式の[国別対応表](https://docs.aws.amazon.com/sms-voice/latest/userguide/phone-numbers-sms-by-country.html)で **Japan (JP)** は **Supports long codes = No / Supports short codes = Yes / Supports Sender IDs = Yes**。したがって**日本宛は Sender ID を第一候補**とする(ロングコードは日本では非対応)。ショートコードは取得リードタイム・費用が大きく PoC 非現実的
- **完了確認**: 「`ap-northeast-1` で構築」「PoC 検証フェーズ(米国番号)は米国宛 = §3-1、050 移行後は日本宛 = §3-2」という分岐を確定できていること

---

## 2. サンドボックス vs 本番

### 2-1. サンドボックスの制約を把握する

- **目的**: 新規アカウントは SMS サンドボックスに入る。**検証済み宛先にしか送れない**制約を理解し、検証を設計する
- **場所**: End User Messaging SMS コンソール(ap-northeast-1)/ または `pinpoint-sms-voice-v2 describe-spend-limits`
- **実行(公式の制約 — [出典](https://docs.aws.amazon.com/sms-voice/latest/userguide/sandbox.html))**:
  - **月間 SMS 上限 $1.00(USD)**
  - **検証済み宛先番号にのみ送信可(最大 10 件)**
  - 宛先の検証は**その番号へ確認コードを SMS 送信**して行う(**各番号の最初の確認コードは無料**・以降は標準料金)。**確認コードの有効期限 15 分**
  - 宛先番号は**追加後 24 時間**は削除不可
  - 宛先国ごとの規制も併せて適用(例: 米国宛は先に米国番号の取得・登録が必要)
- **完了確認**: 「サンドボックス中は検証済み 10 件にしか送れない」「$1/月上限」を把握し、§4 の検証を検証済み宛先で回す前提が立っていること

### 2-2. 宛先電話番号の検証(サンドボックスでの疎通に必須)

- **目的**: サンドボックス中に SMS を実送信して疎通確認するため、受信端末(検証者の携帯)を検証済み宛先に登録する
- **場所**: End User Messaging SMS コンソール → **Verified destination numbers**、または §4-4 の CLI
- **実行**: §4-4 のコマンド(`create-verified-destination-number` → `send-destination-number-verification-code` → `verify-destination-number`)。E.164 形式(`+81901234...` / `+1206...`。スペース・ハイフン・括弧不可)
- **完了確認**: `list-verified-destination-numbers` に対象番号が **Status=Verified** で表示されること

### 2-3. 本番移行(production access)の申請

- **目的**: 検証済み宛先制限と $1/月上限を外し、任意の発信者へ SMS を送れるようにする
- **場所**: [AWS サポート — Service limit increase フォーム](https://console.aws.amazon.com/support/home#/case/create?issueType=service-limit-increase)(AWS ログイン必須。出典: [sandbox → moving to production](https://docs.aws.amazon.com/sms-voice/latest/userguide/sandbox.html))
- **実行**:
  1. ケース作成 → **Account and Billing** → **Service = Service Quotas**(または **AWS End User Messaging SMS (Pinpoint)**)
  2. **Requests** で **Region = ap-northeast-1**(Case details に書いても Requests にも必須)/ **Resource Type = General Limits** / **Quota = SMS Production Access** / **New quota value = 1**
  3. **Use case description** に以下を必ず含める(空欄不可・任意欄も埋める):
     - 送信元となるサイト/アプリ(例: `https://pmc-poc-demo.vercel.app`)
     - メッセージ種別: **Transactional**(資料 URL の送付 = 取引補助の情報。プロモーションではない)
     - 送信先の国(米国 / 日本)
     - **オプトインの取得方法**(発信者が通話中に「資料を SMS で送って」と明示要求した場合のみ送る旨)
     - **メッセージテンプレート例**(§6-2 の文面)
  4. **Preferred contact language = Japanese** 可 → Submit。初回応答は 24 時間以内、追加情報を求められることがある
- **完了確認**: ケース ID 発行 → 承認後、`describe-spend-limits` の上限が引き上がり、検証済み以外の宛先にも送信できること。**リージョンごとに個別申請**(ap-northeast-1 で送るなら ap-northeast-1 のケース)

---

## 3. 発信 identity の取得・登録

> §3-3(プール / 設定セット / opt-out)は**米国宛・日本宛の両方で共通の器**。先に器を作り、§3-1 か §3-2 の identity を割り当てる流れが分かりやすい。

### 3-1. 米国宛: 10DLC または Toll-Free

- **目的**: 米国の携帯へ A2P SMS を送る発信元を用意する(PoC 検証フェーズ = 現行米国 Connect 番号の発信者向け)
- **場所**: End User Messaging SMS コンソール → **Registrations** / **Phone numbers**(登録は The Campaign Registry / キャリア審査が絡む)
- **実行(2 択。PoC は Toll-Free を推奨)**:

  **(A) Toll-Free 番号の検証【PoC 推奨・最短】**
  - Toll-Free 番号を取得 → **Toll-free verification** を提出(会社名 / Web サイト / 住所 / 業務連絡先 / **単一のユースケース**)
  - 審査目安: **最大 15 営業日**([出典: TFN 登録](https://docs.aws.amazon.com/sms-voice/latest/userguide/registrations-tfn.html))
  - 却下されやすい点: 情報が不完全/不正確・**申請ユースケースと実送信内容の不一致**(例: OTP 用途で申請したのに資料送付に使う)・禁止カテゴリ該当。**登録したユースケース以外に使うと番号が失効**しうる
  - 未検証 Toll-Free は低スループットかつ規制でブロックされうる → **必ず検証を通す**

  **(B) 10DLC(ブランド/キャンペーン登録)**
  - 手順: **会社/ブランド登録 → (任意)vetting → キャンペーン登録(The Campaign Registry へ連携)→ 10DLC 番号取得 → キャンペーンへ紐付け**
  - 審査目安([出典: 10DLC 登録](https://docs.aws.amazon.com/sms-voice/latest/userguide/registrations-10dlc.html)):

    | ステップ | 米国法人 | 国外法人 |
    |---|---|---|
    | ブランド/会社登録 | 1〜2 営業日 | 最大 3 週間 |
    | vetting 申請 | 1〜2 営業日 | 最大 3 週間 |
    | キャンペーン登録 | 最大 4 週間 | 最大 4 週間 |
    | 10DLC 番号リクエスト | 最大 10 日 | 最大 10 日 |

  - スループット: 番号をキャンペーンに紐付けるのに約 14 日。既定 1 MPS(message part/秒)、未 vetting は AT&T 75 msg-part/分・T-Mobile 2,000 msg/日。**本 PoC は日本法人 = 国外法人扱いで登録が長期化しやすい** → 米国宛は **(A) Toll-Free 検証**で十分
- **完了確認**: `describe-phone-numbers` で対象番号が **Status=Active**、Toll-Free は verification が **Verified**(10DLC はキャンペーン紐付け済み)。§4-5 の `send-text-message` で検証済み宛先に着信

### 3-2. 日本宛: 登録済み Sender ID

- **目的**: 日本の携帯(050 移行後の発信者)へ SMS を送る発信元を用意する。**日本はロングコード非対応**のため Sender ID を使う
- **場所**: End User Messaging SMS コンソール → **Sender IDs** / **Registrations**、または §4-2 の `request-sender-id`
- **実行(事実に忠実に)**:
  - 公式[国別表](https://docs.aws.amazon.com/sms-voice/latest/userguide/phone-numbers-sms-by-country.html)で **Japan は Sender ID = Yes**(米国・英国・シンガポール等の「Registration required」脚注は**付いていない**)。したがって **`request-sender-id` で要求**する。Sender ID は英数字(取得したいブランド文字列。例: `PMCPOC`)
  - **注意(憶測を避けるための明記)**: 「登録が必須」の脚注が表に無い国でも、AWS は**dynamic Sender ID について任意の事前登録を完了しておくことを推奨**しており([Sender ID 概要](https://docs.aws.amazon.com/sms-voice/latest/userguide/sender-id.html))、**日本の規制・キャリア要件は変わりうる**。`request-sender-id` が追加情報や登録を求めてきた場合はサポート/コンソールの案内に従う(この点は申請時に AWS 側の最新指示で確定させる)
  - long code / short code を SMS 用に日本で自前取得する経路は現実的でない(表で long code = No、short code は高コスト・長リードタイム)
- **完了確認**: `describe-sender-ids` で対象 Sender ID が利用可能状態で表示され、§4-5 の `send-text-message` で日本の検証済み宛先へ着信(送信元表示が Sender ID になる)

### 3-3. Phone pool / configuration set / opt-out list の作成(共通の器)

- **目的**: 発信元をプールでまとめ、送信イベントを記録し、opt-out(STOP)を管理する運用基盤を作る
- **場所**: End User Messaging SMS コンソール、または §4-1・§4-3 の CLI
- **実行**:
  - **Phone pool**: 発信 identity(番号 / Sender ID)を束ねる器。障害時に発信元を差し替えやすくする → §4-1
  - **Configuration set**: 送信イベント(delivered / failed 等)を CloudWatch などへ出す設定。運用監視に使う → §4-3
  - **Opt-out list**: STOP を受けた宛先を保持し以後の送信を止める。米国宛は **STOP/HELP の自動応答**が既定で有効(§6-3)→ §4-3
- **完了確認**: `list-pool-originators` に identity が入り、configuration set と opt-out list が作成済みであること

---

## 4. CLI 例(`pinpoint-sms-voice-v2`)

> **CLAUDE.md の注意を反映**: ローカル aws CLI が古く一部の新 API サブコマンドが無い場合は、**scratchpad の venv に入れた最新 boto3 / 最新 CLI で実行する**([phase0 §1-3](./aws-phase0-setup.md))。以下は概念コマンド。プレースホルダは `<...>`。すべて `export AWS_PROFILE=person-aws` を前置し `--region ap-northeast-1` を付ける。

### 4-1. Phone pool の作成 + 発信元の割り当て

- **目的**: 発信元を束ねるプールを作り、番号 / Sender ID を割り当てる
- **場所**: ローカルターミナル(または venv)
- **実行**:

```bash
export AWS_PROFILE=person-aws

# (先に §4-2 で番号 or Sender ID を取得しておく)
# プール作成: 最初の originator を指定して作る
aws pinpoint-sms-voice-v2 create-pool \
  --origination-identity <PhoneNumberId または SenderId> \
  --iso-country-code <US または JP> \
  --message-type TRANSACTIONAL \
  --region ap-northeast-1

# 既存プールに originator を追加
aws pinpoint-sms-voice-v2 associate-origination-identity \
  --pool-id <PoolId> \
  --origination-identity <PhoneNumberId または SenderId> \
  --iso-country-code <US または JP> \
  --region ap-northeast-1
```

- **完了確認**: `aws pinpoint-sms-voice-v2 list-pool-originators --pool-id <PoolId> --region ap-northeast-1` に割り当てた identity が出ること

### 4-2. 発信元の要求(電話番号 / Sender ID)

- **目的**: 米国番号(§3-1)または日本 Sender ID(§3-2)を要求する
- **場所**: ローカルターミナル(または venv)
- **実行**:

```bash
export AWS_PROFILE=person-aws

# 米国 Toll-Free 番号を要求(§3-1 A)
aws pinpoint-sms-voice-v2 request-phone-number \
  --iso-country-code US \
  --message-type TRANSACTIONAL \
  --number-capabilities SMS \
  --number-type TOLL_FREE \
  --region ap-northeast-1
# → PhoneNumberId を控える。取得後に Toll-free verification を提出(§3-1)

# 日本向け Sender ID を要求(§3-2)
aws pinpoint-sms-voice-v2 request-sender-id \
  --sender-id <PMCPOC 等の英数字> \
  --iso-country-code JP \
  --message-types TRANSACTIONAL \
  --region ap-northeast-1
# → 追加登録を求められたらコンソール/サポートの案内に従う(§3-2 の注意)
```

- **完了確認**: `describe-phone-numbers` / `describe-sender-ids` に対象が表示され Status が想定どおり(番号は Active、Toll-Free は verification 状態を確認)

### 4-3. Configuration set / opt-out list の作成

- **目的**: 送信イベント記録と opt-out 管理の器を作る
- **場所**: ローカルターミナル(または venv)
- **実行**:

```bash
export AWS_PROFILE=person-aws

aws pinpoint-sms-voice-v2 create-configuration-set \
  --configuration-set-name pmc-poc-sms \
  --region ap-northeast-1

aws pinpoint-sms-voice-v2 create-opt-out-list \
  --opt-out-list-name pmc-poc-optout \
  --region ap-northeast-1
```

- **完了確認**: `list-configuration-sets` / `list-opt-out-lists` に作成物が出ること

### 4-4. 検証済み宛先の追加(サンドボックス疎通の前提)

- **目的**: サンドボックス中に送信テストするため、受信端末を検証済み宛先に登録する(§2-2)
- **場所**: ローカルターミナル(または venv)
- **実行**:

```bash
export AWS_PROFILE=person-aws

# 1) 宛先を登録
aws pinpoint-sms-voice-v2 create-verified-destination-number \
  --destination-phone-number <+81901234XXXX または +1206555XXXX> \
  --region ap-northeast-1
# → VerifiedDestinationNumberId を控える

# 2) その宛先へ確認コードを送信(最初の 1 回は無料)
aws pinpoint-sms-voice-v2 send-destination-number-verification-code \
  --verified-destination-number-id <VerifiedDestinationNumberId> \
  --verification-channel TEXT \
  --region ap-northeast-1

# 3) 受信した 6 桁コード(有効 15 分)で検証
aws pinpoint-sms-voice-v2 verify-destination-number \
  --verified-destination-number-id <VerifiedDestinationNumberId> \
  --verification-code <受信したコード> \
  --region ap-northeast-1
```

- **完了確認**: `list-verified-destination-numbers` で Status=Verified

### 4-5. SendTextMessage 疎通テスト

- **目的**: 発信元 → 検証済み宛先へ実際に SMS を送り、資料 URL 文面の到達を確認する
- **場所**: ローカルターミナル(または venv)
- **実行**:

```bash
export AWS_PROFILE=person-aws

aws pinpoint-sms-voice-v2 send-text-message \
  --destination-phone-number <検証済み宛先 (+81... / +1...)> \
  --origination-identity <PhoneNumberId / SenderId / PoolId> \
  --message-body "【PMC】ご案内した物件資料はこちら: https://pmc-poc-demo.vercel.app/u/<unitId>" \
  --message-type TRANSACTIONAL \
  --configuration-set-name pmc-poc-sms \
  --region ap-northeast-1
# → MessageId が返る
```

- **完了確認**: MessageId が返り、受信端末に SMS が着信。configuration set 経由の CloudWatch イベントで `delivered` を確認(送信 10 秒後以降)

---

## 5. 本番投入(コード・IAM・env は実装済み。残るは env への実番号投入のみ)

- **目的**: 取得した origination identity を Lambda(mcp-server)の env へ入れ、電話チャネルで `send-doc` が `materialUrl` を SMS 実送信できるようにする
- **場所**: `aws/terraform/lambda.tf` の `aws_lambda_function.mcp_server` の `environment.variables`(`ORIGINATION_NUMBER` / `SMS_CONFIGURATION_SET`。既定は空文字 `""`)
- **前提(すべて実装済み・リポジトリ側。ユーザ操作不要)**:
  - **送信コード**: `aws/lambda/mcp-server/tools.mjs` が、電話チャネル(有効な `phoneE164`)かつ部屋特定済み(`materialUrl` あり)のときだけ AWS SDK v3 `@aws-sdk/client-pinpoint-sms-voice-v2` の `SendTextMessage` を呼ぶ(実体は `aws/lambda/mcp-server/sms-client.mjs`)。**Connect フロー側の SMS 送出ブロックは不要 — Lambda から直接送る**
  - **AI への入力経路**: 電話チャネルではセッションデータ Lambda(`aws/lambda/qic-session-data`)が発信者番号を `{{$.Custom.callerPhoneNumber}}`(E.164)へ登録し、AI がそれを `send-doc` の `phoneE164` に渡す。チャットでは渡さない(`materialUrl` を提示するだけ)
  - **IAM**: mcp-server 実行ロールに `sms-voice:SendTextMessage` を付与済み(`aws/terraform/iam.tf` の `SendDocSmsTextMessage` statement。当該アカウント/リージョンの phone-number / pool / sender-id / configuration-set に限定)
  - **env 宣言**: `ORIGINATION_NUMBER` / `SMS_CONFIGURATION_SET` を `lambda.tf` に宣言済み(既定 `""` = 未設定 = 送信しない)
- **実行(本番投入 = 手運用。ここだけが残作業)**:
  1. §3〜§4 で origination identity(PhoneNumberId / SenderId / PoolId)と(任意で)configuration set を用意する
  2. `aws/terraform/lambda.tf` の 2 つの env を実値へ書き換える(実番号はコミットに含めない運用 — apply 時のローカル変更 / tfvars 等で投入):

     ```hcl
     ORIGINATION_NUMBER    = "<PhoneNumberId / SenderId / PoolId>"  # 例: pnbr-xxxx / senderid / pool-xxxx
     SMS_CONFIGURATION_SET = "pmc-poc-sms"                          # 任意。使わないなら "" のまま
     ```

  3. `aws/terraform/` で `plan` → `apply`([phase0 §2-2](./aws-phase0-setup.md) と同じ)
- **挙動(env の状態別・実装どおり)**:
  - `ORIGINATION_NUMBER` **未設定/空**(現状): SMS を送らず、`send-doc` 応答に `smsSent:false, smsReason:"not-configured"` を付与(資料照会・`materialUrl` は成功のまま = グレースフル)
  - `ORIGINATION_NUMBER` **設定済み**: 電話チャネルで `SendTextMessage` を実行し `smsSent:true`。送信例外時は `smsSent:false, smsReason:"send-failed"`(照会は成功のまま)
  - **チャット**(phoneE164 無し): SMS 関連フィールドを付けず `materialUrl` のみ返す
- **完了確認**: `terraform plan` に env 2 値の変更のみ(他リソースにドリフトなし)。実機は §4-4 で検証者の携帯を検証済み宛先へ登録 → その番号から架電 → `send-doc` 応答に `smsSent:true` + 受信端末に着信。configuration set 経由の CloudWatch イベントで `delivered` を確認

---

## 6. コスト / コンプライアンス注意

### 6-1. コスト

- **目的**: 想定外課金を避ける
- **実行(事実)**:
  - **A2P SMS は 1 通ごとの従量課金**(宛先国・キャリアで単価が異なる)+ 発信元の維持費(Toll-Free / 10DLC 番号は月額、10DLC は登録・キャンペーン費が別途)。単価は [End User Messaging Pricing](https://aws.amazon.com/end-user-messaging/pricing/) を都度確認
  - サンドボックス中は **$1/月**が実質の上限。本番後は `set-text-message-spend-limit-override` で上限を明示設定して暴発を防ぐ
- **完了確認**: 発信元維持費 + 想定送信量 × 単価を見積もり、spend limit を設定していること

### 6-2. メッセージテンプレート(本番申請 §2-3 と実送信で共用)

- **目的**: 審査で提出する文面と実送信文面を一致させる(不一致は却下・失効要因)
- **実行(例)**:

  ```text
  【PMC】お問い合わせいただいた物件の資料をお送りします。
  https://pmc-poc-demo.vercel.app/u/<unitId>
  配信停止は「STOP」と返信してください。
  ```

- **完了確認**: 申請ユースケース(Transactional / 資料送付)と実文面が一致していること

### 6-3. Opt-out(STOP)対応義務

- **目的**: 受信者の配信停止権を担保する(規制・キャリア要件)
- **実行**:
  - 米国宛は **STOP / UNSUBSCRIBE / HELP の自動応答が既定で有効**(自動 opt-out list へ登録)。日本宛でも文面に停止方法を明記し、STOP を受けたら §4-3 の opt-out list で送信を止める
  - opt-out 済み宛先へは送らない(§4-3 の list を送信前に尊重)
- **完了確認**: STOP 返信 → 以後その宛先へ送られないこと(opt-out list に載る)

### 6-4. PoC 検証用途の注記

- 本 SMS 経路は**技術検証(PoC)用途**。日本の一般顧客向けの本運用は、050 移行(発信者が +81 化)+ 日本 Sender ID の登録要件確定 + 本番アクセス取得が揃ってから。**発信者への公開・案内には検証中番号/暫定 Sender ID を使わない**

---

## 7. チェックリスト

### 7-1. 実施済み(リポジトリ側で用意済み)

- [x] `send-doc` ツールが `materialUrl = https://pmc-poc-demo.vercel.app/u/<unitId>` を合成して返す(`aws/lambda/mcp-server/tools.mjs`。`VERCEL_BASE_URL` で上書き可)
- [x] **`send-doc` の SMS 実送信コード**(`aws/lambda/mcp-server/tools.mjs` + `sms-client.mjs`)。電話チャネル(有効な `phoneE164`)かつ `materialUrl` あり のときだけ `SendTextMessage` を実行。チャットは非送信。`not-configured` / `send-failed` はグレースフル(照会は成功のまま)
- [x] **IAM `sms-voice:SendTextMessage` 付与**(`aws/terraform/iam.tf` の `SendDocSmsTextMessage`。account/region の phone-number / pool / sender-id / configuration-set に限定)
- [x] **`ORIGINATION_NUMBER` / `SMS_CONFIGURATION_SET` を Lambda env に宣言**(`aws/terraform/lambda.tf`。既定 `""` = 未設定 = グレースフル no-op)
- [x] `VERCEL_BASE_URL` を Lambda env に定義済み(`aws/terraform/lambda.tf`)
- [x] SMS の思想上のスタブ(`sms-otp`)が `NotImplemented` をグレースフルに返す実装(未提供時の応答パターンの前例)
- [x] 本 runbook(取得・登録・本番移行の手動手順)

### 7-2. ユーザ手動残作業(この runbook の対象)

- [ ] **リージョン確定**: `ap-northeast-1` で End User Messaging SMS を使うと決定(§1-2)
- [ ] **宛先分岐の確定**: PoC 検証(米国宛)= §3-1 / 050 移行後(日本宛)= §3-2
- [ ] **【米国宛】** Toll-Free 番号取得 + Toll-free verification 提出(推奨。最大 15 営業日) — もしくは 10DLC 登録(§3-1)
- [ ] **【日本宛】** `request-sender-id` で Sender ID 要求、AWS の登録要件があれば充足(§3-2)
- [ ] **プール / configuration set / opt-out list 作成**(§3-3・§4-1・§4-3)
- [ ] **検証済み宛先を登録**(検証者の携帯。§2-2・§4-4)
- [ ] **`send-text-message` で疎通テスト**(検証済み宛先へ資料 URL 文面。§4-5)
- [ ] **本番移行申請**(Service Quotas / SMS Production Access / Region=ap-northeast-1。§2-3)
- [ ] **spend limit 設定**(§6-1)
- [ ] **取得値を Lambda env(`ORIGINATION_NUMBER` / 任意 `SMS_CONFIGURATION_SET`)へ反映 → `terraform apply`**(§5)。**送信コード・IAM・env 宣言は実装済みのため、実番号を入れて apply すれば即有効化される**(Connect フロー配線は不要)
- [ ] 完了後、[`PROJECT-STATE.md`](../PROJECT-STATE.md) と [phase0 §1-1 現在地サマリ](./aws-phase0-setup.md) を更新
