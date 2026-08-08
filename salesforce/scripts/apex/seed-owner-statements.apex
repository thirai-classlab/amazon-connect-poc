// オーナー収支報告のシード
// 1) 2026-06 / 2026-07 / 2026-08 は実データ(RentInvoice / MaintenanceTask)から生成
// 2) 2026-03 〜 2026-05 は過去分として手動値で全オーナーに投入(UniqueKey upsert で再実行安全)

// ---- 1) 実データから生成 ----
for (String month : new List<String>{ '2026-06', '2026-07', '2026-08' }) {
    List<OwnerStatement__c> generated = OwnerStatementService.generateForMonth(month);
    System.debug('generated ' + month + ': ' + generated.size() + ' 件');
}

// ---- 2) 過去分(2026-03〜05)を手動値で投入 ----
List<Account> owners = [
    SELECT Id, Name
    FROM Account
    WHERE Id IN (SELECT Owner__c FROM Property__c WHERE Owner__c != null)
    ORDER BY Name
];

Decimal feeRate = 5.0;
List<OwnerStatement__c> manualStatements = new List<OwnerStatement__c>();
List<String> pastMonths = new List<String>{ '2026-03', '2026-04', '2026-05' };

for (Integer ownerIdx = 0; ownerIdx < owners.size(); ownerIdx++) {
    Account owner = owners[ownerIdx];
    for (Integer monthIdx = 0; monthIdx < pastMonths.size(); monthIdx++) {
        String month = pastMonths[monthIdx];
        // 決定的な手動値: オーナーごとに基礎額をずらし、月ごとに微増させる
        Decimal rentIncome = 480000 + (ownerIdx * 85000) + (monthIdx * 15000);
        Decimal managementFee = (rentIncome * feeRate / 100).setScale(0, RoundingMode.HALF_UP);
        Decimal maintenanceCost = (monthIdx == 1) ? 33000 + (ownerIdx * 11000) : 0;

        manualStatements.add(new OwnerStatement__c(
            Owner__c = owner.Id,
            StatementMonth__c = month,
            RentIncome__c = rentIncome,
            ManagementFee__c = managementFee,
            MaintenanceCost__c = maintenanceCost,
            RemittanceAmount__c = rentIncome - managementFee - maintenanceCost,
            FeeRate__c = feeRate,
            Status__c = '確定',
            Note__c = '過去分手動投入(シードデータ)',
            UniqueKey__c = owner.Id + '-' + month
        ));
    }
}
upsert manualStatements UniqueKey__c;
System.debug('manual seeded: ' + manualStatements.size() + ' 件 (owners=' + owners.size() + ')');
