import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:uuid/uuid.dart';

import '../../domain/models/account_models.dart';
import 'ams_engine.dart';
import 'chronicle_engine.dart';
import 'cookie_jar_store.dart';
import 'direct_http_client.dart';
import 'file_logger.dart';
import 'gtk_utils.dart';
import 'response_parser.dart';

const String kDnfHelperAppId = '1105742785';
const String kDnfHelperVersionCode = '2104150001';
const String kDnfHelperVersionName = '4.15.0';
const String kDnfHelperPackageName = 'com.tencent.gamehelper.dnf';
const String kDnfHelperApkCertMd5 = 'f8cdcfe8b8e226916e466b454cc72d24';

const String kDefaultQqConnectLoginUrl =
    'https://dnf.qq.com/cp/a20261102wegame/index.html';

const String kAndroidWebViewUa =
    'Mozilla/5.0 (Linux; Android 13; 23113RKC6C Build/TKQ1.220829.002; wv) '
    'AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.0.0 Mobile Safari/537.36';

const String kDesktopChromeUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
    '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const List<({String label, String url})> _checkDomains = [
  (label: 'dnf.qq.com', url: 'https://dnf.qq.com/'),
  (label: 'x6m5.ams.game.qq.com', url: 'https://x6m5.ams.game.qq.com/'),
  (label: 'comm.ams.game.qq.com', url: 'https://comm.ams.game.qq.com/'),
  (label: 'daoju.qq.com', url: 'https://daoju.qq.com/'),
];

const _uuid = Uuid();
final _rand = Random();

/// Exact Tencent Android OpenSDK signature: MD5(`${packageName}_${certMd5}_${timeSec}`).
String computeOpenSdkSign(String timeSec) {
  final payload = '${kDnfHelperPackageName}_${kDnfHelperApkCertMd5}_$timeSec';
  return md5.convert(utf8.encode(payload)).toString().toLowerCase();
}

/// Build signed DNF Assistant OpenSDK OAuth QR login URL.
String buildDnfHelperOAuthUrl([int? nowMs]) {
  final timeSec = ((nowMs ?? DateTime.now().millisecondsSinceEpoch) ~/ 1000)
      .toString();
  final sign = computeOpenSdkSign(timeSec);
  final uri = Uri.https('openmobile.qq.com', '/oauth2.0/m_authorize', {
    'response_type': 'token',
    'client_id': kDnfHelperAppId,
    'redirect_uri': 'auth://tauth.qq.com/',
    'scope': 'all',
    'display': 'mobile',
    'pf': 'openmobile_android',
    'sdkp': 'a',
    'sdkv': '3.5.14.lite',
    'status_os': '13',
    'status_machine': '23113RKC6C',
    'status_version': '33',
    'cancel_display': '1',
    'switch': '1',
    'compat_v': '1',
    'style': 'qr',
    'show_download_ui': 'false',
    'sign': sign,
    'time': timeSec,
  });
  return uri.toString();
}

class OAuthTokenFragment {
  const OAuthTokenFragment({
    required this.accessToken,
    required this.expiresIn,
    required this.payToken,
    this.openid,
  });

  final String accessToken;
  final String expiresIn;
  final String payToken;
  final String? openid;
}

OAuthTokenFragment? parseAuthRedirectFragment(String urlStr) {
  if (!RegExp(
    r'^auth://tauth\.qq\.com',
    caseSensitive: false,
  ).hasMatch(urlStr)) {
    return null;
  }
  final hashIdx = urlStr.indexOf('#');
  final queryIdx = urlStr.indexOf('?');
  final raw = hashIdx >= 0
      ? urlStr.substring(hashIdx + 1)
      : (queryIdx >= 0 ? urlStr.substring(queryIdx + 1) : '');
  if (raw.isEmpty) return null;

  final params = Uri.splitQueryString(raw);
  final accessToken = params['access_token'] ?? '';
  if (accessToken.isEmpty) return null;

  return OAuthTokenFragment(
    accessToken: accessToken,
    expiresIn: params['expires_in'] ?? '7776000',
    payToken: params['pay_token'] ?? '',
    openid: params['openid'],
  );
}

String? parseQqOpenIdResponse(String rawText) {
  final start = rawText.indexOf('{');
  final end = rawText.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    final obj = jsonDecode(rawText.substring(start, end + 1));
    if (obj is Map<String, dynamic> && obj['openid'] != null) {
      final id = obj['openid'].toString().trim();
      return id.isNotEmpty ? id : null;
    }
  } catch (_) {}
  return null;
}

class CookieJarResolver implements CookieResolver {
  CookieJarResolver(this.cookieJar);
  final CookieJarStore cookieJar;

  @override
  Map<String, String> getCookiesForUrl(String url) =>
      cookieJar.getCookiesMapForUrl(url);
}

class AuthService {
  AuthService({
    required this.readAccount,
    required this.writeAccount,
    required this.cookieJar,
    required this.httpClient,
    this.logger,
  });

  final AccountProfile Function() readAccount;
  final Future<AccountProfile> Function(AccountProfile) writeAccount;
  final CookieJarStore cookieJar;
  final DirectHttpClient httpClient;
  final FileLogger? logger;
  bool _autoHydrating = false;

  QcAuthCredentials? getQcCredentials() {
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

  Future<
    ({String? nickName, String? face, ChannelAuthState state, String message})
  >
  fetchQcProfile(QcAuthCredentials qc) async {
    try {
      final cb = 'miloJsonpCb_${10000 + _rand.nextInt(90000)}';
      final uri = Uri.https('ams.game.qq.com', '/ams/userLoginSvr', {
        'callback': cb,
        'acctype': qc.acctype,
        'appid': qc.appid,
        'access_token': qc.accessToken,
        'openid': qc.openid,
        '_': DateTime.now().millisecondsSinceEpoch.toString(),
      });
      final res = await httpClient.fetch(
        uri.toString(),
        method: 'GET',
        headers: const {'Referer': 'https://dnf.qq.com/'},
      );
      final parsed = parseLooseJson(res.textUtf8());
      if (parsed == null) {
        return (
          nickName: null,
          face: null,
          state: ChannelAuthState.unknown,
          message: '官网登录态响应异常，暂无法确认',
        );
      }
      final valid = parsed['isLogin']?.toString() == '1';
      String? nickName;
      if (parsed['nickName'] is String &&
          (parsed['nickName'] as String).isNotEmpty) {
        try {
          nickName = Uri.decodeComponent(parsed['nickName'] as String);
        } catch (_) {
          nickName = parsed['nickName'] as String;
        }
      }
      final rawFace = parsed['face']?.toString();
      final face = rawFace != null && rawFace.isNotEmpty
          ? rawFace.replaceFirst(
              RegExp(r'^http://', caseSensitive: false),
              'https://',
            )
          : null;
      return (
        nickName: nickName,
        face: face,
        state: valid ? ChannelAuthState.valid : ChannelAuthState.expired,
        message: valid ? '官网与心悦登录态有效' : '官网与心悦登录态已过期，请重新扫码',
      );
    } catch (_) {
      return (
        nickName: null,
        face: null,
        state: ChannelAuthState.unknown,
        message: '网络异常，暂无法在线验证官网登录态',
      );
    }
  }

  Future<({ChannelAuthState state, String message})>
  _probeLegacyWebSession() async {
    try {
      final cb = 'miloJsonpCb_${10000 + _rand.nextInt(90000)}';
      final uri = Uri.https('ams.game.qq.com', '/ams/userLoginSvr', {
        'callback': cb,
        '_': DateTime.now().millisecondsSinceEpoch.toString(),
      });
      final res = await httpClient.fetch(
        uri.toString(),
        method: 'GET',
        headers: const {'Referer': 'https://dnf.qq.com/'},
      );
      final parsed = parseLooseJson(res.textUtf8());
      if (parsed == null) {
        return (state: ChannelAuthState.unknown, message: '官网登录态响应异常，暂无法确认');
      }
      final valid = parsed['isLogin']?.toString() == '1';
      return (
        state: valid ? ChannelAuthState.valid : ChannelAuthState.expired,
        message: valid ? '官网登录态有效' : '官网登录态已过期，请重新「QQ 一码双登」',
      );
    } catch (_) {
      return (state: ChannelAuthState.unknown, message: '网络异常，暂无法在线验证官网登录态');
    }
  }

  Future<({bool ok, AccountProfile account, String message})>
  refreshHelperSessionSilently(AccountProfile account) async {
    final helper = account.helperAuth;
    if (helper == null) {
      return (ok: false, account: account, message: '缺少 DNF 助手凭据');
    }
    final openid = (helper.openid ?? '').trim();
    final accessToken = (helper.accessToken ?? '').trim();
    if (openid.isEmpty || accessToken.isEmpty) {
      return (
        ok: false,
        account: account,
        message: '缺少 90 天 QQ 授权凭据（openid/accessToken），无法静默续期',
      );
    }

    try {
      final formBody = Uri(
        queryParameters: {
          'loginType': 'qqConnect',
          'appId': kDnfHelperAppId,
          'keyType': '1',
          'openid': openid,
          'accessToken': accessToken,
          'expiresIn': '7776000',
          'payToken': '',
          'cGameId': '1006',
          'cCurrentGameId': '1006',
          'cSystem': 'android',
          'cClientVersionCode': kDnfHelperVersionCode,
          'cClientVersionName': kDnfHelperVersionName,
          'cRand': DateTime.now().millisecondsSinceEpoch.toString(),
        },
      ).query;

      final res = await httpClient.fetch(
        'https://api.dnfhelper.qq.com/user/login',
        method: 'POST',
        headers: const {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'GameHelper/$kDnfHelperVersionName Android',
        },
        body: formBody,
      );
      final text = res.textUtf8();
      final decoded = jsonDecode(text);
      if (decoded is! Map<String, dynamic>) {
        return (ok: false, account: account, message: '静默续期响应格式异常');
      }
      final rawCode = decoded['returnCode'] ?? decoded['result'];
      final code = rawCode is num
          ? rawCode.toInt()
          : int.tryParse(rawCode?.toString() ?? '');
      final data = decoded['data'];
      if (code == 0 &&
          data is Map<String, dynamic> &&
          data['userId'] != null &&
          data['token'] != null) {
        final newUserId = data['userId'].toString().trim();
        final newToken = data['token'].toString().trim();
        if (newUserId.isEmpty || newToken.isEmpty) {
          return (ok: false, account: account, message: '静默续期未返回有效 token');
        }
        final numericUin = (data['uin']?.toString() ?? '').replaceAll(
          RegExp(r'\D'),
          '',
        );
        final expectedUin = normalizeUin(helper.uin ?? account.uin);
        final refreshedUin = normalizeUin(numericUin);
        final sameIdentity = expectedUin != null && refreshedUin != null
            ? expectedUin == refreshedUin
            : newUserId == helper.userId;
        if (!sameIdentity) {
          return (ok: false, account: account, message: '续期返回的账号与当前账号不一致');
        }
        final nextCreds = helper.copyWith(
          userId: newUserId,
          token: newToken,
          uin: numericUin.isNotEmpty ? numericUin : helper.uin,
        );
        final updated = await writeAccount(
          account.copyWith(
            helperAuth: nextCreds,
            helperIdentity: newUserId,
            lastLoginAt: DateTime.now().toIso8601String(),
          ),
        );
        await logger?.logApp(
          'HELPER_AUTH',
          'Silent refresh succeeded for userId=$newUserId',
        );
        return (ok: true, account: updated, message: 'DNF 助手已使用 90 天授权无感续期并在线');
      }
      final msg = (decoded['returnMsg'] ?? decoded['msg'] ?? '').toString();
      await logger?.logApp(
        'HELPER_AUTH',
        'Silent refresh rejected code=$code msg=$msg',
      );
      return (
        ok: false,
        account: account,
        message: '自动续期失败（code=$code${msg.isNotEmpty ? ' $msg' : ''}）',
      );
    } catch (e) {
      await logger?.logApp('HELPER_AUTH', 'Silent refresh error: $e');
      return (ok: false, account: account, message: '自动续期网络异常：$e');
    }
  }

  Future<({ChannelAuthState state, String message, AccountProfile account})>
  probeHelperAuth(
    AccountProfile account, {
    bool allowSilentRefresh = true,
  }) async {
    final helper = account.helperAuth;
    if (helper == null || !helper.isValid) {
      return (
        state: ChannelAuthState.none,
        message: 'DNF 助手未登录',
        account: account,
      );
    }
    try {
      final userId = helper.userId.trim();
      final token = helper.token.trim();
      final rawUin = (helper.uin ?? account.uin ?? '').trim();
      final uin = RegExp(r'^\d{5,15}$').hasMatch(rawUin)
          ? rawUin
          : rawUin.replaceFirst(RegExp(r'^QC:', caseSensitive: false), '');
      final subGameId = helper.cGameId.trim().isNotEmpty
          ? helper.cGameId.trim()
          : kChronicleSubGameId;
      final sRoleId = account.roleId.trim();
      final uniqueRoleId = (helper.uniqueRoleId.trim().isNotEmpty
          ? helper.uniqueRoleId.trim()
          : sRoleId);
      final dnfCookies = cookieJar.getCookiesMapForUrl('https://dnf.qq.com/');
      final appOpenid = (helper.openid?.trim().isNotEmpty ?? false)
          ? helper.openid!.trim()
          : (dnfCookies['openid'] ?? '').trim();
      final accessToken = (helper.accessToken?.trim().isNotEmpty ?? false)
          ? helper.accessToken!.trim()
          : (dnfCookies['access_token'] ?? '').trim();

      final payload = <String, String>{
        'userId': userId,
        'gameId': kChronicleGameId,
        'sPartition': account.areaId.trim(),
        'sRoleId': sRoleId,
        'game_code': 'dnf',
        'token': token,
        'uin': uin,
        'uniqueRoleId': uniqueRoleId,
        'openid': '',
        if (appOpenid.isNotEmpty) 'appOpenid': appOpenid,
        if (accessToken.isNotEmpty) 'accessToken': accessToken,
        'cGameId': subGameId,
        'cCurrentGameId': subGameId,
        'cSystem': 'android',
        'cClientVersionCode': kChronicleVersionCode,
        'cClientVersionName': kChronicleVersionName,
        'cRand': DateTime.now().millisecondsSinceEpoch.toString(),
        'tghappid': kChronicleTghAppId,
      };
      final sig = signChronicleRequest(
        'POST',
        '/yoyo/dnf/getusertasklist',
        payload,
      );
      final body = {...payload, 'sig': sig}.entries
          .map(
            (e) =>
                '${Uri.encodeQueryComponent(e.key)}=${Uri.encodeQueryComponent(e.value)}',
          )
          .join('&');
      final res = await httpClient.fetch(
        'https://dzhu.qq.com/yoyo/dnf/getusertasklist',
        method: 'POST',
        headers: {
          'Origin': 'https://dzhu.qq.com',
          'Referer': 'https://dzhu.qq.com/',
          'User-Agent': kChronicleWebViewUa,
          'Clsq-Verify': buildClsqVerifyHeader(token, uin, userId),
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: body,
      );
      final decoded = jsonDecode(res.textUtf8());
      if (decoded is Map<String, dynamic>) {
        final rawCode = decoded['returnCode'] ?? decoded['result'];
        final code = rawCode is num
            ? rawCode.toInt()
            : int.tryParse(rawCode?.toString() ?? '');
        final msg = (decoded['returnMsg'] ?? decoded['msg'] ?? '').toString();
        if (code == 0) {
          return (
            state: ChannelAuthState.valid,
            message: 'DNF 助手登录态有效',
            account: account,
          );
        }
        if (code == -30003 ||
            code == -30001 ||
            code == 10001 ||
            code == 401 ||
            RegExp(r'过期|失效|登录|token', caseSensitive: false).hasMatch(msg)) {
          if (allowSilentRefresh) {
            final refreshed = await refreshHelperSessionSilently(account);
            if (refreshed.ok) {
              final recheck = await probeHelperAuth(
                refreshed.account,
                allowSilentRefresh: false,
              );
              if (recheck.state == ChannelAuthState.valid) {
                return (
                  state: ChannelAuthState.valid,
                  message: 'DNF 助手已无感自动续期并在线',
                  account: recheck.account,
                );
              }
              return recheck;
            }
          }
          return (
            state: ChannelAuthState.expired,
            message: 'DNF 助手登录态已过期（自动续期失败），请重新扫码',
            account: account,
          );
        }
        return (
          state: ChannelAuthState.unknown,
          message: 'DNF 助手返回异常（code=$code${msg.isNotEmpty ? ' $msg' : ''}）',
          account: account,
        );
      }
      return (
        state: ChannelAuthState.unknown,
        message: 'DNF 助手响应格式异常，暂无法确认',
        account: account,
      );
    } catch (e) {
      final errStr = e.toString().toLowerCase();
      final isTimeout =
          errStr.contains('timeout') || errStr.contains('timed out');
      return (
        state: ChannelAuthState.unknown,
        message: isTimeout
            ? '连接 dzhu.qq.com 超时，请检查网络或代理/WARP 分流'
            : '网络异常，暂无法连接 dzhu.qq.com 验证助手状态',
        account: account,
      );
    }
  }

  Future<({bool ok, String detail})> _pt4HydrateDomain({
    required String daid,
    required String appid,
    required String sUrl,
  }) async {
    final ptMap = cookieJar.getCookiesForExactDomain('ptlogin2.qq.com');
    final supertoken = ptMap['supertoken'] ?? '';
    final superkey = ptMap['superkey'] ?? '';
    if (supertoken.isEmpty || superkey.isEmpty) {
      return (
        ok: false,
        detail:
            'ptlogin2 cookies=[${ptMap.keys.join(',')}] (no supertoken/superkey)',
      );
    }

    final authToken = computeHash33(supertoken);
    final query = {
      'daid': daid,
      'appid': appid,
      'auth_token': authToken.toString(),
      's_url': sUrl,
    };

    for (final base in const [
      'https://xui.ptlogin2.qq.com/ssl/pt4_auth',
      'https://ssl.ptlogin2.qq.com/pt4_auth',
    ]) {
      try {
        final uri = Uri.parse(base).replace(queryParameters: query);
        final res = await httpClient.fetch(
          uri.toString(),
          method: 'GET',
          headers: const {'Referer': 'https://xui.ptlogin2.qq.com/'},
        );
        final text = res.textUtf8();
        final match = RegExp(
          r"ptui_auth_CB\('0','(https?://[^']+)'",
        ).firstMatch(text);
        final jumpUrl = match?.group(1);
        if (jumpUrl != null && jumpUrl.isNotEmpty) {
          await httpClient.fetch(
            jumpUrl,
            method: 'GET',
            headers: const {'Referer': 'https://xui.ptlogin2.qq.com/'},
            followRedirects: true,
          );
          await cookieJar.save();
          return (ok: true, detail: '$base ok');
        }
      } catch (_) {}
    }
    return (ok: false, detail: 'pt4_auth rejected for daid=$daid');
  }

  Future<({bool ok, String message})> hydrateWebSessionFromGraphCookie({
    String? fallbackOpenid,
    String? fallbackAccessToken,
    String? fallbackAppId,
    String? fallbackExpiresIn,
  }) async {
    var graphMap = cookieJar.getCookiesMapForUrl('https://graph.qq.com/');
    var pSkey = graphMap['p_skey'] ?? '';
    var pt4Detail = '';

    if (pSkey.isEmpty) {
      final r383 = await _pt4HydrateDomain(
        daid: '383',
        appid: '716027609',
        sUrl: 'https://graph.qq.com/',
      );
      pt4Detail = r383.detail;
      graphMap = cookieJar.getCookiesMapForUrl('https://graph.qq.com/');
      pSkey = graphMap['p_skey'] ?? '';
    }

    // Also try classic daid=8 (dnf.qq.com / daoju.qq.com)
    await _pt4HydrateDomain(
      daid: '8',
      appid: '21000501',
      sUrl: 'https://dnf.qq.com/',
    );

    if (pSkey.isEmpty) {
      if (fallbackOpenid != null &&
          fallbackOpenid.isNotEmpty &&
          fallbackAccessToken != null &&
          fallbackAccessToken.isNotEmpty) {
        final appId = fallbackAppId ?? kDnfHelperAppId;
        final probe = await fetchQcProfile(
          QcAuthCredentials(
            acctype: 'qc',
            openid: fallbackOpenid,
            accessToken: fallbackAccessToken,
            appid: appId,
          ),
        );
        if (probe.state == ChannelAuthState.valid) {
          final ttl = int.tryParse(fallbackExpiresIn ?? '') ?? (7 * 24 * 3600);
          final account = readAccount();
          await cookieJar.syncQqConnectDomains(
            qc: QcAuthCredentials(
              acctype: 'qc',
              openid: fallbackOpenid,
              accessToken: fallbackAccessToken,
              appid: appId,
            ),
            numericUin: account.helperAuth?.uin ?? account.uin,
            ttlSeconds: ttl,
          );
          return (ok: true, message: '已使用 AppID $appId 直通同步 DNF 官网登录态');
        }
      }
      return (
        ok: false,
        message:
            '未找到 graph.qq.com p_skey（${pt4Detail.isNotEmpty ? pt4Detail : '无 pt4 票据'}）',
      );
    }

    const redirectUri =
        'https://milo.qq.com/comm-htdocs/login/qc_redirect.html';
    final gtk = computeGtk(pSkey);
    final formBody = Uri(
      queryParameters: {
        'response_type': 'code',
        'client_id': kDnfQqConnectAppId,
        'redirect_uri': redirectUri,
        'scope': 'get_user_info',
        'state': 'STATE',
        'switch': '',
        'from_ptlogin': '1',
        'src': '1',
        'update_auth': '1',
        'openapi': '80901010',
        'g_tk': gtk.toString(),
        'auth_time': DateTime.now().millisecondsSinceEpoch.toString(),
        'ui': _uuid.v4().toUpperCase(),
      },
    ).query;

    final authRes = await httpClient.fetch(
      'https://graph.qq.com/oauth2.0/authorize',
      method: 'POST',
      headers: const {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer':
            'https://graph.qq.com/oauth2.0/show?which=Login&display=pc&client_id=$kDnfQqConnectAppId',
        'Origin': 'https://graph.qq.com',
        'User-Agent': kDesktopChromeUa,
      },
      body: formBody,
      followRedirects: false,
    );

    final redirectLocation = authRes.headers['location'] ?? '';
    final code = Uri.tryParse(redirectLocation)?.queryParameters['code'] ?? '';
    if (code.isEmpty) {
      final snippet = redirectLocation.length > 80
          ? redirectLocation.substring(0, 80)
          : redirectLocation;
      return (ok: false, message: '静默授权官网失败：未获取到 code（$snippet）');
    }

    final exchangeUri = Uri.https('ams.game.qq.com', '/ams/userLoginSvr', {
      'a': 'qcCodeToOpenId',
      'qc_code': code,
      'appid': kDnfQqConnectAppId,
      'redirect_uri': redirectUri,
      'callback': 'cb',
    });
    final exRes = await httpClient.fetch(
      exchangeUri.toString(),
      method: 'GET',
      headers: const {'Referer': 'https://dnf.qq.com/'},
    );
    final exText = exRes.textUtf8();
    final start = exText.indexOf('{');
    final end = exText.lastIndexOf('}');
    if (start < 0 || end <= start) {
      return (ok: false, message: '换取官网 openid 失败');
    }

    final parsed = jsonDecode(exText.substring(start, end + 1));
    if (parsed is! Map<String, dynamic> ||
        parsed['iRet']?.toString() != '0' ||
        parsed['openid'] == null ||
        parsed['access_token'] == null) {
      return (
        ok: false,
        message: '换取官网 openid 失败（iRet=${parsed is Map ? parsed['iRet'] : '?'}）',
      );
    }

    final ttl =
        int.tryParse(parsed['expires_in']?.toString() ?? '') ?? (7 * 24 * 3600);
    final account = readAccount();
    await cookieJar.syncQqConnectDomains(
      qc: QcAuthCredentials(
        acctype: 'qc',
        openid: parsed['openid'].toString(),
        accessToken: parsed['access_token'].toString(),
        appid: kDnfQqConnectAppId,
      ),
      numericUin: account.helperAuth?.uin ?? account.uin,
      ttlSeconds: ttl,
    );

    return (ok: true, message: '已静默同步 DNF 官网活动登录态');
  }

  Future<String?> _fetchHelperUniqueRoleId({
    required String userId,
    required String token,
    required String uin,
    required String targetRoleId,
  }) async {
    final probes = <({String ep, Map<String, String> ex})>[
      (ep: '/game/mainroles', ex: const {}),
      (ep: '/game/allrolelistv2', ex: {'targetUserId': userId}),
    ];
    for (final p in probes) {
      try {
        final body = Uri(
          queryParameters: {
            'userId': userId,
            'token': token,
            'cGameId': '1006',
            'cCurrentGameId': '1006',
            'gameId': '1006',
            'cSystem': 'android',
            'cClientVersionCode': kDnfHelperVersionCode,
            'cClientVersionName': kDnfHelperVersionName,
            'cRand': DateTime.now().millisecondsSinceEpoch.toString(),
            if (uin.isNotEmpty) 'uin': uin,
            ...p.ex,
          },
        ).query;
        final res = await httpClient.fetch(
          'https://api.dnfhelper.qq.com${p.ep}',
          method: 'POST',
          headers: {
            'Clsq-Verify': buildClsqVerifyHeader(token, uin, userId),
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': 'GameHelper/$kDnfHelperVersionName Android',
          },
          body: body,
        );
        final decoded = jsonDecode(res.textUtf8());
        final resolved = extractUniqueRoleIdFromPayload(
          decoded,
          targetRoleId: targetRoleId,
        );
        if (resolved != null && resolved.isNotEmpty) {
          await logger?.logApp(
            'HELPER_AUTH',
            'Resolved uniqueRoleId=$resolved via ${p.ep}',
          );
          return resolved;
        }
      } catch (e) {
        await logger?.logApp('HELPER_AUTH', 'Failed ${p.ep}: $e');
      }
    }
    return null;
  }

  /// Complete DNF Assistant + Official Web dual login from an `auth://tauth.qq.com/` fragment.
  Future<({bool ok, DnfHelperCredentials? creds, String message})>
  exchangeForHelperCredentials(OAuthTokenFragment frag) async {
    var openid = frag.openid;
    if (openid == null || openid.isEmpty) {
      for (final meBase in const [
        'https://openmobile.qq.com/oauth2.0/me',
        'https://graph.qq.com/oauth2.0/me',
      ]) {
        final uri =
            '$meBase?access_token=${Uri.encodeQueryComponent(frag.accessToken)}&fmt=json';
        final meRes = await httpClient.fetch(
          uri,
          method: 'GET',
          headers: const {'Referer': 'https://openmobile.qq.com/'},
        );
        openid = parseQqOpenIdResponse(meRes.textUtf8());
        if (openid != null && openid.isNotEmpty) break;
      }
    }

    if (openid == null || openid.isEmpty) {
      return (ok: false, creds: null, message: '获取 QQ openid 失败，请重试');
    }

    final formBody = Uri(
      queryParameters: {
        'loginType': 'qqConnect',
        'appId': kDnfHelperAppId,
        'keyType': '1',
        'openid': openid,
        'accessToken': frag.accessToken,
        'expiresIn': frag.expiresIn,
        'payToken': frag.payToken,
        'cGameId': '1006',
        'cCurrentGameId': '1006',
        'cSystem': 'android',
        'cClientVersionCode': kDnfHelperVersionCode,
        'cClientVersionName': kDnfHelperVersionName,
        'cRand': DateTime.now().millisecondsSinceEpoch.toString(),
      },
    ).query;

    final loginRes = await httpClient.fetch(
      'https://api.dnfhelper.qq.com/user/login',
      method: 'POST',
      headers: const {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': 'GameHelper/$kDnfHelperVersionName Android',
      },
      body: formBody,
    );
    final loginText = loginRes.textUtf8();
    await logger?.logApp(
      'HELPER_AUTH',
      '/user/login status=${loginRes.statusCode}',
    );

    try {
      final json = jsonDecode(loginText);
      if (json is! Map<String, dynamic>) {
        return (ok: false, creds: null, message: '解析助手登录响应失败');
      }
      final data = json['data'];
      if (data is Map<String, dynamic> &&
          data['userId'] != null &&
          data['token'] != null) {
        final current = readAccount();
        final userId = data['userId'].toString();
        final token = data['token'].toString();
        final numericUin = (data['uin']?.toString() ?? '').replaceAll(
          RegExp(r'\D'),
          '',
        );
        final rawAvatar = data['avatar']?.toString() ?? '';
        final resolvedAvatar = rawAvatar.isNotEmpty
            ? rawAvatar.replaceFirst(
                RegExp(r'^http://', caseSensitive: false),
                'https://',
              )
            : (numericUin.isNotEmpty ? getQqAvatarUrl(numericUin) : null);

        var resolvedUniqueRoleId = current.helperAuth?.uniqueRoleId ?? '';
        if (resolvedUniqueRoleId.isEmpty ||
            resolvedUniqueRoleId == current.roleId) {
          final fetched = await _fetchHelperUniqueRoleId(
            userId: userId,
            token: token,
            uin: numericUin,
            targetRoleId: current.roleId,
          );
          if (fetched != null && fetched.isNotEmpty) {
            resolvedUniqueRoleId = fetched;
          }
        }
        if (resolvedUniqueRoleId.isEmpty) {
          resolvedUniqueRoleId = current.roleId;
        }

        final creds = DnfHelperCredentials(
          userId: userId,
          token: token,
          uniqueRoleId: resolvedUniqueRoleId,
          cGameId: '10014',
          uin: numericUin.isNotEmpty ? numericUin : null,
          openid: openid,
          accessToken: frag.accessToken,
        );

        await writeAccount(
          current.copyWith(
            helperAuth: creds,
            uin: numericUin.isNotEmpty ? numericUin : current.uin,
            avatarUrl: resolvedAvatar ?? current.avatarUrl,
            nickname: data['nickname']?.toString() ?? current.nickname,
            lastLoginAt: DateTime.now().toIso8601String(),
          ),
        );

        var webMsg = '';
        try {
          final hydrated = await hydrateWebSessionFromGraphCookie(
            fallbackOpenid: openid,
            fallbackAccessToken: frag.accessToken,
            fallbackAppId: kDnfHelperAppId,
            fallbackExpiresIn: frag.expiresIn,
          );
          webMsg = hydrated.ok
              ? '（${hydrated.message}）'
              : '（官网同步提示：${hydrated.message}）';
        } catch (e) {
          await logger?.logApp('HELPER_AUTH', 'Silent web hydration error: $e');
        }

        return (
          ok: true,
          creds: creds,
          message: '一码双登成功！DNF 助手 userId=$userId$webMsg',
        );
      }

      return (
        ok: false,
        creds: null,
        message:
            (json['returnMsg'] ??
                    '换取助手凭据失败（code=${json['returnCode'] ?? json['result']}）')
                .toString(),
      );
    } catch (e) {
      return (ok: false, creds: null, message: '解析助手登录响应失败：$e');
    }
  }

  Future<AuthSnapshot> getAuthSnapshot() async {
    final allCookies = cookieJar.getAllCookies();
    final domains = <AuthDomainStatus>[];
    String? detectedUin;
    var hasAnySecret = false;

    for (final item in _checkDomains) {
      final map = cookieJar.getCookiesMapForUrl(item.url);
      final uin = normalizeUin(map['p_uin'] ?? map['uin'] ?? map['pt2gguin']);
      if (uin != null && detectedUin == null) detectedUin = uin;
      final hasSkey = (map['skey']?.isNotEmpty ?? false);
      final hasPSkey = (map['p_skey']?.isNotEmpty ?? false);
      final secret = pickGtkSecret(map);
      if (secret != null) hasAnySecret = true;

      domains.add(
        AuthDomainStatus(
          domain: item.label,
          hasUin: uin != null || (map['openid']?.isNotEmpty ?? false),
          hasSkey: hasSkey || (map['access_token']?.isNotEmpty ?? false),
          hasPSkey:
              hasPSkey ||
              (map['acctype'] == 'qc' && (map['openid']?.isNotEmpty ?? false)),
          gtk: secret != null ? computeGtk(secret) : null,
        ),
      );
    }

    if (detectedUin == null) {
      for (final c in allCookies) {
        if (c.name == 'p_uin' || c.name == 'uin' || c.name == 'pt2gguin') {
          final n = normalizeUin(c.value);
          if (n != null) {
            detectedUin = n;
            break;
          }
        }
      }
    }
    if (detectedUin == null) {
      for (final c in allCookies) {
        final m = RegExp(r'^ptnick_(\d{5,15})$').firstMatch(c.name);
        if (m != null) {
          detectedUin = m.group(1);
          break;
        }
      }
    }

    var account = readAccount();
    final qc = getQcCredentials();
    ChannelAuthState webState = ChannelAuthState.none;
    String webMessage = '官网与心悦未登录';
    String? qcNick;
    String? qcFace;

    final helperProbeFuture = probeHelperAuth(account);

    if (qc != null) {
      final profile = await fetchQcProfile(qc);
      webState = profile.state;
      webMessage = profile.message;
      qcNick = profile.nickName;
      qcFace = profile.face;
    } else if (detectedUin != null && hasAnySecret) {
      final legacyProbe = await _probeLegacyWebSession();
      webState = legacyProbe.state;
      webMessage = legacyProbe.message;
    }

    final helperProbe = await helperProbeFuture;
    final helperState = helperProbe.state;
    final helperMessage = helperProbe.message;
    account = helperProbe.account;
    final loggedIn = webState == ChannelAuthState.valid;

    if (!loggedIn && !_autoHydrating) {
      final canHydrate = allCookies.any(
        (c) =>
            (c.name == 'supertoken' && c.value.isNotEmpty) ||
            (c.name == 'p_skey' &&
                c.value.isNotEmpty &&
                c.domain.contains('graph.qq.com')),
      );
      if (canHydrate) {
        _autoHydrating = true;
        try {
          final res = await hydrateWebSessionFromGraphCookie();
          if (res.ok) return await getAuthSnapshot();
        } catch (_) {
        } finally {
          _autoHydrating = false;
        }
      }
    }

    if (loggedIn) {
      if (qc != null) {
        await cookieJar.syncQqConnectDomains(
          qc: qc,
          numericUin: account.helperAuth?.uin ?? account.uin ?? detectedUin,
        );
      }
      final existingNumUin =
          (account.helperAuth?.uin != null &&
              RegExp(r'^\d{5,15}$').hasMatch(account.helperAuth!.uin!))
          ? account.helperAuth!.uin
          : ((account.uin != null &&
                    RegExp(r'^\d{5,15}$').hasMatch(account.uin!))
                ? account.uin
                : null);
      final resolvedUin = detectedUin ?? existingNumUin;
      final displayId =
          resolvedUin ??
          (qc != null
              ? 'QC:${qc.openid.length >= 8 ? qc.openid.substring(0, 8) : qc.openid}'
              : null);
      final nextNick = qcNick ?? account.nickname;
      final nextAvatar =
          qcFace ??
          (resolvedUin != null
              ? getQqAvatarUrl(resolvedUin)
              : account.avatarUrl);

      if ((displayId != null && account.uin != displayId) ||
          nextNick != account.nickname ||
          nextAvatar != account.avatarUrl ||
          account.lastLoginAt == null) {
        account = await writeAccount(
          account.copyWith(
            uin: displayId ?? account.uin,
            nickname: nextNick,
            avatarUrl: nextAvatar,
            lastLoginAt: DateTime.now().toIso8601String(),
          ),
        );
      }
    }

    final label = (account.nickname?.isNotEmpty ?? false)
        ? '${account.nickname}${detectedUin != null ? ' (QQ $detectedUin)' : ''}'
        : (detectedUin != null
              ? 'QQ $detectedUin'
              : (account.uin?.isNotEmpty ?? false
                    ? 'QQ ${account.uin}'
                    : 'QQ 账号'));

    late final String message;
    if (webState == ChannelAuthState.valid &&
        helperState == ChannelAuthState.valid) {
      message = helperMessage.contains('续期')
          ? '已在线 $label · 官网/心悦在线，$helperMessage'
          : '已在线 $label · 官网/心悦与 DNF 助手均已在线验证有效';
    } else if (webState == ChannelAuthState.expired &&
        helperState == ChannelAuthState.expired) {
      message = '官网/心悦与 DNF 助手登录态均已过期，请点击「QQ 一码双登」重新扫码';
    } else if (webState == ChannelAuthState.expired) {
      message = '官网/心悦登录态已过期，请点击「QQ 一码双登」重新扫码';
    } else if (helperState == ChannelAuthState.expired) {
      message = '官网/心悦在线，但$helperMessage';
    } else if (webState == ChannelAuthState.valid &&
        helperState == ChannelAuthState.none) {
      message = '已登录 $label（官网/心悦在线，DNF 助手未连接，建议重新一码双登）';
    } else if (webState == ChannelAuthState.valid &&
        helperState == ChannelAuthState.unknown) {
      message = '已登录 $label（官网/心悦在线；$helperMessage）';
    } else if (webState == ChannelAuthState.unknown) {
      message = '本地已有凭据，但当前网络无法在线校验登录态，请稍后点击「检测状态」';
    } else {
      message = '当前未登录，请点击「QQ 一码双登」扫码登录';
    }

    return AuthSnapshot(
      loggedIn: loggedIn,
      account: account,
      cookieCount: allCookies.length,
      domains: domains,
      checkedAt: DateTime.now().toIso8601String(),
      message: message,
      webState: webState,
      helperState: helperState,
      webMessage: webMessage,
      helperMessage: helperMessage,
    );
  }

  Future<AuthSnapshot> logout() async {
    await cookieJar.clear();
    final current = readAccount();
    await writeAccount(
      current.copyWith(
        uin: current.uin ?? current.helperAuth?.uin,
        helperIdentity: current.helperIdentity ?? current.helperAuth?.userId,
        helperAuth: null,
      ),
    );
    return getAuthSnapshot();
  }
}
