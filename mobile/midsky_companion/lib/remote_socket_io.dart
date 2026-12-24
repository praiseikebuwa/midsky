import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'remote_socket.dart';

class IoPlatformSocket implements PlatformSocket {
  WebSocket? _socket;

  @override
  bool get isConnected => _socket != null;

  @override
  Future<void> connect(
    String url, {
    required void Function(String data) onData,
    required void Function() onDone,
    required void Function(Object error) onError,
  }) async {
    final ws = await WebSocket.connect(url);
    _socket = ws;
    ws.listen(
      (raw) => onData(raw.toString()),
      onDone: () {
        _socket = null;
        onDone();
      },
      onError: (err) {
        _socket = null;
        onError(err);
      },
    );
  }

  @override
  void send(String data) {
    final ws = _socket;
    if (ws == null) throw StateError('Not connected');
    ws.add(data);
  }

  @override
  Future<void> close() async {
    await _socket?.close();
    _socket = null;
  }
}

PlatformSocket createSocket() => IoPlatformSocket();

Future<Map<String, dynamic>> postJson(
  String url,
  Map<String, dynamic> body,
) async {
  final client = HttpClient();
  try {
    final req = await client.postUrl(Uri.parse(url));
    req.headers.contentType = ContentType.json;
    req.write(jsonEncode(body));
    final res = await req.close();
    final text = await res.transform(utf8.decoder).join();
    final decoded = jsonDecode(text);
    return decoded is Map<String, dynamic> ? decoded : {'ok': false};
  } finally {
    client.close();
  }
}

void openExternalUrl(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || !['http', 'https'].contains(uri.scheme)) return;
  if (Platform.isWindows) {
    Process.run('cmd', ['/c', 'start', '', uri.toString()]);
  } else if (Platform.isMacOS) {
    Process.run('open', [uri.toString()]);
  } else if (Platform.isLinux) {
    Process.run('xdg-open', [uri.toString()]);
  }
}

Future<bool> startMicRecording() async => false;
Future<Map<String, String>?> stopMicRecording() async => null;

File _sessionFile() {
  final home = Platform.environment['USERPROFILE'] ??
      Platform.environment['HOME'] ??
      Directory.systemTemp.path;
  return File('$home${Platform.pathSeparator}.midsky_companion_session.json');
}

Future<void> saveAuthSession(Map<String, String> session) async {
  try {
    await _sessionFile().writeAsString(jsonEncode(session));
  } catch (_) {}
}

Future<Map<String, String>?> loadAuthSession() async {
  try {
    final f = _sessionFile();
    if (!await f.exists()) return null;
    final decoded = jsonDecode(await f.readAsString());
    if (decoded is Map) {
      return decoded.map((k, v) => MapEntry(k.toString(), v.toString()));
    }
  } catch (_) {}
  return null;
}

Future<void> clearAuthSession() async {
  try {
    final f = _sessionFile();
    if (await f.exists()) await f.delete();
  } catch (_) {}
}

Future<Map<String, dynamic>> postJsonWithAuth(
  String url,
  Map<String, dynamic> body,
  String token,
) async {
  final client = HttpClient();
  try {
    final req = await client.postUrl(Uri.parse(url));
    req.headers.contentType = ContentType.json;
    req.headers.set('Authorization', 'Bearer $token');
    req.write(jsonEncode(body));
    final res = await req.close();
    final text = await res.transform(utf8.decoder).join();
    final decoded = jsonDecode(text);
    return decoded is Map<String, dynamic> ? decoded : {'ok': false};
  } finally {
    client.close();
  }
}

Future<Map<String, String>?> pickLocalFile({String accept = '*/*'}) async =>
    null;

void downloadBase64File(String name, String mimeType, String base64Data) {
  try {
    final home = Platform.environment['USERPROFILE'] ??
        Platform.environment['HOME'] ??
        Directory.systemTemp.path;
    final dir = Directory('$home${Platform.pathSeparator}Downloads');
    if (!dir.existsSync()) dir.createSync(recursive: true);
    final safeName = name.replaceAll(RegExp(r'[^\w.\-]'), '_');
    File('${dir.path}${Platform.pathSeparator}$safeName')
        .writeAsBytesSync(base64Decode(base64Data));
  } catch (_) {}
}

void speakText(String text) {}

Future<List<String>> listMicrophones() async => ['Phone Built-in Mic'];
