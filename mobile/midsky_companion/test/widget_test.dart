import 'package:flutter_test/flutter_test.dart';
import 'package:midsky_companion/main.dart';
import 'package:midsky_companion/remote_client.dart';

void main() {
  testWidgets('MidSkyCompanionApp shows login screen and enters 6-tab control centre',
      (WidgetTester tester) async {
    await tester.pumpWidget(const MidSkyCompanionApp(skipSplash: true));
    expect(find.text('Log in to MidSky'), findsOneWidget);
    expect(find.text('Open Backend Web Portal'), findsOneWidget);

    final bypassBtn = find.text('Use 6-Digit Pairing Code Instead');
    await tester.ensureVisible(bypassBtn);
    await tester.pumpAndSettle();
    await tester.tap(bypassBtn);
    await tester.pumpAndSettle();

    expect(find.text('MidSky Companion'), findsOneWidget);
    expect(find.text('Computer Health Monitor'), findsOneWidget);
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Chat'), findsOneWidget);
    expect(find.text('Control'), findsOneWidget);
    expect(find.text('Agents'), findsOneWidget);
    expect(find.text('Files'), findsOneWidget);
    expect(find.text('Settings'), findsOneWidget);

    await tester.tap(find.text('Chat'));
    await tester.pumpAndSettle();
    expect(find.text('What can I help with?'), findsOneWidget);

    await tester.tap(find.text('Agents'));
    await tester.pumpAndSettle();
    expect(find.text('No tasks in this category.'), findsOneWidget);
  });

  test('RemoteApprovalRequest parses approval payload', () {
    final req = RemoteApprovalRequest.fromJson({
      'id': 'apr-1',
      'tool': 'files.delete',
      'action': 'delete',
      'risk': 'HIGH',
    });
    expect(req.id, 'apr-1');
    expect(req.tool, 'files.delete');
    expect(req.risk, 'HIGH');
  });
}
