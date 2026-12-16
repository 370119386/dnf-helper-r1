import 'dart:convert';
import 'dart:math';

import '../../domain/models/account_models.dart';
import 'cookie_jar_store.dart';
import 'direct_http_client.dart';
import 'gtk_utils.dart';

const String _dnfServerSelectUtf8Url =
    'https://gameact.qq.com/comm-htdocs/js/game_area/utf8verson/dnf_server_select_utf8.js';
const String _dnfServerSelectGbkUrl =
    'https://gameact.qq.com/comm-htdocs/js/game_area/dnf_server_select.js';
const String _tencentAciRoleUrl = 'https://comm.aci.game.qq.com/main';

/// Safely parse Tencent's official `DNFServerSelect.STD_DATA` JS file without eval.
List<DnfRegionGroup> parseDnfServerSelectJs(String jsText) {
  final match = RegExp(r'DNFServerSelect\.STD_DATA\s*=\s*\[').firstMatch(jsText);
  if (match == null) return const [];

  final arrayStart = match.end - 1;
  var depth = 0;
  String? inString;
  var escaped = false;
  var arrayEnd = -1;

  for (var i = arrayStart; i < jsText.length; i++) {
    final ch = jsText[i];
    if (inString != null) {
      if (escaped) {
        escaped = false;
      } else if (ch == r'\') {
        escaped = true;
      } else if (ch == inString) {
        inString = null;
      }
      continue;
    }
    if (ch == '"' || ch == "'") {
      inString = ch;
    } else if (ch == '[') {
      depth++;
    } else if (ch == ']') {
      depth--;
      if (depth == 0) {
        arrayEnd = i;
        break;
      }
    }
  }

  if (arrayEnd < 0) return const [];
  final rawArray = jsText.substring(arrayStart, arrayEnd + 1);

  final jsonCandidate = rawArray
      .replaceAllMapped(
        RegExp(r'([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)(\s*:)'),
        (m) => '${m[1]}"${m[2]}"${m[3]}',
      )
      .replaceAllMapped(RegExp(r',\s*([}\]])'), (m) => '${m[1]}');

  try {
    final decoded = jsonDecode(jsonCandidate);
    if (decoded is! List) return const [];
    final regions = <DnfRegionGroup>[];
    for (final item in decoded.whereType<Map>()) {
      final groupName = (item['t'] ?? '').toString().trim();
      final groupId = (item['v'] ?? '').toString().trim();
      final sub = item['opt_data_array'];
      final servers = <DnfServerItem>[];
      if (sub is List) {
        for (final s in sub.whereType<Map>()) {
          final name = (s['t'] ?? '').toString().trim();
          final id = (s['v'] ?? '').toString().trim();
          final display = (s['display'] ?? '1').toString().trim();
          if (name.isNotEmpty && id.isNotEmpty && display != '0') {
            servers.add(
              DnfServerItem(
                id: id,
                name: name,
                status: (s['status'] ?? '1').toString().trim(),
              ),
            );
          }
        }
      }
      if (groupName.isNotEmpty && servers.isNotEmpty) {
        regions.add(
          DnfRegionGroup(
            id: groupId.isNotEmpty ? groupId : groupName,
            name: groupName,
            servers: servers,
          ),
        );
      }
    }
    return regions;
  } catch (_) {
    return const [];
  }
}

Map<String, dynamic>? _parseJsObjectLiteral(String rawText) {
  final start = rawText.indexOf('{');
  final end = rawText.lastIndexOf('}');
  if (start < 0 || end <= start) return null;

  final body = rawText.substring(start, end + 1);
  try {
    final parsed = jsonDecode(body);
    if (parsed is Map<String, dynamic>) return parsed;
  } catch (_) {}

  final buf = StringBuffer();
  var i = 0;
  while (i < body.length) {
    final ch = body[i];
    if (ch == "'" || ch == '"') {
      final quote = ch;
      buf.write('"');
      i++;
      while (i < body.length) {
        final c = body[i];
        if (c == r'\' && i + 1 < body.length) {
          final next = body[i + 1];
          if (next == "'") {
            buf.write("'");
          } else {
            buf.write('\\$next');
          }
          i += 2;
          continue;
        }
        if (c == quote) {
          buf.write('"');
          i++;
          break;
        }
        if (c == '"') {
          buf.write(r'\"');
        } else if (c == '\n') {
          buf.write(r'\n');
        } else if (c == '\r') {
          buf.write(r'\r');
        } else {
          buf.write(c);
        }
        i++;
      }
      continue;
    }
    buf.write(ch);
    i++;
  }

  final normalized = buf
      .toString()
      .replaceAllMapped(
        RegExp(r'([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)(\s*:)'),
        (m) => '${m[1]}"${m[2]}"${m[3]}',
      )
      .replaceAllMapped(RegExp(r',\s*([}\]])'), (m) => '${m[1]}');

  try {
    final parsed = jsonDecode(normalized);
    if (parsed is Map<String, dynamic>) return parsed;
  } catch (_) {}
  return null;
}

Map<String, String> _parseAciDataParams(String dataStr) {
  final out = <String, String>{};
  if (dataStr.isEmpty) return out;
  for (final part in dataStr.split('&')) {
    final idx = part.indexOf('=');
    if (idx <= 0) continue;
    final key = part.substring(0, idx).trim();
    final val = part.substring(idx + 1);
    if (key.isNotEmpty) out[key] = val;
  }
  return out;
}

String _safeDecodeRoleName(String raw) {
  try {
    return Uri.decodeComponent(raw);
  } catch (_) {
    return raw;
  }
}

/// Parse Tencent ACI role query response for DNF (`Pn.DNF` from official milo.min.js).
DnfRolesQueryResult parseDnfRoleResult(String rawText, String areaId) {
  final compact = rawText.replaceAll(RegExp(r'\s+'), ' ').trim();
  final rawPreview = compact.length > 400 ? compact.substring(0, 400) : compact;
  final obj = _parseJsObjectLiteral(rawText);
  if (obj == null) {
    return DnfRolesQueryResult(
      ok: false,
      areaId: areaId,
      roles: const [],
      message: '解析腾讯角色接口响应失败',
      rawPreview: rawPreview,
    );
  }

  final retCode = int.tryParse((obj['retCode'] ?? '-1').toString()) ?? -1;
  final msg = (obj['msg'] ?? '').toString().trim();

  if (retCode == -1019 || RegExp(r'未登录|登录态|重新登录').hasMatch(msg)) {
    return DnfRolesQueryResult(
      ok: false,
      areaId: areaId,
      roles: const [],
      retCode: retCode.toString(),
      message: '未登录或登录态已过期，请先点击「QQ 一码双登」',
      rawPreview: rawPreview,
    );
  }

  if (retCode != 0) {
    return DnfRolesQueryResult(
      ok: false,
      areaId: areaId,
      roles: const [],
      retCode: retCode.toString(),
      message: msg.isNotEmpty ? msg : '查询角色失败（错误码 $retCode）',
      rawPreview: rawPreview,
    );
  }

  final dataStr = (obj['data'] ?? '').toString();
  final params = _parseAciDataParams(dataStr);
  final resultFlag = params['result'];
  if (resultFlag != null &&
      resultFlag.isNotEmpty &&
      int.tryParse(resultFlag) != 0) {
    return DnfRolesQueryResult(
      ok: false,
      areaId: areaId,
      roles: const [],
      retCode: resultFlag,
      message: '当前查询人数较多或该区暂不可查询，请稍后再试',
      rawPreview: rawPreview,
    );
  }

  final roleMsg = params['msg'] ?? params['_webplat_msg'] ?? '';
  if (roleMsg.isEmpty) {
    return DnfRolesQueryResult(
      ok: true,
      areaId: areaId,
      roles: const [],
      retCode: '0',
      message: '该大区下暂无 DNF 角色',
      rawPreview: rawPreview,
    );
  }

  final segments =
      roleMsg.split('|').where((s) => s.trim().isNotEmpty).toList();
  final roles = <DnfRoleInfo>[];
  final firstTokens =
      segments.isNotEmpty ? segments.first.trim().split(RegExp(r'\s+')) : [];
  final startIndex =
      firstTokens.length >= 2 && RegExp(r'^\d{4,}$').hasMatch(firstTokens.first)
          ? 0
          : 1;

  for (var idx = startIndex; idx < segments.length; idx++) {
    final parts = segments[idx].trim().split(RegExp(r'\s+'));
    if (parts.length >= 2) {
      roles.add(
        DnfRoleInfo(
          roleId: parts[0],
          roleName: _safeDecodeRoleName(parts[1]),
          roleJob: parts.length > 2 ? parts[2] : '',
          roleLevel: parts.length > 3 ? parts[3] : '',
        ),
      );
    }
  }

  return DnfRolesQueryResult(
    ok: true,
    areaId: areaId,
    roles: roles,
    retCode: '0',
    message: roles.isNotEmpty ? '成功获取 ${roles.length} 个角色' : '该大区下暂无 DNF 角色',
    rawPreview: rawPreview,
    checkparam: obj['checkparam'] is String ? obj['checkparam'] as String : null,
    md5str: obj['md5str'] is String ? obj['md5str'] as String : null,
  );
}

class DnfGameDataService {
  DnfGameDataService({
    required this.httpClient,
    required this.cookieJar,
  });

  final DirectHttpClient httpClient;
  final CookieJarStore cookieJar;
  final _rand = Random();
  List<DnfRegionGroup>? _cachedRegions;

  Future<List<DnfRegionGroup>> getServers({bool forceRefresh = false}) async {
    if (_cachedRegions != null && !forceRefresh) return _cachedRegions!;

    try {
      final res = await httpClient.fetch(
        _dnfServerSelectUtf8Url,
        method: 'GET',
        headers: const {'Referer': 'https://dnf.qq.com/'},
      );
      final regions = parseDnfServerSelectJs(res.textUtf8());
      if (regions.isNotEmpty) {
        _cachedRegions = regions;
        return regions;
      }
    } catch (_) {}

    final res = await httpClient.fetch(
      _dnfServerSelectGbkUrl,
      method: 'GET',
      headers: const {'Referer': 'https://dnf.qq.com/'},
    );
    final regions = parseDnfServerSelectJs(res.textGbkOrUtf8());
    if (regions.isNotEmpty) {
      _cachedRegions = regions;
    }
    return regions;
  }

  QcAuthCredentials? _getQcCredentials() {
    final map = cookieJar.getCookiesMapForUrl('https://dnf.qq.com/');
    final openid = map['openid'];
    final token = map['access_token'];
    if (openid != null &&
        openid.isNotEmpty &&
        token != null &&
        token.isNotEmpty) {
      return QcAuthCredentials(
        acctype: map['acctype'] ?? 'qc',
        openid: openid,
        accessToken: token,
        appid: map['appid'] ?? kDnfQqConnectAppId,
      );
    }
    return null;
  }

  Future<DnfRolesQueryResult> getRoles(String areaId) async {
    final cleanArea = areaId.trim();
    if (cleanArea.isEmpty) {
      return const DnfRolesQueryResult(
        ok: false,
        areaId: '',
        roles: [],
        message: '请先选择大区',
      );
    }

    final mergedCookies = cookieJar.getCookiesMapForUrl(_tencentAciRoleUrl);
    final qc = _getQcCredentials();
    final secret = pickGtkSecret(mergedCookies);
    final cb =
        '${DateTime.now().millisecondsSinceEpoch}${_rand.nextInt(20000)}';

    final queryParams = <String, String>{
      'game': 'dnf',
      'area': cleanArea,
      'sCloudApiName': 'ams.gameattr.role',
      'callback': cb,
    };

    String cookieHeader;
    if (qc != null) {
      queryParams.addAll({
        'needGopenid': '1',
        'isPreengage': '1',
        'sAMSTrusteeship': '1',
        'sAMSAcctype': 'qq',
        'sAMSAccessToken': qc.accessToken,
        'sAMSAppOpenId': qc.openid,
        'sAMSTargetAppId': kDnfAmsTargetQqAppId,
        'sAMSSourceAppId':
            qc.appid.isNotEmpty ? qc.appid : kDnfQqConnectAppId,
        'openid': '<sAMSGameOpenId>',
        'iUin': '<sAMSGameOpenId>',
        'uin': '<sAMSGameOpenId>',
      });
      cookieHeader = [
        'acctype=${qc.acctype}',
        'openid=${qc.openid}',
        'access_token=${qc.accessToken}',
        'appid=${qc.appid.isNotEmpty ? qc.appid : kDnfQqConnectAppId}',
      ].join('; ');
    } else {
      if (secret != null) {
        queryParams['g_tk'] = computeGtk(secret).toString();
      }
      cookieHeader = mergedCookies.entries
          .where((e) => e.value.isNotEmpty)
          .map((e) => '${e.key}=${e.value}')
          .join('; ');
    }

    final uri = Uri.parse(_tencentAciRoleUrl).replace(queryParameters: queryParams);
    try {
      final res = await httpClient.fetch(
        uri.toString(),
        method: 'GET',
        headers: {
          'Referer': 'https://dnf.qq.com/',
          if (cookieHeader.isNotEmpty) 'Cookie': cookieHeader,
        },
      );
      return parseDnfRoleResult(res.textGbkOrUtf8(), cleanArea);
    } catch (e) {
      return DnfRolesQueryResult(
        ok: false,
        areaId: cleanArea,
        roles: const [],
        message: '查询角色失败：$e',
      );
    }
  }

  Future<DnfRoleScanResult> scanServersForRoles({
    String? regionId,
    void Function(int scanned, int total)? onProgress,
  }) async {
    final regions = await getServers();
    final targets = <({
      String regionId,
      String regionName,
      String areaId,
      String areaName,
    })>[];

    for (final g in regions) {
      if (regionId != null && regionId.isNotEmpty && g.id != regionId) continue;
      for (final srv in g.servers) {
        targets.add((
          regionId: g.id,
          regionName: g.name,
          areaId: srv.id,
          areaName: srv.name,
        ));
      }
    }

    if (targets.isEmpty) {
      return const DnfRoleScanResult(
        ok: false,
        scannedCount: 0,
        found: [],
        message: '没有可扫描的区服',
      );
    }

    final found = <DnfDiscoveredAreaRoles>[];
    String? authErrorMessage;
    const concurrency = 6;
    var cursor = 0;
    var done = 0;

    Future<void> worker() async {
      while (cursor < targets.length && authErrorMessage == null) {
        final current = targets[cursor++];
        final res = await getRoles(current.areaId);
        done++;
        onProgress?.call(done, targets.length);
        if (!res.ok && res.retCode == '-1019') {
          authErrorMessage = res.message;
          return;
        }
        if (res.ok && res.roles.isNotEmpty) {
          found.add(
            DnfDiscoveredAreaRoles(
              regionId: current.regionId,
              regionName: current.regionName,
              areaId: current.areaId,
              areaName: current.areaName,
              roles: res.roles,
            ),
          );
        }
      }
    }

    await Future.wait(
      List.generate(min(concurrency, targets.length), (_) => worker()),
    );

    if (authErrorMessage != null) {
      return DnfRoleScanResult(
        ok: false,
        scannedCount: done,
        found: const [],
        message: authErrorMessage!,
      );
    }

    final totalRoles = found.fold<int>(0, (acc, item) => acc + item.roles.length);
    return DnfRoleScanResult(
      ok: true,
      scannedCount: done,
      found: found,
      message: found.isNotEmpty
          ? '扫描了 $done 个区服，在 ${found.length} 个区服中找到了共 $totalRoles 个角色'
          : '已扫描 $done 个 DNF 端游区服，当前 QQ 下未查到角色（请核对 QQ 号）',
    );
  }
}
