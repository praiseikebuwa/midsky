import 'remote_socket_io.dart' if (dart.library.html) 'remote_socket_web.dart'
    as impl;

abstract class PlatformSocket {
  bool get isConnected;
  Future<void> connect(
    String url, {
    required void Function(String data) onData,
    required void Function() onDone,
    required void Function(Object error) onError,
  });
  void send(String data);
  Future<void> close();
}

PlatformSocket createPlatformSocket() => impl.createSocket();
Future<Map<String, dynamic>> postJson(String url, Map<String, dynamic> body) =>
    impl.postJson(url, body);
void openExternalUrl(String url) => impl.openExternalUrl(url);
