import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../models.dart';
import '../state/companion_store.dart';
import '../theme/midsky_tokens.dart';
import 'midsky_logo.dart';

class ChatSidebar extends StatefulWidget {
  const ChatSidebar({
    super.key,
    required this.store,
    required this.onSelectConversation,
    this.onClose,
  });

  final CompanionStore store;
  final void Function(String id) onSelectConversation;
  final VoidCallback? onClose;

  @override
  State<ChatSidebar> createState() => _ChatSidebarState();
}

class _ChatSidebarState extends State<ChatSidebar> {
  bool _searching = false;
  String _query = '';

  Future<void> _newChatDialog() async {
    final ctrl = TextEditingController();
    final title = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New chat'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'Chat title'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text),
            child: const Text('Create'),
          ),
        ],
      ),
    );
    if (title != null) {
      widget.store.createConversation(title);
      widget.onSelectConversation(widget.store.activeConversation!.id);
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final activeId = store.activeConversation?.id;
    final q = _query.trim().toLowerCase();
    final all = q.isEmpty
        ? store.conversations
        : store.conversations
            .where((c) => c.title.toLowerCase().contains(q))
            .toList();

    final pinned = all.where((c) => c.pinned).toList();
    final projects =
        all.where((c) => !c.pinned && c.projectTag != null).toList();
    final recents =
        all.where((c) => !c.pinned && c.projectTag == null).toList();

    return Container(
      width: 272,
      color: MidskyColors.deepCharcoal,
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Top bar: Brand + Search + Collapse
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 8, 8),
              child: Row(
                children: [
                  const MidskyLogo(size: 24),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      'MidSky',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: MidskyColors.white,
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(CupertinoIcons.search, size: 18),
                    color: MidskyColors.silver,
                    tooltip: 'Search chats',
                    onPressed: () => setState(() {
                      _searching = !_searching;
                      if (!_searching) _query = '';
                    }),
                  ),
                  if (widget.onClose != null)
                    IconButton(
                      icon: const Icon(CupertinoIcons.sidebar_left, size: 18),
                      color: MidskyColors.silver,
                      tooltip: 'Close sidebar',
                      onPressed: widget.onClose,
                    ),
                ],
              ),
            ),

            if (_searching)
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
                child: TextField(
                  autofocus: true,
                  onChanged: (v) => setState(() => _query = v),
                  style: const TextStyle(fontSize: 13),
                  decoration: const InputDecoration(
                    hintText: 'Search chats...',
                    isDense: true,
                    prefixIcon: Icon(CupertinoIcons.search, size: 16),
                  ),
                ),
              ),

            // New chat button
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: _newChatDialog,
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: MidskyColors.graphite,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: MidskyColors.slateBorder),
                  ),
                  child: const Row(
                    children: [
                      Icon(CupertinoIcons.square_pencil,
                          size: 17, color: MidskyColors.white),
                      SizedBox(width: 10),
                      Text(
                        'New chat',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: MidskyColors.white,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),

            const SizedBox(height: 8),

            // Sections: Pinned / Projects / Recents
            Expanded(
              child: all.isEmpty
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.all(20),
                        child: Text(
                          'No chats yet.\nTap "New chat" to start.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12,
                            color: MidskyColors.silver,
                          ),
                        ),
                      ),
                    )
                  : ListView(
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      children: [
                        if (pinned.isNotEmpty) ...[
                          _sectionLabel('Pinned'),
                          ...pinned.map(
                            (c) => _chatTile(c, c.id == activeId),
                          ),
                          const SizedBox(height: 10),
                        ],
                        if (projects.isNotEmpty) ...[
                          _sectionLabel('Projects'),
                          ...projects.map(
                            (c) => _chatTile(
                              c,
                              c.id == activeId,
                              icon: CupertinoIcons.folder,
                            ),
                          ),
                          const SizedBox(height: 10),
                        ],
                        if (recents.isNotEmpty) ...[
                          _sectionLabel('Recents'),
                          ...recents.map(
                            (c) => _chatTile(c, c.id == activeId),
                          ),
                        ],
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _sectionLabel(String title) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 4),
      child: Text(
        title,
        style: const TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: MidskyColors.silver,
        ),
      ),
    );
  }

  Widget _chatTile(
    ChatConversation conv,
    bool selected, {
    IconData? icon,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: InkWell(
        borderRadius: BorderRadius.circular(9),
        onTap: () => widget.onSelectConversation(conv.id),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
          decoration: BoxDecoration(
            color: selected ? MidskyColors.darkGrey : Colors.transparent,
            borderRadius: BorderRadius.circular(9),
          ),
          child: Row(
            children: [
              if (icon != null) ...[
                Icon(icon, size: 15, color: MidskyColors.silver),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: Text(
                  conv.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                    color: selected ? MidskyColors.white : MidskyColors.silver,
                  ),
                ),
              ),
              PopupMenuButton<String>(
                icon: const Icon(
                  CupertinoIcons.ellipsis,
                  size: 14,
                  color: MidskyColors.silver,
                ),
                padding: EdgeInsets.zero,
                onSelected: (action) {
                  if (action == 'pin') {
                    widget.store.togglePinConversation(conv.id);
                  }
                },
                itemBuilder: (_) => [
                  PopupMenuItem(
                    value: 'pin',
                    child: Text(conv.pinned ? 'Unpin' : 'Pin chat'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
