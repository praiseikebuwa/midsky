import 'dart:math' as math;
import 'package:flutter/material.dart';

import '../theme/midsky_tokens.dart';

class MidskyWaveform extends StatefulWidget {
  const MidskyWaveform({super.key, required this.active});

  final bool active;

  @override
  State<MidskyWaveform> createState() => _MidskyWaveformState();
}

class _MidskyWaveformState extends State<MidskyWaveform>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    );
    if (widget.active) _ctrl.repeat();
  }

  @override
  void didUpdateWidget(covariant MidskyWaveform oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.active && !_ctrl.isAnimating) {
      _ctrl.repeat();
    } else if (!widget.active && _ctrl.isAnimating) {
      _ctrl.stop();
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (context, _) {
        return Row(
          mainAxisSize: MainAxisSize.min,
          children: List.generate(5, (i) {
            final phase = (_ctrl.value * 2 * math.pi) + (i * 0.8);
            final height = widget.active
                ? 6.0 + (math.sin(phase).abs() * 12.0)
                : 4.0;
            return Container(
              width: 3,
              height: height,
              margin: const EdgeInsets.symmetric(horizontal: 1.5),
              decoration: BoxDecoration(
                color: widget.active
                    ? MidskyColors.white
                    : MidskyColors.silver.withOpacity(0.45),
                borderRadius: BorderRadius.circular(2),
              ),
            );
          }),
        );
      },
    );
  }
}
