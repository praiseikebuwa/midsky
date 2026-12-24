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
        _scheduleReconnect();
      },
    );
    _initDefaults();
    restoreSession();
  }

  late final MidSkyRemoteClient _client;

  String _connectionStatus = 'Disconnected';
  String get connectionStatus => _connectionStatus;
  bool get isConnected => _client.isConnected;

  String _activeTaskStatus = 'Idle';
  String get activeTaskStatus => _activeTaskStatus;

  String _backendUrl = 'https://midsky.onrender.com';
  String get backendUrl => _backendUrl;
  String? _accountEmail;
  String? get accountEmail => _accountEmail;
  bool get isSignedIn => _accountEmail != null;
  String? _authToken;
  bool _desktopInRoom = false;
  bool get desktopInRoom => _desktopInRoom;
  bool _reconnecting = false;

  String _selectedMic = 'Phone Built-in Mic';
  String get selectedMic => _selectedMic;
  List<String> _availableMics = ['Phone Built-in Mic'];
  List<String> get availableMics => List.unmodifiable(_availableMics);
  bool _voiceListening = false;
  bool get voiceListening => _voiceListening;
  bool _spokenResponses = true;
  bool get spokenResponses => _spokenResponses;

  Future<void> refreshMicrophones() async {
    final mics = await listMicrophones();
    if (mics.isNotEmpty) {
      _availableMics = mics;
      if (!_availableMics.contains(_selectedMic)) {
        _selectedMic = _availableMics.first;
      }
      notifyListeners();
    }
  }

  Future<void> reconnectAccount() async {
    if (_authToken == null) return;
    _connectionStatus = 'Reconnecting...';
    notifyListeners();
    try {
      final wsUrl = _backendUrl.replaceFirst('http', 'ws');
      await _client.connect(url: wsUrl, token: _authToken!, accountRoom: true);
      _connectionStatus = 'Account Connected';
      activeDevice.online = true;
    } catch (_) {
      _connectionStatus = 'Offline (Signed in)';
    }
    notifyListeners();
  }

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

  String? _screenFrameBase64;
  String? get screenFrameBase64 => _screenFrameBase64;
  bool _screenStreamEnabled = false;
  bool get screenStreamEnabled => _screenStreamEnabled;
  Map<String, dynamic>? _previewFileData;
  Map<String, dynamic>? get previewFileData => _previewFileData;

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

  Future<void> restoreSession() async {
    final saved = await loadAuthSession();
    if (saved == null) return;
    final token = saved['token'] ?? '';
    final email = saved['email'] ?? '';
    final url = saved['backendUrl'] ?? 'https://midsky.onrender.com';
    if (token.isEmpty || email.isEmpty) return;

    _backendUrl = url;
    _accountEmail = email;
    _authToken = token;
    _connectionStatus = 'Reconnecting...';
    notifyListeners();

    try {
      final wsUrl = url.replaceFirst('http', 'ws');
      await _client.connect(url: wsUrl, token: token, accountRoom: true);
      _connectionStatus = 'Account Connected';
      activeDevice.online = true;
    } catch (_) {
      _connectionStatus = 'Offline (Signed in)';
    }
    notifyListeners();
  }

  void _scheduleReconnect() {
    if (_reconnecting || _authToken == null || _accountEmail == null) return;
    _reconnecting = true;
    Future.delayed(const Duration(seconds: 3), () async {
      _reconnecting = false;
      if (_client.isConnected || _authToken == null) return;
      try {
        final wsUrl = _backendUrl.replaceFirst('http', 'ws');
        await _client.connect(
          url: wsUrl,
          token: _authToken!,
          accountRoom: true,
        );
        _connectionStatus = 'Account Connected';
        activeDevice.online = true;
        notifyListeners();
      } catch (_) {}
    });
  }

  Future<String?> uploadImageToCloud(String base64Data, {String? name}) async {
    if (_authToken == null) return null;
    final res = await postJsonWithAuth(
      '$_backendUrl/api/storage/upload',
      {
        'fileDataUri': 'data:image/jpeg;base64,$base64Data',
        if (name != null) 'publicId': name,
      },
      _authToken!,
    );
    if (res['ok'] == true && res['url'] != null) {
      return res['url'].toString();
    }
    return null;
  }

  Future<void> loginAccount({
    required String email,
    required String password,
    String backendUrl = 'https://midsky.onrender.com',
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
        _authToken = res['token'].toString();
        await saveAuthSession({
          'token': _authToken!,
          'email': _accountEmail!,
          'backendUrl': clean,
        });
        final wsUrl = clean.replaceFirst('http', 'ws');
        await _client.connect(
          url: wsUrl,
          token: _authToken!,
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
    _authToken = null;
    _desktopInRoom = false;
    await clearAuthSession();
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

  void togglePinConversation(String id) {
    final idx = _conversations.indexWhere((c) => c.id == id);
    if (idx != -1) {
      _conversations[idx].pinned = !_conversations[idx].pinned;
      notifyListeners();
    }
  }

  void sendChatMessage(
    String text, {
    String? attachmentName,
    String? attachmentKind,
    String? attachmentBase64,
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
        text: trimmed.isEmpty ? 'Sent $attachmentKind: $attachmentName' : trimmed,
        timestamp: DateTime.now(),
        isVoice: isVoice,
        attachmentName: attachmentName,
        attachmentKind: attachmentKind,
        imageBase64: attachmentKind == 'image' ? attachmentBase64 : null,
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
          attachmentBase64: attachmentBase64,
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

  Future<void> toggleVoiceListening() async {
    if (!_voiceListening) {
      final started = await startMicRecording();
      _voiceListening = started || true;
      notifyListeners();
      return;
    }
    _voiceListening = false;
    notifyListeners();
    final recorded = await stopMicRecording();
    if (recorded != null && recorded['base64'] != null && _client.isConnected) {
      if (activeConversation == null) {
        createConversation('Voice Session');
      }
      final conv = activeConversation!;
      conv.messages.add(
        ChatMessage(
          id: 'msg-v-${DateTime.now().millisecondsSinceEpoch}',
          role: 'user',
          text: 'Sent voice audio to Desktop Whisper',
          timestamp: DateTime.now(),
          isVoice: true,
        ),
      );
      _client.sendVoiceAudio(
        recorded['base64']!,
        mimeType: recorded['mimeType'] ?? 'audio/webm',
        conversationId: conv.id,
        micId: _selectedMic,
      );
      notifyListeners();
    }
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

  void toggleScreenStream() {
    _screenStreamEnabled = !_screenStreamEnabled;
    if (_client.isConnected) {
      _client.toggleScreenStream(_screenStreamEnabled);
    }
    notifyListeners();
  }

  void snapScreenFrame() {
    _lastControlAction = 'Capturing live frame from ${activeDevice.name}';
    if (_client.isConnected) {
      _client.snapScreenFrame();
    }
    notifyListeners();
  }

  void pressDesktopKey(String key, {String? label}) {
    _lastControlAction = 'Pressed ${label ?? key} on ${activeDevice.name}';
    if (_client.isConnected) {
      _client.pressKey(key);
    }
    notifyListeners();
  }

  void runQuickAction(String prompt) {
    sendChatMessage(prompt);
  }

  void requestFilePreview(String id) {
    _previewFileData = null;
    if (_client.isConnected) {
      _client.readFile(id);
    }
    notifyListeners();
  }

  String fileDownloadUrl(String id) {
    final tok = Uri.encodeQueryComponent(_client.token ?? '');
    final fid = Uri.encodeQueryComponent(id);
    return 'http://127.0.0.1:8085/api/file?id=$fid&token=$tok';
  }

  void setDesktopVolume(int level) {
    _lastControlAction = 'Set desktop volume to $level%';
    if (_client.isConnected) {
      _client.setVolume(level);
    }
    notifyListeners();
  }

  void uploadMobileFile(
    String name,
    String kind, {
    String? base64Data,
    int? byteLength,
  }) {
    if (_client.isConnected) {
      _client.uploadFile(
        name,
        base64Data == null ? 'Uploaded from MidSky Companion' : '',
        base64Data: base64Data,
      );
      _client.requestFiles();
    }
    final kb = byteLength != null ? (byteLength / 1024).ceil().clamp(1, 999999) : 1;
    _files.insert(
      0,
      DesktopFileItem(
        id: 'f-${DateTime.now().millisecondsSinceEpoch}',
        name: name,
        folder: 'Documents/MidSky/Uploads',
        kind: kind,
        sizeLabel: kb >= 1024 ? '${(kb / 1024).toStringAsFixed(1)} MB' : '$kb KB',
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
      if (msg['type'] == 'room.joined') {
        if (_conversations.isEmpty) {
          createConversation(_accountEmail ?? 'MidSky Room');
        }
        final conv = activeConversation;
        final history = msg['history'] as List?;
        if (conv != null && conv.messages.isEmpty && history != null) {
          for (final item in history) {
            if (item is Map<String, dynamic>) {
              if (item['command'] == 'chat.send' && item['payload'] is Map) {
                final text = (item['payload']['text'] ?? '').toString();
                if (text.isNotEmpty) {
                  conv.messages.add(
                    ChatMessage(
                      id: 'hist-u-${conv.messages.length}',
                      role: 'user',
                      text: text,
                      timestamp: DateTime.now(),
                    ),
                  );
                }
              } else if (item['chatReply'] is Map) {
                final r = item['chatReply'] as Map;
                final text = (r['text'] ?? '').toString();
                if (text.isNotEmpty || r['imageBase64'] != null) {
                  conv.messages.add(
                    ChatMessage(
                      id: 'hist-a-${conv.messages.length}',
                      role: 'assistant',
                      text: text,
                      timestamp: DateTime.now(),
                      imageBase64: r['imageBase64']?.toString(),
                    ),
                  );
                }
              }
            }
          }
        }
      }
      notifyListeners();
      return;
    }
    if (msg['screenFrame'] != null) {
      _screenFrameBase64 = msg['screenFrame'].toString();
    }
    if (msg['fileData'] is Map<String, dynamic>) {
      _previewFileData = msg['fileData'] as Map<String, dynamic>;
    }
    if (msg['taskUpdate'] is Map<String, dynamic>) {
      final t = msg['taskUpdate'] as Map<String, dynamic>;
      final id = (t['id'] ?? '').toString();
      final statusStr = (t['status'] ?? 'running').toString();
      final status = statusStr == 'completed'
          ? AgentTaskStatus.completed
          : statusStr == 'paused'
              ? AgentTaskStatus.paused
              : statusStr == 'failed'
                  ? AgentTaskStatus.failed
                  : AgentTaskStatus.running;
      final stepsRaw = (t['steps'] as List?) ?? [];
      final steps = stepsRaw.whereType<Map<String, dynamic>>().map((s) {
        final ss = (s['status'] ?? 'pending').toString();
        return AgentStep(
          title: (s['title'] ?? '').toString(),
          status: ss == 'completed'
              ? AgentStepStatus.completed
              : ss == 'working'
                  ? AgentStepStatus.working
                  : ss == 'failed'
                      ? AgentStepStatus.failed
                      : AgentStepStatus.pending,
        );
      }).toList();
      final idx = _tasks.indexWhere((x) => x.id == id);
      final updated = AgentTask(
        id: id,
        title: (t['title'] ?? 'Desktop Task').toString(),
        category: (t['category'] ?? 'Agent').toString(),
        status: status,
        elapsedSeconds: (t['elapsedSeconds'] as num?)?.toInt() ?? 0,
        steps: steps,
        errorRecovery: t['errorRecovery']?.toString(),
      );
      if (idx == -1) {
        _tasks.insert(0, updated);
      } else {
        _tasks[idx] = updated;
      }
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
      dev.storagePercent =
          (d['storagePercent'] as num?)?.toDouble() ?? dev.storagePercent;
      if (d['runningApps'] is List) {
        dev.runningApps =
            (d['runningApps'] as List).map((e) => e.toString()).toList();
      }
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
      final replyText = (reply['text'] ?? '').toString();
      final idx = _conversations.indexWhere((c) => c.id == convId);
      if (idx != -1) {
        _conversations[idx].messages.add(
          ChatMessage(
            id: 'msg-${DateTime.now().millisecondsSinceEpoch}',
            role: 'assistant',
            text: replyText,
            timestamp: DateTime.now(),
            imageBase64: reply['imageBase64']?.toString(),
          ),
        );
      }
      if (_spokenResponses && replyText.isNotEmpty) {
        speakText(replyText);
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
