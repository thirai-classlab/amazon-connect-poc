/**
 * Amazon Connect AI ボット(Lambda MCP サーバ)向け Apex REST API ディスパッチャ
 * POST /services/apexrest/bot/{action}
 * action: identify / unit-availability / create-case / send-doc / rent-status / property-rule / viewing-slots / create-viewing
 * レスポンスは統一エンベロープ { "success": bool, "data": {...}, "error": "..." }
 * 設計: docs/draft/bot-architecture-2026.md §2(MCP ツール層)
 * 注: 金銭変更・契約変更・暗証番号開示のツールは実装しない(§3-2 構造的排除)
 */
@RestResource(urlMapping='/bot/*')
global with sharing class BotRestApi {
    private static final String BASE_PATH = '/bot/';
    private static final Integer STATUS_OK = 200;
    private static final Integer STATUS_BAD_REQUEST = 400;
    private static final Integer STATUS_SERVER_ERROR = 500;

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        RestResponse res = RestContext.response;
        res.addHeader('Content-Type', 'application/json; charset=UTF-8');
        try {
            String action = extractAction(req.requestURI);
            Map<String, Object> params = parseBody(req.requestBody);
            Object data = dispatch(action, params);
            writeResponse(res, STATUS_OK, true, data, null);
        } catch (BotValidationException e) {
            writeResponse(res, STATUS_BAD_REQUEST, false, null, e.getMessage());
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'BotRestApi error: ' + e.getMessage() + '\n' + e.getStackTraceString());
            writeResponse(res, STATUS_SERVER_ERROR, false, null, '内部エラーが発生しました(' + e.getTypeName() + ')');
        }
    }

    private static Object dispatch(String action, Map<String, Object> params) {
        switch on action {
            when 'identify' {
                return BotIdentifyService.identify(params);
            }
            when 'unit-availability' {
                return BotUnitService.getAvailability(params);
            }
            when 'create-case' {
                return BotCaseService.createCase(params);
            }
            when 'send-doc' {
                return BotUnitService.getDocuments(params);
            }
            when 'rent-status' {
                return BotRentStatusService.getRentStatus(params);
            }
            when 'property-rule' {
                return BotPropertyRuleService.getRules(params);
            }
            when 'viewing-slots' {
                return BotViewingService.getSlots(params);
            }
            when 'create-viewing' {
                return BotViewingService.createViewing(params);
            }
            when 'link-email' {
                return BotLinkEmailService.linkEmail(params);
            }
            when 'log-email' {
                return BotEmailLogService.logEmail(params);
            }
            when else {
                throw new BotValidationException(
                    '不明なアクションです: ' + action + '(指定可能: identify / unit-availability / create-case / send-doc / rent-status / property-rule / viewing-slots / create-viewing / link-email / log-email)'
                );
            }
        }
    }

    private static String extractAction(String requestUri) {
        if (String.isBlank(requestUri)) {
            return '';
        }
        String path = requestUri.substringBefore('?');
        return path.substringAfter(BASE_PATH).removeEnd('/').toLowerCase();
    }

    private static Map<String, Object> parseBody(Blob body) {
        String raw = body == null ? '' : body.toString();
        if (String.isBlank(raw)) {
            return new Map<String, Object>();
        }
        Object parsed;
        try {
            parsed = JSON.deserializeUntyped(raw);
        } catch (JSONException e) {
            throw new BotValidationException('リクエストボディの JSON が不正です。');
        }
        if (!(parsed instanceof Map<String, Object>)) {
            throw new BotValidationException('リクエストボディは JSON オブジェクトで指定してください。');
        }
        return (Map<String, Object>) parsed;
    }

    private static void writeResponse(RestResponse res, Integer statusCode, Boolean isSuccess, Object data, String errorMessage) {
        res.statusCode = statusCode;
        res.responseBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{
            'success' => isSuccess,
            'data' => data,
            'error' => errorMessage
        }));
    }
}
