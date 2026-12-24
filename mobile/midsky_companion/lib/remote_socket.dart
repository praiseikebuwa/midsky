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
Future<bool> startMicRecording() => impl.startMicRecording();
Future<Map<String, String>?> stopMicRecording() => impl.stopMicRecording();
Future<void> saveAuthSession(Map<String, String> session) =>
    impl.saveAuthSession(session);
Future<Map<String, String>?> loadAuthSession() => impl.loadAuthSession();
Future<void> clearAuthSession() => impl.clearAuthSession();
Future<Map<String, dynamic>> postJsonWithAuth(
  String url,
  Map<String, dynamic> body,
  String token,
) =>
    impl.postJsonWithAuth(url, body, token);
Future<Map<String, String>?> pickLocalFile({String accept = '*/*'}) =>
    impl.pickLocalFile(accept: accept);
void downloadBase64File(String name, String mimeType, String base64Data) =>
    impl.downloadBase64File(name, mimeType, base64Data);
void speakText(String text) => impl.speakText(text);
Future<List<String>> listMicrophones() => impl.listMicrophones();
