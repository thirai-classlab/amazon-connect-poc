// 月次 KPI スナップショット履歴データ投入(2025-03 〜 2026-07 の 17 ヶ月 + 当月実値)
// ストーリー: 受託による管理戸数の段階成長(32 → 58)、稼働率は繁忙期(2〜3月)に上昇、
//             請求額は戸数成長に比例、未収は請求の 2〜8%、パイプラインは 200 → 900 万へ成長

List<String> months = new List<String>{
    '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08',
    '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02',
    '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'
};
// 管理戸数: 受託により数ヶ月ごとに +3〜8 戸
List<Integer> managedUnits = new List<Integer>{
    32, 32, 35, 35, 40, 40, 43, 43, 48, 48, 51, 51, 54, 54, 58, 58, 58
};
// 稼働率(%): 68〜88 で変動、2〜3 月の繁忙期に上昇
List<Decimal> occupancyRates = new List<Decimal>{
    82.5, 78.0, 74.2, 71.5, 69.8, 68.4, 72.1, 74.6, 76.3, 73.8,
    78.5, 84.2, 87.6, 81.3, 77.4, 74.8, 76.2
};
// 未収率(%): 請求額の 2〜8%
List<Decimal> delinquencyPcts = new List<Decimal>{
    3.2, 4.5, 2.8, 5.1, 6.3, 7.8, 4.2, 3.6, 5.4, 6.9,
    4.8, 2.4, 2.1, 3.9, 5.7, 7.2, 4.4
};
// 当月新規契約: 1〜6 / 月(繁忙期に多い)
List<Integer> newContracts = new List<Integer>{
    4, 2, 1, 3, 2, 1, 3, 2, 5, 1, 4, 6, 6, 3, 2, 1, 2
};
// 当月解約: 0〜3 / 月
List<Integer> terminations = new List<Integer>{
    1, 2, 0, 1, 3, 2, 1, 0, 2, 1, 0, 1, 2, 3, 1, 2, 1
};
// 受託パイプライン(円): 200 万 → 900 万へ成長
List<Integer> pipelineAmounts = new List<Integer>{
    2000000, 2200000, 2500000, 2800000, 3000000, 3200000, 3600000, 4000000,
    4500000, 4800000, 5200000, 5800000, 6500000, 7000000, 7800000, 8500000, 9000000
};

final Integer AVERAGE_RENT = 90000;

List<KpiSnapshot__c> snapshots = new List<KpiSnapshot__c>();
for (Integer i = 0; i < months.size(); i++) {
    Integer managed = managedUnits[i];
    Integer vacant = (Integer) (managed * (100 - occupancyRates[i]) / 100).round(RoundingMode.HALF_UP);
    Integer occupied = managed - vacant;
    Decimal billed = occupied * AVERAGE_RENT;
    Decimal delinquent = (billed * delinquencyPcts[i] / 100).round(RoundingMode.HALF_UP);

    snapshots.add(new KpiSnapshot__c(
        Name = months[i],
        SnapshotMonth__c = months[i],
        ManagedUnits__c = managed,
        VacantUnits__c = vacant,
        OccupancyRate__c = occupancyRates[i],
        RentBilled__c = billed,
        DelinquentAmount__c = delinquent,
        NewContracts__c = newContracts[i],
        Terminations__c = terminations[i],
        PipelineAmount__c = pipelineAmounts[i]
    ));
}
upsert snapshots SnapshotMonth__c;

// 当月(実行月)は実データから作成
KpiSnapshot__c current = KpiSnapshotService.captureCurrentMonth();
System.debug('当月スナップショット: ' + current);

Integer total = [SELECT COUNT() FROM KpiSnapshot__c];
System.debug('KpiSnapshot__c 件数: ' + total);
