import 'dart:io';

import '../../domain/models/run_models.dart';

class FileLogger {
  FileLogger({required this.logDirPath});

  final String logDirPath;
  Future<void> _writes = Future.value();

  Future<void> flush() => _writes;

  File get _appLog => File('$logDirPath${Platform.pathSeparator}app.log');
  File get _latestRunLog =>
      File('$logDirPath${Platform.pathSeparator}latest-run.log');

  Future<void> _ensureDir() async {
    final dir = Directory(logDirPath);
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
  }

  Future<void> _write(Future<void> Function() operation) {
    return _writes = _writes.then((_) async {
      try {
        await operation();
      } on FileSystemException {
        // A file log is supplementary to the saved run history.
      }
    });
  }

  Future<void> clear() => _write(() async {
    for (final file in [_appLog, _latestRunLog]) {
      if (await file.exists()) await file.delete();
    }
  });

  Future<void> logApp(String tag, String message) => _write(() async {
    await _ensureDir();
    final line = '[${DateTime.now().toIso8601String()}] [$tag] $message\n';
    await _appLog.writeAsString(line, mode: FileMode.append);
  });

  Future<void> startRunLog(String header) => _write(() async {
    await _ensureDir();
    await _latestRunLog.writeAsString(
      '=== $header (${DateTime.now().toIso8601String()}) ===\n',
    );
  });

  Future<void> appendRunEvent(RunLogEvent event) => _write(() async {
    await _ensureDir();
    final stepPart = event.stepName != null ? '[${event.stepName}] ' : '';
    final line =
        '[${event.timestamp}] [${event.level.name.toUpperCase()}] $stepPart${event.message}\n';
    await _latestRunLog.writeAsString(line, mode: FileMode.append);
    await _appLog.writeAsString(line, mode: FileMode.append);
  });
}
