/**
 * ボット API のリクエストパラメータ取得ユーティリティ
 */
public with sharing class BotParams {
    public static String requireString(Map<String, Object> params, String key) {
        String value = optString(params, key);
        if (String.isBlank(value)) {
            throw new BotValidationException(key + ' は必須です。');
        }
        return value;
    }

    public static String optString(Map<String, Object> params, String key) {
        if (params == null) {
            return null;
        }
        Object raw = params.get(key);
        if (raw == null) {
            return null;
        }
        String value = String.valueOf(raw).trim();
        return String.isBlank(value) ? null : value;
    }

    public static Id toId(String raw, String key) {
        try {
            return Id.valueOf(raw);
        } catch (Exception e) {
            throw new BotValidationException(key + ' が正しいレコード ID ではありません: ' + raw);
        }
    }
}
