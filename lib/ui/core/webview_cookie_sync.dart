import 'dart:io';

import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import '../../data/services/cookie_jar_store.dart';

const List<String> kTencentCookieSyncUrls = [
  'https://qq.com/',
  'https://openmobile.qq.com/',
  'https://dnf.qq.com/',
  'https://graph.qq.com/',
  'https://ptlogin2.qq.com/',
  'https://xui.ptlogin2.qq.com/',
  'https://ssl.ptlogin2.qq.com/',
  'https://ams.game.qq.com/',
  'https://x6m5.ams.game.qq.com/',
  'https://comm.ams.game.qq.com/',
  'https://daoju.qq.com/',
  'https://xinyue.qq.com/',
  'https://act.xinyue.qq.com/',
  'https://dzhu.qq.com/',
];

class AccountWebView {
  AccountWebView._(this.environment, this._directory);

  static bool _sharedWebViewInUse = false;
  static bool get _usesSharedWebView =>
      Platform.isAndroid || Platform.operatingSystem == 'ohos';
  final WebViewEnvironment? environment;
  final Directory? _directory;
  bool _closed = false;

  static Future<AccountWebView> open({
    CookieJarStore? seed,
    String? targetUrl,
  }) async {
    if (_usesSharedWebView) {
      if (_sharedWebViewInUse) throw StateError('请先关闭当前网页');
      _sharedWebViewInUse = true;
    }
    Directory? directory;
    WebViewEnvironment? env;
    try {
      if (Platform.isWindows) {
        directory = await Directory.systemTemp.createTemp('dnf-webview-');
        env = await WebViewEnvironment.create(
          settings: WebViewEnvironmentSettings(userDataFolder: directory.path),
        );
      } else if (_usesSharedWebView) {
        // Mobile plugins use the app-wide native CookieManager.
        await WebStorageManager.instance().deleteAllData();
        await CookieManager.instance().deleteAllCookies();
      }
      if (seed != null) {
        await pushJarCookiesToWebView(
          seed,
          targetUrl: targetUrl,
          environment: env,
        );
      }
      return AccountWebView._(env, directory);
    } catch (_) {
      await AccountWebView._(env, directory).close();
      rethrow;
    }
  }

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    try {
      await environment?.dispose();
      final directory = _directory;
      if (directory != null &&
          directory.parent.absolute.path ==
              Directory.systemTemp.absolute.path &&
          await FileSystemEntity.type(directory.path, followLinks: false) ==
              FileSystemEntityType.directory) {
        await directory.delete(recursive: true);
      }
    } catch (_) {
      // WebView2 can briefly retain a file handle while its process exits.
    } finally {
      if (_usesSharedWebView) _sharedWebViewInUse = false;
    }
  }
}

/// Pulls cookies from the native WebView (Android WebView / Windows WebView2) into our Dart CookieJarStore.
Future<int> pullWebViewCookiesToJar(
  CookieJarStore cookieJar, {
  List<String> extraUrls = const [],
  InAppWebViewController? webViewController,
  WebViewEnvironment? environment,
}) async {
  final manager = CookieManager.instance(webViewEnvironment: environment);
  final urls = <String>{...kTencentCookieSyncUrls, ...extraUrls};
  final sevenDaysLater =
      DateTime.now().millisecondsSinceEpoch ~/ 1000 + 7 * 24 * 3600;
  var imported = 0;

  for (final urlStr in urls) {
    try {
      final webUri = WebUri(urlStr);
      final cookies = await manager.getCookies(
        url: webUri,
        webViewController: webViewController,
      );
      final host = Uri.tryParse(urlStr)?.host ?? 'qq.com';
      for (final c in cookies) {
        final name = c.name;
        final val = c.value?.toString() ?? '';
        if (name.isEmpty || val.isEmpty) continue;
        final dom = (c.domain != null && c.domain!.trim().isNotEmpty)
            ? c.domain!.trim()
            : host;
        final rawExp = c.expiresDate;
        final expSec = (rawExp != null && rawExp > 0)
            ? (rawExp > 9999999999 ? rawExp ~/ 1000 : rawExp)
            : sevenDaysLater;
        cookieJar.setCookie(
          StoredCookie(
            name: name,
            value: val,
            domain: dom,
            path: (c.path?.isNotEmpty ?? false) ? c.path! : '/',
            secure: c.isSecure == true,
            httpOnly: c.isHttpOnly == true,
            expiresAtEpochSec: expSec,
          ),
        );
        imported++;
      }
    } catch (_) {
      // Some platforms restrict querying non-visited domains; ignore safely
    }
  }

  if (imported > 0) {
    await cookieJar.save();
  }
  return imported;
}

/// Pushes stored cookies from Dart CookieJarStore into the native WebView before opening activity pages.
Future<void> pushJarCookiesToWebView(
  CookieJarStore cookieJar, {
  String? targetUrl,
  InAppWebViewController? webViewController,
  WebViewEnvironment? environment,
}) async {
  final manager = CookieManager.instance(webViewEnvironment: environment);
  final all = cookieJar.getAllCookies();
  for (final c in all) {
    try {
      final cleanHost = c.domain.replaceFirst(RegExp(r'^\.'), '');
      if (cleanHost.isEmpty) continue;
      final url = WebUri('https://$cleanHost${c.path}');
      await manager.setCookie(
        url: url,
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        isSecure: c.secure,
        isHttpOnly: c.httpOnly,
        expiresDate: c.expiresAtEpochSec != null
            ? c.expiresAtEpochSec! * 1000
            : null,
        webViewController: webViewController,
      );
    } catch (_) {}
  }

  // Also ensure target URL has QQ Connect cookies if available
  if (targetUrl != null && targetUrl.startsWith('http')) {
    final map = cookieJar.getCookiesMapForUrl(targetUrl);
    for (final key in const [
      'acctype',
      'openid',
      'access_token',
      'appid',
      'uin',
      'skey',
      'p_skey',
    ]) {
      final v = map[key];
      if (v != null && v.isNotEmpty) {
        try {
          await manager.setCookie(
            url: WebUri(targetUrl),
            name: key,
            value: v,
            path: '/',
            webViewController: webViewController,
          );
        } catch (_) {}
      }
    }
  }
}

/// Cross-platform JS UserScript injected into Sniffer WebView to capture Fetch & XHR requests
/// on BOTH Windows (WebView2) and Android (Android WebView).
const String kSnifferInterceptorJs = r'''
(function() {
  if (window.__dnfSnifferInstalled) return;
  window.__dnfSnifferInstalled = true;

  function emit(payload) {
    try {
      if (window.flutter_inappwebview && window.flutter_inappwebview.callHandler) {
        window.flutter_inappwebview.callHandler('dnfSnifferCapture', payload);
      }
    } catch (e) {}
  }

  function resolveUrl(input) {
    try {
      return new URL(input, window.location.href).href;
    } catch (e) {
      return String(input || '');
    }
  }

  function serializeBody(body) {
    if (!body) return '';
    if (typeof body === 'string') return body;
    if (body instanceof URLSearchParams) return body.toString();
    if (body instanceof FormData) {
      var parts = [];
      body.forEach(function(v, k) {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
      });
      return parts.join('&');
    }
    try { return JSON.stringify(body); } catch (e) { return ''; }
  }

  // Wrap fetch
  var origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function(input, init) {
      var reqUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      var fullUrl = resolveUrl(reqUrl);
      var method = (init && init.method) || (input && input.method) || 'GET';
      var postData = serializeBody(init && init.body);
      var headers = { Referer: window.location.href };
      if (init && init.headers) {
        try {
          if (init.headers instanceof Headers) {
            init.headers.forEach(function(v, k) { headers[k] = v; });
          } else if (typeof init.headers === 'object') {
            Object.keys(init.headers).forEach(function(k) { headers[k] = String(init.headers[k]); });
          }
        } catch (e) {}
      }
      return origFetch.apply(this, arguments).then(function(resp) {
        try {
          var clone = resp.clone();
          clone.text().then(function(txt) {
            emit({
              url: fullUrl,
              method: String(method).toUpperCase(),
              headers: headers,
              postData: postData,
              resourceType: 'Fetch',
              statusCode: resp.status,
              responsePreview: String(txt || '').slice(0, 260)
            });
          }).catch(function() {
            emit({
              url: fullUrl,
              method: String(method).toUpperCase(),
              headers: headers,
              postData: postData,
              resourceType: 'Fetch',
              statusCode: resp.status,
              responsePreview: ''
            });
          });
        } catch (e) {}
        return resp;
      });
    };
  }

  // Wrap XMLHttpRequest
  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  var origSetHeader = XMLHttpRequest.prototype.setRequestHeader;

  XMLHttpRequest.prototype.open = function(method, url) {
    this.__dnfMethod = String(method || 'GET').toUpperCase();
    this.__dnfUrl = resolveUrl(url);
    this.__dnfHeaders = { Referer: window.location.href };
    return origOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.setRequestHeader = function(k, v) {
    if (this.__dnfHeaders) {
      this.__dnfHeaders[String(k)] = String(v);
    }
    return origSetHeader.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function(body) {
    var xhr = this;
    var postData = serializeBody(body);
    this.addEventListener('loadend', function() {
      try {
        var preview = '';
        if (xhr.responseType === '' || xhr.responseType === 'text') {
          preview = String(xhr.responseText || '').slice(0, 260);
        }
        emit({
          url: xhr.__dnfUrl || '',
          method: xhr.__dnfMethod || 'GET',
          headers: xhr.__dnfHeaders || { Referer: window.location.href },
          postData: postData,
          resourceType: 'XHR',
          statusCode: xhr.status || null,
          responsePreview: preview
        });
      } catch (e) {}
    });
    return origSend.apply(this, arguments);
  };
})();
''';
