import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../state/companion_store.dart';
import '../theme/midsky_tokens.dart';

class SettingsTab extends StatefulWidget {
  const SettingsTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<SettingsTab> createState() => _SettingsTabState();
}

class _SettingsTabState extends State<SettingsTab> {
  late final TextEditingController _urlController;
  final _tokenController = TextEditingController();
  late final TextEditingController _backendUrlController;
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _urlController = TextEditingController(
      text: widget.store.activeDevice.hostUrl,
    );
    _backendUrlController = TextEditingController(
      text: widget.store.backendUrl,
    );
    widget.store.refreshMicrophones();
  }

  @override
  void dispose() {
    _urlController.dispose();
    _tokenController.dispose();
    _backendUrlController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final mics = store.availableMics;
    final selectedMic =
        mics.contains(store.selectedMic) ? store.selectedMic : mics.first;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          'MidSky Account (Cloud Relay)',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 8),
        if (store.isSignedIn)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(CupertinoIcons.person_crop_circle_fill),
                    title: Text(store.accountEmail ?? ''),
                    subtitle: Text(
                      '${store.backendUrl}\n${store.desktopInRoom ? "Desktop is online in your room" : "Waiting for MidSky Desktop to sign in"}',
                    ),
                    isThreeLine: true,
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: [
                      OutlinedButton.icon(
                        onPressed: store.reconnectAccount,
                        icon: const Icon(CupertinoIcons.refresh, size: 15),
                        label: const Text('Reconnect'),
                      ),
                      TextButton(
                        onPressed: store.logoutAccount,
                        child: const Text('Log Out'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          )
        else
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextField(
                    controller: _backendUrlController,
                    decoration: const InputDecoration(
                      labelText: 'MidSky Backend URL',
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _emailController,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: 'Account Email',
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _passwordController,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Password',
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    children: [
                      FilledButton(
                        onPressed: () => store.loginAccount(
                          backendUrl: _backendUrlController.text,
                          email: _emailController.text,
                          password: _passwordController.text,
                        ),
                        child: const Text('Log In'),
                      ),
                      OutlinedButton(
                        onPressed: () => store.loginAccount(
                          backendUrl: _backendUrlController.text,
                          email: _emailController.text,
                          password: _passwordController.text,
                          register: true,
                        ),
                        child: const Text('Create Account'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        const SizedBox(height: 16),
        Text(
          'Paired Computers (${store.devices.length})',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 8),
        ...store.devices.map((d) {
          final isActive = d.id == store.activeDevice.id;
          return Card(
            child: RadioListTile<String>(
              value: d.id,
              groupValue: store.activeDevice.id,
              onChanged: (val) {
                if (val != null) {
                  store.selectDevice(val);
                  _urlController.text = store.activeDevice.hostUrl;
                }
              },
              title: Text(d.name),
              subtitle: Text('${d.os} · ${d.online ? "Online" : "Offline"}'),
              secondary: isActive
                  ? const Icon(CupertinoIcons.check_mark_circled_solid)
                  : null,
            ),
          );
        }),
        const SizedBox(height: 12),
        Card(
          child: ExpansionTile(
            initiallyExpanded: !store.isSignedIn,
            title: const Text('Advanced: Local Host Pairing'),
            subtitle: const Text(
              'Direct local WebSocket connection (ws://127.0.0.1:9443)',
              style: TextStyle(fontSize: 12, color: MidskyColors.silver),
            ),
            childrenPadding: const EdgeInsets.fromLTRB(14, 4, 14, 14),
            children: [
              TextField(
                controller: _urlController,
                decoration: const InputDecoration(
                  labelText: 'Host WebSocket URL',
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _tokenController,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Paired Device Token',
                ),
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () {
                    store.connect(
                      url: _urlController.text.trim(),
                      token: _tokenController.text.trim(),
                    );
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(
                            'Connecting to ${_urlController.text.trim()}...'),
                      ),
                    );
                  },
                  child: const Text('Connect to Desktop'),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Text(
          'Voice Remote Assistant',
          style: Theme.of(context).textTheme.titleMedium,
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
                      child: DropdownButtonFormField<String>(
                        value: selectedMic,
                        decoration: const InputDecoration(
                          labelText: 'Remote Microphone',
                        ),
                        items: mics
                            .map((m) => DropdownMenuItem(
                                  value: m,
                                  child: Text(
                                    m,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) store.setSelectedMic(v);
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton(
                      icon: const Icon(CupertinoIcons.refresh),
                      tooltip: 'Detect Microphones',
                      onPressed: store.refreshMicrophones,
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Spoken Responses'),
                  subtitle: const Text(
                      'Read assistant replies aloud using Speech Synthesis'),
                  value: store.spokenResponses,
                  onChanged: store.setSpokenResponses,
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: () {
            store.killAll();
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(
                content: Text('Emergency Stop sent to MidSky Desktop'),
              ),
            );
          },
          icon: const Icon(CupertinoIcons.power, color: Colors.redAccent),
          label: const Text('Emergency Kill-Switch (Stop All Remote Tasks)'),
        ),
      ],
    );
  }
}
