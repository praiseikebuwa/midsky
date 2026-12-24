import 'package:flutter/cupertino.dart';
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
      clipBehavior: Clip.antiAlias,
      child: Image.asset(
        'assets/midsky-logo.png',
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) => Center(
          child: Icon(
            CupertinoIcons.cloud_moon_fill,
            size: size * 0.58,
            color: MidskyColors.white,
          ),
        ),
      ),
    );
  }
}
