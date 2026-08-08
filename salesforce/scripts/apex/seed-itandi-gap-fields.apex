// ITANDI BB ギャップ項目の seed データ投入(既存全部屋)
// IsBukkakuNecessary__c は全室 false(空室情報を即答してよい)
// ItandiPropertyId__c は同期実装時に設定するため seed しない
List<String> waterTypes = new List<String>{ 'メーター検針', '固定割当', '無料', '賃料込み' };
List<Unit__c> units = [SELECT Id, Name, Rent__c FROM Unit__c ORDER BY Name];
List<Unit__c> updates = new List<Unit__c>();
Integer i = 0;
for (Unit__c unit : units) {
    Unit__c upd = new Unit__c(Id = unit.Id);
    upd.IsBukkakuNecessary__c = false;
    upd.WaterChargeType__c = waterTypes[Math.mod(i, waterTypes.size())];
    upd.GuaranteeFeeNote__c = Math.mod(i, 2) == 0
        ? '要保証会社加入: 初回総賃料の50%、年間更新料1万円'
        : '要保証会社加入: 初回総賃料の30%';
    // ペット可想定の部屋(3 室に 1 室)に敷金積増を設定
    if (Math.mod(i, 3) == 0) {
        upd.ShikikinTsumimashi__c = 'ペット飼育: 賃料1ヶ月';
    }
    // 関西商慣習想定(4 室に 1 室): 保証金 + 償却 + 敷引
    if (Math.mod(i, 4) == 1) {
        Decimal rent = unit.Rent__c == null ? 100000 : unit.Rent__c;
        upd.Hoshokin__c = rent * 3;
        upd.HoshokinShokyaku__c = '解約時: 賃料1ヶ月';
        upd.Shikibiki__c = '金額指定: 賃料1ヶ月';
    }
    upd.KyakudukeMessage__c = 'AD 対象物件です。内見は内見予約ボットから 24 時間受付、鍵は現地キーボックス対応。';
    upd.MemoForBroker__c = '申込は ITANDI 申込フォーム優先。審査は保証会社審査のみ。原状回復精算は貸主負担分あり(業者間情報・入居者非開示)。';
    updates.add(upd);
    i++;
}
update updates;
System.debug('ITANDI ギャップ項目を設定した部屋数: ' + updates.size());
