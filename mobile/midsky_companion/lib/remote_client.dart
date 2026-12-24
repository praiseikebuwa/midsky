import 'dart:convert';

import 'models.dart';
import 'remote_socket.dart';

export 'models.dart' show RemoteApprovalRequest;

class MidSkyRemoteClient {
  MidSkyRemoteClient({
    this.onMessage,
    this.onDisconnect,
  });

  final void Function(Map<String, dynamic> message)? onMessage;
  final void Function()? onDisconnect;

  final PlatformSocket _socket = createPlatformSocket();
  String? _token;

  String? get token => _token;
  bool get isConnected => _socket.isConnected;

  Future<void> connect({
    required String url,
    required String token,
    bool accountRoom = false,
  }) async {
    _token = token;
    await _socket.connect(
      url,
      onData: (raw) {
        try {
          final decoded = jsonDecode(raw);
          if (decoded is Map<String, dynamic>) {
            onMessage?.call(decoded);
          }
        } catch (_) {}
      },
      onDone: () => onDisconnect?.call(),
      onError: (_) => onDisconnect?.call(),
    );
    if (accountRoom) {
      _socket.send(jsonEncode({
        'type': 'auth',
        'token': token,
        'role': 'mobile',
      }));
    }
    sendCommand('status', {});
  }

  void sendCommand(String command, Map<String, dynamic> payload) {
    if (!isConnected) {
      throw StateError('Not connected to MidSky remote host.');
    }
    _socket.send(jsonEncode({
      'token': _token,
      'command': command,
      'payload': payload,
    }));
  }

  void approve(String approvalId, {String? taskId}) {
    sendCommand('approval', {
      'id': approvalId,
      if (taskId != null && taskId.isNotEmpty) 'taskId': taskId,
      'approved': true,
    });
  }

  void reject(String approvalId, {String? taskId}) {
    sendCommand('approval', {
      'id': approvalId,
      if (taskId != null && taskId.isNotEmpty) 'taskId': taskId,
      'approved': false,
    });
  }

  void sendChatMessage(
    String conversationId,
    String text, {
    String? attachmentName,
    String? attachmentKind,
    String? attachmentBase64,
  }) {
    sendCommand('chat.send', {
      'conversationId': conversationId,
      'text': text,
      if (attachmentName != null) 'attachmentName': attachmentName,
      if (attachmentKind != null) 'attachmentKind': attachmentKind,
      if (attachmentBase64 != null) 'attachmentBase64': attachmentBase64,
    });
  }

  void sendVoiceCommand(
    String transcript, {
    required String conversationId,
    String micId = 'phone-default',
  }) {
    sendCommand('voice.command', {
      'conversationId': conversationId,
      'transcript': transcript,
      'micId': micId,
    });
  }

  void sendVoiceAudio(
    String audioBase64, {
    required String mimeType,
    required String conversationId,
    String micId = 'phone-default',
  }) {
    sendCommand('voice.audio', {
      'conversationId': conversationId,
      'audioBase64': audioBase64,
      'mimeType': mimeType,
      'micId': micId,
    });
  }

  void interruptVoice() {
    sendCommand('voice.interrupt', {});
  }

  void controlAgent(String taskId, String action) {
    sendCommand('agent.control', {
      'taskId': taskId,
      'action': action, // 'pause' | 'resume' | 'stop'
    });
  }

  void sendPointer(
    String action,
    double x,
    double y, {
    double dx = 0,
    double dy = 0,
  }) {
    sendCommand('desktop.pointer', {
      'action': action,
      'x': x,
      'y': y,
      'dx': dx,
      'dy': dy,
    });
  }

  void sendKeyboardText(String text) {
    sendCommand('desktop.type', {'text': text});
  }

  void launchApp(String name, {String? targetPath}) {
    sendCommand('desktop.launch', {
      'name': name,
      if (targetPath != null) 'targetPath': targetPath,
    });
  }

  void sendClipboard(String kind, String content) {
    sendCommand('clipboard.push', {'kind': kind, 'content': content});
  }

  void requestFiles() {
    sendCommand('files.list', {});
  }

  void uploadFile(String name, String content, {String? base64Data}) {
    sendCommand('files.upload', {
      'name': name,
      if (base64Data != null) 'base64': base64Data else 'content': content,
    });
  }

  void setVolume(int level) {
    sendCommand('desktop.volume', {'level': level});
  }

  void refreshStatus() {
    sendCommand('status', {});
  }

  void toggleScreenStream(bool enabled) {
    sendCommand('desktop.stream', {'enabled': enabled});
  }

  void snapScreenFrame() {
    sendCommand('desktop.frame', {});
  }

  void pressKey(String key) {
    sendCommand('desktop.key', {'key': key});
  }

  void readFile(String id) {
    sendCommand('files.read', {'id': id});
  }

  void killAll() {
    sendCommand('killAll', {});
  }

  Future<void> disconnect() async {
    await _socket.close();
  }
}
