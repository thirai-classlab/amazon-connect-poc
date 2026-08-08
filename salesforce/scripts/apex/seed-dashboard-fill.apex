// seed-dashboard-fill.apex
// ダッシュボード全コンポーネントが意味のあるデータを持つよう補充 + 全体ボリュームアップ(マスター系)
// 対象: Property / Unit / Contact / LeaseContract / RentInvoice / Application /
//       ViewingReservation / Advertisement / MaintenanceTask / Opportunity
// Case の大量投入は seed-volume-up.apex で実施
// 実行: sf apex run --file scripts/apex/seed-dashboard-fill.apex -o connect-poc

Date today = Date.today();

// ---------- 参照レコード取得 ----------
Map<String, Id> accByName = new Map<String, Id>();
for (Account a : [SELECT Id, Name FROM Account WHERE Name IN (
        '山田興産株式会社', '中目黒エステート合同会社',
        '駅前不動産仲介株式会社', 'スマイル賃貸株式会社',
        '東都防災設備株式会社', 'クリーンメンテ関東株式会社', '山田工務店株式会社')]) {
    accByName.put(a.Name, a.Id);
}
Id ownerYamada  = accByName.get('山田興産株式会社');
Id ownerNakame  = accByName.get('中目黒エステート合同会社');
Id brokerEkimae = accByName.get('駅前不動産仲介株式会社');
Id brokerSmile  = accByName.get('スマイル賃貸株式会社');
Id vendorBousai = accByName.get('東都防災設備株式会社');
Id vendorClean  = accByName.get('クリーンメンテ関東株式会社');
Id vendorKoumu  = accByName.get('山田工務店株式会社');

Map<String, Property__c> propByName = new Map<String, Property__c>();
for (Property__c p : [SELECT Id, Name FROM Property__c]) propByName.put(p.Name, p);

// ---------- 1. 物件 +3 ----------
List<Property__c> newProps = new List<Property__c>{
    new Property__c(Name = 'コートヤード恵比寿', NameKana__c = 'コートヤードエビス',
        Address__c = '東京都渋谷区恵比寿南1-9-4', Structure__c = 'RC造',
        TotalFloors__c = 6, TotalUnits__c = 12, BuiltYearMonth__c = Date.newInstance(2019, 10, 1),
        BuiltYear__c = 2019, NearestStation__c = 'JR山手線 恵比寿駅', WalkMinutes__c = 5,
        ManagementType__c = '集金代行', Owner__c = ownerYamada,
        ImageUrl__c = '/resource/PropImg_SunriseExt', InternetType__c = '光回線(無料)',
        HasAutoLock__c = true, HasElevator__c = true, ManagerType__c = '巡回',
        ParkingType__c = '敷地内(満車)', ParkingFee__c = 35000,
        HasBicycleParking__c = true, GarbageDisposal24h__c = true,
        ConstructionCompany__c = '大成建設株式会社', EmergencyContact__c = '0120-111-222'),
    new Property__c(Name = 'ヴェルデ武蔵小杉', NameKana__c = 'ヴェルデムサシコスギ',
        Address__c = '神奈川県川崎市中原区小杉町2-3-5', Structure__c = '鉄骨造',
        TotalFloors__c = 9, TotalUnits__c = 16, BuiltYearMonth__c = Date.newInstance(2015, 3, 1),
        BuiltYear__c = 2015, NearestStation__c = '東急東横線 武蔵小杉駅', WalkMinutes__c = 7,
        ManagementType__c = 'サブリース', Owner__c = ownerNakame,
        ImageUrl__c = '/resource/PropImg_SoleilExt', InternetType__c = '光回線(個別契約)',
        HasAutoLock__c = true, HasElevator__c = true, ManagerType__c = '日勤',
        ParkingType__c = '敷地内(空きあり)', ParkingFee__c = 22000,
        HasBicycleParking__c = true, HasMotorcycleParking__c = true,
        ConstructionCompany__c = '株式会社長谷工コーポレーション', EmergencyContact__c = '0120-333-444'),
    new Property__c(Name = 'ステラコート浅草', NameKana__c = 'ステラコートアサクサ',
        Address__c = '東京都台東区浅草2-10-6', Structure__c = 'RC造',
        TotalFloors__c = 7, TotalUnits__c = 10, BuiltYearMonth__c = Date.newInstance(2012, 7, 1),
        BuiltYear__c = 2012, NearestStation__c = '東京メトロ銀座線 浅草駅', WalkMinutes__c = 6,
        ManagementType__c = '媒介', Owner__c = ownerYamada,
        ImageUrl__c = '/resource/PropImg_SunriseExt', InternetType__c = 'CATV',
        HasAutoLock__c = false, HasElevator__c = true, ManagerType__c = 'なし',
        ParkingType__c = '近隣駐車場紹介',
        HasBicycleParking__c = true,
        ConstructionCompany__c = '株式会社淺沼組', EmergencyContact__c = '0120-555-666')
};
insert newProps;
for (Property__c p : newProps) propByName.put(p.Name, p);
System.debug('Properties inserted: ' + newProps.size());

// ---------- 2. 部屋 +30 ----------
// 配列: 物件名 / 部屋番号 / 間取り / 賃料 / ステータス / 階 / 面積 / 空室開始日オフセット(-1=なし)
List<Object[]> unitDefs = new List<Object[]>{
    // コートヤード恵比寿 (8)
    new Object[]{'コートヤード恵比寿', '101', '1K',   98000,  '空室',      1, 25.0, 75},
    new Object[]{'コートヤード恵比寿', '102', '1LDK', 158000, '入居中',    1, 40.5, -1},
    new Object[]{'コートヤード恵比寿', '201', '1LDK', 162000, '入居中',    2, 40.5, -1},
    new Object[]{'コートヤード恵比寿', '202', '2LDK', 235000, '入居中',    2, 58.0, -1},
    new Object[]{'コートヤード恵比寿', '301', '1K',   99000,  '空室',      3, 25.0, 20},
    new Object[]{'コートヤード恵比寿', '302', '1LDK', 165000, '入居中',    3, 40.5, -1},
    new Object[]{'コートヤード恵比寿', '401', '2DK',  190000, '申込中',    4, 48.0, -1},
    new Object[]{'コートヤード恵比寿', '402', '2LDK', 240000, '入居中',    4, 58.0, -1},
    // ヴェルデ武蔵小杉 (8)
    new Object[]{'ヴェルデ武蔵小杉', '101', '1K',   72000,  '空室',       1, 23.0, 90},
    new Object[]{'ヴェルデ武蔵小杉', '102', '1K',   73000,  '入居中',     1, 23.0, -1},
    new Object[]{'ヴェルデ武蔵小杉', '201', '1DK',  88000,  '入居中',     2, 30.0, -1},
    new Object[]{'ヴェルデ武蔵小杉', '202', '1LDK', 121000, '入居中',     2, 38.5, -1},
    new Object[]{'ヴェルデ武蔵小杉', '301', '1LDK', 123000, '空室',       3, 38.5, 15},
    new Object[]{'ヴェルデ武蔵小杉', '302', '2DK',  140000, '入居中',     3, 45.0, -1},
    new Object[]{'ヴェルデ武蔵小杉', '401', '2LDK', 168000, '入居中',     4, 55.0, -1},
    new Object[]{'ヴェルデ武蔵小杉', '402', '1K',   74000,  'リフォーム中', 4, 23.0, -1},
    // ステラコート浅草 (6)
    new Object[]{'ステラコート浅草', '101', '1K',   69000,  '空室',       1, 22.0, 70},
    new Object[]{'ステラコート浅草', '201', '1DK',  84000,  '入居中',     2, 29.0, -1},
    new Object[]{'ステラコート浅草', '202', '1LDK', 112000, '入居中',     2, 36.0, -1},
    new Object[]{'ステラコート浅草', '301', '2DK',  128000, '入居中',     3, 44.0, -1},
    new Object[]{'ステラコート浅草', '302', '1K',   70000,  '空室',       3, 22.0, 10},
    new Object[]{'ステラコート浅草', '401', '2LDK', 155000, '入居中',     4, 52.0, -1},
    // 既存物件の増床分 (8)
    new Object[]{'グランメゾン中目黒', '401', '2LDK', 248000, '入居中',   4, 58.0, -1},
    new Object[]{'グランメゾン中目黒', '402', '1LDK', 172000, '入居中',   4, 42.0, -1},
    new Object[]{'グランメゾン中目黒', '501', '2LDK', 260000, '空室',     5, 58.0, 65},
    new Object[]{'サンライズ渋谷', '306', '1K',   97000,  '入居中',      3, 25.5, -1},
    new Object[]{'サンライズ渋谷', '401', '1LDK', 148000, '入居中',      4, 40.2, -1},
    new Object[]{'サンライズ渋谷', '502', '2LDK', 225000, '退去予定',    5, 56.0, -1},
    new Object[]{'メゾン・ド・ソレイユ', '202', '1K',  79000, '入居中',   2, 24.0, -1},
    new Object[]{'メゾン・ド・ソレイユ', '103', '1DK', 85000, '入居中',   1, 28.5, -1}
};
List<Unit__c> newUnits = new List<Unit__c>();
for (Object[] d : unitDefs) {
    String propName = (String) d[0];
    Integer vacOffset = (Integer) d[7];
    Unit__c u = new Unit__c(
        Name = propName + ' ' + (String) d[1],
        Property__c = propByName.get(propName).Id,
        RoomNumber__c = (String) d[1],
        Layout__c = (String) d[2],
        Rent__c = (Integer) d[3],
        Status__c = (String) d[4],
        Floor__c = (Integer) d[5],
        AreaSqm__c = (Decimal) d[6],
        CommonFee__c = 8000,
        Deposit__c = ((Integer) d[3]),
        KeyMoney__c = ((Integer) d[3]),
        Direction__c = (Math.mod(newUnits.size(), 2) == 0 ? '南' : '東'),
        LeaseType__c = '普通借家',
        PetPolicy__c = '不可',
        WaterChargeType__c = 'メーター検針',
        CurrentCondition__c = ((String) d[4] == '空室' ? '空室' : ((String) d[4] == 'リフォーム中' ? 'リフォーム中' : '居住中'))
    );
    if (vacOffset >= 0) {
        u.VacantSince__c = today.addDays(-vacOffset);
        u.AvailableDate__c = today;
        u.ViewingAvailableFrom__c = today;
    }
    newUnits.add(u);
}
insert newUnits;
Map<String, Unit__c> unitByName = new Map<String, Unit__c>();
for (Unit__c u : newUnits) unitByName.put(u.Name, u);
System.debug('Units inserted: ' + newUnits.size());

// ---------- 3. 入居者 Contact +20 ----------
List<String[]> tenantNames = new List<String[]>{
    new String[]{'佐々木', '蓮'}, new String[]{'高橋', '美穂'}, new String[]{'清水', '悠斗'},
    new String[]{'森田', '玲奈'}, new String[]{'藤井', '颯太'}, new String[]{'岡本', '千夏'},
    new String[]{'石川', '陽菜'}, new String[]{'前田', '大和'}, new String[]{'近藤', '芽衣'},
    new String[]{'村上', '蒼'},   new String[]{'遠藤', '莉子'}, new String[]{'青木', '悠真'},
    new String[]{'三浦', '楓'},   new String[]{'藤田', '湊'},   new String[]{'西村', '詩織'},
    new String[]{'福田', '陸'},   new String[]{'太田', '心春'}, new String[]{'上野', '隼人'},
    new String[]{'金子', '美月'}, new String[]{'原田', '蓮司'}, new String[]{'柴田', '結菜'}
};
List<Contact> newContacts = new List<Contact>();
for (String[] n : tenantNames) {
    newContacts.add(new Contact(LastName = n[0], FirstName = n[1]));
}
insert newContacts;
System.debug('Contacts inserted: ' + newContacts.size());

// 終了契約用に既存 Contact も少し使う
List<Contact> oldContacts = [SELECT Id FROM Contact WHERE Id NOT IN :newContacts ORDER BY CreatedDate LIMIT 7];

// ---------- 4. 賃貸借契約 +27 ----------
List<LeaseContract__c> newContracts = new List<LeaseContract__c>();
Integer tIdx = 0;

// 4-1. 契約中 18 件(新規入居中部屋)。うち 3 件は更新期限 90 日以内
List<String> activeUnitNames = new List<String>{
    'コートヤード恵比寿 102', 'コートヤード恵比寿 201', 'コートヤード恵比寿 202',
    'コートヤード恵比寿 302', 'コートヤード恵比寿 402',
    'ヴェルデ武蔵小杉 102', 'ヴェルデ武蔵小杉 201', 'ヴェルデ武蔵小杉 202',
    'ヴェルデ武蔵小杉 302', 'ヴェルデ武蔵小杉 401',
    'ステラコート浅草 201', 'ステラコート浅草 202', 'ステラコート浅草 301', 'ステラコート浅草 401',
    'サンライズ渋谷 306', 'サンライズ渋谷 401',
    'メゾン・ド・ソレイユ 202', 'メゾン・ド・ソレイユ 103'
};
// 更新期限接近(90日以内)にする 3 件のインデックスと日数
Map<Integer, Integer> nearRenewal = new Map<Integer, Integer>{0 => 30, 5 => 55, 10 => 80};
for (Integer i = 0; i < activeUnitNames.size(); i++) {
    Unit__c u = unitByName.get(activeUnitNames[i]);
    Date endD = nearRenewal.containsKey(i)
        ? today.addDays(nearRenewal.get(i))
        : today.addMonths(6 + Math.mod(i * 3, 17)); // 6〜22 ヶ月先に分散
    newContracts.add(new LeaseContract__c(
        Unit__c = u.Id, Tenant__c = newContacts[tIdx++].Id,
        Status__c = '契約中',
        StartDate__c = endD.addYears(-2), EndDate__c = endD,
        Rent__c = u.Rent__c, CommonFee__c = 8000,
        RenewalFee__c = u.Rent__c, DirectDebitDay__c = 27,
        GuaranteeCompany__c = (Math.mod(i, 2) == 0 ? '日本セーフティー' : '全保連'),
        NoticePeriodDays__c = 30
    ));
}

// 4-2. 更新手続中 2 件(グランメゾン中目黒 401/402)
List<String> renewalUnits = new List<String>{'グランメゾン中目黒 401', 'グランメゾン中目黒 402'};
for (Integer i = 0; i < renewalUnits.size(); i++) {
    Unit__c u = unitByName.get(renewalUnits[i]);
    newContracts.add(new LeaseContract__c(
        Unit__c = u.Id, Tenant__c = newContacts[tIdx++].Id,
        Status__c = '更新手続中',
        StartDate__c = today.addDays(40 + i * 30).addYears(-2),
        EndDate__c = today.addDays(40 + i * 30),
        Rent__c = u.Rent__c, CommonFee__c = 8000,
        RenewalFee__c = u.Rent__c, DirectDebitDay__c = 27,
        GuaranteeCompany__c = '日本セーフティー', NoticePeriodDays__c = 30
    ));
}

// 4-3. 解約予告 1 件(サンライズ渋谷 502 = 退去予定)
Unit__c u502 = unitByName.get('サンライズ渋谷 502');
newContracts.add(new LeaseContract__c(
    Unit__c = u502.Id, Tenant__c = newContacts[tIdx++].Id,
    Status__c = '解約予告',
    StartDate__c = today.addYears(-3), EndDate__c = today.addDays(45),
    MoveOutDate__c = today.addDays(45), TerminationReason__c = '住み替え',
    Rent__c = u502.Rent__c, CommonFee__c = 8000,
    RenewalFee__c = u502.Rent__c, DirectDebitDay__c = 27,
    GuaranteeCompany__c = '全保連', NoticePeriodDays__c = 30
));

// 4-4. 終了 6 件(退去日を過去 12 ヶ月に分散、解約理由を分散)
List<Unit__c> histUnits = [SELECT Id, Rent__c FROM Unit__c
                           WHERE Name IN ('サンライズ渋谷 101', 'メゾン・ド・ソレイユ 102',
                                          'グランメゾン中目黒 201', 'パークサイド代々木 101',
                                          'リヴェール横浜反町 101', 'ステラコート浅草 101')];
List<String> reasons = new List<String>{'近隣トラブル', '貸主都合', 'その他', '転勤・転職', '住み替え', '家賃負担'};
List<Integer> moveOutOffsets = new List<Integer>{30, 90, 150, 210, 280, 340};
for (Integer i = 0; i < histUnits.size(); i++) {
    Date moveOut = today.addDays(-moveOutOffsets[i]);
    newContracts.add(new LeaseContract__c(
        Unit__c = histUnits[i].Id, Tenant__c = oldContacts[i].Id,
        Status__c = '終了',
        StartDate__c = moveOut.addYears(-2), EndDate__c = moveOut,
        MoveOutDate__c = moveOut, TerminationReason__c = reasons[i],
        Rent__c = histUnits[i].Rent__c, CommonFee__c = 8000,
        DirectDebitDay__c = 27, GuaranteeCompany__c = '全保連', NoticePeriodDays__c = 30
    ));
}
insert newContracts;
System.debug('LeaseContracts inserted: ' + newContracts.size());

// ---------- 5. 家賃請求(アクティブ契約 × 直近 3 ヶ月、既存分は重複させない) ----------
Set<String> existingInvKeys = new Set<String>();
for (RentInvoice__c inv : [SELECT LeaseContract__c, BillingMonth__c FROM RentInvoice__c]) {
    existingInvKeys.add(inv.LeaseContract__c + '|' + inv.BillingMonth__c);
}
List<LeaseContract__c> activeContracts = [
    SELECT Id, Rent__c, CommonFee__c FROM LeaseContract__c
    WHERE Status__c IN ('契約中', '更新手続中', '解約予告')];
List<RentInvoice__c> newInvoices = new List<RentInvoice__c>();
Integer invIdx = 0;
for (Integer m = 2; m >= 0; m--) {
    Date billMonth = today.toStartOfMonth().addMonths(-m);
    String bmKey = String.valueOf(billMonth.year()) + '-' + (billMonth.month() < 10 ? '0' : '') + String.valueOf(billMonth.month());
    for (LeaseContract__c lc : activeContracts) {
        if (existingInvKeys.contains(lc.Id + '|' + bmKey)) continue;
        // 支払状況を分散: 大半は入金済、各月に 未入金 / 滞納 / 一部入金 を混在
        String pStatus;
        Integer r = Math.mod(invIdx, 11);
        if (r == 0) pStatus = '滞納';
        else if (r == 3 || r == 7) pStatus = '未入金';
        else if (r == 5) pStatus = '一部入金';
        else pStatus = '入金済';
        Decimal amount = (lc.Rent__c == null ? 0 : lc.Rent__c) + (lc.CommonFee__c == null ? 0 : lc.CommonFee__c);
        RentInvoice__c inv = new RentInvoice__c(
            LeaseContract__c = lc.Id, BillingMonth__c = bmKey,
            Amount__c = amount, DueDate__c = billMonth.addDays(-4), // 前月 27 日前後
            PaymentStatus__c = pStatus
        );
        if (pStatus == '入金済') inv.PaidDate__c = inv.DueDate__c.addDays(-2);
        if (pStatus == '一部入金') inv.PaidDate__c = inv.DueDate__c.addDays(3);
        newInvoices.add(inv);
        invIdx++;
    }
}
insert newInvoices;
System.debug('RentInvoices inserted: ' + newInvoices.size());

// ---------- 6. 入居申込 +26(全ステータス、AppliedDate 過去 120 日分散) ----------
List<Unit__c> appUnits = [SELECT Id FROM Unit__c WHERE Status__c IN ('空室', '申込中', 'リフォーム中') LIMIT 20];
List<Contact> allContacts = [SELECT Id FROM Contact ORDER BY CreatedDate DESC LIMIT 40];
List<Id> brokerRotation = new List<Id>{brokerEkimae, brokerSmile, null};
List<String> appStatuses = new List<String>();
for (Integer i = 0; i < 4; i++) appStatuses.add('受付');
for (Integer i = 0; i < 4; i++) appStatuses.add('審査中');
for (Integer i = 0; i < 9; i++) appStatuses.add('承認');
for (Integer i = 0; i < 5; i++) appStatuses.add('否決');
for (Integer i = 0; i < 4; i++) appStatuses.add('キャンセル');
List<Application__c> newApps = new List<Application__c>();
for (Integer i = 0; i < appStatuses.size(); i++) {
    String st = appStatuses[i];
    Date applied = today.addDays(-Math.mod(i * 5 + 2, 120));
    Application__c app = new Application__c(
        Unit__c = appUnits[Math.mod(i, appUnits.size())].Id,
        Applicant__c = allContacts[Math.mod(i * 3, allContacts.size())].Id,
        Broker__c = brokerRotation[Math.mod(i, 3)],
        Status__c = st, AppliedDate__c = applied
    );
    if (st == '承認' || st == '否決') {
        app.DecidedDate__c = applied.addDays(7);
        if (st == '否決') app.RejectionReason__c = (Math.mod(i, 2) == 0 ? '収入基準未達のため' : '保証会社審査否決のため');
    }
    newApps.add(app);
}
insert newApps;
System.debug('Applications inserted: ' + newApps.size());

// ---------- 7. 内見予約 +39(直近 7 日の「予約」を厚めに) ----------
List<ViewingReservation__c> newViewings = new List<ViewingReservation__c>();
List<Unit__c> viewUnits = [SELECT Id FROM Unit__c WHERE Status__c IN ('空室', '申込中') LIMIT 15];
// 7-1. 直近 7 日以内の予約 6 件(既存 5 件 → 11 件)
for (Integer i = 0; i < 6; i++) {
    newViewings.add(new ViewingReservation__c(
        Unit__c = viewUnits[Math.mod(i, viewUnits.size())].Id,
        Broker__c = brokerRotation[Math.mod(i, 3)],
        Status__c = '予約',
        ReservedAt__c = DateTime.newInstance(today.addDays(1 + i), Time.newInstance(10 + Math.mod(i * 2, 8), 0, 0, 0)),
        KeyHandover__c = 'キーボックス(現地)'
    ));
}
// 7-2. 8〜14 日先の予約 6 件
for (Integer i = 0; i < 6; i++) {
    newViewings.add(new ViewingReservation__c(
        Unit__c = viewUnits[Math.mod(i + 4, viewUnits.size())].Id,
        Broker__c = brokerRotation[Math.mod(i + 1, 3)],
        Status__c = '予約',
        ReservedAt__c = DateTime.newInstance(today.addDays(8 + i), Time.newInstance(11 + Math.mod(i, 6), 30, 0, 0)),
        KeyHandover__c = '管理会社にて貸出'
    ));
}
// 7-3. 過去 60 日の実施 20 件 / キャンセル 7 件
for (Integer i = 0; i < 27; i++) {
    newViewings.add(new ViewingReservation__c(
        Unit__c = viewUnits[Math.mod(i * 2, viewUnits.size())].Id,
        Broker__c = brokerRotation[Math.mod(i, 3)],
        Status__c = (i < 20 ? '実施' : 'キャンセル'),
        ReservedAt__c = DateTime.newInstance(today.addDays(-(2 + Math.mod(i * 2, 58))), Time.newInstance(10 + Math.mod(i, 8), 0, 0, 0)),
        KeyHandover__c = 'キーボックス(現地)'
    ));
}
insert newViewings;
System.debug('ViewingReservations inserted: ' + newViewings.size());

// ---------- 8. 広告掲載 +38(全 5 媒体、媒体別に反響数の差をつける) ----------
List<Unit__c> adUnits = [SELECT Id, Rent__c, Status__c FROM Unit__c ORDER BY Rent__c LIMIT 40];
// 媒体ごとの追加数: SUUMO 9, at home 8, 自社サイト 8, ITANDI BB 7, その他 6
List<String> adMedia = new List<String>();
for (Integer i = 0; i < 9; i++) adMedia.add('SUUMO');
for (Integer i = 0; i < 8; i++) adMedia.add('at home');
for (Integer i = 0; i < 8; i++) adMedia.add('自社サイト');
for (Integer i = 0; i < 7; i++) adMedia.add('ITANDI BB');
for (Integer i = 0; i < 6; i++) adMedia.add('その他');
Map<String, Integer> mediumBaseInquiry = new Map<String, Integer>{
    'SUUMO' => 18, 'at home' => 10, 'ITANDI BB' => 6, '自社サイト' => 4, 'その他' => 1};
Map<String, Integer> mediumCost = new Map<String, Integer>{
    'SUUMO' => 45000, 'at home' => 35000, 'ITANDI BB' => 20000, '自社サイト' => 0, 'その他' => 10000};
List<Advertisement__c> newAds = new List<Advertisement__c>();
for (Integer i = 0; i < adMedia.size(); i++) {
    String medium = adMedia[i];
    Unit__c u = adUnits[Math.mod(i * 3, adUnits.size())];
    Boolean isActive = Math.mod(i, 3) != 2; // 2/3 は掲載中
    newAds.add(new Advertisement__c(
        Unit__c = u.Id, Medium__c = medium,
        Status__c = (isActive ? '掲載中' : '掲載終了'),
        StartDate__c = today.addDays(-(15 + Math.mod(i * 7, 90))),
        EndDate__c = (isActive ? today.addDays(30 + Math.mod(i * 3, 60)) : today.addDays(-Math.mod(i * 2, 14) - 1)),
        ListedRent__c = u.Rent__c,
        Cost__c = mediumCost.get(medium),
        InquiryCount__c = mediumBaseInquiry.get(medium) + Math.mod(i * 5, 12)
    ));
}
insert newAds;
System.debug('Advertisements inserted: ' + newAds.size());

// ---------- 9. 建物管理タスク +25(新規物件の法定点検含む、期限超過 +3) ----------
List<MaintenanceTask__c> newTasks = new List<MaintenanceTask__c>();
List<String> newPropNames = new List<String>{'コートヤード恵比寿', 'ヴェルデ武蔵小杉', 'ステラコート浅草'};
// 9-1. 法定点検 9 件(3 物件 × 消防/EV/受水槽)
List<String> legalTypes = new List<String>{'消防設備点検', 'エレベーター点検', '受水槽・貯水槽清掃'};
Integer taskSeq = 0;
for (String pn : newPropNames) {
    for (Integer i = 0; i < legalTypes.size(); i++) {
        String st;
        Date sched;
        if (Math.mod(taskSeq, 3) == 0)      { st = '予定';   sched = today.addDays(7 + Math.mod(taskSeq * 4, 21)); }
        else if (Math.mod(taskSeq, 3) == 1) { st = '手配済'; sched = today.addDays(14 + Math.mod(taskSeq * 3, 15)); }
        else                                { st = '完了';   sched = today.addDays(-(30 + Math.mod(taskSeq * 11, 90))); }
        MaintenanceTask__c t = new MaintenanceTask__c(
            Property__c = propByName.get(pn).Id, TaskType__c = legalTypes[i],
            IsLegal__c = true, Status__c = st, ScheduledDate__c = sched,
            Vendor__c = vendorBousai
        );
        if (st == '完了') { t.CompletedDate__c = sched; t.Cost__c = 60000 + Math.mod(taskSeq, 3) * 15000; }
        newTasks.add(t); taskSeq++;
    }
}
// 9-2. 期限超過 3 件(既存 4 件 → 7 件)
List<String> overdueProps = new List<String>{'コートヤード恵比寿', 'サンライズ渋谷', 'リヴェール横浜反町'};
List<String> overdueTypes = new List<String>{'定期清掃', '巡回点検', '消防設備点検'};
for (Integer i = 0; i < 3; i++) {
    newTasks.add(new MaintenanceTask__c(
        Property__c = propByName.get(overdueProps[i]).Id, TaskType__c = overdueTypes[i],
        IsLegal__c = (overdueTypes[i] == '消防設備点検'), Status__c = '期限超過',
        ScheduledDate__c = today.addDays(-(10 + i * 12)),
        Vendor__c = (overdueTypes[i] == '消防設備点検' ? vendorBousai : vendorClean)
    ));
}
// 9-3. 定期清掃/巡回点検/工事 13 件
List<Object[]> miscTasks = new List<Object[]>{
    new Object[]{'コートヤード恵比寿', '定期清掃',     '予定',   5,  vendorClean, null},
    new Object[]{'ヴェルデ武蔵小杉',   '定期清掃',     '予定',   12, vendorClean, null},
    new Object[]{'ステラコート浅草',   '定期清掃',     '予定',   19, vendorClean, null},
    new Object[]{'コートヤード恵比寿', '巡回点検',     '予定',   25, vendorClean, null},
    new Object[]{'ヴェルデ武蔵小杉',   '巡回点検',     '手配済', 9,  vendorClean, null},
    new Object[]{'ステラコート浅草',   '巡回点検',     '完了',   -21, vendorClean, 15000},
    new Object[]{'グランメゾン中目黒', '修繕工事',     '手配済', 18, vendorKoumu, null},
    new Object[]{'パークサイド代々木', '修繕工事',     '完了',   -45, vendorKoumu, 280000},
    new Object[]{'リヴェール横浜反町', '修繕工事',     '完了',   -70, vendorKoumu, 150000},
    new Object[]{'メゾン・ド・ソレイユ', '修繕工事',   '手配済', 28, vendorKoumu, null},
    new Object[]{'ステラコート浅草',   '原状回復工事', '完了',   -14, vendorKoumu, 220000},
    new Object[]{'ヴェルデ武蔵小杉',   '原状回復工事', '手配済', 8,  vendorKoumu, null},
    new Object[]{'コートヤード恵比寿', '原状回復工事', '完了',   -55, vendorKoumu, 195000}
};
for (Object[] d : miscTasks) {
    String st = (String) d[2];
    Date sched = today.addDays((Integer) d[3]);
    MaintenanceTask__c t = new MaintenanceTask__c(
        Property__c = propByName.get((String) d[0]).Id, TaskType__c = (String) d[1],
        IsLegal__c = false, Status__c = st, ScheduledDate__c = sched,
        Vendor__c = (Id) d[4]
    );
    if (st == '完了') { t.CompletedDate__c = sched; t.Cost__c = (d[5] == null ? 30000 : (Integer) d[5]); }
    newTasks.add(t);
}
insert newTasks;
System.debug('MaintenanceTasks inserted: ' + newTasks.size());

// ---------- 10. Opportunity(薄いステージの補強: Closed Lost / Perception Analysis 各 +2) ----------
List<Opportunity> newOpps = new List<Opportunity>{
    new Opportunity(Name = 'コートヤード恵比寿 一括借上げ提案', AccountId = ownerYamada,
        StageName = 'Perception Analysis', CloseDate = today.addDays(60), Amount = 3200000),
    new Opportunity(Name = 'ステラコート浅草 管理受託提案', AccountId = ownerYamada,
        StageName = 'Perception Analysis', CloseDate = today.addDays(45), Amount = 1800000),
    new Opportunity(Name = 'ヴェルデ武蔵小杉 リノベーション提案', AccountId = ownerNakame,
        StageName = 'Closed Lost', CloseDate = today.addDays(-20), Amount = 5400000),
    new Opportunity(Name = '中目黒第2ビル 管理切替提案', AccountId = ownerNakame,
        StageName = 'Closed Lost', CloseDate = today.addDays(-50), Amount = 2100000)
};
insert newOpps;
System.debug('Opportunities inserted: ' + newOpps.size());

System.debug('=== seed-dashboard-fill 完了 ===');
