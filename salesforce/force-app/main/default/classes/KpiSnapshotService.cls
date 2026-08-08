/**
 * 月次 KPI スナップショット集計サービス
 * 当月の管理戸数・空室・収益・契約動向・パイプラインを KpiSnapshot__c に記録する
 */
public with sharing class KpiSnapshotService {

    private static final String VACANT_STATUS = '空室';
    private static final String PAID_STATUS = '入金済';

    /**
     * 当月の実データを集計し、SnapshotMonth__c キーで保存して返す
     */
    public static KpiSnapshot__c captureCurrentMonth() {
        Date monthStart = Date.today().toStartOfMonth();
        Date nextMonthStart = monthStart.addMonths(1);
        String month = formatMonth(monthStart);

        Integer managedUnits = [SELECT COUNT() FROM Unit__c];
        Integer vacantUnits = [SELECT COUNT() FROM Unit__c WHERE Status__c = :VACANT_STATUS];
        Decimal occupancyRate = managedUnits == 0
            ? 0
            : (Decimal.valueOf(managedUnits - vacantUnits) * 100 / managedUnits)
                .setScale(1, RoundingMode.HALF_UP);

        AggregateResult billedResult = [
            SELECT SUM(Amount__c) total FROM RentInvoice__c WHERE BillingMonth__c = :month
        ];
        AggregateResult delinquentResult = [
            SELECT SUM(Amount__c) total FROM RentInvoice__c WHERE PaymentStatus__c != :PAID_STATUS
        ];
        Integer newContracts = [
            SELECT COUNT() FROM LeaseContract__c
            WHERE StartDate__c >= :monthStart AND StartDate__c < :nextMonthStart
        ];
        Integer terminations = [
            SELECT COUNT() FROM LeaseContract__c
            WHERE MoveOutDate__c >= :monthStart AND MoveOutDate__c < :nextMonthStart
        ];
        AggregateResult pipelineResult = [
            SELECT SUM(Amount) total FROM Opportunity WHERE IsClosed = false
        ];

        KpiSnapshot__c snapshot = new KpiSnapshot__c(
            Name = month,
            SnapshotMonth__c = month,
            ManagedUnits__c = managedUnits,
            VacantUnits__c = vacantUnits,
            OccupancyRate__c = occupancyRate,
            RentBilled__c = toAmount(billedResult),
            DelinquentAmount__c = toAmount(delinquentResult),
            NewContracts__c = newContracts,
            Terminations__c = terminations,
            PipelineAmount__c = toAmount(pipelineResult)
        );
        upsert snapshot SnapshotMonth__c;
        return snapshot;
    }

    private static String formatMonth(Date monthStart) {
        String monthPart = monthStart.month() < 10
            ? '0' + String.valueOf(monthStart.month())
            : String.valueOf(monthStart.month());
        return String.valueOf(monthStart.year()) + '-' + monthPart;
    }

    private static Decimal toAmount(AggregateResult result) {
        Decimal total = (Decimal) result.get('total');
        return total == null ? 0 : total;
    }
}
