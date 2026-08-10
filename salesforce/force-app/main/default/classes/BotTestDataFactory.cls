/**
 * ボット API テスト用データファクトリ
 */
@IsTest
public class BotTestDataFactory {
    public static Account createBrokerAccount(String name, String phone) {
        Id rtId = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('Broker').getRecordTypeId();
        Account acc = new Account(Name = name, Phone = phone, RecordTypeId = rtId);
        insert acc;
        return acc;
    }

    public static Account createOwnerAccount(String name) {
        Id rtId = Schema.SObjectType.Account.getRecordTypeInfosByDeveloperName().get('PropertyOwner').getRecordTypeId();
        Account acc = new Account(Name = name, RecordTypeId = rtId);
        insert acc;
        return acc;
    }

    public static Contact createTenantContact(String lastName, String phone) {
        Contact con = new Contact(LastName = lastName, Phone = phone, MobilePhone = phone, ContactRole__c = '入居者');
        insert con;
        return con;
    }


    public static Contact createBrokerContact(String lastName, String phone, Id accountId) {
        Contact con = new Contact(
            LastName = lastName,
            MobilePhone = phone,
            ContactRole__c = '仲介担当者',
            AccountId = accountId
        );
        insert con;
        return con;
    }

    public static Property__c createProperty(String name, String kana, Id ownerId) {
        Property__c prop = new Property__c(
            Name = name,
            NameKana__c = kana,
            Owner__c = ownerId,
            Address__c = '東京都渋谷区1-1-1',
            HasAutoLock__c = true
        );
        insert prop;
        return prop;
    }

    public static Unit__c createUnit(Id propertyId, String roomNumber, String status) {
        Unit__c unit = new Unit__c(
            Name = roomNumber + '号室',
            Property__c = propertyId,
            RoomNumber__c = roomNumber,
            Status__c = status,
            Rent__c = 85000,
            CommonFee__c = 5000,
            Deposit__c = 85000,
            KeyMoney__c = 85000,
            AdFee__c = '賃料1ヶ月',
            AvailableDate__c = Date.today().addDays(14),
            KeyManagement__c = '現地キーボックス'
        );
        insert unit;
        return unit;
    }

    public static LeaseContract__c createLease(Id tenantId, Id unitId, String status) {
        LeaseContract__c lease = new LeaseContract__c(
            Tenant__c = tenantId,
            Unit__c = unitId,
            Status__c = status,
            StartDate__c = Date.today().addYears(-1),
            EndDate__c = Date.today().addYears(1),
            Rent__c = 85000,
            CommonFee__c = 5000,
            RenewalFee__c = 85000,
            NoticePeriodDays__c = 30,
            DirectDebitDay__c = 27
        );
        insert lease;
        return lease;
    }

    public static PropertyRule__c createPropertyRule(Id propertyId, String name, String ruleType, String body, String collectionSchedule) {
        PropertyRule__c rule = new PropertyRule__c(
            Name = name,
            Property__c = propertyId,
            RuleType__c = ruleType,
            Body__c = body,
            CollectionSchedule__c = collectionSchedule
        );
        insert rule;
        return rule;
    }

    public static RentInvoice__c createInvoice(Id leaseId, String billingMonth, String paymentStatus) {
        RentInvoice__c inv = new RentInvoice__c(
            LeaseContract__c = leaseId,
            BillingMonth__c = billingMonth,
            Amount__c = 90000,
            DueDate__c = Date.today().addDays(7),
            PaymentStatus__c = paymentStatus
        );
        insert inv;
        return inv;
    }
}
