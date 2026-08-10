/**
 * /bot/rent-status — 家賃請求照会サービス(Phase 1.5)
 * contactId(必須)→ 有効な LeaseContract__c → BillingMonth__c 一致の RentInvoice__c を照会する。
 * contactId 未指定・不明は BotValidationException(HTTP 400)— identify で特定済みの顧客のみ応答
 * (設計 §3-2: 個人情報保護。金銭の変更操作は API 自体を持たない = 照会のみ)
 * 設計: docs/draft/bot-architecture-2026.md §2-1(rev.5)
 */
public with sharing class BotRentStatusService {
    private static final Set<String> ACTIVE_LEASE_STATUSES = new Set<String>{ '契約中', '更新手続中', '解約予告' };
    private static final Pattern BILLING_MONTH_PATTERN = Pattern.compile('^\\d{4}-(0[1-9]|1[0-2])$');
    private static final String JST_TIME_ZONE = 'Asia/Tokyo';

    public static Map<String, Object> getRentStatus(Map<String, Object> params) {
        String contactIdRaw = BotParams.optString(params, 'contactId');
        if (contactIdRaw == null) {
            throw new BotValidationException(
                'contactId は必須です。identify で特定済みの顧客の contactId を指定してください(未特定の相手には請求情報を回答できません)。'
            );
        }
        Id contactId = BotParams.toId(contactIdRaw, 'contactId');
        requireContactExists(contactId, contactIdRaw);
        String billingMonth = resolveBillingMonth(BotParams.optString(params, 'billingMonth'));

        List<LeaseContract__c> leases = findActiveLeases(contactId);
        if (leases.isEmpty()) {
            return buildResult(false, billingMonth, new List<Object>(), '有効な賃貸借契約が見つかりませんでした。');
        }
        List<RentInvoice__c> invoices = findInvoices(leases, billingMonth);
        if (invoices.isEmpty()) {
            return buildResult(false, billingMonth, new List<Object>(), billingMonth + ' の請求が見つかりませんでした。');
        }
        return buildResult(true, billingMonth, toInvoiceData(invoices), null);
    }

    private static void requireContactExists(Id contactId, String contactIdRaw) {
        List<Contact> contacts = [
            SELECT Id FROM Contact WHERE Id = :contactId WITH USER_MODE LIMIT 1
        ];
        if (contacts.isEmpty()) {
            throw new BotValidationException('contactId に該当する顧客が見つかりません: ' + contactIdRaw);
        }
    }

    private static String resolveBillingMonth(String billingMonth) {
        if (billingMonth == null) {
            return Datetime.now().format('yyyy-MM', JST_TIME_ZONE);
        }
        if (!BILLING_MONTH_PATTERN.matcher(billingMonth).matches()) {
            throw new BotValidationException('billingMonth は YYYY-MM 形式(例: 2026-08)で指定してください: ' + billingMonth);
        }
        return billingMonth;
    }

    private static List<LeaseContract__c> findActiveLeases(Id contactId) {
        return [
            SELECT Id
            FROM LeaseContract__c
            WHERE Tenant__c = :contactId AND Status__c IN :ACTIVE_LEASE_STATUSES
            WITH USER_MODE
        ];
    }

    private static List<RentInvoice__c> findInvoices(List<LeaseContract__c> leases, String billingMonth) {
        return [
            SELECT Name, BillingMonth__c, Amount__c, DueDate__c, PaymentStatus__c, PaidDate__c,
                LeaseContract__r.Unit__r.RoomNumber__c, LeaseContract__r.Unit__r.Property__r.Name
            FROM RentInvoice__c
            WHERE LeaseContract__c IN :leases AND BillingMonth__c = :billingMonth
            WITH USER_MODE
            ORDER BY Name
        ];
    }

    private static Map<String, Object> buildResult(Boolean isFound, String billingMonth, List<Object> invoices, String message) {
        return new Map<String, Object>{
            'found' => isFound,
            'billingMonth' => billingMonth,
            'invoices' => invoices,
            'message' => message
        };
    }

    private static List<Object> toInvoiceData(List<RentInvoice__c> invoices) {
        List<Object> results = new List<Object>();
        for (RentInvoice__c invoice : invoices) {
            results.add(new Map<String, Object>{
                'invoiceNumber' => invoice.Name,
                'billingMonth' => invoice.BillingMonth__c,
                'amount' => invoice.Amount__c,
                'dueDate' => invoice.DueDate__c,
                'paymentStatus' => invoice.PaymentStatus__c,
                'paidDate' => invoice.PaidDate__c,
                'propertyName' => invoice.LeaseContract__r?.Unit__r?.Property__r?.Name,
                'roomNumber' => invoice.LeaseContract__r?.Unit__r?.RoomNumber__c
            });
        }
        return results;
    }
}
