import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

import '../data/services/activity_runner.dart';
import '../data/services/auth_service.dart';
import '../data/services/cloud_sync_service.dart';
import '../data/services/config_store.dart';
import '../data/services/cookie_jar_store.dart';
import '../data/services/direct_http_client.dart';
import '../data/services/file_logger.dart';
import '../data/services/request_analyzer.dart';
import '../data/services/server_role_service.dart';
import '../domain/models/account_models.dart';
import '../domain/models/activity_models.dart';
import '../domain/models/run_models.dart';
import 'core/webview_cookie_sync.dart';

const _uuid = Uuid();

class AppController extends ChangeNotifier {
  late final ConfigStore configStore;
  late final CookieJarStore cookieJar;
  late final DirectHttpClient httpClient;
  late final FileLogger logger;
  late final AuthService authService;
  late final DnfGameDataService gameDataService;
  late final CloudSyncService cloudSyncService;

  bool _initialized = false;
  bool get initialized => _initialized;

  String dataPath = '';
  AuthSnapshot? auth;
  List<ActivityConfig> activities = const [];
  AppSettings settings = const AppSettings();
  List<RunSummary> history = const [];

  // Execution state
  bool isRunning = false;
  int completedSteps = 0;
  int totalSteps = 0;
  String currentActivityName = '';
  final List<RunLogEvent> logs = [];
  RunSummary? latestSummary;
  CancelToken? _cancelToken;

  // Cloud hosting state
  bool cloudHostingBusy = false;
  String? cloudStatusMessage;
  final List<CapturedRequest> capturedRequests = [];

  // Server & role selection state
  List<DnfRegionGroup> regions = const [];
  bool loadingServers = false;
  String? serverError;
  List<DnfRoleInfo> roles = const [];
  bool loadingRoles = false;
  String? roleMessage;
  String? roleRawPreview;
  bool scanningServers = false;
  int scanDone = 0;
  int scanTotal = 0;
  String? scanMessage;
  List<DnfDiscoveredAreaRoles> discoveredAreas = const [];

  ThemeMode get themeMode => switch (settings.themeMode) {
        'dark' => ThemeMode.dark,
        'system' => ThemeMode.system,
        _ => ThemeMode.light,
      };

  Future<void> init() async {
    if (_initialized) return;
    final dir = await getApplicationSupportDirectory();
    final sep = Platform.pathSeparator;
    dataPath = '${dir.path}${sep}dnf-helper-data.json';

    configStore = ConfigStore(filePath: dataPath);
    cookieJar = CookieJarStore(filePath: '${dir.path}${sep}cookies.json');
    logger = FileLogger(logDirPath: '${dir.path}${sep}logs');
    await Future.wait([configStore.init(), cookieJar.load()]);

    httpClient = DirectHttpClient(cookieJar: cookieJar);
    authService = AuthService(
      configStore: configStore,
      cookieJar: cookieJar,
      httpClient: httpClient,
      logger: logger,
    );
    gameDataService = DnfGameDataService(
      httpClient: httpClient,
      cookieJar: cookieJar,
    );
    cloudSyncService = CloudSyncService();

    activities = configStore.getActivities();
    settings = configStore.getSettings();
    history = configStore.getHistory();
    if (history.isNotEmpty) {
      latestSummary = history.first;
    }

    _initialized = true;
    notifyListeners();

    // Non-blocking background checks & automatic server activity distribution
    _refreshActivitiesFromServerSilently();
    await refreshAuth();
    await loadServers();
  }

  Future<void> _refreshActivitiesFromServerSilently() async {
    final url = settings.cloudServerUrl.trim();
    if (url.isEmpty) return;
    final res = await cloudSyncService.fetchCloudActivities(
      url,
      apiKey: settings.cloudApiKey,
    );
    if (res.ok && res.activities.isNotEmpty) {
      activities = await configStore.applyCloudActivities(res.activities);
      notifyListeners();
    }
  }

  // ---- Cloud Hosting ----

  Future<({bool ok, String message})> saveCloudServerConfig({
    required String serverUrl,
    required String apiKey,
    required String iyuuToken,
  }) async {
    final cleanUrl = CloudSyncService.normalizeServerBaseUrl(serverUrl);
    final cleanKey = apiKey.trim();
    final cleanIyuu = iyuuToken.trim();
    if (cleanUrl.isEmpty || cleanKey.isEmpty) {
      return (ok: false, message: '服务器地址与 API Key 均为必填项');
    }

    await updateSettings(
      settings.copyWith(
        cloudServerUrl: cleanUrl,
        cloudApiKey: cleanKey,
        cloudIyuuToken: cleanIyuu,
      ),
    );

    final actRes = await cloudSyncService.fetchCloudActivities(
      cleanUrl,
      apiKey: cleanKey,
    );
    if (actRes.ok && actRes.activities.isNotEmpty) {
      activities = await configStore.applyCloudActivities(actRes.activities);
      cloudStatusMessage = '服务器设置已保存，并已拉取最新 ${actRes.activities.length} 项活动规则';
      notifyListeners();
      return (ok: true, message: cloudStatusMessage!);
    }

    cloudStatusMessage = '服务器设置已保存（活动规则暂用本地缓存）';
    notifyListeners();
    return (ok: true, message: cloudStatusMessage!);
  }

  Future<({bool ok, String message})> startCloudHosting({
    String? serverUrl,
    String? apiKey,
    String? iyuuToken,
  }) async {
    final cleanUrl = CloudSyncService.normalizeServerBaseUrl(
      serverUrl ?? settings.cloudServerUrl,
    );
    final cleanKey = (apiKey ?? settings.cloudApiKey).trim();
    final cleanIyuu = (iyuuToken ?? settings.cloudIyuuToken).trim();
    if (cleanUrl.isEmpty || cleanKey.isEmpty) {
      const msg = '请先点击「设置服务器」填写服务器地址与 API Key';
      cloudStatusMessage = msg;
      notifyListeners();
      return (ok: false, message: msg);
    }

    await updateSettings(
      settings.copyWith(
        cloudServerUrl: cleanUrl,
        cloudApiKey: cleanKey,
        cloudIyuuToken: cleanIyuu,
      ),
    );

    cloudHostingBusy = true;
    cloudStatusMessage = '正在在线检测本地登录态并准备同步...';
    notifyListeners();
    try {
      await refreshAuth();
      final account = configStore.getAccount();
      final cookies = cookieJar.exportCookiesJson();
      final webValid = auth?.loggedIn == true;
      final helperValid = auth?.hasHelperAuth == true;
      if (!webValid && !helperValid) {
        final msg = auth?.hasAnyExpired == true
            ? '检测到本地登录态已过期，请先重新「QQ 一码双登」后再同步到云端'
            : '请先点击上方「QQ 一码双登」登录后再启动云端托管';
        cloudStatusMessage = msg;
        return (ok: false, message: msg);
      }
      if (auth?.hasAnyExpired == true) {
        final which = auth!.isWebExpired && auth!.isHelperExpired
            ? '官网/心悦与 DNF 助手'
            : (auth!.isWebExpired ? '官网/心悦' : 'DNF 助手');
        final msg = '检测到$which登录态已过期，请先重新「QQ 一码双登」后再同步到云端';
        cloudStatusMessage = msg;
        return (ok: false, message: msg);
      }

      cloudStatusMessage = '正在上传凭据并启动云端定时托管...';
      notifyListeners();

      final actRes = await cloudSyncService.fetchCloudActivities(
        cleanUrl,
        apiKey: cleanKey,
      );
      if (actRes.ok && actRes.activities.isNotEmpty) {
        activities = await configStore.applyCloudActivities(actRes.activities);
      }
      final res = await cloudSyncService.syncHostingAccount(
        serverUrl: cleanUrl,
        apiKey: cleanKey,
        account: account,
        cookies: cookies,
        iyuuToken: cleanIyuu,
      );
      if (res.ok) {
        await updateSettings(settings.copyWith(cloudHosted: true));
      }
      cloudStatusMessage = res.message;
      return (ok: res.ok, message: res.message);
    } finally {
      cloudHostingBusy = false;
      notifyListeners();
    }
  }

  Future<({bool ok, String message})> stopCloudHosting({
    String? serverUrl,
    String? apiKey,
  }) async {
    final cleanUrl = CloudSyncService.normalizeServerBaseUrl(
      serverUrl ?? settings.cloudServerUrl,
    );
    final cleanKey = (apiKey ?? settings.cloudApiKey).trim();
    if (cleanUrl.isEmpty || cleanKey.isEmpty) {
      return (ok: false, message: '请先点击「设置服务器」填写服务器地址与 API Key');
    }
    final account = configStore.getAccount();
    final uin = (account.uin?.trim().isNotEmpty == true)
        ? account.uin!.trim()
        : (account.helperAuth?.uin?.trim() ?? '');
    if (uin.isEmpty) {
      await updateSettings(settings.copyWith(cloudHosted: false));
      const msg = '当前未登录账号，已重置本地托管状态';
      cloudStatusMessage = msg;
      notifyListeners();
      return (ok: false, message: msg);
    }

    cloudHostingBusy = true;
    notifyListeners();
    try {
      final res = await cloudSyncService.cancelHostingAccount(
        serverUrl: cleanUrl,
        apiKey: cleanKey,
        uin: uin,
      );
      if (res.ok) {
        await updateSettings(settings.copyWith(cloudHosted: false));
      }
      cloudStatusMessage = res.message;
      return res;
    } finally {
      cloudHostingBusy = false;
      notifyListeners();
    }
  }

  Future<({bool ok, String message})> triggerCloudRun({
    String? serverUrl,
    String? apiKey,
  }) async {
    final cleanUrl = CloudSyncService.normalizeServerBaseUrl(
      serverUrl ?? settings.cloudServerUrl,
    );
    final cleanKey = (apiKey ?? settings.cloudApiKey).trim();
    if (cleanUrl.isEmpty || cleanKey.isEmpty) {
      return (ok: false, message: '请先点击「设置服务器」填写服务器地址与 API Key');
    }
    final account = configStore.getAccount();
    final uin = (account.uin?.trim().isNotEmpty == true)
        ? account.uin!.trim()
        : account.helperAuth?.uin?.trim();

    cloudHostingBusy = true;
    notifyListeners();
    try {
      final res = await cloudSyncService.triggerCloudRun(
        serverUrl: cleanUrl,
        apiKey: cleanKey,
        uin: uin,
      );
      cloudStatusMessage = res.message;
      return res;
    } finally {
      cloudHostingBusy = false;
      notifyListeners();
    }
  }

  Future<void> refreshAuth() async {
    auth = await authService.getAuthSnapshot();
    notifyListeners();
  }

  Future<({bool ok, String message})> completeHelperOAuth(
    OAuthTokenFragment frag,
  ) async {
    final res = await authService.exchangeForHelperCredentials(frag);
    await refreshAuth();
    return (ok: res.ok, message: res.message);
  }

  Future<void> logout() async {
    await clearAllWebViewCookies();
    auth = await authService.logout();
    roles = const [];
    discoveredAreas = const [];
    roleMessage = null;
    notifyListeners();
  }

  Future<void> updateAccount(AccountProfile next) async {
    await configStore.updateAccount(next);
    await refreshAuth();
  }

  Future<void> updateSettings(AppSettings next) async {
    settings = await configStore.updateSettings(next);
    notifyListeners();
  }

  Future<void> toggleThemeMode() async {
    final nextMode = switch (settings.themeMode) {
      'light' => 'dark',
      'dark' => 'system',
      _ => 'light',
    };
    await updateSettings(settings.copyWith(themeMode: nextMode));
  }

  // ---- Activities ----

  Future<void> toggleActivity(String id, bool enabled) async {
    activities = await configStore.toggleActivity(id, enabled);
    notifyListeners();
  }

  Future<void> upsertActivity(ActivityConfig activity) async {
    activities = await configStore.upsertActivity(activity);
    notifyListeners();
  }

  Future<void> deleteActivity(String id) async {
    activities = await configStore.deleteActivity(id);
    notifyListeners();
  }

  String exportActivitiesJson() => configStore.exportActivitiesJson();

  Future<({bool ok, String message})> importActivitiesJson(String raw) async {
    try {
      final decoded = jsonDecode(raw);
      final list = decoded is List
          ? decoded
          : (decoded is Map<String, dynamic> && decoded['activities'] is List
              ? decoded['activities'] as List
              : null);
      if (list == null) {
        return (ok: false, message: 'JSON 格式无效：需要活动数组或包含 activities 字段的对象');
      }
      final parsed = list
          .whereType<Map<String, dynamic>>()
          .map(ActivityConfig.fromJson)
          .where((a) => a.id.isNotEmpty && a.name.isNotEmpty)
          .toList();
      if (parsed.isEmpty) {
        return (ok: false, message: '未解析到有效活动配置');
      }
      activities = await configStore.importActivities(parsed);
      notifyListeners();
      return (ok: true, message: '成功导入 ${parsed.length} 个活动');
    } catch (e) {
      return (ok: false, message: '导入解析失败：$e');
    }
  }

  // ---- Execution ----

  Future<void> runAll() async {
    if (isRunning) return;
    await _runTargets(activities);
  }

  Future<void> runSingle(String activityId) async {
    if (isRunning) return;
    final target = activities.where((a) => a.id == activityId).toList();
    if (target.isEmpty) return;
    await _runTargets([target.first.copyWith(enabled: true)]);
  }

  Future<void> _runTargets(List<ActivityConfig> targets) async {
    isRunning = true;
    completedSteps = 0;
    totalSteps = targets
        .where((a) => a.enabled)
        .fold(0, (acc, a) => acc + a.enabledStepCount);
    currentActivityName = '';
    logs.clear();
    _cancelToken = CancelToken();
    notifyListeners();

    await logger.startRunLog('DNF Helper Run');

    var helperRefreshed = false;
    try {
      final summary = await runActivitiesBatch(
        account: configStore.getAccount(),
        activities: targets,
        settings: settings,
        fetcher: httpClient.fetch,
        cookieResolver: CookieJarResolver(cookieJar),
        roleProvider: gameDataService.getRoles,
        onRefreshHelperAuth: () async {
          final refreshed = await authService.refreshHelperSessionSilently(
            configStore.getAccount(),
          );
          if (refreshed.ok) {
            helperRefreshed = true;
            return refreshed.account;
          }
          return null;
        },
        cancelToken: _cancelToken,
        onProgress: (done, total, actName) {
          completedSteps = done;
          totalSteps = total;
          currentActivityName = actName;
          notifyListeners();
        },
        onLog: (event) {
          logs.add(event);
          if (logs.length > 600) {
            logs.removeRange(0, logs.length - 600);
          }
          logger.appendRunEvent(event);
          notifyListeners();
        },
      );
      latestSummary = summary;
      history = await configStore.appendHistory(summary);
      if (summary.authExpired || helperRefreshed) {
        await refreshAuth();
      }
    } finally {
      isRunning = false;
      _cancelToken = null;
      notifyListeners();
    }
  }

  void stopRun() {
    _cancelToken?.cancel();
    notifyListeners();
  }

  void clearLogs() {
    logs.clear();
    notifyListeners();
  }

  // ---- Sniffer ----

  bool ingestRawCapture(Map<String, dynamic> payload) {
    final headers = <String, String>{};
    if (payload['headers'] is Map) {
      for (final e in (payload['headers'] as Map).entries) {
        headers[e.key.toString()] = e.value?.toString() ?? '';
      }
    }
    final captured = analyzeNetworkRequest(
      url: (payload['url'] ?? '').toString(),
      method: (payload['method'] ?? 'GET').toString(),
      headers: headers,
      postData: payload['postData']?.toString(),
      resourceType: payload['resourceType']?.toString(),
      statusCode: payload['statusCode'] is num
          ? (payload['statusCode'] as num).toInt()
          : null,
      responsePreview: (payload['responsePreview'] ?? '').toString(),
    );
    if (captured == null) return false;

    // Deduplicate identical recent captures
    final exists = capturedRequests.any((c) => c.summary == captured.summary);
    if (!exists) {
      capturedRequests.insert(0, captured);
      if (capturedRequests.length > 100) {
        capturedRequests.removeLast();
      }
      notifyListeners();
      return true;
    }
    return false;
  }

  void clearCapturedRequests() {
    capturedRequests.clear();
    notifyListeners();
  }

  Future<void> saveCapturedAsActivity({
    required String name,
    required String category,
    required String url,
    required List<CapturedRequest> selected,
  }) async {
    final now = DateTime.now().toIso8601String();
    final activity = ActivityConfig(
      id: 'captured-${_uuid.v4().substring(0, 8)}',
      name: name.trim().isEmpty ? '新采集活动' : name.trim(),
      description: '由内置活动采集器捕获生成（共 ${selected.length} 个步骤）',
      category: category,
      url: url,
      enabled: true,
      createdAt: now,
      updatedAt: now,
      steps: selected.map((c) => c.stepDraft).toList(),
    );
    await upsertActivity(activity);
  }

  Future<void> appendCapturedToActivity(
    String activityId,
    List<CapturedRequest> selected,
  ) async {
    final idx = activities.indexWhere((a) => a.id == activityId);
    if (idx < 0) return;
    final current = activities[idx];
    final next = current.copyWith(
      steps: [...current.steps, ...selected.map((c) => c.stepDraft)],
    );
    await upsertActivity(next);
  }

  // ---- Servers & Roles ----

  Future<void> loadServers({bool force = false}) async {
    loadingServers = true;
    serverError = null;
    notifyListeners();
    try {
      regions = await gameDataService.getServers(forceRefresh: force);
      if (regions.isEmpty) {
        serverError = '拉取 DNF 官方区服列表为空，请点击刷新重试';
      }
    } catch (e) {
      serverError = '拉取区服列表失败：$e';
    } finally {
      loadingServers = false;
      notifyListeners();
    }
  }

  Future<void> loadRoles(String areaId) async {
    if (areaId.isEmpty) {
      roles = const [];
      roleMessage = null;
      notifyListeners();
      return;
    }
    if (auth?.loggedIn != true) {
      roles = const [];
      roleMessage = '请先完成 QQ 一码双登后再查询角色';
      notifyListeners();
      return;
    }
    loadingRoles = true;
    roleMessage = '正在查询该大区角色...';
    roleRawPreview = null;
    notifyListeners();
    try {
      final res = await gameDataService.getRoles(areaId);
      roles = res.roles;
      roleMessage = res.message;
      roleRawPreview = res.roles.isEmpty ? res.rawPreview : null;
    } catch (e) {
      roles = const [];
      roleMessage = '查询角色失败：$e';
    } finally {
      loadingRoles = false;
      notifyListeners();
    }
  }

  Future<DnfRoleScanResult?> scanAllServers() async {
    if (auth?.loggedIn != true || scanningServers) return null;
    scanningServers = true;
    scanDone = 0;
    scanTotal = regions.fold(0, (acc, g) => acc + g.servers.length);
    scanMessage = '正在扫描全部 $scanTotal 个 DNF 端游区服...';
    discoveredAreas = const [];
    notifyListeners();
    try {
      final res = await gameDataService.scanServersForRoles(
        onProgress: (done, total) {
          scanDone = done;
          scanTotal = total;
          notifyListeners();
        },
      );
      scanMessage = res.message;
      discoveredAreas = res.found;
      return res;
    } catch (e) {
      scanMessage = '扫描失败：$e';
      return null;
    } finally {
      scanningServers = false;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    if (_initialized) {
      httpClient.close();
      cloudSyncService.close();
    }
    super.dispose();
  }
}
