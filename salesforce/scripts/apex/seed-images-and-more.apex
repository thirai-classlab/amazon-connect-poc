// 画像 URL 設定 + 追加テストデータ投入(2026-08-08)
// 実行: cd salesforce && sf apex run --file scripts/apex/seed-images-and-more.apex

// --- 既存データへ画像を設定 ---
List<Property__c> props = [SELECT Id, Name FROM Property__c];
for (Property__c p : props) {
    if (p.Name == 'サンライズ渋谷') p.ImageUrl__c = '/resource/PropImg_SunriseExt';
    if (p.Name == 'メゾン・ド・ソレイユ') p.ImageUrl__c = '/resource/PropImg_SoleilExt';
}
update props;

List<Unit__c> units = [SELECT Id, Layout__c, ImageUrl__c FROM Unit__c];
for (Unit__c u : units) {
    if (u.Layout__c == '1K') u.ImageUrl__c = '/resource/RoomImg_1K';
    else if (u.Layout__c == '1LDK') u.ImageUrl__c = '/resource/RoomImg_1LDK';
    else if (u.Layout__c == '2DK') u.ImageUrl__c = '/resource/RoomImg_2DK';
}
update units;

// --- 追加テストデータ: 3件目の物件 + 部屋4室 ---
Id ownerRt = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('PropertyOwner').getRecordTypeId();
Account owner2 = new Account(Name = '中目黒エステート合同会社', RecordTypeId = ownerRt);
insert owner2;

Property__c prop3 = new Property__c(
    Name = 'グランメゾン中目黒', NameKana__c = 'グランメゾンナカメグロ', Owner__c = owner2.Id,
    Address__c = '東京都目黒区上目黒3-3-3', Structure__c = 'RC造', BuiltYear__c = 2021,
    ManagementType__c = '集金代行', HasAutoLock__c = true, HasElevator__c = true,
    InternetType__c = '光回線(無料)', EmergencyContact__c = '緊急駆けつけ: 0120-99-0000(24時間)',
    ImageUrl__c = '/resource/PropImg_SunriseExt'
);
insert prop3;

List<Unit__c> newUnits = new List<Unit__c>{
    new Unit__c(Name = 'グランメゾン中目黒 201', Property__c = prop3.Id, RoomNumber__c = '201', Layout__c = '1LDK', AreaSqm__c = 42.0,
        Rent__c = 168000, CommonFee__c = 12000, Deposit__c = 168000, KeyMoney__c = 168000, AdFee__c = 'なし',
        Status__c = '空室', AvailableDate__c = Date.today(), KeyManagement__c = '現地キーボックス(宅配ボックス横)',
        ImageUrl__c = '/resource/RoomImg_1LDK'),
    new Unit__c(Name = 'グランメゾン中目黒 202', Property__c = prop3.Id, RoomNumber__c = '202', Layout__c = '1LDK', AreaSqm__c = 42.0,
        Rent__c = 170000, CommonFee__c = 12000, Deposit__c = 170000, KeyMoney__c = 0, AdFee__c = '賃料0.5ヶ月',
        Status__c = '空室', AvailableDate__c = Date.today().addDays(10), KeyManagement__c = '現地キーボックス(宅配ボックス横)',
        ImageUrl__c = '/resource/RoomImg_1LDK'),
    new Unit__c(Name = 'グランメゾン中目黒 301', Property__c = prop3.Id, RoomNumber__c = '301', Layout__c = '2DK', AreaSqm__c = 50.5,
        Rent__c = 210000, CommonFee__c = 15000, Deposit__c = 210000, KeyMoney__c = 210000, AdFee__c = '賃料1ヶ月',
        Status__c = '入居中', ImageUrl__c = '/resource/RoomImg_2DK2'),
    new Unit__c(Name = 'グランメゾン中目黒 302', Property__c = prop3.Id, RoomNumber__c = '302', Layout__c = '2DK', AreaSqm__c = 50.5,
        Rent__c = 208000, CommonFee__c = 15000, Deposit__c = 208000, KeyMoney__c = 208000, AdFee__c = '賃料1ヶ月',
        Status__c = 'リフォーム中', AvailableDate__c = Date.today().addDays(30), ImageUrl__c = '/resource/RoomImg_2DK2')
};
insert newUnits;

insert new List<PropertyRule__c>{
    new PropertyRule__c(Name = 'ゴミ出しルール', Property__c = prop3.Id, RuleType__c = 'ゴミ出し',
        CollectionSchedule__c = '可燃: 水土 / 不燃: 第1第3月 / 資源: 金',
        Body__c = '24時間ゴミ出し可(1階専用ゴミ室)。粗大ゴミは目黒区受付センターへ事前申込。',
        DocumentKey__c = 'manuals/grandmaison-nakameguro/gomi-guide.pdf'),
    new PropertyRule__c(Name = 'オートロック・スマートキー案内', Property__c = prop3.Id, RuleType__c = '設備マニュアル',
        Body__c = 'エントランスはスマートキー式オートロック。締め出し時は緊急駆けつけへ(本人確認必須)。暗証番号の電話案内は不可。',
        DocumentKey__c = 'manuals/grandmaison-nakameguro/smartkey-manual.pdf')
};

// --- 入居中の部屋に契約と請求を追加 ---
Contact tenant4 = new Contact(LastName = '伊藤', FirstName = '美咲', Phone = '09077778888', MobilePhone = '09077778888', ContactRole__c = '入居者');
insert tenant4;
LeaseContract__c lease3 = new LeaseContract__c(
    Tenant__c = tenant4.Id, Unit__c = newUnits[2].Id, Status__c = '契約中',
    StartDate__c = Date.today().addMonths(-5), EndDate__c = Date.today().addMonths(19),
    Rent__c = 210000, CommonFee__c = 15000, RenewalFee__c = 210000,
    NoticePeriodDays__c = 30, DirectDebitDay__c = 27, GuaranteeCompany__c = '全保連'
);
insert lease3;
String thisMonth = String.valueOf(Date.today().year()) + '-' + String.valueOf(Date.today().month()).leftPad(2, '0');
insert new RentInvoice__c(LeaseContract__c = lease3.Id, BillingMonth__c = thisMonth, Amount__c = 225000,
    DueDate__c = Date.today().toStartOfMonth().addMonths(1).addDays(-5), PaymentStatus__c = '滞納');

System.debug('=== IMAGE SEED COMPLETE ===');
