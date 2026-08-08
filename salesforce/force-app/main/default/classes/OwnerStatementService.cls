/**
 * オーナー(家主)向け月次収支報告書の生成サービス
 * 対象月の入金済賃料・管理手数料・修繕費を Property__c.Owner__c 単位で集計し、
 * OwnerStatement__c に UniqueKey__c(OwnerId-YYYY-MM)で upsert する(再実行安全)
 */
public with sharing class OwnerStatementService {

    private static final Decimal FEE_RATE_PERCENT = 5.0;
    private static final String STATUS_CREATED = '作成済';
    private static final Set<String> INCOME_PAYMENT_STATUSES =
        new Set<String>{ '入金済', '一部入金' };

    /**
     * 対象月(YYYY-MM)の収支報告書をオーナーごとに生成して返す。
     * 対象月に賃料入金も修繕実績もないオーナーはスキップする。
     */
    public static List<OwnerStatement__c> generateForMonth(String yyyymm) {
        Date monthStart = parseMonth(yyyymm);
        Date nextMonthStart = monthStart.addMonths(1);

        Map<Id, Decimal> rentIncomeByOwner = aggregateRentIncome(yyyymm);
        Map<Id, Decimal> maintenanceCostByOwner =
            aggregateMaintenanceCost(monthStart, nextMonthStart);

        Set<Id> ownerIds = new Set<Id>();
        ownerIds.addAll(rentIncomeByOwner.keySet());
        ownerIds.addAll(maintenanceCostByOwner.keySet());

        List<OwnerStatement__c> statements = new List<OwnerStatement__c>();
        for (Id ownerId : ownerIds) {
            Decimal rentIncome = rentIncomeByOwner.containsKey(ownerId)
                ? rentIncomeByOwner.get(ownerId) : 0;
            Decimal maintenanceCost = maintenanceCostByOwner.containsKey(ownerId)
                ? maintenanceCostByOwner.get(ownerId) : 0;
            Decimal managementFee = (rentIncome * FEE_RATE_PERCENT / 100)
                .setScale(0, RoundingMode.HALF_UP);

            statements.add(new OwnerStatement__c(
                Owner__c = ownerId,
                StatementMonth__c = yyyymm,
                RentIncome__c = rentIncome,
                ManagementFee__c = managementFee,
                MaintenanceCost__c = maintenanceCost,
                RemittanceAmount__c = rentIncome - managementFee - maintenanceCost,
                FeeRate__c = FEE_RATE_PERCENT,
                Status__c = STATUS_CREATED,
                UniqueKey__c = ownerId + '-' + yyyymm
            ));
        }
        upsert statements UniqueKey__c;
        return statements;
    }

    /** 対象月の入金済・一部入金の賃料をオーナー単位で合計する */
    private static Map<Id, Decimal> aggregateRentIncome(String yyyymm) {
        Map<Id, Decimal> totals = new Map<Id, Decimal>();
        for (AggregateResult row : [
            SELECT LeaseContract__r.Unit__r.Property__r.Owner__c ownerId,
                   SUM(Amount__c) total
            FROM RentInvoice__c
            WHERE BillingMonth__c = :yyyymm
              AND PaymentStatus__c IN :INCOME_PAYMENT_STATUSES
              AND LeaseContract__r.Unit__r.Property__r.Owner__c != null
            GROUP BY LeaseContract__r.Unit__r.Property__r.Owner__c
        ]) {
            totals.put((Id) row.get('ownerId'), toDecimal(row.get('total')));
        }
        return totals;
    }

    /** 対象月に完了した修繕・工事費をオーナー単位で合計する */
    private static Map<Id, Decimal> aggregateMaintenanceCost(
        Date monthStart, Date nextMonthStart) {
        Map<Id, Decimal> totals = new Map<Id, Decimal>();
        for (AggregateResult row : [
            SELECT Property__r.Owner__c ownerId, SUM(Cost__c) total
            FROM MaintenanceTask__c
            WHERE CompletedDate__c >= :monthStart
              AND CompletedDate__c < :nextMonthStart
              AND Property__r.Owner__c != null
            GROUP BY Property__r.Owner__c
        ]) {
            totals.put((Id) row.get('ownerId'), toDecimal(row.get('total')));
        }
        return totals;
    }

    private static Date parseMonth(String yyyymm) {
        if (yyyymm == null || !Pattern.matches('^\\d{4}-\\d{2}$', yyyymm)) {
            throw new IllegalArgumentException('対象月は YYYY-MM 形式で指定してください: ' + yyyymm);
        }
        return Date.newInstance(
            Integer.valueOf(yyyymm.substring(0, 4)),
            Integer.valueOf(yyyymm.substring(5, 7)),
            1);
    }

    private static Decimal toDecimal(Object value) {
        return value == null ? 0 : (Decimal) value;
    }
}
