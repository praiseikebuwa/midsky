class CompanionDevice {
  CompanionDevice({
    required this.id,
    required this.name,
    required this.os,
    required this.online,
    required this.hostUrl,
    required this.cpuPercent,
    required this.ramPercent,
    required this.storagePercent,
    required this.gpuPercent,
    this.batteryPercent,
    this.temperatureC,
    this.runningApps = const [],
  });

  final String id;
  final String name;
  String os;
  bool online;
  String hostUrl;
  double cpuPercent;
  double ramPercent;
  double storagePercent;
  double gpuPercent;
  int? batteryPercent;
  int? temperatureC;
  List<String> runningApps;

  bool get isResourceConstrained =>
      cpuPercent > 85 || ramPercent > 85 || storagePercent > 90;
}

class ChatMessage {
  ChatMessage({
    required this.id,
    required this.role,
    required this.text,
    required this.timestamp,
    this.isVoice = false,
    this.attachmentName,
    this.attachmentKind,
    this.linkedTaskId,
    this.imageBase64,
  });

  final String id;
  final String role; // 'user' | 'assistant' | 'system'
  final String text;
  final DateTime timestamp;
  final bool isVoice;
  final String? attachmentName;
  final String? attachmentKind; // 'image' | 'document' | 'voice'
  final String? linkedTaskId;
  final String? imageBase64;
}

class ChatConversation {
  ChatConversation({
    required this.id,
    required this.title,
    required this.origin,
    required this.updatedAt,
    this.memorySummary = '',
    this.projectTag,
    this.pinned = false,
    List<ChatMessage>? messages,
  }) : messages = messages ?? [];

  final String id;
  String title;
  final String origin; // 'Desktop' | 'Mobile'
  DateTime updatedAt;
  String memorySummary;
  String? projectTag;
  bool pinned;
  final List<ChatMessage> messages;
}

enum AgentStepStatus { completed, working, pending, failed }

class AgentStep {
  AgentStep({
    required this.title,
    required this.status,
    this.detail,
  });

  final String title;
  AgentStepStatus status;
  final String? detail;
}

enum AgentTaskStatus { running, paused, completed, failed }

class AgentTask {
  AgentTask({
    required this.id,
    required this.title,
    required this.category,
    required this.status,
    required this.elapsedSeconds,
    required this.steps,
    this.actionsPerformed = const [],
    this.errorRecovery,
  });

  final String id;
  final String title;
  final String category;
  AgentTaskStatus status;
  int elapsedSeconds;
  final List<AgentStep> steps;
  final List<String> actionsPerformed;
  String? errorRecovery;

  String get currentStepTitle {
    for (final s in steps) {
      if (s.status == AgentStepStatus.working) return s.title;
    }
    for (final s in steps) {
      if (s.status == AgentStepStatus.pending) return s.title;
    }
    return steps.isNotEmpty ? steps.last.title : 'Complete';
  }
}

class RemoteApprovalRequest {
  RemoteApprovalRequest({
    required this.id,
    required this.tool,
    required this.action,
    required this.risk,
    this.taskId = '',
    this.details = '',
  });

  final String id;
  final String tool;
  final String action;
  final String risk;
  final String taskId;
  final String details;

  factory RemoteApprovalRequest.fromJson(Map<String, dynamic> json) {
    return RemoteApprovalRequest(
      id: (json['id'] ?? '').toString(),
      tool: (json['tool'] ?? 'desktop').toString(),
      action: (json['action'] ?? '').toString(),
      risk: (json['risk'] ?? 'HIGH').toString(),
      taskId: (json['taskId'] ?? '').toString(),
      details: (json['details'] ?? '').toString(),
    );
  }
}

class CompanionNotification {
  CompanionNotification({
    required this.id,
    required this.title,
    required this.body,
    required this.kind,
    required this.timestamp,
    this.unread = true,
    this.approval,
  });

  final String id;
  final String title;
  final String body;
  final String kind; // 'approval' | 'completed' | 'failed' | 'paused' | 'render' | 'disconnect'
  final DateTime timestamp;
  bool unread;
  final RemoteApprovalRequest? approval;
}

class DesktopFileItem {
  DesktopFileItem({
    required this.id,
    required this.name,
    required this.folder,
    required this.kind,
    required this.sizeLabel,
    required this.modifiedLabel,
    this.previewText,
  });

  final String id;
  final String name;
  final String folder;
  final String kind; // 'image' | 'document' | 'video' | 'blender'
  final String sizeLabel;
  final String modifiedLabel;
  final String? previewText;
}

class ClipboardEntry {
  ClipboardEntry({
    required this.id,
    required this.kind,
    required this.content,
    required this.sentAt,
  });

  final String id;
  final String kind; // 'text' | 'link' | 'code' | 'image'
  final String content;
  final DateTime sentAt;
}

class AppShortcut {
  AppShortcut({
    required this.id,
    required this.name,
    required this.subtitle,
    required this.iconName,
    this.targetPath,
  });

  final String id;
  final String name;
  final String subtitle;
  final String iconName;
  final String? targetPath;
}
