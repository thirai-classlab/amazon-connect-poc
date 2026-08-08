// 空室期間管理の seed: 現在「空室」の部屋に VacantSince__c を分散投入する
// (長期空室ビュー 60 日以上の動作確認のため 14/35/70/100 日前に分散)
List<Unit__c> vacantUnits = [
    SELECT Id, Name, VacantSince__c
    FROM Unit__c
    WHERE Status__c = '空室'
    ORDER BY Name
];
System.debug('空室の部屋数: ' + vacantUnits.size());

List<Integer> daysAgoList = new List<Integer>{ 14, 35, 70, 100 };
List<Unit__c> toUpdate = new List<Unit__c>();
for (Integer i = 0; i < vacantUnits.size(); i++) {
    Integer daysAgo = daysAgoList[Math.mod(i, daysAgoList.size())];
    toUpdate.add(new Unit__c(
        Id = vacantUnits[i].Id,
        VacantSince__c = Date.today().addDays(-daysAgo)
    ));
    System.debug(vacantUnits[i].Name + ' -> VacantSince = ' + daysAgo + ' 日前');
}
update toUpdate;
System.debug('更新完了: ' + toUpdate.size() + ' 件');
