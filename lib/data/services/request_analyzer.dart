import 'dart:convert';

import 'package:uuid/uuid.dart';

import '../../domain/models/activity_models.dart';

const _uuid = Uuid();

const Set<String> _ignoredAmsFormKeys = {
  'iActivityId',
  'iFlowId',
  'sServiceType',
  'g_tk',
  'xhr',
  'xhrPostKey',
  'isXhrPost',
};

const Set<String> _ignoredIdeFormKeys = {
  'iChartId',
  'iSubChartId',
  'sIdeToken',
  'g_tk',
  'e_code',
  'g_code',
  'eas_url',
  'eas_refer',
};

const List<String> _trackedGenericHosts = [
  'apps.game.qq.com',
  'act.daoju.qq.com',
  'act.game.qq.com',
  'xinyue.qq.com',
];

Map<String, String> _parseUrlParams(String? raw) {
  if (raw == null || raw.trim().isEmpty) return {};
  try {
    return Uri.splitQueryString(raw);
  } catch (_) {
    final out = <String, String>{};
    for (final part in raw.split('&')) {
      final idx = part.indexOf('=');
      if (idx <= 0) continue;
      final k = part.substring(0, idx).trim();
      final v = part.substring(idx + 1);
      if (k.isNotEmpty) out[k] = v;
    }
    return out;
  }
}

CapturedRequest? analyzeNetworkRequest({
  required String url,
  required String method,
  required Map<String, String> headers,
  String? postData,
  String? resourceType,
  int? statusCode,
  String responsePreview = '',
}) {
  final uri = Uri.tryParse(url);
  if (uri == null || !uri.hasScheme || uri.host.isEmpty) return null;

  final host = uri.host.toLowerCase();
  final pathname = uri.path.toLowerCase();
  final referer =
      headers['Referer'] ?? headers['referer'] ?? '${uri.origin}/';
  final queryMap = uri.queryParameters;
  final formMap = _parseUrlParams(postData);

  // 1. Classic Tencent AMS (amesvr)
  if (pathname.contains('/ams/ame/amesvr')) {
    final iActivityId =
        formMap['iActivityId'] ?? queryMap['iActivityId'] ?? '';
    final iFlowId = formMap['iFlowId'] ?? queryMap['iFlowId'] ?? '';
    final sServiceType =
        formMap['sServiceType'] ?? queryMap['sServiceType'] ?? 'dnf';
    if (iActivityId.isEmpty || iFlowId.isEmpty) return null;

    final extraParams = <String, String>{};
    for (final entry in formMap.entries) {
      if (!_ignoredAmsFormKeys.contains(entry.key) && entry.value.isNotEmpty) {
        extraParams[entry.key] = entry.value;
      }
    }

    final suggestedName = 'AMS 领奖 (活动 $iActivityId / Flow $iFlowId)';
    final stepDraft = ActivityStep(
      id: _uuid.v4(),
      name: suggestedName,
      kind: StepKind.ams,
      ams: AmsStepConfig(
        endpoint: '${uri.origin}${uri.path}',
        sServiceType: sServiceType,
        iActivityId: iActivityId,
        iFlowId: iFlowId,
        referer: referer,
        extraParams: extraParams.isNotEmpty ? extraParams : null,
      ),
    );

    return CapturedRequest(
      id: _uuid.v4(),
      timestamp: DateTime.now().toIso8601String(),
      kind: StepKind.ams,
      method: method.toUpperCase(),
      url: url,
      referer: referer,
      suggestedName: suggestedName,
      summary:
          'AMS | sServiceType=$sServiceType | iActivityId=$iActivityId | iFlowId=$iFlowId',
      statusCode: statusCode,
      responsePreview: responsePreview,
      stepDraft: stepDraft,
    );
  }

  // 2. Tencent Xingtu IDE (/ide/)
  if (host.contains('ams.game.qq.com') && pathname.startsWith('/ide')) {
    final iChartId = formMap['iChartId'] ?? queryMap['iChartId'] ?? '';
    final iSubChartId =
        formMap['iSubChartId'] ?? queryMap['iSubChartId'] ?? iChartId;
    final sIdeToken = formMap['sIdeToken'] ?? queryMap['sIdeToken'] ?? '';
    if (iChartId.isEmpty || sIdeToken.isEmpty) return null;

    final extraParams = <String, String>{};
    for (final entry in formMap.entries) {
      if (!_ignoredIdeFormKeys.contains(entry.key) && entry.value.isNotEmpty) {
        extraParams[entry.key] = entry.value;
      }
    }

    final suggestedName = '星图 IDE 流程 (Chart $iChartId)';
    final stepDraft = ActivityStep(
      id: _uuid.v4(),
      name: suggestedName,
      kind: StepKind.ide,
      ide: IdeStepConfig(
        endpoint: '${uri.origin}${uri.path}',
        iChartId: iChartId,
        iSubChartId: iSubChartId,
        sIdeToken: sIdeToken,
        referer: referer,
        extraParams: extraParams.isNotEmpty ? extraParams : null,
      ),
    );

    final tokPreview =
        sIdeToken.length > 10 ? '${sIdeToken.substring(0, 10)}...' : sIdeToken;
    return CapturedRequest(
      id: _uuid.v4(),
      timestamp: DateTime.now().toIso8601String(),
      kind: StepKind.ide,
      method: method.toUpperCase(),
      url: url,
      referer: referer,
      suggestedName: suggestedName,
      summary: 'IDE | iChartId=$iChartId | sIdeToken=$tokPreview',
      statusCode: statusCode,
      responsePreview: responsePreview,
      stepDraft: stepDraft,
    );
  }

  // 3. Xinyue / Gbot Ceiba Gateway
  if (host.contains('xinyue.qq.com') && pathname.contains('wpeindex')) {
    var bizId = 'tgclub';
    var actId = queryMap['actId'] ?? '';
    var flowId = queryMap['flowId'] ?? '';
    if (postData != null && postData.trim().startsWith('{')) {
      try {
        final bodyJson = jsonDecode(postData);
        if (bodyJson is Map<String, dynamic>) {
          if (bodyJson['biz_id'] != null) bizId = bodyJson['biz_id'].toString();
          if (bodyJson['act_id'] != null) actId = bodyJson['act_id'].toString();
          if (bodyJson['flow_id'] != null) {
            flowId = bodyJson['flow_id'].toString();
          }
        }
      } catch (_) {}
    }
    if (actId.isNotEmpty && flowId.isNotEmpty) {
      final suggestedName = '心悦/Ceiba 领奖 (Act $actId / Flow $flowId)';
      final stepDraft = ActivityStep(
        id: _uuid.v4(),
        name: suggestedName,
        kind: StepKind.ceiba,
        ceiba: CeibaStepConfig(
          endpoint: '${uri.origin}${uri.path}',
          bizId: bizId,
          actId: actId,
          flowId: flowId,
          referer: referer,
        ),
      );
      return CapturedRequest(
        id: _uuid.v4(),
        timestamp: DateTime.now().toIso8601String(),
        kind: StepKind.ceiba,
        method: method.toUpperCase(),
        url: url,
        referer: referer,
        suggestedName: suggestedName,
        summary: 'CEIBA | biz=$bizId | actId=$actId | flowId=$flowId',
        statusCode: statusCode,
        responsePreview: responsePreview,
        stepDraft: stepDraft,
      );
    }
  }

  // 4. Generic XHR/Fetch on known Tencent activity API hosts
  final isApiResource = resourceType == 'XHR' || resourceType == 'Fetch';
  final isTrackedHost =
      _trackedGenericHosts.any((h) => host == h || host.endsWith('.$h'));
  if (isApiResource && isTrackedHost) {
    final normalizedMethod = method.toUpperCase() == 'POST' ? 'POST' : 'GET';
    final segs = uri.pathSegments.where((s) => s.isNotEmpty).toList();
    final shortPath = segs.length >= 2
        ? '${segs[segs.length - 2]}/${segs.last}'
        : (segs.isNotEmpty ? segs.last : uri.host);
    final suggestedName = '接口请求 ($shortPath)';

    final contentType =
        headers['Content-Type'] ?? headers['content-type'] ?? '';
    var bodyType = 'none';
    Map<String, String>? bodyMap;
    String? bodyRaw;

    if (normalizedMethod == 'POST' && postData != null && postData.isNotEmpty) {
      if (contentType.contains('application/json')) {
        bodyType = 'json';
        bodyRaw = postData;
      } else if (contentType.contains('application/x-www-form-urlencoded')) {
        bodyType = 'form';
        bodyMap = formMap;
      } else {
        bodyType = 'raw';
        bodyRaw = postData;
      }
    }

    final stepDraft = ActivityStep(
      id: _uuid.v4(),
      name: suggestedName,
      kind: StepKind.http,
      http: HttpStepConfig(
        url: url,
        method: normalizedMethod,
        referer: referer,
        bodyType: bodyType,
        bodyMap: bodyMap,
        bodyRaw: bodyRaw,
      ),
    );

    return CapturedRequest(
      id: _uuid.v4(),
      timestamp: DateTime.now().toIso8601String(),
      kind: StepKind.http,
      method: normalizedMethod,
      url: url,
      referer: referer,
      suggestedName: suggestedName,
      summary: 'HTTP $normalizedMethod | ${uri.host}${uri.path}',
      statusCode: statusCode,
      responsePreview: responsePreview,
      stepDraft: stepDraft,
    );
  }

  return null;
}
