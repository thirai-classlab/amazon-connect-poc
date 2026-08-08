/**
 * /bot/unit-availability(物確)+ /bot/send-doc(送付可能ドキュメント照会)サービス
 * 物件名の部分一致で Property__c を検索し、配下 Unit__c の募集状況・マイソク URL 等を返す。
 * 複数一致時は候補一覧を返して AI に絞り込みを促す(設計 §2 MCP ツール層)
 * 送信自体は Connect 側(チャット添付 / SMS リンク)が行い、本 API はデータ照会のみ
 */
public with sharing class BotUnitService {
    private static final Integer PROPERTY_CANDIDATE_LIMIT = 10;
    private static final String STATUS_VACANT = '空室';

    public static Map<String, Object> getAvailability(Map<String, Object> params) {
        String propertyName = BotParams.requireString(params, 'propertyName');
        String roomNumber = BotParams.optString(params, 'roomNumber');
        List<Property__c> properties = findProperties(propertyName);
        if (properties.isEmpty()) {
            return buildUnresolvedResult(new List<Object>(), '該当する物件が見つかりませんでした: ' + propertyName);
        }
        if (properties.size() > 1) {
            return buildUnresolvedResult(toCandidateData(properties), '複数の物件が一致しました。候補から物件を特定してください。');
        }
        Property__c property = properties[0];
        List<Unit__c> units = findUnits(property.Id, roomNumber);
        return new Map<String, Object>{
            'found' => true,
            'property' => toPropertyData(property),
            'candidates' => new List<Object>(),
            'units' => toUnitData(units),
            'message' => units.isEmpty() ? '該当する部屋が見つかりませんでした。' : null
        };
    }

    public static Map<String, Object> getDocuments(Map<String, Object> params) {
        String unitId = BotParams.optString(params, 'unitId');
        String propertyName = BotParams.optString(params, 'propertyName');
        String roomNumber = BotParams.optString(params, 'roomNumber');
        if (unitId == null && (propertyName == null || roomNumber == null)) {
            throw new BotValidationException('unitId、または propertyName と roomNumber の両方を指定してください。');
        }
        Unit__c unit;
        if (unitId != null) {
            unit = findUnitById(BotParams.toId(unitId, 'unitId'));
            if (unit == null) {
                throw new BotValidationException('unitId に該当する部屋が見つかりません: ' + unitId);
            }
        } else {
            List<Property__c> properties = findProperties(propertyName);
            if (properties.isEmpty()) {
                return buildDocUnresolvedResult(new List<Object>(), '該当する物件が見つかりませんでした: ' + propertyName);
            }
            if (properties.size() > 1) {
                return buildDocUnresolvedResult(toCandidateData(properties), '複数の物件が一致しました。候補から物件を特定してください。');
            }
            List<Unit__c> units = findUnits(properties[0].Id, roomNumber);
            if (units.isEmpty()) {
                return buildDocUnresolvedResult(new List<Object>(), '該当する部屋が見つかりませんでした: ' + roomNumber);
            }
            unit = units[0];
        }
        List<Object> documents = toDocumentData(unit);
        return new Map<String, Object>{
            'found' => true,
            'unit' => new Map<String, Object>{
                'id' => unit.Id,
                'roomNumber' => unit.RoomNumber__c,
                'propertyName' => unit.Property__r?.Name
            },
            'candidates' => new List<Object>(),
            'documents' => documents,
            'message' => documents.isEmpty() ? '送付可能な資料が登録されていません。' : null
        };
    }

    private static List<Property__c> findProperties(String propertyName) {
        String likeKey = '%' + propertyName + '%';
        return [
            SELECT Id, Name, NameKana__c, Address__c, NearestStation__c, WalkMinutes__c
            FROM Property__c
            WHERE Name LIKE :likeKey OR NameKana__c LIKE :likeKey
            WITH USER_MODE
            ORDER BY Name
            LIMIT :PROPERTY_CANDIDATE_LIMIT
        ];
    }

    private static List<Unit__c> findUnits(Id propertyId, String roomNumber) {
        String query = 'SELECT Id, Name, RoomNumber__c, Status__c, Floor__c, Layout__c, AreaSqm__c, Direction__c,'
            + ' Rent__c, CommonFee__c, Deposit__c, KeyMoney__c, AvailableDate__c, ViewingAvailableFrom__c,'
            + ' AdFee__c, FreeRentMonths__c, LeaseType__c, ContractTerm__c, WaterChargeType__c,'
            + ' PetPolicy__c, KeyManagement__c, IsBukkakuNecessary__c, CurrentCondition__c,'
            + ' MaisokuUrl__c, ImageUrl__c, VrImageUrl__c, Property__r.Name'
            + ' FROM Unit__c WHERE Property__c = :propertyId'
            + (roomNumber == null ? '' : ' AND RoomNumber__c = :roomNumber')
            + ' ORDER BY RoomNumber__c';
        return Database.queryWithBinds(
            query,
            new Map<String, Object>{ 'propertyId' => propertyId, 'roomNumber' => roomNumber },
            AccessLevel.USER_MODE
        );
    }

    private static Unit__c findUnitById(Id unitId) {
        List<Unit__c> units = [
            SELECT Id, RoomNumber__c, MaisokuUrl__c, ImageUrl__c, VrImageUrl__c, Property__r.Name
            FROM Unit__c
            WHERE Id = :unitId
            WITH USER_MODE
            LIMIT 1
        ];
        return units.isEmpty() ? null : units[0];
    }

    private static Map<String, Object> buildUnresolvedResult(List<Object> candidates, String message) {
        return new Map<String, Object>{
            'found' => false,
            'property' => null,
            'candidates' => candidates,
            'units' => new List<Object>(),
            'message' => message
        };
    }

    private static Map<String, Object> buildDocUnresolvedResult(List<Object> candidates, String message) {
        return new Map<String, Object>{
            'found' => false,
            'unit' => null,
            'candidates' => candidates,
            'documents' => new List<Object>(),
            'message' => message
        };
    }

    private static List<Object> toCandidateData(List<Property__c> properties) {
        List<Object> results = new List<Object>();
        for (Property__c property : properties) {
            results.add(new Map<String, Object>{
                'id' => property.Id,
                'name' => property.Name,
                'address' => property.Address__c
            });
        }
        return results;
    }

    private static Map<String, Object> toPropertyData(Property__c property) {
        return new Map<String, Object>{
            'id' => property.Id,
            'name' => property.Name,
            'nameKana' => property.NameKana__c,
            'address' => property.Address__c,
            'nearestStation' => property.NearestStation__c,
            'walkMinutes' => property.WalkMinutes__c
        };
    }

    private static List<Object> toUnitData(List<Unit__c> units) {
        List<Object> results = new List<Object>();
        for (Unit__c unit : units) {
            results.add(new Map<String, Object>{
                'id' => unit.Id,
                'roomNumber' => unit.RoomNumber__c,
                'status' => unit.Status__c,
                'isAvailable' => unit.Status__c == STATUS_VACANT,
                'floor' => unit.Floor__c,
                'layout' => unit.Layout__c,
                'areaSqm' => unit.AreaSqm__c,
                'direction' => unit.Direction__c,
                'rent' => unit.Rent__c,
                'commonFee' => unit.CommonFee__c,
                'deposit' => unit.Deposit__c,
                'keyMoney' => unit.KeyMoney__c,
                'availableDate' => unit.AvailableDate__c,
                'viewingAvailableFrom' => unit.ViewingAvailableFrom__c,
                'adFee' => unit.AdFee__c,
                'freeRentMonths' => unit.FreeRentMonths__c,
                'leaseType' => unit.LeaseType__c,
                'contractTerm' => unit.ContractTerm__c,
                'waterChargeType' => unit.WaterChargeType__c,
                'petPolicy' => unit.PetPolicy__c,
                'keyManagement' => unit.KeyManagement__c,
                'isBukkakuNecessary' => unit.IsBukkakuNecessary__c,
                'currentCondition' => unit.CurrentCondition__c,
                'maisokuUrl' => unit.MaisokuUrl__c
            });
        }
        return results;
    }

    private static List<Object> toDocumentData(Unit__c unit) {
        List<Object> documents = new List<Object>();
        if (String.isNotBlank(unit.MaisokuUrl__c)) {
            documents.add(new Map<String, Object>{ 'type' => 'maisoku', 'label' => '募集図面(マイソク)', 'url' => unit.MaisokuUrl__c });
        }
        if (String.isNotBlank(unit.ImageUrl__c)) {
            documents.add(new Map<String, Object>{ 'type' => 'image', 'label' => '物件画像', 'url' => unit.ImageUrl__c });
        }
        if (String.isNotBlank(unit.VrImageUrl__c)) {
            documents.add(new Map<String, Object>{ 'type' => 'vrTour', 'label' => 'VR 内見', 'url' => unit.VrImageUrl__c });
        }
        return documents;
    }
}
