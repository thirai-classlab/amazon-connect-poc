// KPI 分析基盤用 大量テストデータ投入スクリプト(冪等ではないため二重実行しないこと)
// 実行: cd salesforce && sf apex run --file scripts/apex/seed-kpi-data.apex

Id ownerRt = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('PropertyOwner').getRecordTypeId();
Account ownerAcc = [SELECT Id FROM Account WHERE RecordTypeId = :ownerRt ORDER BY CreatedDate LIMIT 1];
List<Account> brokers = [SELECT Id FROM Account WHERE RecordType.DeveloperName = 'Broker' ORDER BY CreatedDate LIMIT 5];

// ============ 物件 +2 棟 ============
Property__c p4 = new Property__c(
    Name = 'パークサイド代々木', NameKana__c = 'パークサイドヨヨギ', Owner__c = ownerAcc.Id,
    Address__c = '東京都渋谷区代々木3-15-8', Structure__c = 'RC造', BuiltYear__c = 2020,
    ManagementType__c = '集金代行', HasAutoLock__c = true, HasElevator__c = true,
    InternetType__c = '光回線(無料)', TotalFloors__c = 8, NearestStation__c = 'JR山手線 代々木駅', WalkMinutes__c = 6,
    ImageUrl__c = '/resource/PropImg_SunriseExt',
    EmergencyContact__c = '緊急駆けつけ: 0120-99-0000(24時間)'
);
Property__c p5 = new Property__c(
    Name = 'リヴェール横浜反町', NameKana__c = 'リヴェールヨコハマタンマチ', Owner__c = ownerAcc.Id,
    Address__c = '神奈川県横浜市神奈川区反町2-8-1', Structure__c = '鉄骨造', BuiltYear__c = 2012,
    ManagementType__c = 'サブリース', HasAutoLock__c = true, HasElevator__c = false,
    InternetType__c = '光回線(個別契約)', TotalFloors__c = 5, NearestStation__c = '東急東横線 反町駅', WalkMinutes__c = 4,
    ImageUrl__c = '/resource/PropImg_SoleilExt',
    EmergencyContact__c = '緊急駆けつけ: 0120-99-0000(24時間)'
);
insert new List<Property__c>{ p4, p5 };

// ============ 部屋 +20 室 ============
// 新規分の分散: 空室4 / 入居中13 / 申込中1 / 退去予定1 / リフォーム中1(全体で 空室8/入居中16/申込中2/退去予定2/リフォーム中2)
List<String> p4Status = new List<String>{ '空室', '入居中', '入居中', '入居中', '空室', '入居中', '入居中', '申込中', '入居中', '入居中' };
List<String> p5Status = new List<String>{ '空室', '入居中', '入居中', '退去予定', '入居中', '空室', '入居中', 'リフォーム中', '入居中', '入居中' };
List<String> p4Rooms = new List<String>{ '101', '102', '201', '202', '301', '302', '401', '402', '501', '502' };
List<String> p5Rooms = new List<String>{ '101', '103', '201', '203', '301', '303', '401', '403', '501', '503' };
List<Integer> vacantAge = new List<Integer>{ 5, 30, 75, 120 }; // 空室日数の分散
List<String> layouts = new List<String>{ '1K', '1LDK', '2DK', '1DK', '2LDK' };

List<Unit__c> newUnits = new List<Unit__c>();
Integer vacantIdx = 0;
for (Integer i = 0; i < 10; i++) {
    Decimal rent = 82000 + (Math.mod(i, 5) * 34000); // 8.2万〜21.8万
    Unit__c u = new Unit__c(
        Name = 'パークサイド代々木 ' + p4Rooms[i], Property__c = p4.Id, RoomNumber__c = p4Rooms[i],
        Layout__c = layouts[Math.mod(i, 5)], AreaSqm__c = 22 + Math.mod(i, 5) * 8,
        Rent__c = rent, CommonFee__c = 8000, Deposit__c = rent, KeyMoney__c = Math.mod(i, 2) == 0 ? rent : 0,
        Status__c = p4Status[i]
    );
    if (u.Status__c == '空室') { u.VacantSince__c = Date.today().addDays(-vacantAge[vacantIdx]); vacantIdx++; }
    newUnits.add(u);
}
for (Integer i = 0; i < 10; i++) {
    Decimal rent = 62000 + (Math.mod(i, 5) * 27000); // 6.2万〜17万
    Unit__c u = new Unit__c(
        Name = 'リヴェール横浜反町 ' + p5Rooms[i], Property__c = p5.Id, RoomNumber__c = p5Rooms[i],
        Layout__c = layouts[Math.mod(i + 2, 5)], AreaSqm__c = 20 + Math.mod(i + 2, 5) * 9,
        Rent__c = rent, CommonFee__c = 6000, Deposit__c = rent, KeyMoney__c = Math.mod(i, 2) == 1 ? rent : 0,
        Status__c = p5Status[i]
    );
    if (u.Status__c == '空室') { u.VacantSince__c = Date.today().addDays(-vacantAge[vacantIdx]); vacantIdx++; }
    newUnits.add(u);
}
insert newUnits;

// ============ 入居者 Contact +15 ============
List<String> lastNames = new List<String>{ '伊藤', '渡辺', '山本', '中村', '小林', '加藤', '吉田', '山口', '松本', '井上', '木村', '林', '斎藤', '清水', '森' };
List<String> firstNames = new List<String>{ '健太', '美咲', '大輔', '彩', '翔太', '結衣', '拓也', '真由', '直樹', '沙織', '亮', '恵', '誠', '由美', '康平' };
List<Contact> newTenants = new List<Contact>();
for (Integer i = 0; i < 15; i++) {
    newTenants.add(new Contact(
        LastName = lastNames[i], FirstName = firstNames[i],
        Phone = '090' + String.valueOf(20000000 + i * 111), MobilePhone = '090' + String.valueOf(20000000 + i * 111),
        ContactRole__c = '入居者'
    ));
}
insert newTenants;

// ============ 賃貸契約 +18(うち 4 件は終了 + 退去分析用データ)============
List<Unit__c> occupiedNew = new List<Unit__c>();
Unit__c leavingUnit;
List<Unit__c> vacantNew = new List<Unit__c>();
for (Unit__c u : newUnits) {
    if (u.Status__c == '入居中') occupiedNew.add(u);
    if (u.Status__c == '退去予定') leavingUnit = u;
    if (u.Status__c == '空室' || u.Status__c == 'リフォーム中') vacantNew.add(u);
}

List<LeaseContract__c> newLeases = new List<LeaseContract__c>();
// 契約中 13 件(新規入居中の部屋)
for (Integer i = 0; i < occupiedNew.size(); i++) {
    newLeases.add(new LeaseContract__c(
        Tenant__c = newTenants[i].Id, Unit__c = occupiedNew[i].Id, Status__c = '契約中',
        StartDate__c = Date.today().addMonths(-6 - i * 2), EndDate__c = Date.today().addMonths(18 - i * 2),
        Rent__c = occupiedNew[i].Rent__c, CommonFee__c = occupiedNew[i].CommonFee__c,
        NoticePeriodDays__c = 30, DirectDebitDay__c = 27
    ));
}
// 解約予告 1 件(退去予定の部屋)
newLeases.add(new LeaseContract__c(
    Tenant__c = newTenants[13].Id, Unit__c = leavingUnit.Id, Status__c = '解約予告',
    StartDate__c = Date.today().addMonths(-20), EndDate__c = Date.today().addMonths(4),
    Rent__c = leavingUnit.Rent__c, CommonFee__c = leavingUnit.CommonFee__c,
    NoticePeriodDays__c = 30, DirectDebitDay__c = 27
));
// 終了 4 件(退去日 過去1〜10ヶ月 + 解約理由を分散)
List<String> termReasons = new List<String>{ '転勤・転職', '住み替え', '家賃負担', '設備・建物への不満' };
List<Integer> moveOutMonthsAgo = new List<Integer>{ 1, 4, 7, 10 };
for (Integer i = 0; i < 4; i++) {
    Date moveOut = Date.today().addMonths(-moveOutMonthsAgo[i]).addDays(-(i * 3));
    Unit__c exUnit = vacantNew[Math.mod(i, vacantNew.size())];
    newLeases.add(new LeaseContract__c(
        Tenant__c = newTenants[10 + Math.mod(i, 5)].Id, Unit__c = exUnit.Id, Status__c = '終了',
        StartDate__c = moveOut.addMonths(-(14 + i * 9)), EndDate__c = moveOut,
        MoveOutDate__c = moveOut, TerminationReason__c = termReasons[i],
        Rent__c = exUnit.Rent__c, CommonFee__c = exUnit.CommonFee__c,
        NoticePeriodDays__c = 30, DirectDebitDay__c = 27
    ));
}
insert newLeases;

// ============ 家賃請求: アクティブ契約 × 直近 3 ヶ月 ============
List<LeaseContract__c> activeLeases = [
    SELECT Id, Rent__c, CommonFee__c FROM LeaseContract__c
    WHERE Status__c IN ('契約中', '解約予告', '更新手続中') AND Rent__c != null
];
List<String> billMonths = new List<String>{ '2026-06', '2026-07', '2026-08' };
List<Date> dueDates = new List<Date>{ Date.newInstance(2026, 5, 27), Date.newInstance(2026, 6, 27), Date.newInstance(2026, 7, 27) };
List<RentInvoice__c> invoices = new List<RentInvoice__c>();
Integer invIdx = 0;
for (LeaseContract__c lc : activeLeases) {
    for (Integer m = 0; m < 3; m++) {
        // 入金済 85% / 未入金 8% / 滞納 5% / 一部入金 2% 相当の決定的な分散
        Integer slot = Math.mod(invIdx * 7, 50);
        String payStatus;
        if (slot < 42) payStatus = '入金済';
        else if (slot < 46) payStatus = '未入金';
        else if (slot < 49) payStatus = '滞納';
        else payStatus = '一部入金';
        Decimal amount = lc.Rent__c + (lc.CommonFee__c == null ? 0 : lc.CommonFee__c);
        invoices.add(new RentInvoice__c(
            LeaseContract__c = lc.Id, BillingMonth__c = billMonths[m], Amount__c = amount,
            DueDate__c = dueDates[m], PaymentStatus__c = payStatus,
            PaidDate__c = payStatus == '入金済' ? dueDates[m].addDays(-2) : null
        ));
        invIdx++;
    }
}
insert invoices;

// ============ 入居申込 +18 ============
List<String> appStatuses = new List<String>{ '受付', '審査中', '承認', '否決', 'キャンセル' };
List<Application__c> apps = new List<Application__c>();
for (Integer i = 0; i < 18; i++) {
    String st = appStatuses[Math.mod(i, 5)];
    Date applied = Date.today().addDays(-(3 + i * 5)); // 過去 90 日に分散
    Application__c a = new Application__c(
        Applicant__c = newTenants[Math.mod(i, 15)].Id,
        Unit__c = newUnits[Math.mod(i * 3, newUnits.size())].Id,
        Status__c = st, AppliedDate__c = applied,
        Broker__c = brokers.isEmpty() ? null : (Math.mod(i, 3) == 2 ? null : brokers[Math.mod(i, brokers.size())].Id)
    );
    if (st == '承認' || st == '否決') {
        a.DecidedDate__c = applied.addDays(2 + Math.mod(i, 9)); // 審査 2〜10 日
        if (st == '否決') a.RejectionReason__c = '収入基準未達のため';
    }
    apps.add(a);
}
insert apps;

// ============ 内見予約 +20 ============
List<ViewingReservation__c> viewings = new List<ViewingReservation__c>();
for (Integer i = 0; i < 20; i++) {
    Datetime reservedAt = Datetime.now().addDays(i - 14).addHours(Math.mod(i, 8)); // 過去 14 日〜未来 5 日
    String st;
    if (i < 14) st = Math.mod(i, 5) == 0 ? 'キャンセル' : '実施';
    else st = i == 19 ? 'キャンセル' : '予約';
    viewings.add(new ViewingReservation__c(
        Unit__c = newUnits[Math.mod(i * 2, newUnits.size())].Id,
        Broker__c = brokers.isEmpty() ? null : brokers[Math.mod(i, brokers.size())].Id,
        ReservedAt__c = reservedAt, Status__c = st
    ));
}
insert viewings;

// ============ Case +60 ============
Map<String, Id> caseRts = new Map<String, Id>();
for (String dev : new List<String>{ 'Repair', 'Complaint', 'KeyAccess', 'ContractChange', 'Rent', 'BrokerInquiry', 'Other' }) {
    caseRts.put(dev, Schema.SObjectType.Case.getRecordTypeInfosByDeveloperName().get(dev).getRecordTypeId());
}
// レコードタイプ分散: 修繕18 / クレーム8 / 鍵6 / 更新・解約8 / 家賃10 / 物確・内見6 / その他4
List<String> rtSeq = new List<String>();
Map<String, Integer> rtCounts = new Map<String, Integer>{
    'Repair' => 18, 'Complaint' => 8, 'KeyAccess' => 6, 'ContractChange' => 8,
    'Rent' => 10, 'BrokerInquiry' => 6, 'Other' => 4
};
Map<String, List<String>> rtSubjects = new Map<String, List<String>>{
    'Repair' => new List<String>{ '給湯器からお湯が出ない', 'エアコンの効きが悪い', '水道の水漏れ', '換気扇から異音がする', '玄関ドアの建付け不良' },
    'Complaint' => new List<String>{ '隣室の騒音について', '共用部のゴミ放置について', '上階の足音がうるさい', '駐輪場の無断駐輪' },
    'KeyAccess' => new List<String>{ '鍵を紛失した', 'オートロックの暗証番号を忘れた', 'スペアキーの作成依頼' },
    'ContractChange' => new List<String>{ '契約更新の手続きについて', '更新料の確認', '契約者名義の変更希望', '同居人追加の相談' },
    'Rent' => new List<String>{ '家賃の引き落とし日について', '今月の請求金額の確認', '振込先口座の確認', '家賃の支払方法変更希望' },
    'BrokerInquiry' => new List<String>{ '空室確認(物確)', '内見希望の連絡', '広告掲載条件の確認' },
    'Other' => new List<String>{ '駐車場の空き状況について', '町内会費について', 'インターネット回線について' }
};
for (String rt : new List<String>{ 'Repair', 'Complaint', 'KeyAccess', 'ContractChange', 'Rent', 'BrokerInquiry', 'Other' }) {
    for (Integer i = 0; i < rtCounts.get(rt); i++) rtSeq.add(rt);
}

List<Case> cases = new List<Case>();
Integer botIdx = 0;
for (Integer i = 0; i < 60; i++) {
    String rt = rtSeq[i];
    // チャネル: 電話 60% / チャット 35% / その他 5%
    Integer chSlot = Math.mod(i, 20);
    String channel = chSlot < 12 ? '電話' : (chSlot < 19 ? 'チャット' : 'その他');
    String origin = channel == '電話' ? 'Phone' : (channel == 'チャット' ? 'Web' : 'Email');
    Boolean bot = Math.mod(i, 10) < 7; // 70%
    Boolean escalated = false;
    if (bot) {
        escalated = Math.mod(botIdx, 10) < 3; // ボット対応のうち 30%
        botIdx++;
    }
    List<String> subjects = rtSubjects.get(rt);
    Case c = new Case(
        RecordTypeId = caseRts.get(rt),
        Subject = subjects[Math.mod(i, subjects.size())],
        Description = 'KPI 分析用テストデータ',
        ContactId = newTenants[Math.mod(i, 15)].Id,
        Unit__c = newUnits[Math.mod(i * 5, newUnits.size())].Id,
        Channel__c = channel, Origin = origin,
        BotHandled__c = bot, EscalatedToHuman__c = escalated,
        ReceiptNumber__c = 'R-' + String.valueOf(100000200 + i).substring(1),
        Priority = (i == 0 || i == 20 || i == 40) ? 'High' : (Math.mod(i, 3) == 0 ? 'Medium' : 'Low')
    );
    if (Math.mod(i, 5) < 3) c.Status = 'Closed'; // 60% クローズ
    cases.add(c);
}
insert cases;

System.debug('KPI seed done: units=' + newUnits.size() + ' leases=' + newLeases.size()
    + ' invoices=' + invoices.size() + ' apps=' + apps.size() + ' viewings=' + viewings.size() + ' cases=' + cases.size());
