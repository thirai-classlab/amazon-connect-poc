/**
 * /bot/identify — 発信者特定サービス
 * E.164 番号から Contact/Account を検索し、呼者区分(tenant / broker / unknown)・
 * 有効な賃貸借契約(Unit / Property 含む)・未クローズ Case(前回対応者 OwnerId 含む)を一括返却する。
 * AI が挨拶時点でコンテキストを把握するための照会 API(設計 §3-1 Step 1)
 */
public with sharing class BotIdentifyService {
    private static final Pattern E164_PATTERN = Pattern.compile('^\\+[1-9][0-9]{6,14}$');
    private static final Set<String> ACTIVE_LEASE_STATUSES = new Set<String>{ '契約中', '更新手続中', '解約予告' };
    private static final String ROLE_BROKER = '仲介担当者';
    private static final String ROLE_TENANT = '入居者';
    private static final String BROKER_RECORD_TYPE = 'Broker';
    private static final String JP_COUNTRY_PREFIX = '+81';
    private static final Integer OPEN_CASE_LIMIT = 20;

    public static Map<String, Object> identify(Map<String, Object> params) {
        String phoneE164 = BotParams.requireString(params, 'phoneE164');
        if (!E164_PATTERN.matcher(phoneE164).matches()) {
            throw new BotValidationException('phoneE164 は E.164 形式(例: +819012345678)で指定してください: ' + phoneE164);
        }
        Contact matchedContact = findContact(phoneE164);
        Account matchedAccount = matchedContact != null ? matchedContact.Account : findAccount(phoneE164);
        List<LeaseContract__c> leases = matchedContact == null
            ? new List<LeaseContract__c>()
            : findActiveLeases(matchedContact.Id);
        List<Case> openCases = matchedContact == null
            ? new List<Case>()
            : findOpenCases(matchedContact.Id);
        return new Map<String, Object>{
            'found' => matchedContact != null || matchedAccount != null,
            'callerType' => resolveCallerType(matchedContact, matchedAccount, !leases.isEmpty()),
            'contact' => toContactData(matchedContact),
            'account' => toAccountData(matchedAccount),
            'activeLeases' => toLeaseData(leases),
            'openCases' => toCaseData(openCases)
        };
    }

    private static Contact findContact(String phoneE164) {
        List<Contact> byE164 = [
            SELECT Id, Name, Email, Phone, MobilePhone, PhoneE164__c, ContactRole__c,
                AccountId, Account.Name, Account.RecordType.DeveloperName
            FROM Contact
            WHERE PhoneE164__c = :phoneE164
            WITH USER_MODE
            ORDER BY LastModifiedDate DESC
            LIMIT 1
        ];
        if (!byE164.isEmpty()) {
            return byE164[0];
        }
        String rawPhone = toDomesticFormat(phoneE164);
        List<Contact> byRawPhone = [
            SELECT Id, Name, Email, Phone, MobilePhone, PhoneE164__c, ContactRole__c,
                AccountId, Account.Name, Account.RecordType.DeveloperName
            FROM Contact
            WHERE MobilePhone = :rawPhone OR Phone = :rawPhone
            WITH USER_MODE
            ORDER BY LastModifiedDate DESC
            LIMIT 1
        ];
        return byRawPhone.isEmpty() ? null : byRawPhone[0];
    }

    private static Account findAccount(String phoneE164) {
        String rawPhone = toDomesticFormat(phoneE164);
        List<Account> accounts = [
            SELECT Id, Name, Phone, PhoneE164__c, RecordType.DeveloperName
            FROM Account
            WHERE PhoneE164__c = :phoneE164 OR Phone = :rawPhone
            WITH USER_MODE
            ORDER BY LastModifiedDate DESC
            LIMIT 1
        ];
        return accounts.isEmpty() ? null : accounts[0];
    }

    /** +81 番号を国内形式(0 始まり)へ変換する。日本以外はそのまま返す */
    private static String toDomesticFormat(String phoneE164) {
        if (phoneE164.startsWith(JP_COUNTRY_PREFIX)) {
            return '0' + phoneE164.substring(JP_COUNTRY_PREFIX.length());
        }
        return phoneE164;
    }

    private static List<LeaseContract__c> findActiveLeases(Id contactId) {
        return [
            SELECT Id, Name, Status__c, StartDate__c, EndDate__c, Rent__c, CommonFee__c,
                RenewalFee__c, NoticePeriodDays__c, DirectDebitDay__c,
                Unit__c, Unit__r.Name, Unit__r.RoomNumber__c,
                Unit__r.Property__c, Unit__r.Property__r.Name, Unit__r.Property__r.Address__c
            FROM LeaseContract__c
            WHERE Tenant__c = :contactId AND Status__c IN :ACTIVE_LEASE_STATUSES
            WITH USER_MODE
            ORDER BY StartDate__c DESC
        ];
    }

    private static List<Case> findOpenCases(Id contactId) {
        return [
            SELECT Id, CaseNumber, Subject, Status, CreatedDate, OwnerId,
                ReceiptNumber__c, RecordType.DeveloperName, RecordType.Name
            FROM Case
            WHERE ContactId = :contactId AND IsClosed = false
            WITH USER_MODE
            ORDER BY CreatedDate DESC
            LIMIT :OPEN_CASE_LIMIT
        ];
    }

    private static String resolveCallerType(Contact con, Account acc, Boolean hasActiveLease) {
        if (con != null && con.ContactRole__c == ROLE_BROKER) {
            return 'broker';
        }
        if (acc != null && acc.RecordType?.DeveloperName == BROKER_RECORD_TYPE) {
            return 'broker';
        }
        if (con != null && (con.ContactRole__c == ROLE_TENANT || hasActiveLease)) {
            return 'tenant';
        }
        return 'unknown';
    }

    private static Map<String, Object> toContactData(Contact con) {
        if (con == null) {
            return null;
        }
        return new Map<String, Object>{
            'id' => con.Id,
            'name' => con.Name,
            'role' => con.ContactRole__c,
            'email' => con.Email,
            'phone' => con.Phone,
            'mobilePhone' => con.MobilePhone,
            'phoneE164' => con.PhoneE164__c,
            'accountId' => con.AccountId
        };
    }

    private static Map<String, Object> toAccountData(Account acc) {
        if (acc == null) {
            return null;
        }
        return new Map<String, Object>{
            'id' => acc.Id,
            'name' => acc.Name,
            'recordType' => acc.RecordType?.DeveloperName
        };
    }

    private static List<Object> toLeaseData(List<LeaseContract__c> leases) {
        List<Object> results = new List<Object>();
        for (LeaseContract__c lease : leases) {
            results.add(new Map<String, Object>{
                'id' => lease.Id,
                'name' => lease.Name,
                'status' => lease.Status__c,
                'startDate' => lease.StartDate__c,
                'endDate' => lease.EndDate__c,
                'rent' => lease.Rent__c,
                'commonFee' => lease.CommonFee__c,
                'renewalFee' => lease.RenewalFee__c,
                'noticePeriodDays' => lease.NoticePeriodDays__c,
                'directDebitDay' => lease.DirectDebitDay__c,
                'unitId' => lease.Unit__c,
                'roomNumber' => lease.Unit__r?.RoomNumber__c,
                'propertyId' => lease.Unit__r?.Property__c,
                'propertyName' => lease.Unit__r?.Property__r?.Name,
                'propertyAddress' => lease.Unit__r?.Property__r?.Address__c
            });
        }
        return results;
    }

    private static List<Object> toCaseData(List<Case> cases) {
        List<Object> results = new List<Object>();
        for (Case record : cases) {
            results.add(new Map<String, Object>{
                'id' => record.Id,
                'caseNumber' => record.CaseNumber,
                'receiptNumber' => record.ReceiptNumber__c,
                'subject' => record.Subject,
                'status' => record.Status,
                'recordType' => record.RecordType?.DeveloperName,
                'recordTypeLabel' => record.RecordType?.Name,
                'ownerId' => record.OwnerId,
                'createdDate' => record.CreatedDate
            });
        }
        return results;
    }
}
