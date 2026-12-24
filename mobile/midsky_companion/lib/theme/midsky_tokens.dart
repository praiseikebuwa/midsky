import 'package:flutter/material.dart';

class MidskyColors {
  static const Color pureBlack = Color(0xFF050506);
  static const Color deepCharcoal = Color(0xFF0B0C0E);
  static const Color graphite = Color(0xFF14161A);
  static const Color darkGrey = Color(0xFF1C1F24);
  static const Color slateBorder = Color(0xFF282C34);
  static const Color silver = Color(0xFFB8BEC8);
  static const Color brightSilver = Color(0xFFD4D8E0);
  static const Color white = Color(0xFFF5F7FA);

  static const Color ok = Color(0xFF4FD1A5);
  static const Color warn = Color(0xFFE5B963);
  static const Color stop = Color(0xFFE07872);
}

class MidskySpacing {
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
}

class MidskyRadius {
  static const double control = 10;
  static const double card = 16;
  static const double pill = 999;
}

class MidskyDurations {
  static const Duration quick = Duration(milliseconds: 180);
  static const Duration standard = Duration(milliseconds: 280);
}

ThemeData buildMidskyTheme() {
  const scheme = ColorScheme.dark(
    brightness: Brightness.dark,
    primary: MidskyColors.white,
    onPrimary: MidskyColors.pureBlack,
    primaryContainer: MidskyColors.darkGrey,
    onPrimaryContainer: MidskyColors.white,
    secondary: MidskyColors.silver,
    onSecondary: MidskyColors.pureBlack,
    secondaryContainer: MidskyColors.graphite,
    onSecondaryContainer: MidskyColors.brightSilver,
    surface: MidskyColors.deepCharcoal,
    onSurface: MidskyColors.white,
    surfaceContainerLowest: MidskyColors.pureBlack,
    surfaceContainerLow: MidskyColors.deepCharcoal,
    surfaceContainer: MidskyColors.graphite,
    surfaceContainerHigh: MidskyColors.darkGrey,
    surfaceContainerHighest: Color(0xFF262A32),
    outline: MidskyColors.slateBorder,
    outlineVariant: Color(0xFF1E2229),
    error: MidskyColors.stop,
    errorContainer: Color(0xFF2A1617),
  );

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    colorScheme: scheme,
    scaffoldBackgroundColor: MidskyColors.pureBlack,
    appBarTheme: const AppBarTheme(
      backgroundColor: MidskyColors.deepCharcoal,
      foregroundColor: MidskyColors.white,
      elevation: 0,
      scrolledUnderElevation: 0,
      surfaceTintColor: Colors.transparent,
    ),
    cardTheme: CardThemeData(
      color: MidskyColors.graphite,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(MidskyRadius.card),
        side: const BorderSide(color: MidskyColors.slateBorder, width: 1),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: MidskyColors.deepCharcoal,
      indicatorColor: MidskyColors.darkGrey,
      surfaceTintColor: Colors.transparent,
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return TextStyle(
          fontSize: 11,
          fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
          color: selected ? MidskyColors.white : MidskyColors.silver,
        );
      }),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return IconThemeData(
          color: selected ? MidskyColors.white : MidskyColors.silver,
          size: 22,
        );
      }),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: MidskyColors.white,
        foregroundColor: MidskyColors.pureBlack,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(MidskyRadius.control),
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: MidskyColors.white,
        side: const BorderSide(color: MidskyColors.slateBorder),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(MidskyRadius.control),
        ),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: MidskyColors.graphite,
      selectedColor: MidskyColors.darkGrey,
      side: const BorderSide(color: MidskyColors.slateBorder),
      labelStyle: const TextStyle(color: MidskyColors.white, fontSize: 12),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(MidskyRadius.pill),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: MidskyColors.deepCharcoal,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(MidskyRadius.control),
        borderSide: const BorderSide(color: MidskyColors.slateBorder),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(MidskyRadius.control),
        borderSide: const BorderSide(color: MidskyColors.slateBorder),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(MidskyRadius.control),
        borderSide: const BorderSide(color: MidskyColors.white),
      ),
    ),
  );
}
