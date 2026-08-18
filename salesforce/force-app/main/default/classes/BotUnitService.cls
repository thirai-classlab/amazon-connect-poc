/**
 * /bot/unit-availability(物確)+ /bot/send-doc(送付可能ドキュメント照会)サービス
 * 物件名の部分一致で Property__c を検索し、配下 Unit__c の募集状況・マイソク URL 等を返す。
 * 複数一致時は候補一覧を返して AI に絞り込みを促す(設計 §2 MCP ツール層)
 * 完全一致ゼロ時は「見つかりません」で終わらせず、入力と読み/表記が近い上位候補(did-you-mean)を
 * candidates として返し、AI が「もしかして○○ですか?」と発音の近い物件を確認できるようにする。
 * 送信自体は Connect 側(チャット添付 / SMS リンク)が行い、本 API はデータ照会のみ
 */
public with sharing class BotUnitService {
    private static final Integer PROPERTY_CANDIDATE_LIMIT = 10;
    private static final String STATUS_VACANT = '空室';

    /** did-you-mean で返す近似候補の最大件数(定数で調整可)。物件が増えても全件は返さない */
    public static final Integer DID_YOU_MEAN_LIMIT = 5;
    /** 近似候補として採用する最小類似スコア(0.0〜1.0)。全く似ていない候補を除外する閾値 */
    private static final Decimal DID_YOU_MEAN_MIN_SCORE = 0.12;
    /**
     * did-you-mean スコアリング用に全件 SELECT する上限。数百件までは全件取得 + Apex スコアリングで
     * 問題なし(ガバナ内)。1 万件超に増える場合は SOSL / 検索インデックスでの前絞りが必要
     * (本 PoC の物件は 8 件規模のため未実装)。
     */
    private static final Integer FUZZY_PROPERTY_SCAN_LIMIT = 2000;

    public static Map<String, Object> getAvailability(Map<String, Object> params) {
        String propertyName = BotParams.requireString(params, 'propertyName');
        String roomNumber = BotParams.optString(params, 'roomNumber');
        List<Property__c> properties = findProperties(propertyName);
        if (properties.isEmpty()) {
            // 完全一致ゼロ: 読み/表記の近い上位候補(did-you-mean)を返し、AI に発音の近い物件を確認させる
            return buildUnresolvedResult(
                buildDidYouMeanCandidates(propertyName),
                'ご指定の物件名に一致する物件が見つかりませんでした。読みの近い候補をご確認ください。'
            );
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
                // 物件名の完全一致ゼロ: unit-availability と同様に did-you-mean 候補を返す
                return buildDocUnresolvedResult(
                    buildDidYouMeanCandidates(propertyName),
                    'ご指定の物件名に一致する物件が見つかりませんでした。読みの近い候補をご確認ください。'
                );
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

    // -----------------------------------------------------------------------
    // did-you-mean(発音・表記の近い物件提案): 完全一致ゼロ時の上位 N 件候補
    // -----------------------------------------------------------------------

    /**
     * 入力物件名と全物件の Name / NameKana__c の類似度を計算し、上位 DID_YOU_MEAN_LIMIT 件を返す。
     * 閾値(DID_YOU_MEAN_MIN_SCORE)未満は除外するが、候補ゼロを避けるため全て閾値未満なら最類似 1 件は返す。
     */
    private static List<Object> buildDidYouMeanCandidates(String input) {
        List<Property__c> all = findAllPropertiesForFuzzy();
        if (all.isEmpty()) {
            return new List<Object>();
        }
        List<ScoredProperty> scored = new List<ScoredProperty>();
        for (Property__c p : all) {
            scored.add(new ScoredProperty(bestScore(input, p), p));
        }
        scored.sort(); // スコア降順(ScoredProperty.compareTo)
        List<Property__c> chosen = new List<Property__c>();
        for (ScoredProperty sp : scored) {
            if (chosen.size() >= DID_YOU_MEAN_LIMIT) {
                break;
            }
            if (sp.score >= DID_YOU_MEAN_MIN_SCORE) {
                chosen.add(sp.prop);
            }
        }
        if (chosen.isEmpty()) {
            chosen.add(scored[0].prop); // 全て閾値未満でも最類似 1 件は返す(候補ゼロ回避)
        }
        return toCandidateData(chosen);
    }

    /**
     * did-you-mean 用に物件を全件取得(数百件までガバナ内)。1 万件超は SOSL/検索インデックスで前絞りが必要。
     */
    private static List<Property__c> findAllPropertiesForFuzzy() {
        return [
            SELECT Id, Name, NameKana__c, Address__c
            FROM Property__c
            WITH USER_MODE
            ORDER BY Name
            LIMIT :FUZZY_PROPERTY_SCAN_LIMIT
        ];
    }

    /** 物件の Name / NameKana__c 双方に対する類似度の高い方を採用(入力が漢字/カナどちらでも拾う) */
    private static Decimal bestScore(String input, Property__c p) {
        Decimal byName = similarity(input, p.Name);
        Decimal byKana = similarity(input, p.NameKana__c);
        return byName >= byKana ? byName : byKana;
    }

    /**
     * 正規化類似度(0.0〜1.0)= 0.6 * 編集距離ベース + 0.4 * 最長共通部分文字列比率。
     * 共通トークン(例「渋谷」)一致を加点し、「三内部渋谷 → サンライズ渋谷」のような誤認識を上位化する。
     */
    private static Decimal similarity(String input, String target) {
        if (String.isBlank(input) || String.isBlank(target)) {
            return 0;
        }
        Integer maxLen = Math.max(input.length(), target.length());
        if (maxLen == 0) {
            return 0;
        }
        Integer lev = levenshtein(input, target);
        Decimal normLev = 1 - ((Decimal) lev / maxLen);
        Integer lcs = longestCommonSubstringLength(input, target);
        Decimal lcsRatio = (Decimal) lcs / maxLen;
        return (normLev * 0.6) + (lcsRatio * 0.4);
    }

    /** Levenshtein 編集距離(2 行 DP・O(n*m)。物件名は短くガバナ内) */
    private static Integer levenshtein(String a, String b) {
        Integer la = a.length();
        Integer lb = b.length();
        if (la == 0) {
            return lb;
        }
        if (lb == 0) {
            return la;
        }
        List<Integer> prev = new List<Integer>();
        List<Integer> curr = new List<Integer>();
        for (Integer j = 0; j <= lb; j++) {
            prev.add(j);
            curr.add(0);
        }
        for (Integer i = 1; i <= la; i++) {
            curr[0] = i;
            String ca = a.substring(i - 1, i);
            for (Integer j = 1; j <= lb; j++) {
                Integer cost = ca == b.substring(j - 1, j) ? 0 : 1;
                Integer del = prev[j] + 1;
                Integer ins = curr[j - 1] + 1;
                Integer sub = prev[j - 1] + cost;
                curr[j] = Math.min(Math.min(del, ins), sub);
            }
            List<Integer> tmp = prev;
            prev = curr;
            curr = tmp;
        }
        return prev[lb];
    }

    /** 最長共通部分文字列(連続一致)の長さ。共通トークン一致の加点に使う */
    private static Integer longestCommonSubstringLength(String a, String b) {
        Integer la = a.length();
        Integer lb = b.length();
        if (la == 0 || lb == 0) {
            return 0;
        }
        List<Integer> prev = new List<Integer>();
        List<Integer> curr = new List<Integer>();
        for (Integer j = 0; j <= lb; j++) {
            prev.add(0);
            curr.add(0);
        }
        Integer best = 0;
        for (Integer i = 1; i <= la; i++) {
            curr[0] = 0;
            String ca = a.substring(i - 1, i);
            for (Integer j = 1; j <= lb; j++) {
                if (ca == b.substring(j - 1, j)) {
                    curr[j] = prev[j - 1] + 1;
                    if (curr[j] > best) {
                        best = curr[j];
                    }
                } else {
                    curr[j] = 0;
                }
            }
            List<Integer> tmp = prev;
            prev = curr;
            curr = tmp;
        }
        return best;
    }

    /** スコア付き物件(類似度降順ソート用) */
    private class ScoredProperty implements Comparable {
        Decimal score;
        Property__c prop;

        ScoredProperty(Decimal score, Property__c prop) {
            this.score = score;
            this.prop = prop;
        }

        public Integer compareTo(Object other) {
            ScoredProperty o = (ScoredProperty) other;
            if (score < o.score) {
                return 1; // 降順
            }
            if (score > o.score) {
                return -1;
            }
            return 0;
        }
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
                'nameKana' => property.NameKana__c,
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
