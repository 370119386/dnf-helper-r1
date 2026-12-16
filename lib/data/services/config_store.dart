import 'dart:convert';
import 'dart:io';

import '../../domain/models/account_models.dart';
import '../../domain/models/activity_models.dart';
import '../../domain/models/run_models.dart';
import 'builtin_activities.dart';

const int kDataVersion = 4;

class ConfigStore {
  ConfigStore({required this.filePath});

  final String filePath;
  late PersistedData _data;
  bool _initialized = false;

  PersistedData _createDefault() {
    final now = DateTime.now().toIso8601String();
    return PersistedData(
      version: kDataVersion,
      account: const AccountProfile(),
      settings: const AppSettings(),
      activities: createBuiltinActivities(now),
      history: const [],
    );
  }

  Future<void> init() async {
    if (_initialized) return;
    final fallback = _createDefault();
    final file = File(filePath);
    if (!await file.exists()) {
      _data = fallback;
      await _persist(_data);
      _initialized = true;
      return;
    }

    try {
      final raw = await file.readAsString();
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) {
        _data = fallback;
        _initialized = true;
        return;
      }
      final version =
          decoded['version'] is num ? (decoded['version'] as num).toInt() : 1;
      final accountJson = decoded['account'];
      final settingsJson = decoded['settings'];
      final rawActivities = decoded['activities'];
      final rawHistory = decoded['history'];

      var activities = rawActivities is List
          ? rawActivities
              .whereType<Map<String, dynamic>>()
              .map(ActivityConfig.fromJson)
              .toList()
          : fallback.activities;

      if (version < kDataVersion) {
        final builtins =
            createBuiltinActivities(DateTime.now().toIso8601String());
        final builtinIds = builtins.map((b) => b.id).toSet();
        final custom = activities
            .where((a) => !a.isTemplate && !builtinIds.contains(a.id))
            .toList();
        activities = [...builtins, ...custom];
      }

      _data = PersistedData(
        version: kDataVersion,
        account: accountJson is Map<String, dynamic>
            ? AccountProfile.fromJson(accountJson)
            : fallback.account,
        settings: settingsJson is Map<String, dynamic>
            ? AppSettings.fromJson(settingsJson)
            : fallback.settings,
        activities: activities,
        history: rawHistory is List
            ? rawHistory
                .whereType<Map<String, dynamic>>()
                .map(RunSummary.fromJson)
                .take(30)
                .toList()
            : const [],
      );
      if (version < kDataVersion) {
        await _persist(_data);
      }
    } catch (_) {
      _data = fallback;
    }
    _initialized = true;
  }

  Future<void> _persist(PersistedData next) async {
    final file = File(filePath);
    if (!await file.parent.exists()) {
      await file.parent.create(recursive: true);
    }
    await file.writeAsString(
      const JsonEncoder.withIndent('  ').convert(next.toJson()),
    );
  }

  AccountProfile getAccount() => _data.account;

  Future<AccountProfile> updateAccount(AccountProfile next) async {
    _data = PersistedData(
      version: _data.version,
      account: next,
      settings: _data.settings,
      activities: _data.activities,
      history: _data.history,
    );
    await _persist(_data);
    return _data.account;
  }

  AppSettings getSettings() => _data.settings;

  Future<AppSettings> updateSettings(AppSettings next) async {
    _data = PersistedData(
      version: _data.version,
      account: _data.account,
      settings: next,
      activities: _data.activities,
      history: _data.history,
    );
    await _persist(_data);
    return _data.settings;
  }

  List<ActivityConfig> getActivities() => List.unmodifiable(_data.activities);

  Future<List<ActivityConfig>> upsertActivity(ActivityConfig activity) async {
    final now = DateTime.now().toIso8601String();
    final normalized = activity.copyWith(
      createdAt: activity.createdAt.isEmpty ? now : activity.createdAt,
      updatedAt: now,
    );
    final list = List<ActivityConfig>.from(_data.activities);
    final idx = list.indexWhere((a) => a.id == normalized.id);
    if (idx >= 0) {
      list[idx] = normalized;
    } else {
      list.insert(0, normalized);
    }
    _data = PersistedData(
      version: _data.version,
      account: _data.account,
      settings: _data.settings,
      activities: list,
      history: _data.history,
    );
    await _persist(_data);
    return getActivities();
  }

  Future<List<ActivityConfig>> deleteActivity(String id) async {
    final list = _data.activities.where((a) => a.id != id).toList();
    _data = PersistedData(
      version: _data.version,
      account: _data.account,
      settings: _data.settings,
      activities: list,
      history: _data.history,
    );
    await _persist(_data);
    return getActivities();
  }

  Future<List<ActivityConfig>> toggleActivity(String id, bool enabled) async {
    final now = DateTime.now().toIso8601String();
    final list = _data.activities
        .map((a) => a.id == id ? a.copyWith(enabled: enabled, updatedAt: now) : a)
        .toList();
    _data = PersistedData(
      version: _data.version,
      account: _data.account,
      settings: _data.settings,
      activities: list,
      history: _data.history,
    );
    await _persist(_data);
    return getActivities();
  }

  Future<List<ActivityConfig>> importActivities(
    List<ActivityConfig> incoming,
  ) async {
    final now = DateTime.now().toIso8601String();
    final list = List<ActivityConfig>.from(_data.activities);
    for (final item in incoming) {
      if (item.id.isEmpty || item.name.isEmpty) continue;
      final sanitized = item.copyWith(
        createdAt: item.createdAt.isEmpty ? now : item.createdAt,
        updatedAt: now,
      );
      final idx = list.indexWhere((a) => a.id == sanitized.id);
      if (idx >= 0) {
        list[idx] = sanitized;
      } else {
        list.insert(0, sanitized);
      }
    }
    _data = PersistedData(
      version: _data.version,
      account: _data.account,
      settings: _data.settings,
      activities: list,
      history: _data.history,
    );
    await _persist(_data);
    return getActivities();
  }

  Future<List<ActivityConfig>> applyCloudActivities(
    List<ActivityConfig> cloudActivities,
  ) async {
    final valid = cloudActivities
        .where((a) => a.id.isNotEmpty && a.name.isNotEmpty)
        .toList();
    if (valid.isEmpty) return getActivities();

    final localEnabledById = <String, bool>{
      for (final a in _data.activities) a.id: a.enabled,
    };
    final cloudIds = <String>{};
    final merged = <ActivityConfig>[];

    for (final item in valid) {
      cloudIds.add(item.id);
      merged.add(
        localEnabledById.containsKey(item.id)
            ? item.copyWith(enabled: localEnabledById[item.id])
            : item,
      );
    }

    for (final local in _data.activities) {
      if (local.id.startsWith('captured-') && !cloudIds.contains(local.id)) {
        merged.add(local);
      }
    }

    _data = PersistedData(
      version: _data.version,
      account: _data.account,
      settings: _data.settings,
      activities: merged,
      history: _data.history,
    );
    await _persist(_data);
    return getActivities();
  }

  String exportActivitiesJson() {
    return const JsonEncoder.withIndent('  ')
        .convert(_data.activities.map((a) => a.toJson()).toList());
  }

  List<RunSummary> getHistory() => List.unmodifiable(_data.history);

  Future<List<RunSummary>> appendHistory(RunSummary summary) async {
    final nextHistory = [summary, ..._data.history].take(30).toList();
    _data = PersistedData(
      version: _data.version,
      account: _data.account,
      settings: _data.settings,
      activities: _data.activities,
      history: nextHistory,
    );
    await _persist(_data);
    return getHistory();
  }
}
