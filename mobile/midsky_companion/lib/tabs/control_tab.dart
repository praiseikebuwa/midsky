import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../state/companion_store.dart';

class ControlTab extends StatefulWidget {
  const ControlTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<ControlTab> createState() => _ControlTabState();
}

class _ControlTabState extends State<ControlTab> {
  final _keyController = TextEditingController();

  @override
  void dispose() {
    _keyController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final dev = store.activeDevice;
    final cs = Theme.of(context).colorScheme;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Remote Screen · ${dev.name}',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            FilledButton.tonalIcon(
              onPressed: () => store.killAll(),
              icon: const Icon(CupertinoIcons.stop_circle),
              label: const Text('Stop All'),
            ),
          ],
        ),
        const SizedBox(height: 8),

        // Interactive Screen / Touchpad Surface
        LayoutBuilder(
          builder: (context, constraints) {
            final w = constraints.maxWidth;
            const h = 230.0;
            return GestureDetector(
              onTapDown: (details) {
                store.sendPointer(
                  'click',
                  details.localPosition.dx / w,
                  details.localPosition.dy / h,
                );
              },
              onPanUpdate: (details) {
                store.sendPointer(
                  'move',
                  details.localPosition.dx / w,
                  details.localPosition.dy / h,
                );
              },
              child: Container(
                height: h,
                width: w,
                decoration: BoxDecoration(
                  color: const Color(0xFF0F172A),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: cs.outlineVariant),
                ),
                child: Stack(
                  children: [
                    Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(CupertinoIcons.desktopcomputer,
                              size: 40, color: cs.primary.withOpacity(0.7)),
                          const SizedBox(height: 6),
                          Text(
                            store.isConnected
                                ? 'Live Desktop Stream'
                                : 'Interactive Touchpad (Tap to Click, Drag to Move)',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            store.lastControlAction,
                            style: TextStyle(
                              fontSize: 11,
                              color: cs.primary,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Positioned(
                      left: (store.cursorX * w - 10).clamp(0.0, w - 20),
                      top: (store.cursorY * h - 10).clamp(0.0, h - 20),
                      child: Icon(
                        CupertinoIcons.location_north_fill,
                        size: 20,
                        color: cs.primary,
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
        const SizedBox(height: 10),

        // Mouse & Scroll Buttons
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            FilledButton.tonal(
              onPressed: () =>
                  store.sendPointer('click', store.cursorX, store.cursorY),
              child: const Text('Left Click'),
            ),
            FilledButton.tonal(
              onPressed: () =>
                  store.sendPointer('rightClick', store.cursorX, store.cursorY),
              child: const Text('Right Click'),
            ),
            FilledButton.tonal(
              onPressed: () => store.sendPointer(
                  'scroll', store.cursorX, store.cursorY,
                  dy: -240),
              child: const Text('Scroll Up'),
            ),
            FilledButton.tonal(
              onPressed: () => store.sendPointer(
                  'scroll', store.cursorX, store.cursorY,
                  dy: 240),
              child: const Text('Scroll Down'),
            ),
          ],
        ),

        const SizedBox(height: 14),

        // Phone Keyboard Input
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _keyController,
                decoration: const InputDecoration(
                  labelText: 'Type with Phone Keyboard',
                  isDense: true,
                  border: OutlineInputBorder(),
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

        const SizedBox(height: 16),

        // Remote Blender Controls
        Text(
          'Blender Remote Controls',
          style: Theme.of(context).textTheme.titleSmall,
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            ActionChip(
              avatar: const Icon(CupertinoIcons.play_fill, size: 18),
              label: const Text('Play Animation'),
              onPressed: () => store.sendChatMessage('Play Blender animation'),
            ),
            ActionChip(
              avatar: const Icon(CupertinoIcons.camera, size: 18),
              label: const Text('Render Preview'),
              onPressed: () =>
                  store.sendChatMessage('Render Blender viewport preview'),
            ),
            ActionChip(
              avatar: const Icon(CupertinoIcons.tray_arrow_down, size: 18),
              label: const Text('Save .blend'),
              onPressed: () => store.sendChatMessage('Save Blender project'),
            ),
          ],
        ),
      ],
    );
  }
}
