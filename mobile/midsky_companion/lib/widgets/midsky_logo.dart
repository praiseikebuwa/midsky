import 'package:flutter/material.dart';

import '../theme/midsky_tokens.dart';

class MidskyLogo extends StatelessWidget {
  const MidskyLogo({super.key, this.size = 28});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: MidskyColors.pureBlack,
        borderRadius: BorderRadius.circular(size * 0.25),
        border: Border.all(color: MidskyColors.slateBorder, width: 1.2),
      ),
      child: CustomPaint(
        painter: _MidskyMarkPainter(),
      ),
    );
  }
}

class _MidskyMarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;

    final primaryPaint = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [MidskyColors.white, MidskyColors.silver],
      ).createShader(Rect.fromLTWH(0, 0, w, h))
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * 0.085
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    final mPath = Path()
      ..moveTo(w * 0.22, h * 0.74)
      ..lineTo(w * 0.22, h * 0.30)
      ..lineTo(w * 0.50, h * 0.56)
      ..lineTo(w * 0.78, h * 0.30)
      ..lineTo(w * 0.78, h * 0.74);

    canvas.drawPath(mPath, primaryPaint);

    final echoPaint = Paint()
      ..color = MidskyColors.silver.withOpacity(0.35)
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * 0.045
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    final echoPath = Path()
      ..moveTo(w * 0.35, h * 0.74)
      ..lineTo(w * 0.50, h * 0.58)
      ..lineTo(w * 0.65, h * 0.74);

    canvas.drawPath(echoPath, echoPaint);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
