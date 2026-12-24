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

Future<Map<String, String>?> pickLocalFile({String accept = '*/*'}) {
  final completer = Completer<Map<String, String>?>();
  final input = html.FileUploadInputElement()..accept = accept;
  input.onChange.listen((_) {
    final files = input.files;
    if (files == null || files.isEmpty) {
      if (!completer.isCompleted) completer.complete(null);
      return;
    }
    final file = files.first;
    final reader = html.FileReader();
    reader.onLoadEnd.listen((_) {
      final result = reader.result;
      if (result is String && result.contains(',')) {
        final b64 = result.split(',').last;
        if (!completer.isCompleted) {
          completer.complete({
            'name': file.name,
            'mimeType': file.type.isNotEmpty ? file.type : 'application/octet-stream',
            'base64': b64,
          });
        }
      } else {
        if (!completer.isCompleted) completer.complete(null);
      }
    });
    reader.readAsDataUrl(file);
  });
  input.click();
  return completer.future;
}

void openExternalUrl(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || !['http', 'https'].contains(uri.scheme)) return;
  html.window.open(uri.toString(), '_blank');
}

void downloadBase64File(String name, String mimeType, String base64Data) {
  final safeMime = mimeType.isNotEmpty ? mimeType : 'application/octet-stream';
  final anchor = html.AnchorElement(
    href: 'data:$safeMime;base64,$base64Data',
  )
    ..setAttribute('download', name)
    ..style.display = 'none';
  html.document.body?.append(anchor);
  anchor.click();
  anchor.remove();
}

void speakText(String text) {
  if (text.trim().isEmpty) return;
  try {
    final synth = html.window.speechSynthesis;
    synth?.cancel();
    synth?.speak(html.SpeechSynthesisUtterance(text));
  } catch (_) {}
}

Future<List<String>> listMicrophones() async {
  try {
    final devices = html.window.navigator.mediaDevices;
    if (devices == null) return ['Phone Built-in Mic'];
    final list = await devices.enumerateDevices();
    final mics = <String>[];
    for (final d in list) {
      if (d is html.MediaDeviceInfo && d.kind == 'audioinput') {
        final label = (d.label ?? '').trim();
        mics.add(label.isNotEmpty ? label : 'Microphone ${mics.length + 1}');
      }
    }
    return mics.isNotEmpty ? mics : ['Phone Built-in Mic'];
  } catch (_) {
    return ['Phone Built-in Mic'];
  }
}

html.MediaRecorder? _recorder;
html.MediaStream? _micStream;
final List<html.Blob> _audioChunks = [];

Future<bool> startMicRecording() async {
  try {
    final devices = html.window.navigator.mediaDevices;
    if (devices == null) return false;
    _micStream = await devices.getUserMedia({'audio': true});
    _audioChunks.clear();
    _recorder = html.MediaRecorder(_micStream!);
    _recorder!.addEventListener('dataavailable', (event) {
      final blob = (event as html.BlobEvent).data;
      if (blob != null && blob.size > 0) {
        _audioChunks.add(blob);
      }
    });
    _recorder!.start();
    return true;
  } catch (_) {
    return false;
  }
}

Future<Map<String, String>?> stopMicRecording() async {
  final rec = _recorder;
  if (rec == null) return null;
  final completer = Completer<Map<String, String>?>();
  rec.addEventListener('stop', (_) {
    for (final track in _micStream?.getTracks() ?? <html.MediaStreamTrack>[]) {
      track.stop();
    }
    _micStream = null;
    _recorder = null;
    if (_audioChunks.isEmpty) {
      if (!completer.isCompleted) completer.complete(null);
      return;
    }
    final mime = rec.mimeType ?? 'audio/webm';
    final blob = html.Blob(_audioChunks, mime);
    _audioChunks.clear();
    final reader = html.FileReader();
    reader.onLoadEnd.listen((_) {
      final result = reader.result;
      if (result is String && result.contains(',')) {
        final b64 = result.split(',').last;
        if (!completer.isCompleted) {
          completer.complete({'base64': b64, 'mimeType': mime});
        }
      } else {
        if (!completer.isCompleted) completer.complete(null);
      }
    });
    reader.readAsDataUrl(blob);
  });
  rec.stop();
  return completer.future;
}

const _sessionKey = 'midsky_auth_session';

Future<void> saveAuthSession(Map<String, String> session) async {
  try {
    html.window.localStorage[_sessionKey] = jsonEncode(session);
  } catch (_) {}
}

Future<Map<String, String>?> loadAuthSession() async {
  try {
    final raw = html.window.localStorage[_sessionKey];
    if (raw == null || raw.isEmpty) return null;
    final decoded = jsonDecode(raw);
    if (decoded is Map) {
      return decoded.map((k, v) => MapEntry(k.toString(), v.toString()));
    }
  } catch (_) {}
  return null;
}

Future<void> clearAuthSession() async {
  try {
    html.window.localStorage.remove(_sessionKey);
  } catch (_) {}
}

Future<Map<String, dynamic>> postJsonWithAuth(
  String url,
  Map<String, dynamic> body,
  String token,
) async {
  final completer = Completer<Map<String, dynamic>>();
  final req = html.HttpRequest();
  req.open('POST', url);
  req.setRequestHeader('Content-Type', 'application/json');
  req.setRequestHeader('Authorization', 'Bearer $token');
  req.onLoadEnd.listen((_) {
    if (completer.isCompleted) return;
    if (req.status == 0) {
      completer.complete({'ok': false, 'error': 'Cannot reach backend'});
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
      completer.complete({'ok': false, 'error': 'Network error'});
    }
  });
  req.send(jsonEncode(body));
  return completer.future;
}
