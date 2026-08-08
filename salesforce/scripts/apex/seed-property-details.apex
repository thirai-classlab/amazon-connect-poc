// 物件(建物)の追加12項目へテストデータ投入(2026-08-08)
// 実行: cd salesforce && sf apex run --file scripts/apex/seed-property-details.apex

List<Property__c> props = [
    SELECT Id, Name
    FROM Property__c
    WHERE Name IN ('サンライズ渋谷', 'メゾン・ド・ソレイユ', 'グランメゾン中目黒')
];
System.assertEquals(3, props.size(), '対象3物件が見つかりません: ' + props);

List<Property__c> updates = new List<Property__c>();
for (Property__c p : props) {
    Property__c u = new Property__c(Id = p.Id);
    if (p.Name == 'サンライズ渋谷') {
        u.BuiltYearMonth__c = Date.newInstance(2018, 3, 1);
        u.TotalFloors__c = 10;
        u.TotalUnits__c = 40;
        u.ParkingType__c = '近隣駐車場紹介';
        u.ParkingFee__c = 45000;
        u.HasBicycleParking__c = true;
        u.HasMotorcycleParking__c = false;
        u.GarbageDisposal24h__c = true;
        u.ManagerType__c = '日勤';
        u.NearestStation__c = 'JR山手線 渋谷駅';
        u.WalkMinutes__c = 8;
        u.ConstructionCompany__c = '大成建設株式会社';
    } else if (p.Name == 'メゾン・ド・ソレイユ') {
        u.BuiltYearMonth__c = Date.newInstance(2009, 6, 1);
        u.TotalFloors__c = 2;
        u.TotalUnits__c = 8;
        u.ParkingType__c = '敷地内(空きあり)';
        u.ParkingFee__c = 15000;
        u.HasBicycleParking__c = true;
        u.HasMotorcycleParking__c = false;
        u.GarbageDisposal24h__c = false;
        u.ManagerType__c = '巡回';
        u.NearestStation__c = '東急田園都市線 三軒茶屋駅';
        u.WalkMinutes__c = 12;
        u.ConstructionCompany__c = '積水ハウス株式会社';
    } else if (p.Name == 'グランメゾン中目黒') {
        u.BuiltYearMonth__c = Date.newInstance(2021, 2, 1);
        u.TotalFloors__c = 7;
        u.TotalUnits__c = 24;
        u.ParkingType__c = '敷地内(満車)';
        u.ParkingFee__c = 38000;
        u.HasBicycleParking__c = true;
        u.HasMotorcycleParking__c = true;
        u.GarbageDisposal24h__c = true;
        u.ManagerType__c = '常駐';
        u.NearestStation__c = '東急東横線 中目黒駅';
        u.WalkMinutes__c = 5;
        u.ConstructionCompany__c = '清水建設株式会社';
    }
    updates.add(u);
}
update updates;
System.debug('=== PROPERTY DETAILS SEEDED: ' + updates.size() + ' ===');
