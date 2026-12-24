import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../state/companion_store.dart';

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

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          'MidSky Account (Auto-Connect Rooms)',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 8),
        if (store.isSignedIn)
          Card(
            child: ListTile(
              leading: const Icon(CupertinoIcons.person_crop_circle_fill),
              title: Text(store.accountEmail ?? ''),
              subtitle: Text(
                store.desktopInRoom
                    ? 'Desktop is online in your room'
                    : 'Waiting for MidSky Desktop to sign in with this account',
              ),
              trailing: TextButton(
                onPressed: store.logoutAccount,
                child: const Text('Log Out'),
              ),
            ),
          )
        else ...[
          TextField(
            controller: _backendUrlController,
            decoration: const InputDecoration(
              labelText: 'MidSky Backend URL',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _emailController,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(
              labelText: 'Account Email',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _passwordController,
            obscureText: true,
            decoration: const InputDecoration(
              labelText: 'Password',
              border: OutlineInputBorder(),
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
              secondary: isActive ? const Icon(CupertinoIcons.check_mark_circled_solid) : null,
            ),
          );
        }),
        const SizedBox(height: 12),
        Text(
          'Host Pairing & Connection',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _urlController,
          decoration: const InputDecoration(
            labelText: 'Host WebSocket URL',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _tokenController,
          obscureText: true,
          decoration: const InputDecoration(
            labelText: 'Paired Device Token',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        FilledButton(
          onPressed: () {
            store.connect(
              url: _urlController.text.trim(),
              token: _tokenController.text.trim(),
            );
          },
          child: const Text('Connect to Desktop'),
        ),
        const SizedBox(height: 16),
        Text(
          'Voice Remote Assistant',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 8),
        DropdownButtonFormField<String>(
          value: store.selectedMic,
          decoration: const InputDecoration(
            labelText: 'Remote Microphone',
            border: OutlineInputBorder(),
          ),
          items: const [
            DropdownMenuItem(
              value: 'Phone Built-in Mic',
              child: Text('Phone Built-in Mic'),
            ),
            DropdownMenuItem(
              value: 'Bluetooth Headset Mic',
              child: Text('Bluetooth Headset Mic'),
            ),
            DropdownMenuItem(
              value: 'Desktop Studio Mic',
              child: Text('Desktop Studio Mic'),
            ),
          ],
          onChanged: (v) {
            if (v != null) store.setSelectedMic(v);
          },
        ),
        SwitchListTile(
          title: const Text('Spoken Responses'),
          subtitle: const Text('Read assistant replies aloud on mobile'),
          value: store.spokenResponses,
          onChanged: store.setSpokenResponses,
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: store.killAll,
          icon: const Icon(CupertinoIcons.power, color: Colors.redAccent),
          label: const Text('Emergency Kill-Switch (Stop All Remote Tasks)'),
        ),
      ],
    );
  }
}
