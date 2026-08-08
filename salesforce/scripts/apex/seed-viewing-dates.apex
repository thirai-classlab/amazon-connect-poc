// 内見可能開始日(ViewingAvailableFrom__c)の投入
// 空室: 即日内見可 / 退去予定: 入居可能日の 2 週間前(なければ 30 日後)
List<Unit__c> units = [
    SELECT Id, Name, Status__c, AvailableDate__c
    FROM Unit__c
    WHERE Status__c IN ('空室', '退去予定')
];
List<Unit__c> updates = new List<Unit__c>();
for (Unit__c unit : units) {
    Date viewingFrom;
    if (unit.Status__c == '空室') {
        viewingFrom = Date.today();
    } else {
        // 退去予定: 退去後クリーニングを見込み入居可能日の 2 週間前から内見可
        viewingFrom = unit.AvailableDate__c != null
            ? unit.AvailableDate__c.addDays(-14)
            : Date.today().addDays(30);
    }
    updates.add(new Unit__c(Id = unit.Id, ViewingAvailableFrom__c = viewingFrom));
}
update updates;
System.debug('ViewingAvailableFrom__c を設定した部屋数: ' + updates.size());
