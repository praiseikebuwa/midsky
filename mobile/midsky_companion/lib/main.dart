import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import 'screens/auth_screen.dart';
import 'screens/splash_screen.dart';
import 'state/companion_store.dart';
import 'tabs/agents_tab.dart';
import 'tabs/chat_tab.dart';
import 'tabs/control_tab.dart';
import 'tabs/files_tab.dart';
import 'tabs/home_tab.dart';
import 'tabs/settings_tab.dart';
import 'theme/midsky_tokens.dart';
import 'widgets/chat_sidebar.dart';
import 'widgets/midsky_logo.dart';

void main() {
  runApp(const MidSkyCompanionApp());
}

class MidSkyCompanionApp extends StatelessWidget {
  const MidSkyCompanionApp({
    super.key,
    this.skipSplash = false,
    this.skipAuth = false,
  });

  final bool skipSplash;
  final bool skipAuth;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'MidSky Companion',
      debugShowCheckedModeBanner: false,
      theme: buildMidskyTheme(),
      home: CompanionRootPage(skipSplash: skipSplash, skipAuth: skipAuth),
    );
  }
}

class CompanionRootPage extends StatefulWidget {
  const CompanionRootPage({
    super.key,
    this.skipSplash = false,
    this.skipAuth = false,
  });

  final bool skipSplash;
  final bool skipAuth;

  @override
  State<CompanionRootPage> createState() => _CompanionRootPageState();
}

class _CompanionRootPageState extends State<CompanionRootPage> {
  final CompanionStore _store = CompanionStore();
  late bool _showSplash = !widget.skipSplash;
  late bool _bypassAuth = widget.skipAuth;

  @override
  void dispose() {
    _store.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_showSplash) {
      return SplashScreen(
        onFinished: () => setState(() => _showSplash = false),
      );
    }
    return ListenableBuilder(
      listenable: _store,
      builder: (context, _) {
        if (!_store.isSignedIn && !_bypassAuth) {
          return AuthScreen(
            store: _store,
            onContinueOffline: () => setState(() => _bypassAuth = true),
          );
        }
        return CompanionShellPage(store: _store);
      },
    );
  }
}

class CompanionShellPage extends StatefulWidget {
  const CompanionShellPage({super.key, required this.store});

  final CompanionStore store;

  @override
  State<CompanionShellPage> createState() => _CompanionShellPageState();
}

class _CompanionShellPageState extends State<CompanionShellPage> {
  CompanionStore get _store => widget.store;
  int _tabIndex = 0;
  bool _sidebarOpen = true;

  void _openNotificationsSheet() {
    _store.markAllNotificationsRead();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) {
        return ListenableBuilder(
          listenable: _store,
          builder: (context, _) {
            return SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Notifications & Approvals',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 12),
                    if (_store.notifications.isEmpty)
                      const Padding(
                        padding: EdgeInsets.all(16),
                        child: Text('No notifications.'),
                      )
                    else
                      Flexible(
                        child: ListView.builder(
                          shrinkWrap: true,
                          itemCount: _store.notifications.length,
                          itemBuilder: (context, idx) {
                            final n = _store.notifications[idx];
                            final req = n.approval;
                            return Card(
                              child: Padding(
                                padding: const EdgeInsets.all(12),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      n.title,
                                      style: Theme.of(context)
                                          .textTheme
                                          .titleSmall,
                                    ),
                                    const SizedBox(height: 4),
                                    Text(n.body),
                                    if (req != null) ...[
                                      const SizedBox(height: 8),
                                      Wrap(
                                        spacing: 8,
                                        children: [
                                          FilledButton(
                                            onPressed: () =>
                                                _store.approve(req),
                                            child: const Text('Approve'),
                                          ),
                                          OutlinedButton(
                                            onPressed: () => _store.reject(req),
                                            child: const Text('Reject'),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _store,
      builder: (context, _) {
        final pages = [
          HomeTab(store: _store),
          ChatTab(store: _store),
          ControlTab(store: _store),
          AgentsTab(store: _store),
          FilesTab(store: _store),
          SettingsTab(store: _store),
        ];

        final isWide = MediaQuery.of(context).size.width >= 900;

        return Scaffold(
          drawer: isWide
              ? null
              : Drawer(
                  backgroundColor: MidskyColors.deepCharcoal,
                  child: ChatSidebar(
                    store: _store,
                    onSelectConversation: (id) {
                      _store.selectConversation(id);
                      setState(() => _tabIndex = 1);
                      Navigator.pop(context);
                    },
                    onClose: () => Navigator.pop(context),
                  ),
                ),
          appBar: AppBar(
            leading: isWide
                ? IconButton(
                    icon: const Icon(CupertinoIcons.sidebar_left),
                    tooltip: 'Toggle Sidebar',
                    onPressed: () =>
                        setState(() => _sidebarOpen = !_sidebarOpen),
                  )
                : null,
            title: Row(
              children: [
                const MidskyLogo(size: 30),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'MidSky Companion',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                          letterSpacing: -0.2,
                        ),
                      ),
                      Text(
                        '${_store.activeDevice.name} · ${_store.connectionStatus}',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                              color: MidskyColors.silver,
                            ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            actions: [
              PopupMenuButton<String>(
                icon: const Icon(CupertinoIcons.desktopcomputer),
                tooltip: 'Switch Computer',
                onSelected: (val) {
                  if (val == '__refresh__') {
                    _store.refreshAll();
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Refreshing Desktop status & files...'),
                      ),
                    );
                  } else {
                    _store.selectDevice(val);
                  }
                },
                itemBuilder: (context) => [
                  ..._store.devices.map(
                    (d) => PopupMenuItem<String>(
                      value: d.id,
                      child: Text(
                        '${d.name} (${d.online ? "Online" : "Offline"})',
                      ),
                    ),
                  ),
                  const PopupMenuDivider(),
                  const PopupMenuItem<String>(
                    value: '__refresh__',
                    child: Text('Refresh Status & Files'),
                  ),
                ],
              ),
              IconButton(
                icon: Badge(
                  isLabelVisible: _store.unreadNotifications > 0,
                  label: Text('${_store.unreadNotifications}'),
                  child: const Icon(CupertinoIcons.bell),
                ),
                tooltip: 'Notifications & Approvals',
                onPressed: _openNotificationsSheet,
              ),
              IconButton(
                icon: const Icon(CupertinoIcons.power),
                tooltip: 'Kill All Remote Sessions',
                onPressed: () {
                  _store.killAll();
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Emergency Stop sent to MidSky Desktop'),
                    ),
                  );
                },
              ),
            ],
          ),
          body: Row(
            children: [
              if (isWide && _sidebarOpen)
                Container(
                  decoration: const BoxDecoration(
                    border: Border(
                      right: BorderSide(color: MidskyColors.slateBorder),
                    ),
                  ),
                  child: ChatSidebar(
                    store: _store,
                    onSelectConversation: (id) {
                      _store.selectConversation(id);
                      setState(() => _tabIndex = 1);
                    },
                    onClose: () => setState(() => _sidebarOpen = false),
                  ),
                ),
              Expanded(
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 760),
                    child: AnimatedSwitcher(
                      duration: MidskyDurations.quick,
                      switchInCurve: Curves.easeOutCubic,
                      child: KeyedSubtree(
                        key: ValueKey<int>(_tabIndex),
                        child: pages[_tabIndex],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _tabIndex,
            onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
            destinations: const [
              NavigationDestination(
                icon: Icon(CupertinoIcons.house),
                selectedIcon: Icon(CupertinoIcons.house_fill),
                label: 'Home',
              ),
              NavigationDestination(
                icon: Icon(CupertinoIcons.chat_bubble),
                selectedIcon: Icon(CupertinoIcons.chat_bubble_fill),
                label: 'Chat',
              ),
              NavigationDestination(
                icon: Icon(CupertinoIcons.hand_draw),
                selectedIcon: Icon(CupertinoIcons.hand_draw_fill),
                label: 'Control',
              ),
              NavigationDestination(
                icon: Icon(CupertinoIcons.sparkles),
                selectedIcon: Icon(CupertinoIcons.sparkles),
                label: 'Agents',
              ),
              NavigationDestination(
                icon: Icon(CupertinoIcons.folder),
                selectedIcon: Icon(CupertinoIcons.folder_fill),
                label: 'Files',
              ),
              NavigationDestination(
                icon: Icon(CupertinoIcons.gear),
                selectedIcon: Icon(CupertinoIcons.gear_solid),
                label: 'Settings',
              ),
            ],
          ),
        );
      },
    );
  }
}
