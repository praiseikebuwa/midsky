import 'package:flutter/foundation.dart';

import '../models.dart';
import '../remote_client.dart';
import '../remote_socket.dart';

class CompanionStore extends ChangeNotifier {
  CompanionStore() {
    _client = MidSkyRemoteClient(
      onMessage: _handleRemoteMessage,
      onDisconnect: () {
        _connectionStatus = 'Disconnected';
        if (_devices.isNotEmpty) {
          activeDevice.online = false;
        }
        _pushNotification(
          title: 'Computer disconnected',
          body: '${activeDevice.name} closed the remote session.',
          kind: 'disconnect',
        );
        notifyListeners();
      },
    );
    _initDefaults();
  }

  late final MidSkyRemoteClient _client;

  String _connectionStatus = 'Disconnected';
  String get connectionStatus => _connectionStatus;
  bool get isConnected => _client.isConnected;

  String _activeTaskStatus = 'Idle';
  String get activeTaskStatus => _activeTaskStatus;

  String _backendUrl = 'http://127.0.0.1:9555';
  String get backendUrl => _backendUrl;
  String? _accountEmail;
  String? get accountEmail => _accountEmail;
  bool get isSignedIn => _accountEmail != null;
  bool _desktopInRoom = false;
  bool get desktopInRoom => _desktopInRoom;

  String _selectedMic = 'Phone Built-in Mic';
  String get selectedMic => _selectedMic;
  bool _voiceListening = false;
  bool get voiceListening => _voiceListening;
  bool _spokenResponses = true;
  bool get spokenResponses => _spokenResponses;

  String _selectedDeviceId = 'local-desktop';
  final List<CompanionDevice> _devices = [];
  List<CompanionDevice> get devices => List.unmodifiable(_devices);
  CompanionDevice get activeDevice => _devices.firstWhere(
        (d) => d.id == _selectedDeviceId,
        orElse: () => _devices.first,
      );

  final List<ChatConversation> _conversations = [];
  List<ChatConversation> get conversations => List.unmodifiable(_conversations);
  String? _activeConversationId;
  ChatConversation? get activeConversation {
    if (_conversations.isEmpty) return null;
    return _conversations.firstWhere(
      (c) => c.id == _activeConversationId,
      orElse: () => _conversations.first,
    );
  }

  final List<AgentTask> _tasks = [];
  List<AgentTask> get tasks => List.unmodifiable(_tasks);

  final List<RemoteApprovalRequest> _approvals = [];
  List<RemoteApprovalRequest> get approvals => List.unmodifiable(_approvals);

  final List<CompanionNotification> _notifications = [];
  List<CompanionNotification> get notifications =>
      List.unmodifiable(_notifications);
  int get unreadNotifications => _notifications.where((n) => n.unread).length;

  final List<DesktopFileItem> _files = [];
  List<DesktopFileItem> get files => List.unmodifiable(_files);

  final List<ClipboardEntry> _clipboardHistory = [];
  List<ClipboardEntry> get clipboardHistory =>
      List.unmodifiable(_clipboardHistory);

  final List<AppShortcut> _appShortcuts = [];
  List<AppShortcut> get appShortcuts => List.unmodifiable(_appShortcuts);

  String _lastControlAction = 'Connect to Desktop to send remote input';
  String get lastControlAction => _lastControlAction;
  double _cursorX = 0.5;
  double _cursorY = 0.45;
  double get cursorX => _cursorX;
  double get cursorY => _cursorY;

  void _initDefaults() {
    _devices.add(
      CompanionDevice(
        id: 'local-desktop',
        name: 'MidSky Desktop',
        os: 'Local Host',
        online: false,
        hostUrl: 'ws://127.0.0.1:9443',
        cpuPercent: 0,
        ramPercent: 0,
        storagePercent: 0,
        gpuPercent: 0,
      ),
    );

    _appShortcuts.addAll([
      AppShortcut(
        id: 'app-blender',
        name: 'Blender',
        subtitle: 'Open 3D studio',
        iconName: 'view_in_ar',
      ),
      AppShortcut(
        id: 'app-vscode',
        name: 'VS Code',
        subtitle: 'Code editor',
        iconName: 'code',
      ),
      AppShortcut(
        id: 'app-chrome',
        name: 'Chrome',
        subtitle: 'Web browser',
        iconName: 'public',
      ),
    ]);
  }

  Future<void> loginAccount({
    required String email,
    required String password,
    String backendUrl = 'http://127.0.0.1:9555',
    bool register = false,
  }) async {
    final clean = backendUrl.trim().replaceAll(RegExp(r'/+$'), '');
    _backendUrl = clean;
    _connectionStatus = register ? 'Creating account...' : 'Signing in...';
    notifyListeners();
    try {
      final endpoint = register ? '/api/auth/register' : '/api/auth/login';
      final res = await postJson('$clean$endpoint', {
        'email': email.trim(),
        'password': password,
      });
      if (res['ok'] == true && res['token'] != null) {
        final user = res['user'] as Map<String, dynamic>?;
        _accountEmail = (user?['email'] ?? email.trim()).toString();
        final wsUrl = clean.replaceFirst('http', 'ws');
        await _client.connect(
          url: wsUrl,
          token: res['token'].toString(),
          accountRoom: true,
        );
        _connectionStatus = 'Account Connected';
        activeDevice.online = true;
      } else {
        _connectionStatus = 'Error: ${res['error'] ?? 'Auth failed'}';
      }
    } catch (e) {
      _connectionStatus = 'Error: $e';
    }
    notifyListeners();
  }

  Future<void> logoutAccount() async {
    _accountEmail = null;
    _desktopInRoom = false;
    await disconnect();
  }

  Future<void> pairAndConnect({
    required String code,
    String httpUrl = 'http://127.0.0.1:8085',
  }) async {
    _connectionStatus = 'Pairing...';
    notifyListeners();
    try {
      final res = await postJson('$httpUrl/api/pair', {'code': code.trim()});
      if (res['ok'] == true && res['token'] != null) {
        final wsUrl = (res['wsUrl'] ?? activeDevice.hostUrl).toString();
        await connect(url: wsUrl, token: res['token'].toString());
        return;
      }
      _connectionStatus = 'Error: ${res['error'] ?? 'Pairing failed'}';
    } catch (e) {
      _connectionStatus = 'Error: $e';
    }
    notifyListeners();
  }

  Future<void> connect({required String url, required String token}) async {
    _connectionStatus = 'Connecting...';
    notifyListeners();
    try {
      await _client.connect(url: url, token: token);
      _connectionStatus = 'Connected';
      activeDevice.hostUrl = url;
      activeDevice.online = true;
      _lastControlAction = 'Connected — tap or drag touchpad to control desktop';
      _client.requestFiles();
    } catch (e) {
      _connectionStatus = 'Error: $e';
      activeDevice.online = false;
    }
    notifyListeners();
  }

  Future<void> disconnect() async {
    await _client.disconnect();
    _connectionStatus = 'Disconnected';
    activeDevice.online = false;
    notifyListeners();
  }

  void selectDevice(String deviceId) {
    _selectedDeviceId = deviceId;
    notifyListeners();
  }

  void selectConversation(String conversationId) {
    _activeConversationId = conversationId;
    notifyListeners();
  }

  void createConversation(String title) {
    final conv = ChatConversation(
      id: 'conv-${DateTime.now().millisecondsSinceEpoch}',
      title: title.trim().isEmpty ? 'New Conversation' : title.trim(),
      origin: 'Mobile',
      memorySummary: 'Synced with ${activeDevice.name}.',
      updatedAt: DateTime.now(),
    );
    _conversations.insert(0, conv);
    _activeConversationId = conv.id;
    notifyListeners();
  }

  void renameConversation(String id, String newTitle) {
    final idx = _conversations.indexWhere((c) => c.id == id);
    if (idx != -1 && newTitle.trim().isNotEmpty) {
      _conversations[idx].title = newTitle.trim();
      notifyListeners();
    }
  }

  void sendChatMessage(
    String text, {
    String? attachmentName,
    String? attachmentKind,
    bool isVoice = false,
  }) {
    final trimmed = text.trim();
    if (trimmed.isEmpty && attachmentName == null) return;

    if (activeConversation == null) {
      createConversation(trimmed.length > 28 ? trimmed.substring(0, 28) : trimmed);
    }
    final conv = activeConversation!;
    conv.updatedAt = DateTime.now();
    conv.messages.add(
      ChatMessage(
        id: 'msg-${DateTime.now().millisecondsSinceEpoch}',
        role: 'user',
        text: trimmed.isEmpty ? 'Sent attachment: $attachmentName' : trimmed,
        timestamp: DateTime.now(),
        isVoice: isVoice,
        attachmentName: attachmentName,
        attachmentKind: attachmentKind,
      ),
    );

    if (_client.isConnected) {
      if (isVoice) {
        _client.sendVoiceCommand(
          trimmed,
          conversationId: conv.id,
          micId: _selectedMic,
        );
      } else {
        _client.sendChatMessage(
          conv.id,
          trimmed,
          attachmentName: attachmentName,
          attachmentKind: attachmentKind,
        );
      }
    } else {
      conv.messages.add(
        ChatMessage(
          id: 'msg-err-${DateTime.now().millisecondsSinceEpoch}',
          role: 'system',
          text: 'Not connected. Pair with MidSky Desktop to execute commands.',
          timestamp: DateTime.now(),
        ),
      );
    }
    notifyListeners();
  }

  void toggleVoiceListening() {
    _voiceListening = !_voiceListening;
    notifyListeners();
  }

  void interruptVoice() {
    _voiceListening = false;
    if (_client.isConnected) {
      _client.interruptVoice();
    }
    notifyListeners();
  }

  void setSelectedMic(String mic) {
    _selectedMic = mic;
    notifyListeners();
  }

  void setSpokenResponses(bool enabled) {
    _spokenResponses = enabled;
    notifyListeners();
  }

  void controlAgent(String taskId, String action) {
    if (_client.isConnected) {
      _client.controlAgent(taskId, action);
    }
    notifyListeners();
  }

  void sendPointer(
    String action,
    double x,
    double y, {
    double dx = 0,
    double dy = 0,
  }) {
    _cursorX = x.clamp(0.0, 1.0);
    _cursorY = y.clamp(0.0, 1.0);
    _lastControlAction =
        '$action at (${(_cursorX * 100).round()}%, ${(_cursorY * 100).round()}%)';
    if (_client.isConnected) {
      _client.sendPointer(action, _cursorX, _cursorY, dx: dx, dy: dy);
    }
    notifyListeners();
  }

  void sendKeyboardText(String text) {
    if (text.trim().isEmpty) return;
    _lastControlAction = 'Typed "${text.trim()}" on ${activeDevice.name}';
    if (_client.isConnected) {
      _client.sendKeyboardText(text);
    }
    notifyListeners();
  }

  void launchApp(AppShortcut shortcut) {
    _lastControlAction = 'Launched ${shortcut.name} on ${activeDevice.name}';
    if (_client.isConnected) {
      _client.launchApp(shortcut.name, targetPath: shortcut.targetPath);
    }
    notifyListeners();
  }

  void sendClipboard(String kind, String content) {
    if (content.trim().isEmpty) return;
    _clipboardHistory.insert(
      0,
      ClipboardEntry(
        id: 'clip-${DateTime.now().millisecondsSinceEpoch}',
        kind: kind,
        content: content.trim(),
        sentAt: DateTime.now(),
      ),
    );
    if (_client.isConnected) {
      _client.sendClipboard(kind, content.trim());
    }
    notifyListeners();
  }

  void refreshAll() {
    if (_client.isConnected) {
      _client.refreshStatus();
      _client.requestFiles();
    }
  }

  void setDesktopVolume(int level) {
    _lastControlAction = 'Set desktop volume to $level%';
    if (_client.isConnected) {
      _client.setVolume(level);
    }
    notifyListeners();
  }

  void uploadMobileFile(String name, String kind) {
    if (_client.isConnected) {
      _client.uploadFile(name, 'Uploaded from MidSky Companion');
      _client.requestFiles();
    }
    _files.insert(
      0,
      DesktopFileItem(
        id: 'f-${DateTime.now().millisecondsSinceEpoch}',
        name: name,
        folder: 'Documents/MidSky/Uploads',
        kind: kind,
        sizeLabel: '1 KB',
        modifiedLabel: 'Just now',
        previewText: 'Uploaded to ${activeDevice.name}',
      ),
    );
    notifyListeners();
  }

  void approve(RemoteApprovalRequest req) {
    if (_client.isConnected) {
      _client.approve(req.id, taskId: req.taskId);
    }
    _approvals.removeWhere((a) => a.id == req.id);
    _notifications.removeWhere((n) => n.approval?.id == req.id);
    notifyListeners();
  }

  void reject(RemoteApprovalRequest req) {
    if (_client.isConnected) {
      _client.reject(req.id, taskId: req.taskId);
    }
    _approvals.removeWhere((a) => a.id == req.id);
    _notifications.removeWhere((n) => n.approval?.id == req.id);
    notifyListeners();
  }

  void markAllNotificationsRead() {
    for (final n in _notifications) {
      n.unread = false;
    }
    notifyListeners();
  }

  void killAll() {
    if (_client.isConnected) {
      _client.killAll();
    }
    _approvals.clear();
    notifyListeners();
  }

  void _pushNotification({
    required String title,
    required String body,
    required String kind,
    RemoteApprovalRequest? approval,
  }) {
    _notifications.insert(
      0,
      CompanionNotification(
        id: 'n-${DateTime.now().millisecondsSinceEpoch}',
        title: title,
        body: body,
        kind: kind,
        timestamp: DateTime.now(),
        approval: approval,
      ),
    );
  }

  void _handleRemoteMessage(Map<String, dynamic> msg) {
    if (msg['type'] == 'room.joined' || msg['type'] == 'room.presence') {
      final peers = (msg['peers'] as List?)?.map((e) => e.toString()).toList() ?? [];
      _desktopInRoom = peers.contains('desktop');
      activeDevice.online = _desktopInRoom || isConnected;
      if (msg['type'] == 'room.joined' && _conversations.isEmpty) {
        createConversation(_accountEmail ?? 'MidSky Room');
      }
      notifyListeners();
      return;
    }
    if (msg['activeTask'] != null) {
      _activeTaskStatus = msg['activeTask'].toString();
    }
    if (msg['device'] is Map<String, dynamic>) {
      final d = msg['device'] as Map<String, dynamic>;
      final dev = activeDevice;
      if (d['os'] != null) dev.os = d['os'].toString();
      dev.online = d['online'] == true;
      dev.cpuPercent = (d['cpuPercent'] as num?)?.toDouble() ?? dev.cpuPercent;
      dev.ramPercent = (d['ramPercent'] as num?)?.toDouble() ?? dev.ramPercent;
    }
    if (msg['files'] is List) {
      _files.clear();
      for (final raw in (msg['files'] as List)) {
        if (raw is Map<String, dynamic>) {
          _files.add(
            DesktopFileItem(
              id: (raw['id'] ?? '').toString(),
              name: (raw['name'] ?? '').toString(),
              folder: (raw['folder'] ?? '').toString(),
              kind: (raw['kind'] ?? 'document').toString(),
              sizeLabel: (raw['sizeLabel'] ?? '').toString(),
              modifiedLabel: (raw['modifiedLabel'] ?? '').toString(),
            ),
          );
        }
      }
    }
    if (msg['approval'] is Map<String, dynamic>) {
      final req = RemoteApprovalRequest.fromJson(
        msg['approval'] as Map<String, dynamic>,
      );
      _approvals.add(req);
      _pushNotification(
        title: 'MidSky needs your approval',
        body: 'Action: ${req.action}',
        kind: 'approval',
        approval: req,
      );
    }
    if (msg['chatReply'] is Map<String, dynamic>) {
      final reply = msg['chatReply'] as Map<String, dynamic>;
      final convId =
          (reply['conversationId'] ?? _activeConversationId ?? '').toString();
      final idx = _conversations.indexWhere((c) => c.id == convId);
      if (idx != -1) {
        _conversations[idx].messages.add(
          ChatMessage(
            id: 'msg-${DateTime.now().millisecondsSinceEpoch}',
            role: 'assistant',
            text: (reply['text'] ?? '').toString(),
            timestamp: DateTime.now(),
          ),
        );
      }
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _client.disconnect();
    super.dispose();
  }
}
