// 部屋の追加15項目へテストデータ投入(2026-08-08)
// 実行: cd salesforce && sf apex run --file scripts/apex/seed-unit-details.apex

Map<String, String> maisokuByLayout = new Map<String, String>{
    '1K' => '/resource/Maisoku_1K',
    '1LDK' => '/resource/Maisoku_1LDK',
    '2DK' => '/resource/Maisoku_2DK'
};
Map<String, String> conditionByStatus = new Map<String, String>{
    '空室' => '空室',
    '申込中' => '空室',
    '入居中' => '居住中',
    '退去予定' => '退去予定',
    'リフォーム中' => 'リフォーム中'
};

List<Unit__c> units = [
    SELECT Id, Name, RoomNumber__c, Layout__c, Status__c, Rent__c, Property__r.Name, Property__r.HasAutoLock__c, Property__r.HasElevator__c
    FROM Unit__c
];
for (Unit__c u : units) {
    // 所在階 = 部屋番号の百の位
    u.Floor__c = Integer.valueOf(u.RoomNumber__c.substring(0, 1));
    u.CurrentCondition__c = conditionByStatus.get(u.Status__c);
    u.MaisokuUrl__c = maisokuByLayout.get(u.Layout__c);
    u.IsBathToiletSeparate__c = (u.Layout__c != '1K');
    u.LeaseType__c = '普通借家';
    u.ContractTerm__c = '2年';
    u.RenewalFeeNote__c = '新賃料1ヶ月';
    u.GuarantorCompanyRequirement__c = '利用必須';
    u.KeyExchangeFee__c = 22000;
    u.FireInsuranceFee__c = 20000;
    u.OtherInitialCostNote__c = '室内消毒料 16,500円(任意) / 24時間サポート 1,100円/月(任意)';

    List<String> am = new List<String>{ 'エアコン', '室内洗濯機置場', 'バルコニー' };
    if (u.Property__r.HasAutoLock__c) am.add('オートロック');
    if (u.Property__r.HasElevator__c) am.add('エレベーター');
    if (u.Layout__c == '1LDK') am.addAll(new List<String>{ 'システムキッチン', 'IHコンロ', '宅配ボックス', '独立洗面台', '浴室乾燥機', '温水洗浄便座', 'TVモニタ付インターホン' });
    if (u.Layout__c == '2DK') am.addAll(new List<String>{ 'ガスコンロ', '追い焚き', '温水洗浄便座' });
    if (u.Property__r.Name == 'サンライズ渋谷' || u.Property__r.Name == 'グランメゾン中目黒') am.add('インターネット無料');
    u.Amenities__c = String.join(am, ';');

    // 向き・ペット・フリーレントは部屋ごとに変化をつける
    Integer roomNum = Integer.valueOf(u.RoomNumber__c);
    List<String> dirs = new List<String>{ '南', '南東', '東', '南西', '西' };
    u.Direction__c = dirs[Math.mod(roomNum, dirs.size())];
    if (u.Property__r.Name == 'サンライズ渋谷') {
        u.PetPolicy__c = '可(小型犬)';
    } else if (u.Property__r.Name == 'グランメゾン中目黒') {
        u.PetPolicy__c = '相談';
    } else {
        u.PetPolicy__c = '不可';
    }
    u.FreeRentMonths__c = (u.Status__c == '空室' && Math.mod(roomNum, 2) == 0) ? 1.0 : 0;
}
update units;
System.debug('=== UNIT DETAILS SEEDED: ' + units.size() + ' ===');
