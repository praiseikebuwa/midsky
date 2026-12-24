import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../remote_socket.dart';
import '../state/companion_store.dart';
import '../theme/midsky_tokens.dart';
import '../widgets/midsky_logo.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({
    super.key,
    required this.store,
    required this.onContinueOffline,
  });

  final CompanionStore store;
  final VoidCallback onContinueOffline;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  late final TextEditingController _backendCtrl;
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  bool _isRegister = false;
  bool _submitting = false;
  bool _obscurePassword = true;

  @override
  void initState() {
    super.initState();
    _backendCtrl = TextEditingController(text: widget.store.backendUrl);
  }

  @override
  void dispose() {
    _backendCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _submitting = true);
    await widget.store.loginAccount(
      backendUrl: _backendCtrl.text,
      email: _emailCtrl.text,
      password: _passwordCtrl.text,
      register: _isRegister,
    );
    if (mounted) {
      setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final hasError = store.connectionStatus.startsWith('Error:');

    return Scaffold(
      backgroundColor: MidskyColors.pureBlack,
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Center(child: MidskyLogo(size: 52)),
                    const SizedBox(height: 16),
                    Text(
                      _isRegister ? 'Create MidSky Account' : 'Log in to MidSky',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w700,
                        letterSpacing: -0.4,
                      ),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Connect your phone and laptop from anywhere using the same MidSky account.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 13,
                        color: MidskyColors.silver,
                      ),
                    ),
                    const SizedBox(height: 18),
                    SegmentedButton<bool>(
                      segments: const [
                        ButtonSegment(value: false, label: Text('Log In')),
                        ButtonSegment(value: true, label: Text('Create Account')),
                      ],
                      selected: {_isRegister},
                      onSelectionChanged: (s) =>
                          setState(() => _isRegister = s.first),
                    ),
                    const SizedBox(height: 16),
                    if (_isRegister) ...[
                      TextField(
                        controller: _nameCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Display Name',
                          prefixIcon: Icon(CupertinoIcons.person),
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],
                    TextField(
                      controller: _emailCtrl,
                      keyboardType: TextInputType.emailAddress,
                      decoration: const InputDecoration(
                        labelText: 'Email Address',
                        prefixIcon: Icon(CupertinoIcons.mail),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _passwordCtrl,
                      obscureText: _obscurePassword,
                      onSubmitted: (_) => _submit(),
                      decoration: InputDecoration(
                        labelText: 'Password',
                        prefixIcon: const Icon(CupertinoIcons.lock),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _obscurePassword
                                ? CupertinoIcons.eye
                                : CupertinoIcons.eye_slash,
                          ),
                          onPressed: () => setState(
                            () => _obscurePassword = !_obscurePassword,
                          ),
                        ),
                      ),
                    ),
                    if (hasError) ...[
                      const SizedBox(height: 10),
                      Text(
                        store.connectionStatus,
                        style: const TextStyle(
                          color: MidskyColors.stop,
                          fontSize: 12,
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: _submitting ? null : _submit,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        child: Text(
                          _submitting
                              ? 'Connecting...'
                              : _isRegister
                                  ? 'Create Account & Connect'
                                  : 'Log In & Connect',
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: () {
                        final raw = _backendCtrl.text.trim();
                        if (raw.isNotEmpty) openExternalUrl(raw);
                      },
                      icon: const Icon(CupertinoIcons.arrow_up_right_square),
                      label: const Text('Open Backend Web Portal'),
                    ),
                    const SizedBox(height: 6),
                    TextButton(
                      onPressed: widget.onContinueOffline,
                      child: const Text('Use 6-Digit Pairing Code Instead'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
