import 'dart:convert';
import 'dart:io';

import '../../domain/models/account_models.dart';

class StoredCookie {
  const StoredCookie({
    required this.name,
    required this.value,
    required this.domain,
    this.path = '/',
    this.secure = false,
    this.httpOnly = false,
    this.expiresAtEpochSec,
  });

  final String name;
  final String value;
  final String domain; // e.g. ".qq.com" or "dnf.qq.com"
  final String path;
  final bool secure;
  final bool httpOnly;
  final int? expiresAtEpochSec;

  bool get isExpired {
    if (expiresAtEpochSec == null) return false;
    final nowSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
    return nowSec > expiresAtEpochSec!;
  }

  String get key => '${domain.toLowerCase()}|$path|$name';

  bool matchesHost(String host) {
    final target = host.toLowerCase();
    final dom = domain.toLowerCase();
    if (dom.startsWith('.')) {
      final bare = dom.substring(1);
      return target == bare || target.endsWith(dom);
    }
    return target == dom || target.endsWith('.$dom');
  }

  Map<String, dynamic> toJson() => {
        'name': name,
        'value': value,
        'domain': domain,
        'path': path,
        'secure': secure,
        'httpOnly': httpOnly,
        if (expiresAtEpochSec != null) 'expiresAtEpochSec': expiresAtEpochSec,
      };

  factory StoredCookie.fromJson(Map<String, dynamic> json) => StoredCookie(
        name: (json['name'] ?? '').toString(),
        value: (json['value'] ?? '').toString(),
        domain: (json['domain'] ?? '').toString(),
        path: (json['path'] ?? '/').toString(),
        secure: json['secure'] == true,
        httpOnly: json['httpOnly'] == true,
        expiresAtEpochSec: json['expiresAtEpochSec'] is num
            ? (json['expiresAtEpochSec'] as num).toInt()
            : null,
      );
}

/// Persistent local cookie jar stored strictly on device.
class CookieJarStore {
  CookieJarStore({this.filePath});

  final String? filePath;
  final Map<String, StoredCookie> _cookies = {};
  Future<void> _writes = Future.value();

  Future<void> load() async {
    final path = filePath;
    if (path == null) return;
    final file = File(path);
    if (!await file.exists()) return;
    try {
      final raw = await file.readAsString();
      final decoded = jsonDecode(raw);
      if (decoded is List) {
        _cookies.clear();
        for (final item in decoded.whereType<Map<String, dynamic>>()) {
          final c = StoredCookie.fromJson(item);
          if (c.name.isNotEmpty && c.domain.isNotEmpty && !c.isExpired) {
            _cookies[c.key] = c;
          }
        }
      }
    } catch (_) {
      // Ignore corrupt cookie file
    }
  }

  Future<void> save() async {
    final path = filePath;
    if (path == null) return;
    final file = File(path);
    final body = const JsonEncoder.withIndent('  ').convert(exportCookiesJson());
    final write = _writes.then((_) async {
      await file.parent.create(recursive: true);
      final temp = File('$path.tmp');
      await temp.writeAsString(body, flush: true);
      await temp.rename(path);
    });
    _writes = write.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    await write;
  }

  Future<void> replaceCookies(Iterable<StoredCookie> cookies) async {
    final previous = getAllCookies();
    _cookies.clear();
    setCookies(cookies);
    try {
      await save();
    } catch (_) {
      _cookies.clear();
      setCookies(previous);
      rethrow;
    }
  }

  int get count => _cookies.values.where((c) => !c.isExpired).length;

  List<StoredCookie> getAllCookies() =>
      _cookies.values.where((c) => !c.isExpired).toList(growable: false);

  List<Map<String, dynamic>> exportCookiesJson() =>
      getAllCookies().map((c) => c.toJson()).toList(growable: false);

  void setCookie(StoredCookie cookie) {
    if (cookie.name.isEmpty || cookie.domain.isEmpty) return;
    if (cookie.value.isEmpty) {
      _cookies.remove(cookie.key);
    } else {
      _cookies[cookie.key] = cookie;
    }
  }

  void setCookies(Iterable<StoredCookie> cookies) {
    for (final c in cookies) {
      setCookie(c);
    }
  }

  /// Capture `Set-Cookie` headers from an HTTP response into the jar.
  void absorbSetCookies(Uri requestUri, List<Cookie> responseCookies) {
    final sevenDaysLater =
        DateTime.now().millisecondsSinceEpoch ~/ 1000 + 7 * 24 * 3600;
    for (final c in responseCookies) {
      final rawDomain = (c.domain?.trim().isNotEmpty ?? false)
          ? c.domain!.trim()
          : requestUri.host;
      final exp = c.expires != null
          ? c.expires!.millisecondsSinceEpoch ~/ 1000
          : (c.maxAge != null
              ? DateTime.now().millisecondsSinceEpoch ~/ 1000 + c.maxAge!
              : sevenDaysLater);
      if (c.value.isEmpty || (c.maxAge != null && c.maxAge! <= 0)) {
        _cookies.remove('${rawDomain.toLowerCase()}|${c.path ?? '/'}|${c.name}');
        continue;
      }
      setCookie(
        StoredCookie(
          name: c.name,
          value: c.value,
          domain: rawDomain,
          path: c.path?.isNotEmpty == true ? c.path! : '/',
          secure: c.secure,
          httpOnly: c.httpOnly,
          expiresAtEpochSec: exp,
        ),
      );
    }
  }

  Map<String, String> getCookiesMapForUrl(String targetUrl) {
    final uri = Uri.tryParse(targetUrl);
    final targetHost = uri?.host.toLowerCase() ?? 'dnf.qq.com';
    final valid = _cookies.values.where((c) => !c.isExpired).toList();

    final map = <String, String>{};
    // 1. Broad qq.com cookies first (lowest priority)
    for (final c in valid) {
      if (c.domain.toLowerCase().endsWith('qq.com') &&
          !c.matchesHost('dnf.qq.com') &&
          !c.matchesHost(targetHost)) {
        if (c.domain.toLowerCase() == '.qq.com' ||
            c.domain.toLowerCase() == 'qq.com') {
          map[c.name] = c.value;
        }
      }
    }
    // 2. dnf.qq.com cookies (mirrors Electron getCookiesMapForUrl)
    for (final c in valid) {
      if (c.matchesHost('dnf.qq.com')) {
        map[c.name] = c.value;
      }
    }
    // 3. Target host cookies (highest priority; more specific domain wins)
    final matchedTarget = valid.where((c) => c.matchesHost(targetHost)).toList()
      ..sort((a, b) => a.domain.length.compareTo(b.domain.length));
    for (final c in matchedTarget) {
      map[c.name] = c.value;
    }
    return map;
  }

  Map<String, String> getCookiesForExactDomain(String domainKeyword) {
    final lower = domainKeyword.toLowerCase();
    final map = <String, String>{};
    for (final c in _cookies.values) {
      if (c.isExpired) continue;
      if (c.domain.toLowerCase().contains(lower)) {
        map[c.name] = c.value;
      }
    }
    return map;
  }

  /// Mirror QQ Connect credentials onto `.dnf.qq.com`, `.game.qq.com`, `.dzhu.qq.com`.
  Future<void> syncQqConnectDomains({
    required QcAuthCredentials qc,
    String? numericUin,
    int ttlSeconds = 7 * 24 * 3600,
  }) async {
    final exp = DateTime.now().millisecondsSinceEpoch ~/ 1000 +
        ttlSeconds.clamp(7 * 24 * 3600, 30 * 24 * 3600);

    final basePairs = <String, String>{
      'acctype': qc.acctype,
      'openid': qc.openid,
      'access_token': qc.accessToken,
      'appid': qc.appid,
    };

    for (final domain in const ['.dnf.qq.com', '.game.qq.com']) {
      for (final entry in basePairs.entries) {
        setCookie(
          StoredCookie(
            name: entry.key,
            value: entry.value,
            domain: domain,
            secure: true,
            expiresAtEpochSec: exp,
          ),
        );
      }
    }

    final cleanUin = (numericUin ?? '').replaceAll(RegExp(r'\D'), '');
    final dzhuPairs = <String, String>{
      'acctype': qc.acctype,
      'openid': qc.openid,
      'openId': qc.openid,
      'appOpenid': qc.openid,
      'appOpenId': qc.openid,
      'access_token': qc.accessToken,
      'accessToken': qc.accessToken,
      'appid': qc.appid,
      'appId': qc.appid,
      if (cleanUin.isNotEmpty) 'uin': 'o0$cleanUin',
    };
    for (final entry in dzhuPairs.entries) {
      setCookie(
        StoredCookie(
          name: entry.key,
          value: entry.value,
          domain: '.dzhu.qq.com',
          secure: true,
          expiresAtEpochSec: exp,
        ),
      );
    }
    await save();
  }

  Future<void> clear() => replaceCookies(const []);
}
