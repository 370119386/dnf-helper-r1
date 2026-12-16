import 'dart:io';

import '../../domain/models/run_models.dart';

class FileLogger {
  FileLogger({required this.logDirPath});

  final String logDirPath;

  File get _appLog => File('$logDirPath${Platform.pathSeparator}app.log');
  File get _latestRunLog =>
      File('$logDirPath${Platform.pathSeparator}latest-run.log');

  Future<void> _ensureDir() async {
    final dir = Directory(logDirPath);
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
  }

  Future<void> logApp(String tag, String message) async {
    try {
      await _ensureDir();
      final line = '[${DateTime.now().toIso8601String()}] [$tag] $message\n';
      await _appLog.writeAsString(line, mode: FileMode.append);
    } catch (_) {
      // Ignore file log errors
    }
  }

  Future<void> startRunLog(String header) async {
    try {
      await _ensureDir();
      await _latestRunLog.writeAsString(
        '=== $header (${DateTime.now().toIso8601String()}) ===\n',
      );
    } catch (_) {}
  }

  Future<void> appendRunEvent(RunLogEvent event) async {
    try {
      await _ensureDir();
      final stepPart = event.stepName != null ? '[${event.stepName}] ' : '';
      final line =
          '[${event.timestamp}] [${event.level.name.toUpperCase()}] $stepPart${event.message}\n';
      await _latestRunLog.writeAsString(line, mode: FileMode.append);
      await _appLog.writeAsString(line, mode: FileMode.append);
    } catch (_) {}
  }
}
