// PoC サンプルデータ投入スクリプト(冪等ではないため初回のみ実行すること)
// 実行: cd salesforce && sf apex run --file scripts/apex/seed-sample-data.apex

Id brokerRt = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('Broker').getRecordTypeId();
Id ownerRt = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('PropertyOwner').getRecordTypeId();

// --- 取引先 ---
Account owner1 = new Account(Name = '山田興産株式会社', RecordTypeId = ownerRt);
Account broker1 = new Account(Name = '駅前不動産仲介株式会社', Phone = '0312345678', RecordTypeId = brokerRt);
Account broker2 = new Account(Name = 'スマイル賃貸株式会社', Phone = '0698765432', RecordTypeId = brokerRt);
insert new List<Account>{ owner1, broker1, broker2 };

// --- 取引先責任者 ---
Contact tenant1 = new Contact(LastName = '佐藤', FirstName = '太郎', Phone = '09011112222', MobilePhone = '09011112222', ContactRole__c = '入居者');
Contact tenant2 = new Contact(LastName = '鈴木', FirstName = '花子', Phone = '08033334444', MobilePhone = '08033334444', ContactRole__c = '入居者');
Contact tenant3 = new Contact(LastName = '田中', FirstName = '一郎', Phone = '07055556666', MobilePhone = '07055556666', ContactRole__c = '入居者');
Contact brokerStaff = new Contact(LastName = '高橋', FirstName = '営業', AccountId = broker1.Id, Phone = '0312345678', ContactRole__c = '仲介担当者');
insert new List<Contact>{ tenant1, tenant2, tenant3, brokerStaff };

// --- 物件 ---
Property__c prop1 = new Property__c(
    Name = 'サンライズ渋谷', NameKana__c = 'サンライズシブヤ', Owner__c = owner1.Id,
    Address__c = '東京都渋谷区桜丘町1-1', Structure__c = 'RC造', BuiltYear__c = 2018,
    ManagementType__c = '集金代行', HasAutoLock__c = true, HasElevator__c = true,
    InternetType__c = '光回線(無料)', EmergencyContact__c = '緊急駆けつけ: 0120-99-0000(24時間)'
);
Property__c prop2 = new Property__c(
    Name = 'メゾン・ド・ソレイユ', NameKana__c = 'メゾンドソレイユ', Owner__c = owner1.Id,
    Address__c = '大阪府大阪市北区梅田2-2', Structure__c = '木造', BuiltYear__c = 2015,
    ManagementType__c = 'サブリース', HasAutoLock__c = false, HasElevator__c = false,
    InternetType__c = '光回線(個別契約)', EmergencyContact__c = '緊急駆けつけ: 0120-99-0000(24時間)'
);
insert new List<Property__c>{ prop1, prop2 };

// --- 部屋 ---
List<Unit__c> units = new List<Unit__c>{
    new Unit__c(Name = 'サンライズ渋谷 101', Property__c = prop1.Id, RoomNumber__c = '101', Layout__c = '1K', AreaSqm__c = 25.5,
        Rent__c = 95000, CommonFee__c = 8000, Deposit__c = 95000, KeyMoney__c = 95000, AdFee__c = '賃料1ヶ月',
        Status__c = '空室', AvailableDate__c = Date.today().addDays(7), KeyManagement__c = '現地キーボックス(玄関左)'),
    new Unit__c(Name = 'サンライズ渋谷 203', Property__c = prop1.Id, RoomNumber__c = '203', Layout__c = '1LDK', AreaSqm__c = 40.2,
        Rent__c = 145000, CommonFee__c = 10000, Deposit__c = 145000, KeyMoney__c = 0, AdFee__c = '賃料0.5ヶ月',
        Status__c = '入居中', KeyManagement__c = '管理会社事務所で貸出'),
    new Unit__c(Name = 'サンライズ渋谷 305', Property__c = prop1.Id, RoomNumber__c = '305', Layout__c = '1K', AreaSqm__c = 26.0,
        Rent__c = 98000, CommonFee__c = 8000, Deposit__c = 98000, KeyMoney__c = 98000, AdFee__c = 'なし',
        Status__c = '申込中'),
    new Unit__c(Name = 'メゾン・ド・ソレイユ 102', Property__c = prop2.Id, RoomNumber__c = '102', Layout__c = '2DK', AreaSqm__c = 45.0,
        Rent__c = 78000, CommonFee__c = 5000, Deposit__c = 78000, KeyMoney__c = 78000, AdFee__c = '賃料1ヶ月',
        Status__c = '空室', AvailableDate__c = Date.today().addDays(14), KeyManagement__c = '現地キーボックス(メーターボックス内)'),
    new Unit__c(Name = 'メゾン・ド・ソレイユ 201', Property__c = prop2.Id, RoomNumber__c = '201', Layout__c = '2DK', AreaSqm__c = 45.0,
        Rent__c = 80000, CommonFee__c = 5000, Deposit__c = 80000, KeyMoney__c = 0, AdFee__c = '賃料1ヶ月',
        Status__c = '入居中', KeyManagement__c = '管理会社事務所で貸出'),
    new Unit__c(Name = 'メゾン・ド・ソレイユ 202', Property__c = prop2.Id, RoomNumber__c = '202', Layout__c = '2DK', AreaSqm__c = 45.0,
        Rent__c = 80000, CommonFee__c = 5000, Deposit__c = 80000, KeyMoney__c = 80000, AdFee__c = '賃料1ヶ月',
        Status__c = '退去予定', AvailableDate__c = Date.today().addDays(45))
};
insert units;

// --- 物件ルール(ボット FAQ / SMS 送付ソース)---
insert new List<PropertyRule__c>{
    new PropertyRule__c(Name = 'ゴミ出しルール', Property__c = prop1.Id, RuleType__c = 'ゴミ出し',
        CollectionSchedule__c = '可燃: 月木 / 不燃: 第2第4水 / 資源: 火',
        Body__c = '収集日の朝8時までに1階ゴミ置場へ。粗大ゴミは渋谷区粗大ゴミ受付センター(03-5296-7000)へ事前申込。',
        DocumentKey__c = 'manuals/sunrise-shibuya/gomi-guide.pdf'),
    new PropertyRule__c(Name = 'ペット飼育', Property__c = prop1.Id, RuleType__c = 'ペット',
        Body__c = '小型犬・猫1匹まで可(敷金1ヶ月積増)。事前申請必須。'),
    new PropertyRule__c(Name = '給湯器マニュアル', Property__c = prop1.Id, RuleType__c = '設備マニュアル',
        Body__c = 'リンナイ RUF-A2005SAW。エラーコード11は点火不良: ガス栓確認→リセット。',
        DocumentKey__c = 'manuals/sunrise-shibuya/boiler-manual.pdf'),
    new PropertyRule__c(Name = 'ゴミ出しルール', Property__c = prop2.Id, RuleType__c = 'ゴミ出し',
        CollectionSchedule__c = '普通ゴミ: 火金 / 資源: 水 / 古紙: 第1第3木',
        Body__c = '収集日の朝9時までに建物横集積所へ。',
        DocumentKey__c = 'manuals/maison-soleil/gomi-guide.pdf'),
    new PropertyRule__c(Name = '解約手続き案内', Property__c = prop2.Id, RuleType__c = '手続き案内',
        Body__c = '解約は退去日の30日前までに申請。立会日は平日10-17時で調整。',
        DocumentKey__c = 'manuals/common/kaiyaku-guide.pdf')
};

// --- 賃貸契約 ---
LeaseContract__c lease1 = new LeaseContract__c(
    Tenant__c = tenant1.Id, Unit__c = units[1].Id, Status__c = '契約中',
    StartDate__c = Date.today().addMonths(-10), EndDate__c = Date.today().addMonths(14),
    Rent__c = 145000, CommonFee__c = 10000, RenewalFee__c = 145000,
    NoticePeriodDays__c = 30, DirectDebitDay__c = 27, GuaranteeCompany__c = '全保連'
);
LeaseContract__c lease2 = new LeaseContract__c(
    Tenant__c = tenant2.Id, Unit__c = units[4].Id, Status__c = '契約中',
    StartDate__c = Date.today().addMonths(-22), EndDate__c = Date.today().addDays(90),
    Rent__c = 80000, CommonFee__c = 5000, RenewalFee__c = 80000,
    NoticePeriodDays__c = 30, DirectDebitDay__c = 27, GuaranteeCompany__c = '日本セーフティー'
);
insert new List<LeaseContract__c>{ lease1, lease2 };

// --- 家賃請求 ---
String thisMonth = String.valueOf(Date.today().year()) + '-' + String.valueOf(Date.today().month()).leftPad(2, '0');
insert new List<RentInvoice__c>{
    new RentInvoice__c(LeaseContract__c = lease1.Id, BillingMonth__c = thisMonth, Amount__c = 155000,
        DueDate__c = Date.today().toStartOfMonth().addMonths(1).addDays(-5), PaymentStatus__c = '入金済', PaidDate__c = Date.today().addDays(-3)),
    new RentInvoice__c(LeaseContract__c = lease2.Id, BillingMonth__c = thisMonth, Amount__c = 85000,
        DueDate__c = Date.today().toStartOfMonth().addMonths(1).addDays(-5), PaymentStatus__c = '未入金')
};

// --- 入居申込・内見予約 ---
insert new Application__c(Applicant__c = tenant3.Id, Unit__c = units[2].Id, Broker__c = broker1.Id,
    Status__c = '審査中', AppliedDate__c = Date.today().addDays(-2));
insert new ViewingReservation__c(Unit__c = units[0].Id, Broker__c = broker2.Id,
    ReservedAt__c = Datetime.now().addDays(3), Status__c = '予約', KeyHandover__c = '現地キーボックス(暗証番号は当日SMS通知)');

// --- サンプル Case ---
Id repairRt = Schema.SObjectType.Case.getRecordTypeInfosByDeveloperName().get('Repair').getRecordTypeId();
Id rentRt = Schema.SObjectType.Case.getRecordTypeInfosByDeveloperName().get('Rent').getRecordTypeId();
insert new List<Case>{
    new Case(RecordTypeId = repairRt, ContactId = tenant1.Id, Unit__c = units[1].Id, LeaseContract__c = lease1.Id,
        Subject = '給湯器からお湯が出ない', Description = 'エラーコード11が表示。ボットが一次対処(ガス栓確認)を案内済み。',
        Channel__c = '電話', BotHandled__c = true, ReceiptNumber__c = 'R-00000001', Priority = 'Medium', Origin = 'Phone'),
    new Case(RecordTypeId = rentRt, ContactId = tenant2.Id, LeaseContract__c = lease2.Id,
        Subject = '今月の引き落とし金額の確認', Description = '当月請求 85,000 円・27日引落を案内済み。',
        Channel__c = 'チャット', BotHandled__c = true, ReceiptNumber__c = 'R-00000002', Priority = 'Low', Origin = 'Web', Status = 'Closed')
};

System.debug('=== SEED COMPLETE ===');
