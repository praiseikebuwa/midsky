import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../models.dart';
import '../state/companion_store.dart';
import '../theme/midsky_tokens.dart';

class HomeTab extends StatefulWidget {
  const HomeTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<HomeTab> createState() => _HomeTabState();
}

class _HomeTabState extends State<HomeTab> {
  final _clipController = TextEditingController();
  String _clipKind = 'text';

  @override
  void dispose() {
    _clipController.dispose();
    super.dispose();
  }

  IconData _appIcon(String name) {
    switch (name) {
      case 'view_in_ar':
        return CupertinoIcons.cube_box;
      case 'code':
        return CupertinoIcons.chevron_left_slash_chevron_right;
      case 'public':
        return CupertinoIcons.globe;
      case 'brush':
        return CupertinoIcons.paintbrush;
      case 'folder_open':
        return CupertinoIcons.folder_open;
      default:
        return CupertinoIcons.square_grid_2x2;
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final dev = store.activeDevice;
    final cs = Theme.of(context).colorScheme;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Connection & Active Computer Card
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(
                      store.isConnected
                          ? CupertinoIcons.cloud_fill
                          : CupertinoIcons.desktopcomputer,
                      color: store.isConnected ? Colors.greenAccent : cs.primary,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            dev.name,
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          Text(
                            '${dev.os} · ${store.connectionStatus}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                    FilledButton.tonal(
                      onPressed: () {
                        if (store.isConnected) {
                          store.disconnect();
                        } else {
                          _promptAndConnect(context, store, dev.hostUrl);
                        }
                      },
                      child: Text(store.isConnected ? 'Disconnect' : 'Connect'),
                    ),
                  ],
                ),
                if (dev.isResourceConstrained) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.amber.withOpacity(0.15),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Colors.amber.withOpacity(0.5)),
                    ),
                    child: const Row(
                      children: [
                        Icon(CupertinoIcons.exclamationmark_triangle_fill, color: Colors.amber),
                        SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'High resource usage detected. Heavy Blender renders may slow down.',
                            style: TextStyle(fontSize: 12),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),

        const SizedBox(height: 12),

        // Pending Approvals (if any)
        if (store.approvals.isNotEmpty) ...[
          Text(
            'Pending Approvals (${store.approvals.length})',
            style: Theme.of(context).textTheme.titleSmall,
          ),
          const SizedBox(height: 6),
          ...store.approvals.map(
            (req) => Card(
              color: cs.errorContainer.withOpacity(0.28),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'MidSky needs your approval · ${req.risk}',
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                    const SizedBox(height: 4),
                    Text('Action: ${req.action}'),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      children: [
                        FilledButton(
                          onPressed: () => store.approve(req),
                          child: const Text('Approve'),
                        ),
                        OutlinedButton(
                          onPressed: () => store.reject(req),
                          child: const Text('Reject'),
                        ),
                        TextButton(
                          onPressed: () => _showApprovalDetails(context, req),
                          child: const Text('View details'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
        ],

        // Computer Health Monitor
        Text(
          'Computer Health Monitor',
          style: Theme.of(context).textTheme.titleSmall,
        ),
        const SizedBox(height: 6),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _metricRow('CPU', dev.cpuPercent),
                _metricRow('RAM', dev.ramPercent),
                _metricRow('GPU', dev.gpuPercent),
                _metricRow('Storage', dev.storagePercent),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  runSpacing: 6,
                  children: [
                    if (dev.temperatureC != null)
                      Chip(
                        avatar: const Icon(CupertinoIcons.thermometer, size: 16),
                        label: Text('${dev.temperatureC}°C'),
                      ),
                    if (dev.batteryPercent != null)
                      Chip(
                        avatar: const Icon(CupertinoIcons.battery_75_percent, size: 16),
                        label: Text('${dev.batteryPercent}%'),
                      ),
                    ...dev.runningApps.map((a) => Chip(label: Text(a))),
                  ],
                ),
              ],
            ),
          ),
        ),

        const SizedBox(height: 12),

        // Mobile-to-Desktop Clipboard
        Text(
          'Mobile-to-Desktop Clipboard',
          style: Theme.of(context).textTheme.titleSmall,
        ),
        const SizedBox(height: 6),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  children: ['text', 'link', 'code', 'image'].map((k) {
                    return ChoiceChip(
                      label: Text(k.toUpperCase()),
                      selected: _clipKind == k,
                      onSelected: (_) => setState(() => _clipKind = k),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _clipController,
                        decoration: InputDecoration(
                          hintText: 'Send $_clipKind to ${dev.name}...',
                          isDense: true,
                          border: const OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton.icon(
                      onPressed: () {
                        store.sendClipboard(_clipKind, _clipController.text);
                        _clipController.clear();
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text('Sent $_clipKind to ${dev.name}'),
                          ),
                        );
                      },
                      icon: const Icon(CupertinoIcons.paperplane_fill),
                      label: const Text('Push'),
                    ),
                  ],
                ),
                if (store.clipboardHistory.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    'Last pushed: [${store.clipboardHistory.first.kind}] ${store.clipboardHistory.first.content}',
                    style: Theme.of(context).textTheme.bodySmall,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ],
            ),
          ),
        ),

        const SizedBox(height: 14),

        // Desktop Application Launcher
        Text(
          'DESKTOP APPLICATION LAUNCHER',
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: MidskyColors.silver,
                letterSpacing: 0.9,
                fontWeight: FontWeight.w600,
              ),
        ),
        const SizedBox(height: 8),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: store.appShortcuts.asMap().entries.map((entry) {
                final idx = entry.key;
                final shortcut = entry.value;
                return Expanded(
                  child: Padding(
                    padding: EdgeInsets.only(
                      right: idx < store.appShortcuts.length - 1 ? 8 : 0,
                    ),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: () {
                        store.launchApp(shortcut);
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text('Launching ${shortcut.name}...'),
                          ),
                        );
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          vertical: 12,
                          horizontal: 10,
                        ),
                        decoration: BoxDecoration(
                          color: MidskyColors.deepCharcoal,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: MidskyColors.slateBorder),
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              width: 36,
                              height: 36,
                              decoration: BoxDecoration(
                                color: MidskyColors.darkGrey,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Icon(
                                _appIcon(shortcut.iconName),
                                size: 18,
                                color: MidskyColors.white,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              shortcut.name,
                              style: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: MidskyColors.white,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            const SizedBox(height: 2),
                            Text(
                              shortcut.subtitle,
                              style: const TextStyle(
                                fontSize: 10,
                                color: MidskyColors.silver,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
        ),

        const SizedBox(height: 14),

        // Quick System Controls
        Text(
          'QUICK SYSTEM CONTROLS',
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: MidskyColors.silver,
                letterSpacing: 0.9,
                fontWeight: FontWeight.w600,
              ),
        ),
        const SizedBox(height: 8),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _controlTile(
                        icon: CupertinoIcons.volume_off,
                        label: 'Mute Volume',
                        onTap: () => store.setDesktopVolume(0),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _controlTile(
                        icon: CupertinoIcons.volume_down,
                        label: 'Volume 50%',
                        onTap: () => store.setDesktopVolume(50),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: _controlTile(
                        icon: CupertinoIcons.volume_up,
                        label: 'Volume 100%',
                        onTap: () => store.setDesktopVolume(100),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _controlTile(
                        icon: CupertinoIcons.refresh,
                        label: 'Sync Desktop',
                        onTap: store.refreshAll,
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

  Widget _controlTile({
    required IconData icon,
    required String label,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 12),
        decoration: BoxDecoration(
          color: MidskyColors.deepCharcoal,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: MidskyColors.slateBorder),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 17, color: MidskyColors.white),
            const SizedBox(width: 8),
            Flexible(
              child: Text(
                label,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: MidskyColors.white,
                ),
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _metricRow(String label, double percent) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        children: [
          SizedBox(width: 64, child: Text(label)),
          Expanded(
            child: LinearProgressIndicator(
              value: (percent / 100).clamp(0.0, 1.0),
              minHeight: 8,
              borderRadius: BorderRadius.circular(4),
            ),
          ),
          const SizedBox(width: 10),
          SizedBox(
            width: 40,
            child: Text('${percent.round()}%', textAlign: TextAlign.right),
          ),
        ],
      ),
    );
  }

  void _showApprovalDetails(BuildContext context, RemoteApprovalRequest req) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('${req.tool} · ${req.risk} Risk'),
        content: Text(
          req.details.isNotEmpty ? req.details : req.action,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  void _promptAndConnect(
    BuildContext context,
    CompanionStore store,
    String hostUrl,
  ) {
    final emailCtrl = TextEditingController();
    final passCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Connect to MidSky Desktop'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Account Email (Auto-Connect)',
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: passCtrl,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Account Password',
                ),
              ),
              const SizedBox(height: 12),
              const Text('— or use 6-Digit Pairing Code —',
                  style: TextStyle(fontSize: 11)),
              const SizedBox(height: 8),
              TextField(
                controller: codeCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: '6-Digit Pairing Code',
                  hintText: 'e.g. 482910',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              Navigator.pop(ctx);
              if (emailCtrl.text.trim().isNotEmpty) {
                store.loginAccount(
                  email: emailCtrl.text.trim(),
                  password: passCtrl.text,
                );
              } else if (codeCtrl.text.trim().isNotEmpty) {
                store.pairAndConnect(code: codeCtrl.text.trim());
              }
            },
            child: const Text('Connect'),
          ),
        ],
      ),
    );
  }
}
