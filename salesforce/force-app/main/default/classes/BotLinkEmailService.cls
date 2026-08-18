/**
 * /bot/link-email(電話番号 ↔ メールアドレスの紐づけ登録)サービス
 * 音声で資料送付先メールをヒアリングした際に、発信者番号とメールを Contact に登録する。
 * 既存 Contact は Email を更新、未登録の発信者は見込み客 Contact を新規作成する。
 * PhoneE164__c は MobilePhone から自動導出されるため、新規作成時は MobilePhone(国内形式)を設定する。
 */
public with sharing class BotLinkEmailService {
    private static final String JP_COUNTRY_PREFIX = '+81';

    public static Map<String, Object> linkEmail(Map<String, Object> params) {
        String phoneE164 = BotParams.requireString(params, 'phoneE164');
        String email = BotParams.requireString(params, 'email');

        List<Contact> found = [
            SELECT Id, Email FROM Contact WHERE PhoneE164__c = :phoneE164 WITH USER_MODE
            ORDER BY LastModifiedDate DESC LIMIT 1
        ];
        Boolean created = false;
        Id contactId;
        if (!found.isEmpty()) {
            contactId = found[0].Id;
            if (found[0].Email != email) {
                update new Contact(Id = contactId, Email = email);
            }
        } else {
            Contact prospect = new Contact(
                LastName = deriveLastName(email),
                Email = email,
                MobilePhone = toDomesticFormat(phoneE164)
            );
            insert prospect;
            contactId = prospect.Id;
            created = true;
        }

        return new Map<String, Object>{
            'linked' => true,
            'contactId' => contactId,
            'created' => created,
            'email' => email
        };
    }

    /** +81 番号を国内形式(0 始まり)へ変換する。日本以外はそのまま返す */
    private static String toDomesticFormat(String phoneE164) {
        if (phoneE164.startsWith(JP_COUNTRY_PREFIX)) {
            return '0' + phoneE164.substring(JP_COUNTRY_PREFIX.length());
        }
        return phoneE164;
    }

    /** 見込み客 Contact の LastName(必須項目)をメールのローカル部から生成する */
    private static String deriveLastName(String email) {
        String localPart = email.substringBefore('@');
        return String.isBlank(localPart) ? '資料請求' : localPart;
    }
}
