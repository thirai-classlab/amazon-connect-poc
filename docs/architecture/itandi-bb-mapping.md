# ITANDI BB API ⇔ 賃貸管理 CRM(Salesforce)項目マッピング

## 1. 概要

### 1.1 ITANDI BB API

- ベース URL: `https://api.itandibb.com`(OpenAPI 3.0、タイトル: "ITANDI BB API")
- エンドポイント(3 本、いずれも POST):

| エンドポイント | 概要 | 本 CRM との関連 |
|---|---|---|
| `POST /api/v3/rent_residential_rooms/search` | 賃貸居住用部屋一覧の取得 | **主対象**。Property__c / Unit__c と対応 |
| `POST /api/v3/sale_residential_rooms/search` | 売買居住用部屋一覧の取得 | 対象外(賃貸管理 CRM のため)。ただし `management`(建物管理)スキーマはこちらにのみ存在 |
| `POST /api/v3/rent_business_offers/search` | 賃貸事業用募集一覧の取得 | 対象外(居住用のみ扱う) |

> **注記(仕様書の欠落)**: 提供された OpenAPI 仕様には **requestBody(検索条件)の定義および認証方式(securitySchemes)が記載されていない**。実装時は ITANDI BB の正式な API ドキュメント/契約情報で検索パラメータと認証(API キー等)を別途確認すること。本書はレスポンススキーマのみを根拠とする。

### 1.2 連携ユースケース(将来)

1. **空室情報の取得・同期**: ITANDI BB の募集中部屋を定期取得し、Property__c(建物)/ Unit__c(部屋)へ upsert。`status_type` / `current_state_type` を CRM の空室ステータスへ変換。
2. **配信同期**: CRM 側の募集条件変更を ITANDI BB 掲載内容と突合(`offer_conditions_updated_at` で差分検知)。
3. **ボットの物確応答の裏付け**: ボイスボット/チャットボットが仲介会社からの物件確認(物確)に応答する際、`is_bukkaku_necessary`・`status_type`・`viewing_available_from` 等を参照して回答精度を担保。

### 1.3 マッピングの前提

- ITANDI 側プロパティは `rent_residential_rooms` レスポンスの `rooms[]` 要素基準。
- ITANDI の金銭項目は `Money` 型(`amount` + `unit_type`(month/yen/percent)+ `tax_type` + `yen`)。CRM は通貨(円)単体のため、**変換時は `yen`(税抜円換算値)を採用**し、`unit_type: month`(◯ヶ月)の原表記が必要な場合はテキスト項目に併記する方針とする。
- 「対応区分」の凡例: **対応** = 双方に項目あり / **部分** = 型・粒度の変換が必要(要注意) / **CRM のみ** / **ITANDI のみ**。
- ⭐ 印 = 今回のギャップ解消で **CRM へ追加実装が承認済み(実装中)** の新設項目。

---

## 2. 項目マッピング表

### 2.1 金銭系

| ITANDI BB(rooms[]) | 型 | CRM オブジェクト.項目 | ラベル | 対応区分 | 備考 |
|---|---|---|---|---|---|
| `chinryo` | Money | Unit__c.Rent__c | 募集賃料 | 対応 | `yen` を採用 |
| `kanrihi` | Money | Unit__c.CommonFee__c | 共益費 | 部分 | **要注意**: ITANDI は管理費(kanrihi)と共益費(kyoekihi)が別項目。CRM は共益費 1 項目のため合算または片方採用のルール決めが必要 |
| `kyoekihi` | Money | Unit__c.CommonFee__c | 共益費 | 部分 | 同上 |
| `shikikin` | Money | Unit__c.Deposit__c | 敷金 | 対応 | `unit_type: month`(◯ヶ月)の場合は賃料換算して円で格納 |
| `reikin` | Money | Unit__c.KeyMoney__c | 礼金 | 対応 | 同上 |
| `shikikin_tsumimashi` | object(type + Money) | Unit__c.ShikikinTsumimashi__c ⭐ | 敷金積増 | 対応 | `type`(pet_ownership: ペット飼育 / smoker: 喫煙者 / child: 子供)は備考系項目へ併記 |
| `shikibiki` | object(type + Money) | Unit__c.Shikibiki__c ⭐ | 敷引 | 対応 | `type`: money_specified(金額指定)/ actual(実費) |
| `hoshokin` | Money | Unit__c.Hoshokin__c ⭐ | 保証金 | 対応 | |
| `hoshokin_shokyaku` | object(payment_period_type + Money) | Unit__c.HoshokinShokyaku__c ⭐ | 保証金償却 | 対応 | `payment_period_type`: every_year(毎年)/ renewal(更新時)/ cancel(解約時) |
| `kenrikin` | Money | Unit__c.Kenrikin__c ⭐ | 権利金 | 対応 | |
| `koshinryo` | object(type + Money) | Unit__c.RenewalFeeNote__c | 更新料 | 部分 | **要注意**: CRM はテキスト(80)。「新賃料(new)/旧賃料(old)◯ヶ月」等の文字列化が必要 |
| `kokokuhi` | object(type + Money) | Unit__c.AdFee__c | AD(広告料)条件 | 部分 | **要注意**: CRM はテキスト(50)。`type`(no: なし / yes: あり / confirmation: 相談)+ 金額の文字列化 |
| `free_rent` | object(free_type + Term + fixed_yen) | Unit__c.FreeRentMonths__c | フリーレント(月) | 部分 | **要注意**: `free_type: fixed`(固定金額)は月数で表現不可。free_type(chinryo_and_kyoekihi / chinryo / fixed)の別も CRM では持てない |
| `hoshoryo.use_type` | enum | Unit__c.GuarantorCompanyRequirement__c | 保証会社利用 | 部分 | **要注意**: ITANDI 7 区分 → CRM 3 区分(§3.7 参照) |
| `hoshoryo.remarks` | string | Unit__c.GuaranteeFeeNote__c ⭐ | 保証料備考 | 対応 | 保証料率・保証会社名等のテキスト |
| `insurance` | object(obligation_type + name + Money + Term) | Unit__c.FireInsuranceFee__c | 火災保険料(2年) | 部分 | **要注意**: CRM は金額のみ。加入義務区分(no: 加入不要 / yes: 加入要)・保険名・期間は失われる。期間が 2 年以外の場合は換算ルール要検討 |
| `water_charge_type` | enum | Unit__c.WaterChargeType__c ⭐ | 水道料区分 | 対応 | meter_inspection: メーター検針 / fixed: 固定割当 / free: 無料 / included: 賃料込み |
| `other_costs[]` | OtherCost 配列 | Unit__c.OtherInitialCostNote__c | その他初期費用備考 | 部分 | **要注意**: 構造化配列 → 長文テキストへ集約。ただし `type: key_exchange`(鍵交換費用)のみ Unit__c.KeyExchangeFee__c へ、`type: fire_insurance` は FireInsuranceFee__c へ振り分け可 |
| `other_costs[]`(type: key_exchange) | OtherCost | Unit__c.KeyExchangeFee__c | 鍵交換費用 | 対応 | 上記の振り分け先 |
| `car_parking_rent.chinryo` | Money | Property__c.ParkingFee__c | 駐車場月額料金 | 対応 | ITANDI では部屋単位、CRM では建物単位の点に注意 |
| `car_parking_rent`(present_type / parking_available 等) | object | Property__c.ParkingType__c | 駐車場 | 部分 | **要注意**: §3.8 参照。屋内外区分(indoor/outdoor)は CRM に無し |
| `bicycle_parking_chinryo` | Money | — | — | ITANDI のみ | CRM は Property__c.HasBicycleParking__c(有無)のみで賃料項目なし |
| `motorbike_parking_chinryo` | Money | — | — | ITANDI のみ | 同上(HasMotorcycleParking__c) |

### 2.2 契約系

| ITANDI BB(rooms[]) | 型 | CRM オブジェクト.項目 | ラベル | 対応区分 | 備考 |
|---|---|---|---|---|---|
| `status_type` | enum | Unit__c.Status__c | 空室ステータス | 部分 | **要注意**: §3.1 参照(売止・募集停止が変換不能) |
| `current_state_type` | enum | Unit__c.CurrentCondition__c | 現況 | 部分 | **要注意**: §3.2 参照(売買・土地系の値が変換不能) |
| `contract.type` | enum | Unit__c.LeaseType__c | 契約種別 | 対応 | §3.4 参照 |
| `contract.term` | Term | Unit__c.ContractTerm__c | 契約期間 | 部分 | **要注意**: CRM はテキスト(40)。期間区分(term: ◯年◯ヶ月間 / due: ◯年◯月◯日まで)を含め文字列化 |
| `contract.renewal_type` | enum | — | — | ITANDI のみ | 更新・再契約可否区分(unavailable / available / conditionally_available)。RenewalFeeNote__c へ備考として併記は可 |
| `contract.cancellation_notice_period` | object | — | — | ITANDI のみ | 解約告知時期(days_before: ◯日前 / months_before: ◯ヶ月前 + value) |
| `property_transfer_period` | object(type + Date) | Unit__c.AvailableDate__c | 入居可能日 | 部分 | **要注意**: `type: scheduled`(予定)+ date のみ日付化可能。immediate(即時)/ contracted(契約後)/ confirmation(相談)は日付で表現不可 |
| `deal_type` | enum | — | — | ITANDI のみ | 取引態様(agent / exclusive / strict / seller / lender / placeholder / distributor / other)。管理会社直の PoC では不要 |
| `advertisement_reprint_available_type` | enum | — | — | ITANDI のみ | 広告転載可否(unavailable / confirmation_required / available) |
| `never_living_type` | enum | — | — | ITANDI のみ | 未入居区分(yes: 未入居 / no: 入居済) |
| `offer_conditions_updated_at` | date-time | — | — | ITANDI のみ | 募集条件更新日時。同期の差分検知キーとして連携基盤側で利用推奨(CRM 項目化は任意) |
| — | — | LeaseContract__c(オブジェクト) | 賃貸借契約 | CRM のみ | 契約実績は CRM 固有領域。ITANDI は募集情報のみ |
| — | — | Application__c(オブジェクト) | 入居申込 | CRM のみ | 同上 |

### 2.3 建物系(主に Property__c)

| ITANDI BB(rooms[]) | 型 | CRM オブジェクト.項目 | ラベル | 対応区分 | 備考 |
|---|---|---|---|---|---|
| `property_id` | number | — | — | ITANDI のみ | **要注意**: 物件ユニーク ID。同期を実装する場合は外部 ID 項目(例: ItandiPropertyId__c、External ID 属性)を新設して upsert キーにすることを強く推奨 |
| `building_name.name` | string | Property__c.Name | 物件名 | 対応 | `public_type`(public / private)が private の場合の扱いに注意 |
| `building_name.public_type` | enum | — | — | ITANDI のみ | 建物名公開区分 |
| `address`(zipcode / prefecture_value / city / town / street_and_block) | object | Property__c.Address__c | 住所 | 部分 | **要注意**: 構造化住所 → 単一テキスト(255)へ連結。prefecture_value は 1〜47 の都道府県番号(JIS コード相当)で名称変換が必要 |
| `address.coordinate`(latitude / longitude) | object | — | — | ITANDI のみ | 緯度経度。CRM 標準の Geolocation 型項目の追加は将来検討 |
| `construction_date`(year / month) | object | Property__c.BuiltYear__c / BuiltYearMonth__c | 築年(西暦)/ 築年月 | 対応 | year → BuiltYear__c、year+month → BuiltYearMonth__c(day は 1 日固定等のルール要)。`ten_days_type`(上旬/中旬/下旬)は失われる |
| `structure.type` | enum | Property__c.Structure__c | 構造 | 部分 | **要注意**: ITANDI 12 区分 → CRM 4 区分(木造/鉄骨造/RC造/SRC造)。§3.9 参照 |
| `story.above_ground` | integer | Property__c.TotalFloors__c | 総階数(階建) | 対応 | |
| `story.basement` | integer | — | — | ITANDI のみ | 地下階数。PoC では不要 |
| `rooms_total_count` | integer | Property__c.TotalUnits__c | 総戸数 | 対応 | |
| `building_detail_type` | enum | — | — | ITANDI のみ | 建物詳細区分(mansion / apartment / detached_house 等 19 区分)。CRM に物件種別項目が無い。将来検討 |
| `nearby_train_stations[]` | 配列 | Property__c.NearestStation__c / WalkMinutes__c | 最寄駅 / 駅徒歩(分) | 部分 | **要注意**: CRM は 1 駅のみ。先頭要素の `station.line_name` + `station.name` を NearestStation__c(80)へ、`reaches[]` のうち `transportation_type: walk` の `minutes` を WalkMinutes__c へ。バス経由(bus + nearby_bus_stop)は表現不可 |
| `nearby_places[]` | 配列 | — | — | ITANDI のみ | 周辺施設(スーパー・学校等 24 区分)。PoC では不要 |
| `building_option_values[]` | int enum 配列 | Property__c の設備チェックボックス群 | — | 部分 | 16010 は建物設備コードに無いため注意: オートロックは部屋側 16010。建物側は 19040 → HasElevator__c、19090 → HasBicycleParking__c、19091 → HasMotorcycleParking__c、21031 → GarbageDisposal24h__c、16072(管理人常駐)は ManagerType__c=常駐 の傍証に利用可 |
| `building_images[]` | Image 配列 | Property__c.ImageUrl__c | 画像URL | 部分 | **要注意**: CRM は 1 URL のみ。`type: appearance`(外観)の先頭 1 枚を採用推奨(§3.6) |
| `management_company`(id / name / phone_number / contact_url) | object | — | — | ITANDI のみ | 自社が管理会社である前提の PoC では不要。他社物件を扱う場合は Account 連携を将来検討 |
| — | — | Property__c.NameKana__c | 物件名カナ | CRM のみ | ITANDI に無し(ボイスボット読み上げ用) |
| — | — | Property__c.ConstructionCompany__c | 施工会社 | CRM のみ | |
| — | — | Property__c.Owner__c | オーナー(Account) | CRM のみ | 賃貸管理固有 |
| — | — | Property__c.ManagementType__c | 管理形態(集金代行/サブリース/媒介) | CRM のみ | ITANDI の management.form_type(自主管理/一部委託/全部委託)とは概念が異なるため対応させない |
| — | — | Property__c.EmergencyContact__c | 緊急連絡先 | CRM のみ | |
| — | — | Property__c.InternetType__c | インターネット設備 | CRM のみ(導出可) | 部屋設備コード 15012(光ファイバー)/ 15021(インターネット無料)/ 15011(CATV)から推定可能だが「無料/個別契約」の区別は不完全 |

### 2.4 部屋系(主に Unit__c)

| ITANDI BB(rooms[]) | 型 | CRM オブジェクト.項目 | ラベル | 対応区分 | 備考 |
|---|---|---|---|---|---|
| `room_number.number` | string | Unit__c.RoomNumber__c | 部屋番号 | 対応 | `public_type: private`(非公開)の場合の掲載制御に注意 |
| `building_number` | string | — | — | ITANDI のみ | 棟番号。単棟前提の PoC では不要 |
| `floor_entrance`(number + position_type) | FloorPosition | Unit__c.Floor__c | 所在階 | 部分 | **要注意**: `position_type: basement`(地下)は CRM の正数項目で表現不可(負数運用等のルール要) |
| `floor_area.area.amount` | Area | Unit__c.AreaSqm__c | 専有面積(㎡) | 部分 | **要注意**: `unit_type` が square_meter 以外(tsubo: 坪 / tatami: 帖)の場合は換算が必要。`measurement_type`(internal: 内法 / wall: 壁芯)は失われる |
| `layout`(type + total_count) | object | Unit__c.Layout__c | 間取り | 対応 | `total_count` + `type` を大文字化して文字列合成(例: total_count=3, type=ldk → "3LDK")。`spaces[]` の部屋別詳細は失われる |
| `main_lighting_direction_type` | enum | Unit__c.Direction__c | 向き(主要採光面) | 対応 | §3.5 参照(8 方位、完全対応) |
| `room_option_values[]` | int enum 配列 | Unit__c.Amenities__c(複数選択)ほか | 主要設備 | 部分 | **要注意**: §3.10 の対応コードのみ変換。それ以外のコード(150 種超)は失われる。11010(バス・トイレ別)は IsBathToiletSeparate__c へ |
| `room_option_values[]`(11010) | int | Unit__c.IsBathToiletSeparate__c | バス・トイレ別 | 対応 | |
| `pet_negotiation.pet_available_type` | enum | Unit__c.PetPolicy__c | ペット可否 | 部分 | **要注意**: §3.3 参照。「可」の内訳は `pet_availabilities[]`(pet_type: big_dog / small_dog / cat / other)を参照して決定 |
| `pet_negotiation.remarks` | string | — | — | ITANDI のみ | ペット条件備考。PetPolicy__c 選択肢に収まらない条件は失われる |
| `room_images[]` | Image 配列 | Unit__c.ImageUrl__c | 画像URL | 部分 | **要注意**: CRM は 1 URL のみ。`type: madori`(間取り)の先頭 1 枚を採用推奨(§3.6) |
| `vr_image_url` | string | Unit__c.VrImageUrl__c ⭐ | VR画像URL | 対応 | スペースリー社の VR 画像 URL |
| — | — | Unit__c.MaisokuUrl__c | マイソクURL | CRM のみ | ITANDI に無し |
| — | — | Unit__c.Image__c / Property__c.Image__c | 写真(数式) | CRM のみ | ImageUrl__c からの表示用数式項目。同期対象外 |

### 2.5 運用系(物確・内見・業者間連絡)

| ITANDI BB(rooms[]) | 型 | CRM オブジェクト.項目 | ラベル | 対応区分 | 備考 |
|---|---|---|---|---|---|
| `kyakuduke_message` | string | Unit__c.KyakudukeMessage__c ⭐ | 客付業者メッセージ | 対応 | ボットの物確応答の定型文ソースに利用 |
| `memo_for_broker` | string | Unit__c.MemoForBroker__c ⭐ | 仲介会社向けメモ | 対応 | 同上(社外秘レベルの表示制御に注意) |
| `is_bukkaku_necessary` | boolean | — | — | ITANDI のみ | 物件確認必要有無。**ボット物確ユースケースの中核情報**のため、同期実装時にチェックボックス追加を将来検討 |
| `key_unlock_way_detail` | string | Unit__c.KeyManagement__c | 鍵管理方法 | 部分 | 概念は近い(解錠方法 vs 鍵管理)。内見案内用として KeyManagement__c へ格納可 |
| `viewing_available_from` | date | — | — | ITANDI のみ | 内見可能開始日。ViewingReservation__c(内見予約)連携時に将来検討 |
| `viewing_note` | string | — | — | ITANDI のみ | 内見時注意事項。同上 |
| `electricity_start_date` | object | — | — | ITANDI のみ | 通電開始日。内見案内の付帯情報 |
| `remarks` | string(max 2400) | — | — | ITANDI のみ | 汎用備考。必要なら OtherInitialCostNote__c 等へ集約可だが用途が異なるため対応させない |
| `management.method_type` | enum | Property__c.ManagerType__c | 管理人形態 | 部分 | **要注意**: `management` スキーマは**売買居住用(sale_residential_rooms)レスポンスにのみ存在**し、賃貸居住用レスポンスには含まれない。賃貸では建物設備コード 16072(管理人常駐)が唯一の手掛かり。§3.11 参照 |

---

## 3. enum 値マッピング表

### 3.1 status_type(募集状況区分)⇔ Unit__c.Status__c(空室ステータス)

| ITANDI 値 | 意味 | CRM 値 | 判定 |
|---|---|---|---|
| `available` | 募集中 | 空室 | 対応 |
| `offered` | 申込あり | 申込中 | 対応 |
| `contracted` | 成約済み | 入居中 | **要注意**(部分対応): 成約済み=入居開始とは限らない(入居前成約あり)。同期時は「入居中」へ丸める運用 |
| `sales_suspension` | 売止 | — | **要注意**(変換不能): 対応値なし。「募集対象外」を表す運用ルールが必要 |
| `stopped` | 募集停止 | — | **要注意**(変換不能): 同上 |
| — | — | 退去予定 | CRM のみ(ITANDI からは生成されない。管理業務側で設定) |
| — | — | リフォーム中 | CRM のみ(同上) |

### 3.2 current_state_type(現況種別)⇔ Unit__c.CurrentCondition__c(現況)

| ITANDI 値 | 意味 | CRM 値 | 判定 |
|---|---|---|---|
| `empty` | 空き/更地 | 空室 | 対応 |
| `occupied` | 居住中 | 居住中 | 対応 |
| `rented` | 賃貸中 | 居住中 | **要注意**(部分対応): 「賃貸中」を「居住中」へ丸める |
| `refurbishment` | 改装中 | リフォーム中 | 対応 |
| `uncompleted` | 建設中 | 未完成 | 対応 |
| `not_started` | 未着工 | 未完成 | **要注意**(部分対応): 「未着工」を「未完成」へ丸める |
| `completed` | 完成済 | 空室 | **要注意**(部分対応): 新築完成済=空室とみなす運用 |
| `built` | 建物有 | — | **要注意**(変換不能): 売買・土地系の値。賃貸同期では除外 |
| `destructible` | 建物有 更地引渡可 | — | **要注意**(変換不能): 同上 |
| `unbuilt` | 未造成 | — | **要注意**(変換不能): 同上 |
| `other` | その他 | — | **要注意**(変換不能): 個別判断 |
| — | — | 退去予定 | CRM のみ |

### 3.3 pet_negotiation.pet_available_type(ペット利用可否区分)⇔ Unit__c.PetPolicy__c(ペット可否)

| ITANDI 値 | 意味 | CRM 値 | 判定 |
|---|---|---|---|
| `unavailable` | 不可 | 不可 | 対応 |
| `conditionally_available` | 条件付き可 | 相談 | **要注意**(部分対応): 「条件付き可」≠「相談」だが最も近い値へ丸める |
| `available` | 可 | 可(小型犬) / 可(猫) / 可(犬猫) | **要注意**(部分対応): `pet_availabilities[]` の `pet_type`(big_dog / small_dog / cat / other)と `available_type` を見て選択。小型犬のみ可 → 可(小型犬)、猫のみ可 → 可(猫)、犬猫とも可 → 可(犬猫)。**大型犬(big_dog)のみ可・その他(other)は表現不可** |
| `unknown` | 不明 | — | **要注意**(変換不能): 空欄(未設定)とする |

### 3.4 contract.type(契約区分)⇔ Unit__c.LeaseType__c(契約種別)

| ITANDI 値 | 意味 | CRM 値 | 判定 |
|---|---|---|---|
| `normal` | 普通借家・借地 | 普通借家 | 対応 |
| `fixed` | 定期借家・借地 | 定期借家 | 対応 |

完全対応(居住用のため「借地」の読みは無視して良い)。

### 3.5 main_lighting_direction_type(主要採光面区分)⇔ Unit__c.Direction__c(向き)

| ITANDI 値 | CRM 値 | | ITANDI 値 | CRM 値 |
|---|---|---|---|---|
| `north` | 北 | | `south` | 南 |
| `north_east` | 北東 | | `south_west` | 南西 |
| `east` | 東 | | `west` | 西 |
| `south_east` | 南東 | | `north_west` | 北西 |

8 方位すべて完全対応。

### 3.6 Image.type(画像区分)⇔ 画像の採用ルール

CRM は Property__c.ImageUrl__c / Unit__c.ImageUrl__c 各 1 URL のみのため、**区分による採用優先順位**として扱う(全 26 区分の格納は不可 = 部分対応)。

| ITANDI 値 | 意味 | CRM での扱い |
|---|---|---|
| `madori` | 間取り | **Unit__c.ImageUrl__c の第 1 優先**(room_images から) |
| `appearance` | 外観 | **Property__c.ImageUrl__c の第 1 優先**(building_images から) |
| `building_entrance` / `lobby` / `parking` / `trunc_space` | エントランス / ロビー / 駐車場 / その他共用部 | Property__c 側の次点候補 |
| `living` / `bed_room` / `children_room` / `other_room` / `kitchen` / `bathroom` / `toilet` / `washroom` / `closet` / `balcony` / `garden` / `entrance` | 居室・水回り等 | Unit__c 側の次点候補 |
| `security` / `other_equipment` / `view` / `map` / `around` / `layout` / `shoene_label` / `other` | セキュリティ / その他設備 / 眺望 / 地図 / 周辺 / 配置 / 省エネラベル / その他 | **要注意**(格納先なし): 採用対象外。複数画像の保持は将来検討(ContentDocument 等) |

### 3.7 hoshoryo.use_type(保証利用区分)⇔ Unit__c.GuarantorCompanyRequirement__c(保証会社利用)

| ITANDI 値 | 意味 | CRM 値 | 判定 |
|---|---|---|---|
| `not_required` | 不要 | 不要 | 対応 |
| `optional` | 任意加入 | 任意 | 対応 |
| `required` | 利用必須 | 利用必須 | 対応 |
| `guarantor_company_required` | 要保証会社加入 | 利用必須 | **要注意**(部分対応) |
| `guarantor_required` | 要連帯保証人 | — | **要注意**(変換不能): 保証会社ではなく連帯保証人。GuaranteeFeeNote__c ⭐ に原文を残す |
| `guarantor_and_guarantor_company_required` | 要保証会社+連帯保証人 | 利用必須 | **要注意**(部分対応): 連帯保証人要件は GuaranteeFeeNote__c に併記 |
| `company_or_guarantor_required` | 保証会社または連帯保証人 | — | **要注意**(変換不能): 択一条件は表現不可。GuaranteeFeeNote__c に原文を残す |

### 3.8 car_parking_rent ⇔ Property__c.ParkingType__c(駐車場)

| ITANDI 値の組合せ | CRM 値 | 判定 |
|---|---|---|
| `present_type: present` + `place_type: inside` + `parking_available.type: available` | 敷地内(空きあり) | 対応 |
| `present_type: present` + `place_type: inside` + `parking_available.type: unavailable` | 敷地内(満車) | 対応 |
| `present_type: present` + `place_type: outside` | 近隣駐車場紹介 | **要注意**(部分対応): 「敷地外あり」を「近隣紹介」と読み替え |
| `present_type: absent` | なし | 対応 |
| `present_type: unknown` / `parking_available.type: confirmation_required` | — | **要注意**(変換不能): 空欄とし人手確認 |

### 3.9 structure.type(建物構造)⇔ Property__c.Structure__c(構造)

| ITANDI 値 | 意味 | CRM 値 | 判定 |
|---|---|---|---|
| `wooden` | 木造 | 木造 | 対応 |
| `steel` | 鉄骨造 | 鉄骨造 | 対応 |
| `lightweight_steel` | 軽量鉄骨 | 鉄骨造 | **要注意**(部分対応) |
| `rc` | 鉄筋コンクリート | RC造 | 対応 |
| `src` | 鉄骨鉄筋コンクリート | SRC造 | 対応 |
| `block` / `reinforcing_block` / `pc` / `hpc` / `alc` / `cft` / `other` | ブロック / 鉄筋ブロック / PC / HPC / ALC / CFT / その他 | — | **要注意**(変換不能): CRM 選択肢なし。選択肢追加または「その他」新設を将来検討 |

### 3.10 room_option_values / building_option_values(設備コード)⇔ CRM 設備項目

| ITANDI コード | 意味 | CRM 項目 / 選択肢 |
|---|---|---|
| 13010 | エアコン | Unit__c.Amenities__c「エアコン」 |
| 16010 | オートロック | Unit__c.Amenities__c「オートロック」/ Property__c.HasAutoLock__c |
| 21020 | 宅配BOX | Unit__c.Amenities__c「宅配ボックス」 |
| 11060 | 独立洗面台 | Unit__c.Amenities__c「独立洗面台」 |
| 11050 | 浴室乾燥機 | Unit__c.Amenities__c「浴室乾燥機」 |
| 11040 | 追焚機能 | Unit__c.Amenities__c「追い焚き」 |
| 11020 | 温水洗浄便座 | Unit__c.Amenities__c「温水洗浄便座」 |
| 12010 | システムキッチン | Unit__c.Amenities__c「システムキッチン」 |
| 12020 | IHクッキングヒーター | Unit__c.Amenities__c「IHコンロ」 |
| 12034 | ガスコンロ | Unit__c.Amenities__c「ガスコンロ」 |
| 15021 | インターネット無料 | Unit__c.Amenities__c「インターネット無料」/ Property__c.InternetType__c=光回線(無料)の傍証 |
| 16011 | モニタ付インターホン | Unit__c.Amenities__c「TVモニタ付インターホン」 |
| 19070 | バルコニー | Unit__c.Amenities__c「バルコニー」 |
| 11080 | 室内洗濯機置場 | Unit__c.Amenities__c「室内洗濯機置場」 |
| 19040 | エレベーター | Unit__c.Amenities__c「エレベーター」/ Property__c.HasElevator__c |
| 11010 | バス・トイレ別 | Unit__c.IsBathToiletSeparate__c |
| 19090 | 駐輪場 | Property__c.HasBicycleParking__c |
| 19091 | バイク置き場 | Property__c.HasMotorcycleParking__c |
| 21031 | 24時間ゴミ出し可 | Property__c.GarbageDisposal24h__c |
| 16072 | 管理人常駐 | Property__c.ManagerType__c=常駐 の傍証(§3.11) |
| 上記以外(約 150 コード) | 井戸・床暖房・ロフト・女性限定 等 | **要注意**(変換不能): 格納先なし。物確応答に必要なコードが判明したら Amenities__c の選択肢追加で対応 |

### 3.11 management.method_type(建物管理 方式区分)⇔ Property__c.ManagerType__c(管理人形態)

| ITANDI 値 | 意味 | CRM 値 | 判定 |
|---|---|---|---|
| `resident` | 常駐 | 常駐 | 対応 |
| `day_shift` | 日勤 | 日勤 | 対応 |
| `patrol` | 巡回 | 巡回 | 対応 |
| (null) | — | なし | **要注意**: CRM「なし」に対応する ITANDI 値は存在しない(null の解釈は「不明」であり「なし」ではない) |

> **要注意(構造上の制約)**: `management` オブジェクトは **sale_residential_rooms(売買)レスポンスにのみ存在**し、賃貸居住用の同期では取得できない。賃貸では building_option_values の 16072(管理人常駐)以外に管理人情報は無い。

---

## 4. 未対応ギャップ一覧(採用見送り分)

敷金積増・敷引・保証金/償却・権利金・水道料区分・保証料備考・VR画像URL・客付業者メッセージ・仲介会社向けメモは **CRM 追加実装が承認済み**(§2 の ⭐ 項目)のため、本一覧からは除外した。以下が純粋に残るギャップ。

| ITANDI 項目 | 内容 | 推奨 |
|---|---|---|
| `property_id` | 物件ユニーク ID | **将来検討(同期実装時は必須)**: 外部 ID 項目の新設が upsert キーとして不可欠 |
| `is_bukkaku_necessary` | 物件確認必要有無 | **将来検討**: ボット物確ユースケースの中核。同期実装時にチェックボックス追加を推奨 |
| `offer_conditions_updated_at` | 募集条件更新日時 | **将来検討**: 差分同期のウォーターマーク。連携基盤側で保持でも可 |
| `viewing_available_from` / `viewing_note` / `electricity_start_date` | 内見可能開始日・内見注意・通電開始日 | **将来検討**: ViewingReservation__c(内見予約)連携時に追加 |
| `contract.renewal_type` / `cancellation_notice_period` | 更新可否・解約告知時期 | **将来検討**: 契約管理を深掘りする段階で追加 |
| `building_detail_type` | 建物詳細区分(マンション/アパート等) | **将来検討**: 検索・ボット応答の絞り込みに有用 |
| `address.coordinate` | 緯度経度 | **将来検討**: 地図表示・徒歩圏検索を行う場合のみ |
| `bicycle_parking_chinryo` / `motorbike_parking_chinryo` | 駐輪場・バイク置場の賃料 | PoC 不要(有無チェックボックスで足りる) |
| `deal_type` / `advertisement_reprint_available_type` | 取引態様・広告転載可否 | PoC 不要(自社管理物件前提) |
| `never_living_type` | 未入居区分 | PoC 不要 |
| `building_number` / `building_name.public_type` / `room_number.public_type` / `address.street_and_block_public_type` | 棟番号・各種公開区分 | PoC 不要(公開制御は掲載側の責務) |
| `nearby_places[]` | 周辺施設 | PoC 不要 |
| `management_company` | 管理会社情報 | PoC 不要(自社=管理会社の前提) |
| `pet_negotiation.remarks` / `remarks` / `layout.spaces[]` / `story.basement` / `floor_area.measurement_type` | 各種詳細・備考 | PoC 不要(丸め・切り捨てを許容) |
| 複数画像(building_images / room_images の 2 枚目以降) | 画像ギャラリー | **将来検討**: ContentDocument またはギャラリー用子オブジェクト |

---

## 5. 出典

- ITANDI BB OpenAPI 3.0 仕様(ユーザー提供の「ITANDI BB API.html」由来、解析済み JSON: `itandi-bb-openapi.json`)。servers: `https://api.itandibb.com`
- CRM スキーマ: `salesforce/force-app/main/default/objects/Property__c/fields/`・`Unit__c/fields/` の field-meta.xml(2026-08 時点)
- 本書の enum 値・コード値はすべて上記 OpenAPI 仕様の記載値のみを使用(創作なし)
