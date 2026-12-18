import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import '../../../data/services/auth_service.dart';
import '../../app_controller.dart';
import '../../core/theme/app_theme.dart';
import '../../core/webview_cookie_sync.dart';

enum LoginFlowMode {
  /// QQ 一码双登（扫一次同时登录 DNF 官网 + DNF 助手）
  dualQr,

  /// 官网 QQ 互联登录 / 子域（道聚城、心悦等）Cookie 同步
  webPortal,
}

class QqLoginWebViewPage extends StatefulWidget {
  const QqLoginWebViewPage({
    super.key,
    required this.controller,
    required this.mode,
    required this.attempt,
    required this.browser,
    required this.initialUrl,
    this.title,
  });

  final AppController controller;
  final LoginFlowMode mode;
  final AccountLogin attempt;
  final AccountWebView browser;
  final String initialUrl;
  final String? title;

  static Future<String?> open(
    BuildContext context, {
    required AppController controller,
    required LoginFlowMode mode,
    bool addAccount = false,
    String? customUrl,
    String? title,
  }) async {
    final attempt = controller.beginLogin(
      addAccount: addAccount,
      webPortal: mode == LoginFlowMode.webPortal,
    );
    if (attempt == null) return '请等待当前账号操作完成后再登录';
    final url = mode == LoginFlowMode.dualQr
        ? buildDnfHelperOAuthUrl()
        : ((customUrl?.trim().isNotEmpty ?? false)
              ? customUrl!.trim()
              : kDefaultQqConnectLoginUrl);
    AccountWebView? browser;
    try {
      final opened = await AccountWebView.open();
      browser = opened;
      if (!context.mounted) return null;
      final route = MaterialPageRoute<String>(
        fullscreenDialog: true,
        builder: (_) => QqLoginWebViewPage(
          controller: controller,
          mode: mode,
          attempt: attempt,
          browser: opened,
          initialUrl: url,
          title: title,
        ),
      );
      final result = await Navigator.of(
        context,
        rootNavigator: true,
      ).push(route);
      await route.completed;
      return result;
    } catch (_) {
      return '登录窗口暂时无法打开，请重试';
    } finally {
      await browser?.close();
      controller.endLogin(attempt);
    }
  }

  @override
  State<QqLoginWebViewPage> createState() => _QqLoginWebViewPageState();
}

class _QqLoginWebViewPageState extends State<QqLoginWebViewPage> {
  InAppWebViewController? _webController;
  double _progress = 0;
  bool _exchanging = false;
  bool _qrModalTriggered = false;
  String _statusTip = '';

  static final RegExp _dualCallbackRe = RegExp(
    r'^auth://tauth\.qq\.com',
    caseSensitive: false,
  );

  @override
  void initState() {
    super.initState();
    if (widget.mode == LoginFlowMode.dualQr) {
      _statusTip = '请使用手机 QQ 扫码确认，一次扫码同时登录 DNF 官网与 DNF 助手';
    } else {
      _statusTip = '完成网页登录后，点击右上角「完成同步」即可保存 Cookie';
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
      await widget.attempt.reset();
      await pullWebViewCookiesToJar(
        widget.attempt.cookieJar,
        extraUrls: [widget.initialUrl],
        webViewController: _webController,
        environment: widget.browser.environment,
      );
      final res = await widget.controller.finishLogin(
        widget.attempt,
        fragment: frag,
      );
      _showResult(res);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _exchanging = false;
        _statusTip = '登录同步失败，请刷新二维码后重试';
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
      await widget.attempt.reset();
      final currentUrl = (await _webController?.getUrl())?.toString();
      await pullWebViewCookiesToJar(
        widget.attempt.cookieJar,
        extraUrls: [
          widget.initialUrl,
          if (currentUrl != null && currentUrl.startsWith('http')) currentUrl,
        ],
        webViewController: _webController,
        environment: widget.browser.environment,
      );
      _showResult(await widget.controller.finishLogin(widget.attempt));
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _exchanging = false;
        _statusTip = '同步失败，请完成网页登录后重试';
      });
    }
  }

  void _showResult(({bool ok, String message}) result) {
    if (!mounted) return;
    if (result.ok) {
      Navigator.of(context).pop(result.message);
    } else {
      setState(() {
        _exchanging = false;
        _statusTip = result.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final pageTitle = widget.attempt.addAccount
        ? '添加 QQ 账号'
        : widget.title ??
              (widget.mode == LoginFlowMode.dualQr ? 'QQ 一码双登' : '官网 QQ 互联登录');

    return PopScope(
      canPop: !_exchanging,
      child: Scaffold(
        appBar: AppBar(
          title: Text(pageTitle),
          leading: IconButton(
            icon: const Icon(Icons.close_rounded),
            onPressed: _exchanging ? null : () => Navigator.of(context).pop(),
          ),
          actions: [
            IconButton(
              tooltip: '刷新页面',
              icon: const Icon(Icons.refresh_rounded, size: 20),
              onPressed: _exchanging
                  ? null
                  : () {
                      final target = widget.mode == LoginFlowMode.dualQr
                          ? buildDnfHelperOAuthUrl()
                          : widget.initialUrl;
                      _webController?.loadUrl(
                        urlRequest: URLRequest(url: WebUri(target)),
                      );
                    },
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
                        : Icons.qr_code_scanner_rounded,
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
                    webViewEnvironment: widget.browser.environment,
                    initialSettings: InAppWebViewSettings(
                      javaScriptEnabled: true,
                      domStorageEnabled: true,
                      useShouldOverrideUrlLoading: !Platform.isWindows,
                      thirdPartyCookiesEnabled: true,
                      userAgent: widget.mode == LoginFlowMode.dualQr
                          ? kAndroidWebViewUa
                          : kDesktopChromeUa,
                    ),
                    onWebViewCreated: (ctrl) {
                      _webController = ctrl;
                      ctrl.loadUrl(
                        urlRequest: URLRequest(url: WebUri(widget.initialUrl)),
                      );
                    },
                    onProgressChanged: (_, p) {
                      if (mounted) setState(() => _progress = p / 100.0);
                    },
                    onLaunchingExternalUriScheme: (ctrl, req) async {
                      final target = req.uri.toString();
                      if (widget.mode == LoginFlowMode.dualQr &&
                          _dualCallbackRe.hasMatch(target)) {
                        unawaited(_handleDualOAuthCallback(target));
                      }
                      return LaunchingExternalUriSchemeResponse(cancel: true);
                    },
                    onLoadStart: (ctrl, url) {
                      final target = url?.toString() ?? '';
                      if (widget.mode == LoginFlowMode.dualQr &&
                          _dualCallbackRe.hasMatch(target)) {
                        unawaited(_handleDualOAuthCallback(target));
                      }
                    },
                    onUpdateVisitedHistory: (ctrl, url, _) {
                      final target = url?.toString() ?? '';
                      if (widget.mode == LoginFlowMode.dualQr &&
                          _dualCallbackRe.hasMatch(target)) {
                        unawaited(_handleDualOAuthCallback(target));
                      }
                    },
                    shouldOverrideUrlLoading: Platform.isWindows
                        ? null
                        : (ctrl, navAction) async {
                            final target =
                                navAction.request.url?.toString() ?? '';
                            if (target.startsWith(
                                  'http://localhost.ptlogin2.qq.com',
                                ) ||
                                target.startsWith(
                                  'https://localhost.ptlogin2.qq.com',
                                )) {
                              return NavigationActionPolicy.CANCEL;
                            }
                            if (widget.mode == LoginFlowMode.dualQr &&
                                _dualCallbackRe.hasMatch(target)) {
                              unawaited(_handleDualOAuthCallback(target));
                              return NavigationActionPolicy.CANCEL;
                            }
                            return NavigationActionPolicy.ALLOW;
                          },
                    onReceivedError: (ctrl, req, err) {
                      final target = req.url.toString();
                      if (widget.mode == LoginFlowMode.dualQr &&
                          _dualCallbackRe.hasMatch(target)) {
                        unawaited(_handleDualOAuthCallback(target));
                        return;
                      }
                      if (target.contains('localhost.ptlogin2.qq.com') ||
                          _exchanging) {
                        return;
                      }
                      if ((req.isForMainFrame ?? true) && mounted) {
                        setState(() {
                          _statusTip = '页面加载异常（${err.description}），请点击右上角刷新重试';
                        });
                      }
                    },
                    onLoadStop: (ctrl, url) async {
                      final currentUrl = url?.toString() ?? '';
                      if (widget.mode == LoginFlowMode.dualQr &&
                          _dualCallbackRe.hasMatch(currentUrl)) {
                        unawaited(_handleDualOAuthCallback(currentUrl));
                        return;
                      }
                      if (widget.mode == LoginFlowMode.webPortal &&
                          !_qrModalTriggered &&
                          currentUrl.contains(
                            'dnf.qq.com/cp/a20261102wegame',
                          )) {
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
      ),
    );
  }
}
