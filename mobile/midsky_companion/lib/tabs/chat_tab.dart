import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../state/companion_store.dart';
import '../widgets/midsky_indicators.dart';

class ChatTab extends StatefulWidget {
  const ChatTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<ChatTab> createState() => _ChatTabState();
}

class _ChatTabState extends State<ChatTab> {
  final _msgController = TextEditingController();

  @override
  void dispose() {
    _msgController.dispose();
    super.dispose();
  }

  Future<void> _showNewOrRenameDialog({String? renameId, String initial = ''}) async {
    final ctrl = TextEditingController(text: initial);
    final res = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(renameId == null ? 'New Conversation' : 'Rename Conversation'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'Conversation title'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (res != null && res.trim().isNotEmpty) {
      if (renameId == null) {
        widget.store.createConversation(res);
      } else {
        widget.store.renameConversation(renameId, res);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final conv = store.activeConversation;
    final cs = Theme.of(context).colorScheme;

    return Column(
      children: [
        // Conversation Switcher Bar
        SizedBox(
          height: 52,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            children: [
              ActionChip(
                avatar: const Icon(CupertinoIcons.add, size: 18),
                label: const Text('New'),
                onPressed: () => _showNewOrRenameDialog(),
              ),
              const SizedBox(width: 8),
              ...store.conversations.map((c) {
                final selected = conv != null && c.id == conv.id;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: InputChip(
                    selected: selected,
                    label: Text('${c.title} (${c.origin})'),
                    onPressed: () => store.selectConversation(c.id),
                    onDeleted: selected
                        ? () => _showNewOrRenameDialog(
                              renameId: c.id,
                              initial: c.title,
                            )
                        : null,
                    deleteIcon: const Icon(CupertinoIcons.pencil, size: 16),
                  ),
                );
              }),
            ],
          ),
        ),

        // Persistent Memory & Desktop Project Banner
        if (conv != null)
          Container(
            width: double.infinity,
            margin: const EdgeInsets.symmetric(horizontal: 12),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: cs.surfaceContainerHighest.withOpacity(0.5),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              children: [
                const Icon(CupertinoIcons.sparkles, size: 18),
                const SizedBox(width: 8),
                MidskyWaveform(active: store.voiceListening),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '${conv.projectTag != null ? "[${conv.projectTag}] " : ""}${conv.memorySummary}',
                    style: Theme.of(context).textTheme.bodySmall,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ),

        // Message Thread
        Expanded(
          child: conv == null || conv.messages.isEmpty
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(
                      conv == null
                          ? 'No conversations yet. Tap + New or send a message below.'
                          : 'No messages in "${conv.title}" yet.',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            color: cs.secondary,
                          ),
                    ),
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: conv.messages.length,
                  itemBuilder: (context, idx) {
                    final m = conv.messages[idx];
                    final isUser = m.role == 'user';
                    return Align(
                      alignment:
                          isUser ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(12),
                        constraints: const BoxConstraints(maxWidth: 420),
                        decoration: BoxDecoration(
                          color: isUser
                              ? cs.primaryContainer
                              : cs.surfaceContainerHigh,
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (m.isVoice ||
                                m.attachmentName != null ||
                                m.linkedTaskId != null)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 4),
                                child: Wrap(
                                  spacing: 6,
                                  children: [
                                    if (m.isVoice)
                                      const Text('Voice',
                                          style: TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w600)),
                                    if (m.attachmentName != null)
                                      Text('Attachment: ${m.attachmentName}',
                                          style: const TextStyle(fontSize: 11)),
                                    if (m.linkedTaskId != null)
                                      Text('Task: ${m.linkedTaskId}',
                                          style: const TextStyle(fontSize: 11)),
                                  ],
                                ),
                              ),
                            Text(m.text),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),

        // Quick Prompt Chips
        SizedBox(
          height: 40,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            children: [
              'Summarize my screen',
              'Make a table in Blender',
              'What is open right now?',
            ]
                .map(
                  (prompt) => Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ActionChip(
                      label: Text(prompt, style: const TextStyle(fontSize: 11)),
                      onPressed: () => store.sendChatMessage(prompt),
                    ),
                  ),
                )
                .toList(),
          ),
        ),

        // Voice Remote Assistant Bar
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          color: cs.surfaceContainerLow,
          child: Row(
            children: [
              IconButton.filledTonal(
                icon: Icon(store.voiceListening
                    ? CupertinoIcons.mic_fill
                    : CupertinoIcons.mic),
                color: store.voiceListening ? Colors.redAccent : null,
                tooltip: store.voiceListening
                    ? 'Stop Voice Remote'
                    : 'Talk to Desktop MidSky',
                onPressed: () {
                  store.toggleVoiceListening();
                  if (!store.voiceListening && _msgController.text.isNotEmpty) {
                    store.sendChatMessage(_msgController.text, isVoice: true);
                    _msgController.clear();
                  }
                },
              ),
              const SizedBox(width: 8),
              MidskyWaveform(active: store.voiceListening),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  store.voiceListening
                      ? 'Listening via ${store.selectedMic}...'
                      : 'Voice Remote (${store.selectedMic})',
                  style: Theme.of(context).textTheme.bodySmall,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (store.voiceListening)
                TextButton(
                  onPressed: store.interruptVoice,
                  child: const Text('Interrupt'),
                ),
            ],
          ),
        ),

        // Composer + Attachments
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 6, 12, 12),
          child: Row(
            children: [
              IconButton(
                icon: const Icon(CupertinoIcons.photo),
                tooltip: 'Attach Reference Image',
                onPressed: () => store.sendChatMessage(
                  'Attached reference image for ${conv?.title ?? "Desktop"}',
                  attachmentName: 'reference_pose.png',
                  attachmentKind: 'image',
                ),
              ),
              IconButton(
                icon: const Icon(CupertinoIcons.paperclip),
                tooltip: 'Attach Document',
                onPressed: () => store.sendChatMessage(
                  'Attached specification document',
                  attachmentName: 'project_spec.pdf',
                  attachmentKind: 'document',
                ),
              ),
              Expanded(
                child: TextField(
                  controller: _msgController,
                  decoration: InputDecoration(
                    hintText: 'Message ${store.activeDevice.name}...',
                    isDense: true,
                    border: const OutlineInputBorder(),
                  ),
                  onSubmitted: (val) {
                    store.sendChatMessage(val);
                    _msgController.clear();
                  },
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: () {
                  store.sendChatMessage(_msgController.text);
                  _msgController.clear();
                },
                child: const Icon(CupertinoIcons.paperplane_fill),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
