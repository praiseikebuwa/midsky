import 'dart:convert';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../remote_socket.dart';
import '../state/companion_store.dart';
import '../theme/midsky_tokens.dart';
import '../widgets/image_viewer.dart';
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

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final conv = store.activeConversation;
    final cs = Theme.of(context).colorScheme;

    return Column(
      children: [
        // Message Thread
        Expanded(
          child: conv == null || conv.messages.isEmpty
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Text(
                          'What can I help with?',
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w600,
                            color: MidskyColors.white,
                          ),
                        ),
                        const SizedBox(height: 16),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          alignment: WrapAlignment.center,
                          children: [
                            'Summarize my screen',
                            'Make a table in Blender',
                            'What is open right now?',
                          ]
                              .map(
                                (prompt) => ActionChip(
                                  label: Text(prompt,
                                      style: const TextStyle(fontSize: 12)),
                                  onPressed: () => store.sendChatMessage(prompt),
                                ),
                              )
                              .toList(),
                        ),
                      ],
                    ),
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                  itemCount: conv.messages.length,
                  itemBuilder: (context, idx) {
                    final m = conv.messages[idx];
                    final isUser = m.role == 'user';
                    return Align(
                      alignment:
                          isUser ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 11,
                        ),
                        constraints: const BoxConstraints(maxWidth: 520),
                        decoration: BoxDecoration(
                          color: isUser
                              ? MidskyColors.darkGrey
                              : MidskyColors.graphite,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: MidskyColors.slateBorder),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (m.isVoice ||
                                m.attachmentName != null ||
                                m.linkedTaskId != null)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 6),
                                child: Wrap(
                                  spacing: 6,
                                  children: [
                                    if (m.isVoice)
                                      const Text('Voice',
                                          style: TextStyle(
                                              fontSize: 11,
                                              color: MidskyColors.silver,
                                              fontWeight: FontWeight.w600)),
                                    if (m.attachmentName != null)
                                      Text('Attachment: ${m.attachmentName}',
                                          style: const TextStyle(
                                              fontSize: 11,
                                              color: MidskyColors.silver)),
                                    if (m.linkedTaskId != null)
                                      Text('Task: ${m.linkedTaskId}',
                                          style: const TextStyle(
                                              fontSize: 11,
                                              color: MidskyColors.silver)),
                                  ],
                                ),
                              ),
                            if (m.imageBase64 != null &&
                                m.imageBase64!.isNotEmpty) ...[
                              GestureDetector(
                                onTap: () => showZoomableImage(
                                  context,
                                  base64Data: m.imageBase64!,
                                  title: 'Desktop Screenshot',
                                  onUploadToCloud: store.isSignedIn
                                      ? (b64) => store.uploadImageToCloud(b64)
                                      : null,
                                ),
                                child: ClipRRect(
                                  borderRadius: BorderRadius.circular(10),
                                  child: Image.memory(
                                    base64Decode(m.imageBase64!),
                                    fit: BoxFit.contain,
                                    gaplessPlayback: true,
                                  ),
                                ),
                              ),
                              const SizedBox(height: 8),
                            ],
                            Text(
                              m.text,
                              style: const TextStyle(
                                height: 1.45,
                                color: MidskyColors.white,
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),

        // Unified ChatGPT-Style Composer
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 14, 14),
          child: Container(
            padding: const EdgeInsets.fromLTRB(14, 10, 10, 8),
            decoration: BoxDecoration(
              color: MidskyColors.graphite,
              borderRadius: BorderRadius.circular(22),
              border: Border.all(color: MidskyColors.slateBorder),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: _msgController,
                  minLines: 1,
                  maxLines: 4,
                  decoration: InputDecoration(
                    hintText: 'Message ${store.activeDevice.name}...',
                    hintStyle: const TextStyle(color: MidskyColors.silver),
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    filled: false,
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(vertical: 4),
                  ),
                  onSubmitted: (val) {
                    store.sendChatMessage(val);
                    _msgController.clear();
                  },
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    IconButton(
                      icon: const Icon(CupertinoIcons.photo, size: 19),
                      color: MidskyColors.silver,
                      tooltip: 'Attach Image',
                      visualDensity: VisualDensity.compact,
                      onPressed: () async {
                        final picked = await pickLocalFile(accept: 'image/*');
                        if (picked == null) return;
                        final caption = _msgController.text.trim();
                        if (caption.isNotEmpty) _msgController.clear();
                        store.sendChatMessage(
                          caption,
                          attachmentName: picked['name'],
                          attachmentKind: 'image',
                          attachmentBase64: picked['base64'],
                        );
                      },
                    ),
                    IconButton(
                      icon: const Icon(CupertinoIcons.paperclip, size: 19),
                      color: MidskyColors.silver,
                      tooltip: 'Attach File',
                      visualDensity: VisualDensity.compact,
                      onPressed: () async {
                        final picked = await pickLocalFile();
                        if (picked == null) return;
                        final caption = _msgController.text.trim();
                        if (caption.isNotEmpty) _msgController.clear();
                        store.sendChatMessage(
                          caption,
                          attachmentName: picked['name'],
                          attachmentKind: 'document',
                          attachmentBase64: picked['base64'],
                        );
                      },
                    ),
                    IconButton(
                      icon: Icon(
                        store.voiceListening
                            ? CupertinoIcons.mic_fill
                            : CupertinoIcons.mic,
                        size: 19,
                      ),
                      color: store.voiceListening
                          ? MidskyColors.stop
                          : MidskyColors.silver,
                      tooltip: store.voiceListening
                          ? 'Stop Voice Remote'
                          : 'Talk to Desktop MidSky',
                      visualDensity: VisualDensity.compact,
                      onPressed: () async {
                        final text = _msgController.text;
                        if (store.voiceListening && text.isNotEmpty) {
                          _msgController.clear();
                          await store.toggleVoiceListening();
                          store.sendChatMessage(text, isVoice: true);
                        } else {
                          await store.toggleVoiceListening();
                        }
                      },
                    ),
                    if (store.voiceListening) ...[
                      const SizedBox(width: 4),
                      MidskyWaveform(active: store.voiceListening),
                    ],
                    const Spacer(),
                    InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: () {
                        store.sendChatMessage(_msgController.text);
                        _msgController.clear();
                      },
                      child: Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          color: cs.primary,
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          CupertinoIcons.arrow_up,
                          size: 17,
                          color: cs.onPrimary,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
