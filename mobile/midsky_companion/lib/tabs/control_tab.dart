import 'dart:convert';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../state/companion_store.dart';
import '../theme/midsky_tokens.dart';
import '../widgets/image_viewer.dart';

class ControlTab extends StatefulWidget {
  const ControlTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<ControlTab> createState() => _ControlTabState();
}

class _ControlTabState extends State<ControlTab> {
  final _keyController = TextEditingController();
  DateTime _lastMoveSent = DateTime.fromMillisecondsSinceEpoch(0);

  @override
  void dispose() {
    _keyController.dispose();
    super.dispose();
  }

  Widget _actionTile({
    required String label,
    IconData? icon,
    required VoidCallback onTap,
    Color? accentColor,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(11),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 10),
        decoration: BoxDecoration(
          color: MidskyColors.deepCharcoal,
          borderRadius: BorderRadius.circular(11),
          border: Border.all(
            color: accentColor ?? MidskyColors.slateBorder,
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 15, color: accentColor ?? MidskyColors.white),
              const SizedBox(width: 6),
            ],
            Flexible(
              child: Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: accentColor ?? MidskyColors.white,
                ),
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _sectionLabel(String title) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Text(
        title,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: MidskyColors.silver,
              letterSpacing: 0.9,
              fontWeight: FontWeight.w600,
            ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final dev = store.activeDevice;
    final cs = Theme.of(context).colorScheme;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Header + Stream Controls
        Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Remote Screen · ${dev.name}',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  Text(
                    store.lastControlAction,
                    style: const TextStyle(
                      fontSize: 11,
                      color: MidskyColors.silver,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            InkWell(
              borderRadius: BorderRadius.circular(999),
              onTap: store.toggleScreenStream,
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                decoration: BoxDecoration(
                  color: store.screenStreamEnabled
                      ? MidskyColors.ok.withOpacity(0.16)
                      : MidskyColors.graphite,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(
                    color: store.screenStreamEnabled
                        ? MidskyColors.ok
                        : MidskyColors.slateBorder,
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      store.screenStreamEnabled
                          ? CupertinoIcons.eye_fill
                          : CupertinoIcons.eye,
                      size: 14,
                      color: store.screenStreamEnabled
                          ? MidskyColors.ok
                          : MidskyColors.white,
                    ),
                    const SizedBox(width: 6),
                    Text(
                      store.screenStreamEnabled ? 'Live' : 'Stream',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: store.screenStreamEnabled
                            ? MidskyColors.ok
                            : MidskyColors.white,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            IconButton(
              icon: const Icon(CupertinoIcons.camera_viewfinder, size: 20),
              tooltip: 'Snap Frame',
              onPressed: store.snapScreenFrame,
            ),
            if (store.screenFrameBase64 != null)
              IconButton(
                icon: const Icon(CupertinoIcons.fullscreen, size: 19),
                tooltip: 'Zoom Screen',
                onPressed: () => showZoomableImage(
                  context,
                  base64Data: store.screenFrameBase64!,
                  title: '${dev.name} Screen',
                  onUploadToCloud: store.isSignedIn
                      ? (b64) => store.uploadImageToCloud(b64)
                      : null,
                ),
              ),
            IconButton(
              icon: const Icon(CupertinoIcons.stop_circle,
                  size: 20, color: MidskyColors.stop),
              tooltip: 'Stop All',
              onPressed: store.killAll,
            ),
          ],
        ),
        const SizedBox(height: 10),

        // Interactive Screen / Touchpad Surface (16:9 matched so tap coordinates align 1:1)
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 340),
            child: AspectRatio(
              aspectRatio: 16 / 9,
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final w = constraints.maxWidth;
                  final h = constraints.maxHeight;
                  return GestureDetector(
                    onTapDown: (details) {
                      store.sendPointer(
                        'click',
                        details.localPosition.dx / w,
                        details.localPosition.dy / h,
                      );
                    },
                    onDoubleTap: () {
                      store.sendPointer(
                          'doubleClick', store.cursorX, store.cursorY);
                    },
                    onPanUpdate: (details) {
                      final now = DateTime.now();
                      if (now.difference(_lastMoveSent).inMilliseconds < 50) {
                        return;
                      }
                      _lastMoveSent = now;
                      store.sendPointer(
                        'move',
                        details.localPosition.dx / w,
                        details.localPosition.dy / h,
                      );
                    },
                    child: Container(
                      width: w,
                      height: h,
                      decoration: BoxDecoration(
                        color: MidskyColors.pureBlack,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: MidskyColors.slateBorder),
                      ),
                      child: Stack(
                        children: [
                          if (store.screenFrameBase64 != null)
                            Positioned.fill(
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(15),
                                child: Image.memory(
                                  base64Decode(store.screenFrameBase64!),
                                  fit: BoxFit.fill,
                                  gaplessPlayback: true,
                                ),
                              ),
                            )
                          else
                            Center(
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(CupertinoIcons.desktopcomputer,
                                      size: 38,
                                      color: cs.primary.withOpacity(0.7)),
                                  const SizedBox(height: 6),
                                  Text(
                                    store.isConnected
                                        ? 'Tap Stream or Snap Frame to view desktop'
                                        : 'Interactive Touchpad (Tap to Click, Drag to Move)',
                                    style: Theme.of(context).textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                          Positioned(
                            left: (store.cursorX * w - 10).clamp(0.0, w - 20),
                            top: (store.cursorY * h - 10).clamp(0.0, h - 20),
                            child: const Icon(
                              CupertinoIcons.location_north_fill,
                              size: 20,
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
          ),
        ),
        const SizedBox(height: 14),

        // Mouse & Scroll Card
        _sectionLabel('MOUSE & SCROLL'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Left Click',
                        onTap: () => store.sendPointer(
                            'click', store.cursorX, store.cursorY),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Double Click',
                        onTap: () => store.sendPointer(
                            'doubleClick', store.cursorX, store.cursorY),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Right Click',
                        onTap: () => store.sendPointer(
                            'rightClick', store.cursorX, store.cursorY),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Scroll Up',
                        icon: CupertinoIcons.chevron_up,
                        onTap: () => store.sendPointer(
                            'scroll', store.cursorX, store.cursorY,
                            dy: -240),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Scroll Down',
                        icon: CupertinoIcons.chevron_down,
                        onTap: () => store.sendPointer(
                            'scroll', store.cursorX, store.cursorY,
                            dy: 240),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // Phone Keyboard Input
        _sectionLabel('PHONE KEYBOARD'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _keyController,
                    decoration: const InputDecoration(
                      hintText: 'Type text onto desktop...',
                      isDense: true,
                    ),
                    onSubmitted: (val) {
                      store.sendKeyboardText(val);
                      _keyController.clear();
                    },
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: () {
                    store.sendKeyboardText(_keyController.text);
                    _keyController.clear();
                  },
                  child: const Text('Type'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // Navigation & System Shortcuts
        _sectionLabel('NAVIGATION & SHORTCUTS'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Left',
                        icon: CupertinoIcons.arrow_left,
                        onTap: () =>
                            store.pressDesktopKey('left', label: 'Left'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Up',
                        icon: CupertinoIcons.arrow_up,
                        onTap: () => store.pressDesktopKey('up', label: 'Up'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Down',
                        icon: CupertinoIcons.arrow_down,
                        onTap: () =>
                            store.pressDesktopKey('down', label: 'Down'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Right',
                        icon: CupertinoIcons.arrow_right,
                        onTap: () =>
                            store.pressDesktopKey('right', label: 'Right'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Enter',
                        onTap: () =>
                            store.pressDesktopKey('enter', label: 'Enter'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Space',
                        onTap: () =>
                            store.pressDesktopKey('space', label: 'Space'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Esc',
                        onTap: () =>
                            store.pressDesktopKey('escape', label: 'Esc'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Backspace',
                        onTap: () => store.pressDesktopKey('backspace',
                            label: 'Backspace'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Switch Win',
                        onTap: () =>
                            store.pressDesktopKey('alt+tab', label: 'Alt+Tab'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Desktop',
                        onTap: () =>
                            store.pressDesktopKey('meta+d', label: 'Win+D'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Copy',
                        onTap: () =>
                            store.pressDesktopKey('ctrl+c', label: 'Ctrl+C'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Paste',
                        onTap: () =>
                            store.pressDesktopKey('ctrl+v', label: 'Ctrl+V'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Undo (Ctrl+Z)',
                        onTap: () =>
                            store.pressDesktopKey('ctrl+z', label: 'Ctrl+Z'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Save (Ctrl+S)',
                        onTap: () =>
                            store.pressDesktopKey('ctrl+s', label: 'Ctrl+S'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // Blender Remote Controls
        _sectionLabel('BLENDER REMOTE CONTROLS'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Play Animation',
                        icon: CupertinoIcons.play_fill,
                        onTap: () =>
                            store.pressDesktopKey('space', label: 'Play'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Make Table',
                        icon: CupertinoIcons.cube_box,
                        onTap: () =>
                            store.sendChatMessage('Make a table in Blender'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: _actionTile(
                        label: 'Render Preview',
                        icon: CupertinoIcons.camera,
                        onTap: () => store.sendChatMessage(
                            'Render Blender viewport preview'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _actionTile(
                        label: 'Save .blend',
                        icon: CupertinoIcons.tray_arrow_down,
                        onTap: () =>
                            store.pressDesktopKey('ctrl+s', label: 'Save'),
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
