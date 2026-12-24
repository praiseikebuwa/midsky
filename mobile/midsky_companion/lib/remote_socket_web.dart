// ignore_for_file: avoid_web_libraries_in_flutter, deprecated_member_use
import 'dart:async';
import 'dart:convert';
import 'dart:html' as html;

import 'remote_socket.dart';

class WebPlatformSocket implements PlatformSocket {
  html.WebSocket? _socket;

  @override
  bool get isConnected =>
      _socket != null && _socket!.readyState == html.WebSocket.OPEN;

  @override
  Future<void> connect(
    String url, {
    required void Function(String data) onData,
    required void Function() onDone,
    required void Function(Object error) onError,
  }) async {
    final ws = html.WebSocket(url);
    final completer = Completer<void>();

    ws.onOpen.first.then((_) {
      _socket = ws;
      if (!completer.isCompleted) completer.complete();
    });

    ws.onError.first.then((_) {
      _socket = null;
      if (!completer.isCompleted) {
        completer.completeError(StateError('WebSocket connection failed'));
      }
      onError(StateError('WebSocket error'));
    });

    ws.onMessage.listen((event) {
      onData(event.data.toString());
    });

    ws.onClose.listen((_) {
      _socket = null;
      onDone();
    });

    return completer.future;
  }

  @override
  void send(String data) {
    final ws = _socket;
    if (ws == null || ws.readyState != html.WebSocket.OPEN) {
      throw StateError('Not connected');
    }
    ws.send(data);
  }

  @override
  Future<void> close() async {
    _socket?.close();
    _socket = null;
  }
}

PlatformSocket createSocket() => WebPlatformSocket();

Future<Map<String, dynamic>> postJson(
  String url,
  Map<String, dynamic> body,
) async {
  final completer = Completer<Map<String, dynamic>>();
  final req = html.HttpRequest();
  req.open('POST', url);
  req.setRequestHeader('Content-Type', 'application/json');
  req.onLoadEnd.listen((_) {
    if (completer.isCompleted) return;
    if (req.status == 0) {
      completer.complete({
        'ok': false,
        'error':
            'Cannot reach MidSky Backend ($url). Start MidSky Desktop or backend/server.js.',
      });
      return;
    }
    try {
      final decoded = jsonDecode(req.responseText ?? '{}');
      completer.complete(
        decoded is Map<String, dynamic>
            ? decoded
            : {'ok': false, 'error': 'HTTP ${req.status}'},
      );
    } catch (_) {
      completer.complete({'ok': false, 'error': 'HTTP ${req.status}'});
    }
  });
  req.onError.listen((_) {
    if (!completer.isCompleted) {
      completer.complete({
        'ok': false,
        'error':
            'Cannot reach MidSky Backend ($url). Start MidSky Desktop or backend/server.js.',
      });
    }
  });
  req.send(jsonEncode(body));
  return completer.future;
}

void openExternalUrl(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || !['http', 'https'].contains(uri.scheme)) return;
  html.window.open(uri.toString(), '_blank');
}
