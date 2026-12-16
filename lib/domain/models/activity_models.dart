enum StepKind {
  ams,
  ide,
  ideBind,
  ceiba,
  chronicle,
  http;

  String get wireValue => switch (this) {
        StepKind.ams => 'ams',
        StepKind.ide => 'ide',
        StepKind.ideBind => 'ide_bind',
        StepKind.ceiba => 'ceiba',
        StepKind.chronicle => 'chronicle',
        StepKind.http => 'http',
      };

  String get displayLabel => switch (this) {
        StepKind.ams => 'AMS',
        StepKind.ide => 'IDE',
        StepKind.ideBind => '自动绑角',
        StepKind.ceiba => '心悦',
        StepKind.chronicle => '编年4.0',
        StepKind.http => 'HTTP',
      };

  static StepKind fromWire(String raw) => switch (raw.toLowerCase()) {
        'ams' => StepKind.ams,
        'ide' => StepKind.ide,
        'ide_bind' => StepKind.ideBind,
        'ceiba' => StepKind.ceiba,
        'chronicle' => StepKind.chronicle,
        _ => StepKind.http,
      };
}

Map<String, String>? _readStringMap(dynamic raw) {
  if (raw is! Map) return null;
  final out = <String, String>{};
  for (final entry in raw.entries) {
    out[entry.key.toString()] = entry.value?.toString() ?? '';
  }
  return out.isEmpty ? null : out;
}

class AmsStepConfig {
  const AmsStepConfig({
    this.endpoint,
    required this.sServiceType,
    required this.iActivityId,
    required this.iFlowId,
    this.referer,
    this.queryParams,
    this.extraParams,
  });

  final String? endpoint;
  final String sServiceType;
  final String iActivityId;
  final String iFlowId;
  final String? referer;
  final Map<String, String>? queryParams;
  final Map<String, String>? extraParams;

  Map<String, dynamic> toJson() => {
        if (endpoint != null && endpoint!.isNotEmpty) 'endpoint': endpoint,
        'sServiceType': sServiceType,
        'iActivityId': iActivityId,
        'iFlowId': iFlowId,
        if (referer != null && referer!.isNotEmpty) 'referer': referer,
        if (queryParams != null && queryParams!.isNotEmpty)
          'queryParams': queryParams,
        if (extraParams != null && extraParams!.isNotEmpty)
          'extraParams': extraParams,
      };

  factory AmsStepConfig.fromJson(Map<String, dynamic> json) => AmsStepConfig(
        endpoint: json['endpoint']?.toString(),
        sServiceType: (json['sServiceType'] ?? 'dnf').toString(),
        iActivityId: (json['iActivityId'] ?? '').toString(),
        iFlowId: (json['iFlowId'] ?? '').toString(),
        referer: json['referer']?.toString(),
        queryParams: _readStringMap(json['queryParams']),
        extraParams: _readStringMap(json['extraParams']),
      );
}

class IdeStepConfig {
  const IdeStepConfig({
    this.endpoint,
    required this.iChartId,
    this.iSubChartId,
    required this.sIdeToken,
    this.referer,
    this.easUrl,
    this.queryParams,
    this.extraParams,
  });

  final String? endpoint;
  final String iChartId;
  final String? iSubChartId;
  final String sIdeToken;
  final String? referer;
  final String? easUrl;
  final Map<String, String>? queryParams;
  final Map<String, String>? extraParams;

  Map<String, dynamic> toJson() => {
        if (endpoint != null && endpoint!.isNotEmpty) 'endpoint': endpoint,
        'iChartId': iChartId,
        if (iSubChartId != null && iSubChartId!.isNotEmpty)
          'iSubChartId': iSubChartId,
        'sIdeToken': sIdeToken,
        if (referer != null && referer!.isNotEmpty) 'referer': referer,
        if (easUrl != null && easUrl!.isNotEmpty) 'easUrl': easUrl,
        if (queryParams != null && queryParams!.isNotEmpty)
          'queryParams': queryParams,
        if (extraParams != null && extraParams!.isNotEmpty)
          'extraParams': extraParams,
      };

  factory IdeStepConfig.fromJson(Map<String, dynamic> json) => IdeStepConfig(
        endpoint: json['endpoint']?.toString(),
        iChartId: (json['iChartId'] ?? '').toString(),
        iSubChartId: json['iSubChartId']?.toString(),
        sIdeToken: (json['sIdeToken'] ?? '').toString(),
        referer: json['referer']?.toString(),
        easUrl: json['easUrl']?.toString(),
        queryParams: _readStringMap(json['queryParams']),
        extraParams: _readStringMap(json['extraParams']),
      );
}

class IdeBindStepConfig {
  const IdeBindStepConfig({
    this.endpoint,
    required this.queryChartId,
    required this.queryToken,
    required this.commitChartId,
    required this.commitToken,
    this.referer,
  });

  final String? endpoint;
  final String queryChartId;
  final String queryToken;
  final String commitChartId;
  final String commitToken;
  final String? referer;

  Map<String, dynamic> toJson() => {
        if (endpoint != null && endpoint!.isNotEmpty) 'endpoint': endpoint,
        'queryChartId': queryChartId,
        'queryToken': queryToken,
        'commitChartId': commitChartId,
        'commitToken': commitToken,
        if (referer != null && referer!.isNotEmpty) 'referer': referer,
      };

  factory IdeBindStepConfig.fromJson(Map<String, dynamic> json) =>
      IdeBindStepConfig(
        endpoint: json['endpoint']?.toString(),
        queryChartId: (json['queryChartId'] ?? '').toString(),
        queryToken: (json['queryToken'] ?? '').toString(),
        commitChartId: (json['commitChartId'] ?? '').toString(),
        commitToken: (json['commitToken'] ?? '').toString(),
        referer: json['referer']?.toString(),
      );
}

class CeibaStepConfig {
  const CeibaStepConfig({
    this.endpoint,
    required this.bizId,
    required this.actId,
    required this.flowId,
    this.referer,
    this.extraData,
  });

  final String? endpoint;
  final String bizId;
  final String actId;
  final String flowId;
  final String? referer;
  final Map<String, dynamic>? extraData;

  Map<String, dynamic> toJson() => {
        if (endpoint != null && endpoint!.isNotEmpty) 'endpoint': endpoint,
        'bizId': bizId,
        'actId': actId,
        'flowId': flowId,
        if (referer != null && referer!.isNotEmpty) 'referer': referer,
        if (extraData != null && extraData!.isNotEmpty) 'extraData': extraData,
      };

  factory CeibaStepConfig.fromJson(Map<String, dynamic> json) => CeibaStepConfig(
        endpoint: json['endpoint']?.toString(),
        bizId: (json['bizId'] ?? 'tgclub').toString(),
        actId: (json['actId'] ?? '').toString(),
        flowId: (json['flowId'] ?? '').toString(),
        referer: json['referer']?.toString(),
        extraData: json['extraData'] is Map<String, dynamic>
            ? json['extraData'] as Map<String, dynamic>
            : null,
      );
}

class ChronicleStepConfig {
  const ChronicleStepConfig({
    this.reportBehaviors = true,
    this.claimTasks = true,
    this.claimSign = true,
    this.claimLevelRewards = true,
  });

  final bool reportBehaviors;
  final bool claimTasks;
  final bool claimSign;
  final bool claimLevelRewards;

  Map<String, dynamic> toJson() => {
        'reportBehaviors': reportBehaviors,
        'claimTasks': claimTasks,
        'claimSign': claimSign,
        'claimLevelRewards': claimLevelRewards,
      };

  factory ChronicleStepConfig.fromJson(Map<String, dynamic> json) =>
      ChronicleStepConfig(
        reportBehaviors: json['reportBehaviors'] != false,
        claimTasks: json['claimTasks'] != false,
        claimSign: json['claimSign'] != false,
        claimLevelRewards: json['claimLevelRewards'] != false,
      );
}

class HttpStepConfig {
  const HttpStepConfig({
    required this.url,
    this.method = 'POST',
    this.headers,
    this.bodyType = 'none',
    this.bodyMap,
    this.bodyRaw,
    this.referer,
  });

  final String url;
  final String method;
  final Map<String, String>? headers;
  final String bodyType;
  final Map<String, String>? bodyMap;
  final String? bodyRaw;
  final String? referer;

  Map<String, dynamic> toJson() => {
        'url': url,
        'method': method,
        if (headers != null && headers!.isNotEmpty) 'headers': headers,
        'bodyType': bodyType,
        if (bodyMap != null) 'body': bodyMap else if (bodyRaw != null) 'body': bodyRaw,
        if (referer != null && referer!.isNotEmpty) 'referer': referer,
      };

  factory HttpStepConfig.fromJson(Map<String, dynamic> json) {
    final rawBody = json['body'];
    return HttpStepConfig(
      url: (json['url'] ?? '').toString(),
      method: (json['method'] ?? 'POST').toString().toUpperCase(),
      headers: _readStringMap(json['headers']),
      bodyType: (json['bodyType'] ?? 'none').toString(),
      bodyMap: rawBody is Map ? _readStringMap(rawBody) : null,
      bodyRaw: rawBody is String ? rawBody : null,
      referer: json['referer']?.toString(),
    );
  }
}

class ActivityStep {
  const ActivityStep({
    required this.id,
    required this.name,
    this.enabled = true,
    required this.kind,
    this.delayMs,
    this.maxRetries,
    this.ams,
    this.ide,
    this.ideBind,
    this.ceiba,
    this.chronicle,
    this.http,
  });

  final String id;
  final String name;
  final bool enabled;
  final StepKind kind;
  final int? delayMs;
  final int? maxRetries;
  final AmsStepConfig? ams;
  final IdeStepConfig? ide;
  final IdeBindStepConfig? ideBind;
  final CeibaStepConfig? ceiba;
  final ChronicleStepConfig? chronicle;
  final HttpStepConfig? http;

  ActivityStep copyWith({
    String? id,
    String? name,
    bool? enabled,
    StepKind? kind,
    int? delayMs,
    int? maxRetries,
    AmsStepConfig? ams,
    IdeStepConfig? ide,
    IdeBindStepConfig? ideBind,
    CeibaStepConfig? ceiba,
    ChronicleStepConfig? chronicle,
    HttpStepConfig? http,
  }) {
    return ActivityStep(
      id: id ?? this.id,
      name: name ?? this.name,
      enabled: enabled ?? this.enabled,
      kind: kind ?? this.kind,
      delayMs: delayMs ?? this.delayMs,
      maxRetries: maxRetries ?? this.maxRetries,
      ams: ams ?? this.ams,
      ide: ide ?? this.ide,
      ideBind: ideBind ?? this.ideBind,
      ceiba: ceiba ?? this.ceiba,
      chronicle: chronicle ?? this.chronicle,
      http: http ?? this.http,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'enabled': enabled,
        'kind': kind.wireValue,
        if (delayMs != null) 'delayMs': delayMs,
        if (maxRetries != null) 'maxRetries': maxRetries,
        if (ams != null) 'ams': ams!.toJson(),
        if (ide != null) 'ide': ide!.toJson(),
        if (ideBind != null) 'ideBind': ideBind!.toJson(),
        if (ceiba != null) 'ceiba': ceiba!.toJson(),
        if (chronicle != null) 'chronicle': chronicle!.toJson(),
        if (http != null) 'http': http!.toJson(),
      };

  factory ActivityStep.fromJson(Map<String, dynamic> json) {
    return ActivityStep(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      enabled: json['enabled'] != false,
      kind: StepKind.fromWire((json['kind'] ?? 'http').toString()),
      delayMs: json['delayMs'] is num ? (json['delayMs'] as num).toInt() : null,
      maxRetries:
          json['maxRetries'] is num ? (json['maxRetries'] as num).toInt() : null,
      ams: json['ams'] is Map<String, dynamic>
          ? AmsStepConfig.fromJson(json['ams'] as Map<String, dynamic>)
          : null,
      ide: json['ide'] is Map<String, dynamic>
          ? IdeStepConfig.fromJson(json['ide'] as Map<String, dynamic>)
          : null,
      ideBind: json['ideBind'] is Map<String, dynamic>
          ? IdeBindStepConfig.fromJson(json['ideBind'] as Map<String, dynamic>)
          : null,
      ceiba: json['ceiba'] is Map<String, dynamic>
          ? CeibaStepConfig.fromJson(json['ceiba'] as Map<String, dynamic>)
          : null,
      chronicle: json['chronicle'] is Map<String, dynamic>
          ? ChronicleStepConfig.fromJson(
              json['chronicle'] as Map<String, dynamic>,
            )
          : null,
      http: json['http'] is Map<String, dynamic>
          ? HttpStepConfig.fromJson(json['http'] as Map<String, dynamic>)
          : null,
    );
  }
}

class ActivityConfig {
  const ActivityConfig({
    required this.id,
    required this.name,
    this.description = '',
    this.category = '官网活动',
    this.url = '',
    this.enabled = true,
    this.isTemplate = false,
    required this.createdAt,
    required this.updatedAt,
    required this.steps,
  });

  final String id;
  final String name;
  final String description;
  final String category;
  final String url;
  final bool enabled;
  final bool isTemplate;
  final String createdAt;
  final String updatedAt;
  final List<ActivityStep> steps;

  int get enabledStepCount => steps.where((s) => s.enabled).length;

  ActivityConfig copyWith({
    String? id,
    String? name,
    String? description,
    String? category,
    String? url,
    bool? enabled,
    bool? isTemplate,
    String? createdAt,
    String? updatedAt,
    List<ActivityStep>? steps,
  }) {
    return ActivityConfig(
      id: id ?? this.id,
      name: name ?? this.name,
      description: description ?? this.description,
      category: category ?? this.category,
      url: url ?? this.url,
      enabled: enabled ?? this.enabled,
      isTemplate: isTemplate ?? this.isTemplate,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      steps: steps ?? this.steps,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'description': description,
        'category': category,
        'url': url,
        'enabled': enabled,
        if (isTemplate) 'isTemplate': isTemplate,
        'createdAt': createdAt,
        'updatedAt': updatedAt,
        'steps': steps.map((s) => s.toJson()).toList(),
      };

  factory ActivityConfig.fromJson(Map<String, dynamic> json) {
    final rawSteps = json['steps'];
    return ActivityConfig(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      category: (json['category'] ?? '官网活动').toString(),
      url: (json['url'] ?? '').toString(),
      enabled: json['enabled'] != false,
      isTemplate: json['isTemplate'] == true,
      createdAt: (json['createdAt'] ?? DateTime.now().toIso8601String()).toString(),
      updatedAt: (json['updatedAt'] ?? DateTime.now().toIso8601String()).toString(),
      steps: rawSteps is List
          ? rawSteps
              .whereType<Map<String, dynamic>>()
              .map(ActivityStep.fromJson)
              .toList()
          : const [],
    );
  }
}

class DnfPresetPortal {
  const DnfPresetPortal({
    required this.name,
    required this.description,
    required this.url,
    required this.category,
  });

  final String name;
  final String description;
  final String url;
  final String category;
}

class CapturedRequest {
  const CapturedRequest({
    required this.id,
    required this.timestamp,
    required this.kind,
    required this.method,
    required this.url,
    required this.referer,
    required this.suggestedName,
    required this.summary,
    this.statusCode,
    this.responsePreview = '',
    required this.stepDraft,
  });

  final String id;
  final String timestamp;
  final StepKind kind;
  final String method;
  final String url;
  final String referer;
  final String suggestedName;
  final String summary;
  final int? statusCode;
  final String responsePreview;
  final ActivityStep stepDraft;
}
