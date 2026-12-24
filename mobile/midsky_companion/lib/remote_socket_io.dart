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
