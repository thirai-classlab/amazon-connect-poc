// 業務ドメイン追加(広告掲載・建物管理・受託営業)用テストデータ投入スクリプト
// (冪等ではないため二重実行しないこと)
// 実行: cd salesforce && sf apex run --file scripts/apex/seed-business-domains.apex

// ============ 広告掲載 Advertisement__c ============
// 空室・退去予定の部屋 約10室 × 媒体2〜3 で計22件程度
List<Unit__c> adUnits = [
    SELECT Id, Rent__c FROM Unit__c
    WHERE Status__c IN ('空室', '退去予定')
    ORDER BY CreatedDate LIMIT 10
];

// 媒体別の反響傾向: SUUMO 多め / at home 中間 / ITANDI BB 中間 / 自社サイト 少なめ
List<Advertisement__c> ads = new List<Advertisement__c>();
for (Integer i = 0; i < adUnits.size(); i++) {
    Unit__c u = adUnits[i];
    Decimal listedRent = (u.Rent__c == null) ? 80000 : u.Rent__c;
    Date startBase = Date.today().addDays(-(7 + Math.mod(i * 9, 84))); // 過去90日に分散

    // 全部屋: SUUMO
    ads.add(new Advertisement__c(
        Unit__c = u.Id, Medium__c = 'SUUMO',
        StartDate__c = startBase, ListedRent__c = listedRent,
        InquiryCount__c = 8 + Math.mod(i * 3, 13),       // 8〜20
        Cost__c = 18000 + Math.mod(i, 4) * 4000,          // 1.8万〜3.0万
        Status__c = '掲載中'
    ));
    // 偶数番: at home
    if (Math.mod(i, 2) == 0) {
        ads.add(new Advertisement__c(
            Unit__c = u.Id, Medium__c = 'at home',
            StartDate__c = startBase.addDays(3), ListedRent__c = listedRent,
            InquiryCount__c = 4 + Math.mod(i * 2, 7),     // 4〜10
            Cost__c = 12000 + Math.mod(i, 3) * 3000,      // 1.2万〜1.8万
            Status__c = '掲載中'
        ));
    }
    // 3の倍数: 自社サイト(反響少なめ・低コスト)
    if (Math.mod(i, 3) == 0) {
        ads.add(new Advertisement__c(
            Unit__c = u.Id, Medium__c = '自社サイト',
            StartDate__c = startBase.addDays(1), ListedRent__c = listedRent,
            InquiryCount__c = Math.mod(i, 4),             // 0〜3
            Cost__c = 5000,
            Status__c = '掲載中'
        ));
    }
    // 3で割って1余り: ITANDI BB(一部は掲載終了)
    if (Math.mod(i, 3) == 1) {
        Boolean isEnded = Math.mod(i, 2) == 1;
        ads.add(new Advertisement__c(
            Unit__c = u.Id, Medium__c = 'ITANDI BB',
            StartDate__c = startBase.addDays(5),
            EndDate__c = isEnded ? Date.today().addDays(-Math.mod(i * 4, 20) - 1) : null,
            ListedRent__c = listedRent,
            InquiryCount__c = 3 + Math.mod(i * 2, 6),     // 3〜8
            Cost__c = 8000 + Math.mod(i, 3) * 3500,       // 0.8万〜1.5万
            Status__c = isEnded ? '掲載終了' : '掲載中'
        ));
    }
}
insert ads;

// ============ 建物管理タスク MaintenanceTask__c ============
// 業者アカウント3社(点検・清掃・工事)
List<Account> vendors = new List<Account>{
    new Account(Name = '東都防災設備株式会社'),
    new Account(Name = 'クリーンメンテ関東株式会社'),
    new Account(Name = '山田工務店株式会社')
};
insert vendors;

List<Property__c> props = [SELECT Id FROM Property__c ORDER BY CreatedDate LIMIT 5];
List<MaintenanceTask__c> tasks = new List<MaintenanceTask__c>();

// --- 法定点検を5物件へ: 消防 / EV / 受水槽(完了 or 手配済/予定) ---
for (Integer i = 0; i < props.size(); i++) {
    // 消防設備点検: 完了 5件
    tasks.add(new MaintenanceTask__c(
        Property__c = props[i].Id, TaskType__c = '消防設備点検', IsLegal__c = true,
        ScheduledDate__c = Date.today().addDays(-120 + i * 10),
        CompletedDate__c = Date.today().addDays(-120 + i * 10),
        Status__c = '完了', Vendor__c = vendors[0].Id, Cost__c = 55000 + i * 5000
    ));
    // エレベーター点検: 完了 3件 + 手配済 2件
    if (i < 3) {
        tasks.add(new MaintenanceTask__c(
            Property__c = props[i].Id, TaskType__c = 'エレベーター点検', IsLegal__c = true,
            ScheduledDate__c = Date.today().addDays(-60 + i * 7),
            CompletedDate__c = Date.today().addDays(-59 + i * 7),
            Status__c = '完了', Vendor__c = vendors[0].Id, Cost__c = 42000
        ));
    } else {
        tasks.add(new MaintenanceTask__c(
            Property__c = props[i].Id, TaskType__c = 'エレベーター点検', IsLegal__c = true,
            ScheduledDate__c = Date.today().addDays(10 + i * 5),
            Status__c = '手配済', Vendor__c = vendors[0].Id, Cost__c = 42000
        ));
    }
    // 受水槽・貯水槽清掃: 予定 3件 + 期限超過 2件
    if (i < 3) {
        tasks.add(new MaintenanceTask__c(
            Property__c = props[i].Id, TaskType__c = '受水槽・貯水槽清掃', IsLegal__c = true,
            ScheduledDate__c = Date.today().addDays(14 + i * 7),
            Status__c = '予定', Vendor__c = vendors[1].Id, Cost__c = 65000
        ));
    } else {
        tasks.add(new MaintenanceTask__c(
            Property__c = props[i].Id, TaskType__c = '受水槽・貯水槽清掃', IsLegal__c = true,
            ScheduledDate__c = Date.today().addDays(-(15 + i * 10)), // 過去・未完了
            Status__c = '期限超過', Vendor__c = vendors[1].Id, Cost__c = 65000
        ));
    }
}
// ここまで 15件(完了8 / 手配済2 / 予定3 / 期限超過2)

// --- 非法定タスク 10件 ---
// 完了 2件(定期清掃・巡回点検)
tasks.add(new MaintenanceTask__c(
    Property__c = props[0].Id, TaskType__c = '定期清掃', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(-30), CompletedDate__c = Date.today().addDays(-30),
    Status__c = '完了', Vendor__c = vendors[1].Id, Cost__c = 25000
));
tasks.add(new MaintenanceTask__c(
    Property__c = props[1].Id, TaskType__c = '巡回点検', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(-14), CompletedDate__c = Date.today().addDays(-13),
    Status__c = '完了', Vendor__c = vendors[1].Id, Cost__c = 15000
));
// 手配済 3件(修繕工事・原状回復・定期清掃)
tasks.add(new MaintenanceTask__c(
    Property__c = props[2].Id, TaskType__c = '修繕工事', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(21),
    Status__c = '手配済', Vendor__c = vendors[2].Id, Cost__c = 380000
));
tasks.add(new MaintenanceTask__c(
    Property__c = props[3].Id, TaskType__c = '原状回復工事', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(7),
    Status__c = '手配済', Vendor__c = vendors[2].Id, Cost__c = 145000
));
tasks.add(new MaintenanceTask__c(
    Property__c = props[4].Id, TaskType__c = '定期清掃', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(5),
    Status__c = '手配済', Vendor__c = vendors[1].Id, Cost__c = 28000
));
// 予定 3件(巡回点検・定期清掃・修繕工事)
tasks.add(new MaintenanceTask__c(
    Property__c = props[0].Id, TaskType__c = '巡回点検', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(12),
    Status__c = '予定', Vendor__c = vendors[1].Id, Cost__c = 15000
));
tasks.add(new MaintenanceTask__c(
    Property__c = props[1].Id, TaskType__c = '定期清掃', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(25),
    Status__c = '予定', Vendor__c = vendors[1].Id, Cost__c = 25000
));
tasks.add(new MaintenanceTask__c(
    Property__c = props[2].Id, TaskType__c = '巡回点検', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(40), // 30日より先(予定リスト外の将来分)
    Status__c = '予定', Vendor__c = vendors[1].Id, Cost__c = 15000
));
// 期限超過 2件(原状回復・修繕工事: 過去予定・未完了)
tasks.add(new MaintenanceTask__c(
    Property__c = props[3].Id, TaskType__c = '原状回復工事', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(-8),
    Status__c = '期限超過', Vendor__c = vendors[2].Id, Cost__c = 92000
));
tasks.add(new MaintenanceTask__c(
    Property__c = props[4].Id, TaskType__c = '修繕工事', IsLegal__c = false,
    ScheduledDate__c = Date.today().addDays(-22),
    Status__c = '期限超過', Vendor__c = vendors[2].Id, Cost__c = 210000
));
insert tasks;
// 合計 25件(完了10 / 手配済5 / 予定6 / 期限超過4)

// ============ 受託営業 Opportunity 8件 ============
Id ownerRt = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName()
    .get('PropertyOwner').getRecordTypeId();

// オーナー見込み Account 4社新設
List<Account> prospects = new List<Account>{
    new Account(Name = '青山不動産ホールディングス', RecordTypeId = ownerRt),
    new Account(Name = '株式会社ミライ土地建物', RecordTypeId = ownerRt),
    new Account(Name = '佐藤地所株式会社', RecordTypeId = ownerRt),
    new Account(Name = '合同会社たちばな資産管理', RecordTypeId = ownerRt)
};
insert prospects;

List<Opportunity> opps = new List<Opportunity>{
    new Opportunity(
        Name = '青山不動産HD 単身向けM 受託提案', AccountId = prospects[0].Id,
        StageName = 'Prospecting', CloseDate = Date.today().addDays(90),
        Amount = 1800000, ExpectedUnitCount__c = 24, PropertyKind__c = '単身向けマンション'
    ),
    new Opportunity(
        Name = '青山不動産HD アパート2棟 受託提案', AccountId = prospects[0].Id,
        StageName = 'Qualification', CloseDate = Date.today().addDays(120),
        Amount = 960000, ExpectedUnitCount__c = 16, PropertyKind__c = 'アパート'
    ),
    new Opportunity(
        Name = 'ミライ土地建物 ファミリーM 管理切替', AccountId = prospects[1].Id,
        StageName = 'Needs Analysis', CloseDate = Date.today().addDays(60),
        Amount = 2400000, ExpectedUnitCount__c = 32, PropertyKind__c = 'ファミリー向けマンション'
    ),
    new Opportunity(
        Name = 'ミライ土地建物 戸建賃貸 受託', AccountId = prospects[1].Id,
        StageName = 'Proposal/Price Quote', CloseDate = Date.today().addDays(45),
        Amount = 500000, ExpectedUnitCount__c = 6, PropertyKind__c = '戸建'
    ),
    new Opportunity(
        Name = '佐藤地所 単身向けM 一括受託', AccountId = prospects[2].Id,
        StageName = 'Negotiation/Review', CloseDate = Date.today().addDays(30),
        Amount = 3000000, ExpectedUnitCount__c = 40, PropertyKind__c = '単身向けマンション'
    ),
    new Opportunity(
        Name = '佐藤地所 アパート 管理受託', AccountId = prospects[2].Id,
        StageName = 'Closed Won', CloseDate = Date.today().addDays(-10),
        Amount = 840000, ExpectedUnitCount__c = 12, PropertyKind__c = 'アパート'
    ),
    new Opportunity(
        Name = 'たちばな資産管理 ファミリーM 受託', AccountId = prospects[3].Id,
        StageName = 'Closed Lost', CloseDate = Date.today().addDays(-20),
        Amount = 1500000, ExpectedUnitCount__c = 20, PropertyKind__c = 'ファミリー向けマンション'
    ),
    new Opportunity(
        Name = 'たちばな資産管理 その他物件 受託検討', AccountId = prospects[3].Id,
        StageName = 'Prospecting', CloseDate = Date.today().addDays(150),
        Amount = 700000, ExpectedUnitCount__c = 10, PropertyKind__c = 'その他'
    )
};
insert opps;

System.debug('Advertisement inserted: ' + ads.size());
System.debug('MaintenanceTask inserted: ' + tasks.size());
System.debug('Opportunity inserted: ' + opps.size());
