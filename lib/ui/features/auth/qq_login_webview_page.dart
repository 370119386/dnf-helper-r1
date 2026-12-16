import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../data/services/auth_service.dart';
import '../../app_controller.dart';
import '../../core/theme/app_theme.dart';
import '../../core/webview_cookie_sync.dart';

enum LoginFlowMode {
  /// QQ 一码双登（扫一次/一次授权同时登录 DNF 官网 + DNF 助手）
  dualQr,

  /// 官网 QQ 互联登录 / 子域（道聚城、心悦等）Cookie 同步
  webPortal,
}

const _kQqAppSchemes = ['wtloginmqq://', 'mqq://', 'mqqapi://', 'tim://'];

class QqLoginWebViewPage extends StatefulWidget {
  const QqLoginWebViewPage({
    super.key,
    required this.controller,
    required this.mode,
    this.customUrl,
    this.title,
  });

  final AppController controller;
  final LoginFlowMode mode;
  final String? customUrl;
  final String? title;

  static Future<String?> open(
    BuildContext context, {
    required AppController controller,
    required LoginFlowMode mode,
    String? customUrl,
    String? title,
  }) {
    return Navigator.of(context).push<String>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => QqLoginWebViewPage(
          controller: controller,
          mode: mode,
          customUrl: customUrl,
          title: title,
        ),
      ),
    );
  }

  @override
  State<QqLoginWebViewPage> createState() => _QqLoginWebViewPageState();
}

class _QqLoginWebViewPageState extends State<QqLoginWebViewPage> {
  InAppWebViewController? _webController;
  double _progress = 0;
  bool _exchanging = false;
  bool _qrModalTriggered = false;
  late bool _useQrMode;
  String _statusTip = '';
  late String _initialUrl;

  bool get _isAndroid => defaultTargetPlatform == TargetPlatform.android;

  @override
  void initState() {
    super.initState();
    // Android 默认进入手机快捷/账密授权页（可拉起手Q或直接输入）；桌面端默认扫码
    _useQrMode = !_isAndroid;
    if (widget.mode == LoginFlowMode.dualQr) {
      _initialUrl = buildDnfHelperOAuthUrl(null, _useQrMode);
      _statusTip = _dualModeTip();
    } else {
      _initialUrl = (widget.customUrl?.trim().isNotEmpty ?? false)
          ? widget.customUrl!.trim()
          : kDefaultQqConnectLoginUrl;
      _statusTip = '完成网页登录后，点击右上角「完成同步」即可保存 Cookie';
    }
    _prepareWebViewCookies();
  }

  String _dualModeTip() {
    if (_useQrMode) {
      return '请使用手机 QQ 扫码确认（右上角可随时切换账号密码/快捷登录）';
    }
    return '可直接拉起本机手机 QQ 快捷登录或输入账号密码（右上角可切二维码）';
  }

  Future<void> _toggleQrMode() async {
    if (widget.mode != LoginFlowMode.dualQr || _exchanging) return;
    final nextQr = !_useQrMode;
    final nextUrl = buildDnfHelperOAuthUrl(null, nextQr);
    setState(() {
      _useQrMode = nextQr;
      _initialUrl = nextUrl;
      _statusTip = _dualModeTip();
    });
    await _webController?.setSettings(
      settings: InAppWebViewSettings(
        userAgent: nextQr ? kAndroidWebViewUa : kAndroidMobileChromeUa,
      ),
    );
    await _webController?.loadUrl(
      urlRequest: URLRequest(url: WebUri(nextUrl)),
    );
  }

  Future<void> _prepareWebViewCookies() async {
    if (widget.mode == LoginFlowMode.webPortal) {
      await pushJarCookiesToWebView(
        widget.controller.cookieJar,
        targetUrl: _initialUrl,
      );
    }
  }

  Future<void> _tryLaunchExternalQqApp(String rawUrl) async {
    try {
      final uri = Uri.parse(rawUrl);
      final launched = await launchUrl(
        uri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('未检测到手机 QQ，请直接使用当前页的账号密码登录或切换二维码'),
          ),
        );
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('无法拉起手机 QQ，请使用账号密码登录或切换二维码'),
        ),
      );
    }
  }

  Future<void> _handleDualOAuthCallback(String urlStr) async {
    if (_exchanging) return;
    final frag = parseAuthRedirectFragment(urlStr);
    if (frag == null) return;

    setState(() {
      _exchanging = true;
      _statusTip = '已捕获授权票据，正在同步 DNF 助手与官网登录态...';
    });

    try {
      await pullWebViewCookiesToJar(
        widget.controller.cookieJar,
        extraUrls: [_initialUrl],
      );
      final res = await widget.controller.completeHelperOAuth(frag);
      if (!mounted) return;
      Navigator.of(context).pop(res.message);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _exchanging = false;
        _statusTip = '登录换票失败：$e';
      });
    }
  }

  Future<void> _finishWebPortalSync() async {
    if (_exchanging) return;
    setState(() {
      _exchanging = true;
      _statusTip = '正在同步浏览器 Cookie 到本地安全存储...';
    });
    try {
      final currentUrl = (await _webController?.getUrl())?.toString();
      await pullWebViewCookiesToJar(
        widget.controller.cookieJar,
        extraUrls: [
          _initialUrl,
          if (currentUrl != null && currentUrl.startsWith('http')) currentUrl,
        ],
      );
      await widget.controller.refreshAuth();
      if (!mounted) return;
      Navigator.of(context).pop(
        widget.controller.auth?.loggedIn == true
            ? '登录态同步成功！'
            : '已同步当前页面 Cookie（如未登录请重新进入）',
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _exchanging = false;
        _statusTip = '同步失败：$e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final pageTitle = widget.title ??
        (widget.mode == LoginFlowMode.dualQr
            ? 'QQ 双端授权登录'
            : '官网 QQ 互联登录');

    return Scaffold(
      appBar: AppBar(
        title: Text(pageTitle),
        leading: IconButton(
          icon: const Icon(Icons.close_rounded),
          onPressed: () => Navigator.of(context).pop(),
        ),
        actions: [
          if (widget.mode == LoginFlowMode.dualQr)
            Padding(
              padding: const EdgeInsets.only(right: 4),
              child: TextButton.icon(
                onPressed: _exchanging ? null : _toggleQrMode,
                icon: Icon(
                  _useQrMode
                      ? Icons.password_rounded
                      : Icons.qr_code_2_rounded,
                  size: 17,
                ),
                label: Text(_useQrMode ? '切账密/快捷' : '切二维码'),
              ),
            ),
          IconButton(
            tooltip: '刷新页面',
            icon: const Icon(Icons.refresh_rounded, size: 20),
            onPressed: () => _webController?.reload(),
          ),
          if (widget.mode == LoginFlowMode.webPortal)
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: FilledButton.icon(
                onPressed: _exchanging ? null : _finishWebPortalSync,
                icon: const Icon(Icons.check_rounded, size: 17),
                label: const Text('完成同步'),
              ),
            ),
        ],
      ),
      body: Column(
        children: [
          if (_progress > 0 && _progress < 1)
            LinearProgressIndicator(
              value: _progress,
              minHeight: 2.5,
              color: c.accent,
              backgroundColor: c.border,
            ),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            decoration: BoxDecoration(
              color: c.surface,
              border: Border(bottom: BorderSide(color: c.border)),
            ),
            child: Row(
              children: [
                Icon(
                  _exchanging
                      ? Icons.sync_rounded
                      : Icons.verified_user_outlined,
                  size: 16,
                  color: c.accent,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    _statusTip,
                    style: TextStyle(fontSize: 12.5, color: c.textSecondary),
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: Stack(
              children: [
                InAppWebView(
                  initialUrlRequest: URLRequest(url: WebUri(_initialUrl)),
                  initialSettings: InAppWebViewSettings(
                    javaScriptEnabled: true,
                    domStorageEnabled: true,
                    useShouldOverrideUrlLoading: true,
                    thirdPartyCookiesEnabled: true,
                    userAgent: widget.mode == LoginFlowMode.dualQr
                        ? (_useQrMode
                            ? kAndroidWebViewUa
                            : kAndroidMobileChromeUa)
                        : kDesktopChromeUa,
                  ),
                  onWebViewCreated: (ctrl) {
                    _webController = ctrl;
                  },
                  onProgressChanged: (_, p) {
                    if (mounted) setState(() => _progress = p / 100.0);
                  },
                  shouldOverrideUrlLoading: (ctrl, navAction) async {
                    final target = navAction.request.url?.toString() ?? '';
                    if (target.startsWith('http://localhost.ptlogin2.qq.com') ||
                        target.startsWith('https://localhost.ptlogin2.qq.com')) {
                      return NavigationActionPolicy.CANCEL;
                    }
                    if (widget.mode == LoginFlowMode.dualQr &&
                        RegExp(r'^auth://tauth\.qq\.com', caseSensitive: false)
                            .hasMatch(target)) {
                      unawaited(_handleDualOAuthCallback(target));
                      return NavigationActionPolicy.CANCEL;
                    }
                    final lower = target.toLowerCase();
                    if (_kQqAppSchemes.any(lower.startsWith)) {
                      unawaited(_tryLaunchExternalQqApp(target));
                      return NavigationActionPolicy.CANCEL;
                    }
                    return NavigationActionPolicy.ALLOW;
                  },
                  onReceivedError: (ctrl, req, err) {
                    final target = req.url.toString();
                    if (widget.mode == LoginFlowMode.dualQr &&
                        RegExp(r'^auth://tauth\.qq\.com', caseSensitive: false)
                            .hasMatch(target)) {
                      unawaited(_handleDualOAuthCallback(target));
                    }
                  },
                  onLoadStop: (ctrl, url) async {
                    final currentUrl = url?.toString() ?? '';
                    if (widget.mode == LoginFlowMode.webPortal &&
                        !_qrModalTriggered &&
                        currentUrl.contains('dnf.qq.com/cp/a20261102wegame')) {
                      _qrModalTriggered = true;
                      await Future<void>.delayed(
                        const Duration(milliseconds: 800),
                      );
                      await ctrl.evaluateJavascript(
                        source: '''
                        (function(){
                          try {
                            if (window.Milo && typeof window.Milo.loginByQQConnect === 'function') {
                              window.Milo.loginByQQConnect({
                                appId: '101491592',
                                scope: 'get_user_info',
                                state: 'STATE',
                                redirectUri: 'https://milo.qq.com/comm-htdocs/login/qc_redirect.html',
                                sUrl: ''
                              });
                            } else if (window.ACT && window.ACT.fun && typeof window.ACT.fun.doLogin === 'function') {
                              window.ACT.fun.doLogin();
                            }
                          } catch(e){}
                        })();
                      ''',
                      );
                    }
                  },
                ),
                if (_exchanging)
                  Container(
                    color: Colors.black54,
                    child: Center(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 24,
                          vertical: 20,
                        ),
                        decoration: BoxDecoration(
                          color: c.surface,
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            CircularProgressIndicator(color: c.accent),
                            const SizedBox(height: 14),
                            Text(
                              _statusTip,
                              style: TextStyle(
                                fontSize: 13,
                                color: c.textPrimary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
