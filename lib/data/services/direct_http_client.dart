import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:charset/charset.dart';

import 'cookie_jar_store.dart';

class HttpResponseData {
  const HttpResponseData({
    required this.statusCode,
    required this.bytes,
    required this.headers,
  });

  final int statusCode;
  final Uint8List bytes;
  final Map<String, String> headers;

  String textUtf8() => utf8.decode(bytes, allowMalformed: true);

  String textGbkOrUtf8() {
    try {
      return gbk.decode(bytes);
    } catch (_) {
      return utf8.decode(bytes, allowMalformed: true);
    }
  }
}

typedef FetcherFn = Future<HttpResponseData> Function(
  String url, {
  required String method,
  required Map<String, String> headers,
  String? body,
  bool followRedirects,
});

/// Direct-connection HTTP client mirroring Electron's Node HTTPS + direct proxy bypass.
class DirectHttpClient {
  DirectHttpClient({required this.cookieJar}) {
    _client = HttpClient()
      ..connectionTimeout = const Duration(seconds: 20)
      ..idleTimeout = const Duration(seconds: 15)
      ..autoUncompress = true
      ..findProxy = (_) => 'DIRECT';
  }

  final CookieJarStore cookieJar;
  late final HttpClient _client;

  static final RegExp _asciiValRe = RegExp(r'^[\x20-\x7e]*$');
  static final RegExp _cookieNameRe = RegExp(r"^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$");

  String buildCookieHeaderForUrl(String url) {
    final merged = cookieJar.getCookiesMapForUrl(url);
    return merged.entries
        .where(
          (e) =>
              e.value.isNotEmpty &&
              _cookieNameRe.hasMatch(e.key) &&
              _asciiValRe.hasMatch(e.value),
        )
        .map((e) => '${e.key}=${e.value}')
        .join('; ');
  }

  Future<HttpResponseData> fetch(
    String url, {
    required String method,
    required Map<String, String> headers,
    String? body,
    bool followRedirects = true,
    int maxRedirects = 4,
  }) async {
    var currentUrl = url;
    var currentMethod = method.toUpperCase();
    var currentBody = body;

    for (var hop = 0; hop <= maxRedirects; hop++) {
      final uri = Uri.parse(currentUrl);
      final req = await _client.openUrl(currentMethod, uri);
      req.followRedirects = false;

      var hasExplicitCookie = false;
      for (final entry in headers.entries) {
        if (!_asciiValRe.hasMatch(entry.value)) continue;
        if (entry.key.toLowerCase() == 'cookie') {
          hasExplicitCookie = true;
        }
        req.headers.set(entry.key, entry.value);
      }

      if (!hasExplicitCookie) {
        final cookieHeader = buildCookieHeaderForUrl(currentUrl);
        if (cookieHeader.isNotEmpty) {
          req.headers.set('Cookie', cookieHeader);
        }
      }

      final hasBody = currentBody != null &&
          currentMethod != 'GET' &&
          currentMethod != 'HEAD';
      if (hasBody) {
        final encoded = utf8.encode(currentBody);
        req.headers.contentLength = encoded.length;
        req.add(encoded);
      }

      final res = await req.close().timeout(const Duration(seconds: 20));
      if (res.cookies.isNotEmpty) {
        cookieJar.absorbSetCookies(uri, res.cookies);
      }

      final resHeaders = <String, String>{};
      res.headers.forEach((name, values) {
        resHeaders[name.toLowerCase()] = values.join(', ');
      });

      final status = res.statusCode;
      final loc = resHeaders['location'];
      if (followRedirects &&
          loc != null &&
          loc.isNotEmpty &&
          status >= 300 &&
          status < 400 &&
          hop < maxRedirects) {
        await res.drain<void>();
        currentUrl = uri.resolve(loc).toString();
        currentMethod = 'GET';
        currentBody = null;
        continue;
      }

      final builder = BytesBuilder(copy: false);
      await for (final chunk in res) {
        builder.add(chunk);
      }
      return HttpResponseData(
        statusCode: status,
        bytes: builder.takeBytes(),
        headers: resHeaders,
      );
    }

    throw HttpException('重定向次数过多: $url');
  }

  void close() {
    _client.close(force: true);
  }
}
