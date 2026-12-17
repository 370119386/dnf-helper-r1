import 'dart:convert';

import '../../domain/models/run_models.dart';

class ParsedApiResponse {
  const ParsedApiResponse({
    required this.outcome,
    required this.retCode,
    required this.message,
    required this.rewards,
    required this.rawPreview,
  });

  final StepOutcome outcome;
  final String? retCode;
  final String message;
  final List<String> rewards;
  final String rawPreview;
}

const Set<String> _authExpiredCodes = {
  '101',
  '102',
  '100001',
  '100002',
  '-100001',
  '400001',
  '401',
};

const Set<String> _rateLimitCodes = {'190001', '99999', '-9999', '429'};

final List<RegExp> _authPatterns = [
  RegExp(r'未登录'),
  RegExp(r'登录态'),
  RegExp(r'重新登录'),
  RegExp(r'登录失效'),
  RegExp(r'请先登录'),
  RegExp(r'invalid.*skey', caseSensitive: false),
  RegExp(r'need.*login', caseSensitive: false),
];

final List<RegExp> _alreadyClaimedPatterns = [
  RegExp(r'已领取'),
  RegExp(r'已经领取'),
  RegExp(r'重复领取'),
  RegExp(r'领取过'),
  RegExp(r'已签到'),
  RegExp(r'已经签到'),
  RegExp(r'今日已'),
  RegExp(r'已达上限'),
  RegExp(r'达到上限'),
  RegExp(r'不能重复'),
  RegExp(r'已兑换'),
  RegExp(r'已参与'),
  RegExp(r'已用完'),
  RegExp(r'次数已用完'),
  RegExp(r'已耗尽'),
];

final List<RegExp> _notQualifiedPatterns = [
  RegExp(r'未绑定'),
  RegExp(r'尚未绑定'),
  RegExp(r'先绑定'),
  RegExp(r'绑定大区'),
  RegExp(r'绑定角色'),
  RegExp(r'资格不足'),
  RegExp(r'无资格'),
  RegExp(r'没有资格'),
  RegExp(r'不满足'),
  RegExp(r'未满足'),
  RegExp(r'尚未.*登录游戏'),
  RegExp(r'未登录游戏'),
  RegExp(r'次数不足'),
  RegExp(r'积分不足'),
  RegExp(r'未达到'),
  RegExp(r'活动已结束'),
  RegExp(r'活动结束'),
  RegExp(r'领取已结束'),
  RegExp(r'已结束'),
  RegExp(r'不在活动时间'),
  RegExp(r'已过期'),
  RegExp(r'尚未开始'),
  RegExp(r'尚未加入'),
  RegExp(r'未加入'),
  RegExp(r'请先加入'),
  RegExp(r'请先于'),
  RegExp(r'请先领取'),
  RegExp(r'请先完成'),
  RegExp(r'尚未完成'),
  RegExp(r'尚未达成'),
  RegExp(r'未达成'),
  RegExp(r'未完成'),
];

final List<RegExp> _rateLimitPatterns = [
  RegExp(r'系统繁忙'),
  RegExp(r'请求频繁'),
  RegExp(r'操作频繁'),
  RegExp(r'操作太快'),
  RegExp(r'稍后再试'),
  RegExp(r'活动太火爆'),
  RegExp(r'拥挤'),
];

/// Try to parse plain JSON or JSONP (`callback({...});` / `var x = {...};`).
Map<String, dynamic>? parseLooseJson(String rawText) {
  final trimmed = rawText.trim();
  if (trimmed.isEmpty) return null;

  try {
    final parsed = jsonDecode(trimmed);
    if (parsed is Map<String, dynamic>) return parsed;
  } catch (_) {}

  // Handle Tencent JSONP wrappers like: try{miloJsonpCb_12345({...});}catch(e){}
  final jsonpMatch =
      RegExp(r'[A-Za-z0-9_$]+\s*\(\s*(\{[\s\S]*\})\s*\)').firstMatch(trimmed);
  if (jsonpMatch != null) {
    try {
      final parsed = jsonDecode(jsonpMatch.group(1)!);
      if (parsed is Map<String, dynamic>) return parsed;
    } catch (_) {}
  }

  final firstBrace = trimmed.indexOf('{');
  final lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    final candidate = trimmed.substring(firstBrace, lastBrace + 1);
    try {
      final parsed = jsonDecode(candidate);
      if (parsed is Map<String, dynamic>) return parsed;
    } catch (_) {
      return null;
    }
  }
  return null;
}

Map<String, dynamic>? _asRecord(dynamic value) =>
    value is Map<String, dynamic> ? value : null;

String? _readString(Map<String, dynamic>? obj, List<String> keys) {
  if (obj == null) return null;
  for (final key in keys) {
    final val = obj[key];
    if (val is String && val.trim().isNotEmpty) return val.trim();
    if (val is num && !val.isNaN) return val.toString();
  }
  return null;
}

List<String> _collectRewards(Map<String, dynamic> obj) {
  final rewards = <String>{};
  final visited = <Object>{};

  void walk(dynamic node, int depth) {
    if (node == null || depth > 5) return;
    if (node is! Map && node is! List) return;
    if (visited.contains(node)) return;
    visited.add(node);

    if (node is List) {
      for (final item in node) {
        walk(item, depth + 1);
      }
      return;
    }

    final record = node as Map;
    const directKeys = [
      'sPackageName',
      'packageName',
      'sPrizeName',
      'prizeName',
      'sRewardName',
      'rewardName',
      'giftName',
      'itemName',
      'sGoodsName',
      'sItemName',
    ];
    for (final key in directKeys) {
      final val = record[key];
      if (val is String && val.trim().isNotEmpty) {
        rewards.add(val.trim());
      }
    }
    for (final value in record.values) {
      if (value is Map || value is List) {
        walk(value, depth + 1);
      }
    }
  }

  walk(obj, 0);
  return rewards.toList();
}

bool _matchesAny(String text, List<RegExp> patterns) =>
    patterns.any((re) => re.hasMatch(text));

ParsedApiResponse parseTencentApiResponse(String rawText, int httpStatus) {
  final normalized = rawText.replaceAll(RegExp(r'\s+'), ' ').trim();
  final rawPreview =
      normalized.length > 320 ? normalized.substring(0, 320) : normalized;

  if (httpStatus == 401 || httpStatus == 403) {
    return ParsedApiResponse(
      outcome: StepOutcome.authExpired,
      retCode: '$httpStatus',
      message: 'HTTP $httpStatus：登录态可能已过期或无权限',
      rewards: const [],
      rawPreview: rawPreview,
    );
  }
  if (httpStatus == 429) {
    return ParsedApiResponse(
      outcome: StepOutcome.rateLimited,
      retCode: '429',
      message: 'HTTP 429：请求过于频繁，需要降速重试',
      rewards: const [],
      rawPreview: rawPreview,
    );
  }
  if (httpStatus >= 500) {
    return ParsedApiResponse(
      outcome: StepOutcome.rateLimited,
      retCode: '$httpStatus',
      message: 'HTTP $httpStatus：服务端繁忙',
      rewards: const [],
      rawPreview: rawPreview,
    );
  }

  final data = parseLooseJson(rawText);
  if (data == null) {
    final snippet =
        rawPreview.length > 120 ? rawPreview.substring(0, 120) : rawPreview;
    return ParsedApiResponse(
      outcome: StepOutcome.error,
      retCode: '$httpStatus',
      message: snippet.isNotEmpty ? '非 JSON 响应：$snippet' : '空响应',
      rewards: const [],
      rawPreview: rawPreview,
    );
  }

  var effectiveData = data;
  final nestedData = data['data'];
  if (nestedData is String && nestedData.trim().startsWith('{')) {
    final inner = parseLooseJson(nestedData);
    if (inner != null) effectiveData = inner;
  }

  final flowRet = _asRecord(effectiveData['flowRet']);
  final modRet = _asRecord(effectiveData['modRet']);
  final jData = _asRecord(effectiveData['jData']);

  final topRet =
      _readString(effectiveData, const ['ret', 'iRet', 'code', 'errcode', 'status']);
  final flowCode = _readString(flowRet, const ['iRet', 'ret', 'code']);
  final modCode = _readString(modRet, const ['iRet', 'ret', 'code']);
  final ideCode = _readString(jData, const ['iRet', 'ret', 'code']);

  var effectiveCode = topRet;
  if (flowCode != null && flowCode != '0') {
    effectiveCode = flowCode;
  } else if (modCode != null) {
    effectiveCode = modCode;
  } else if (ideCode != null) {
    effectiveCode = ideCode;
  } else if (flowCode != null) {
    effectiveCode = flowCode;
  }

  final message = _readString(modRet, const ['sMsg', 'msg', 'message']) ??
      _readString(jData, const ['sMsg', 'msg', 'message']) ??
      _readString(flowRet, const ['sMsg', 'msg', 'message']) ??
      _readString(effectiveData, const ['sMsg', 'msg', 'message', 'errmsg']) ??
      (effectiveCode == '0' ? '请求成功' : '接口返回异常');

  final rewards = _collectRewards(effectiveData);
  if (rewards.isEmpty) {
    final giftMatch =
        RegExp(r'恭喜您获得了(?:礼包|奖励|道具)?[：:]\s*([^,，!！\r\n]+)').firstMatch(message);
    final found = giftMatch?.group(1)?.trim();
    if (found != null && found.isNotEmpty) {
      rewards.add(found);
    }
  }

  final rawTopMsg =
      _readString(effectiveData, const ['msg', 'sMsg', 'message']) ?? '';
  if (RegExp(r'no\s*g_tk', caseSensitive: false).hasMatch(rawTopMsg) ||
      RegExp(r'"msg"\s*:\s*"no\s*g_tk"', caseSensitive: false)
          .hasMatch(rawText)) {
    return ParsedApiResponse(
      outcome: StepOutcome.authExpired,
      retCode: effectiveCode ?? '-3',
      message: '老版道聚城需传统 QQ 登录态 (skey/g_tk)，请在账号页点击「同步道聚城域」',
      rewards: const [],
      rawPreview: rawPreview,
    );
  }

  final isRoleCheckError = RegExp(r'角色校验错误').hasMatch(message);
  final isGameClientLoginTask = RegExp(r'登录游戏').hasMatch(message);
  if (!isRoleCheckError &&
      !isGameClientLoginTask &&
      ((effectiveCode != null && _authExpiredCodes.contains(effectiveCode)) ||
          _matchesAny(message, _authPatterns))) {
    return ParsedApiResponse(
      outcome: StepOutcome.authExpired,
      retCode: effectiveCode,
      message: message,
      rewards: const [],
      rawPreview: rawPreview,
    );
  }

  if ((effectiveCode != null && _rateLimitCodes.contains(effectiveCode)) ||
      _matchesAny(message, _rateLimitPatterns)) {
    return ParsedApiResponse(
      outcome: StepOutcome.rateLimited,
      retCode: effectiveCode,
      message: message,
      rewards: const [],
      rawPreview: rawPreview,
    );
  }

  if (_matchesAny(message, _alreadyClaimedPatterns)) {
    return ParsedApiResponse(
      outcome: StepOutcome.alreadyClaimed,
      retCode: effectiveCode,
      message: message,
      rewards: const [],
      rawPreview: rawPreview,
    );
  }

  if (_matchesAny(message, _notQualifiedPatterns)) {
    return ParsedApiResponse(
      outcome: StepOutcome.notQualified,
      retCode: effectiveCode,
      message: message,
      rewards: const [],
      rawPreview: rawPreview,
    );
  }

  if (effectiveCode == '0' || effectiveCode == '200') {
    final suffix = rewards.isNotEmpty ? '（获得：${rewards.join('、')}）' : '';
    return ParsedApiResponse(
      outcome: StepOutcome.success,
      retCode: effectiveCode,
      message: '$message$suffix',
      rewards: rewards,
      rawPreview: rawPreview,
    );
  }

  return ParsedApiResponse(
    outcome: StepOutcome.error,
    retCode: effectiveCode,
    message: message,
    rewards: const [],
    rawPreview: rawPreview,
  );
}
