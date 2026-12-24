import 'dart:convert';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../theme/midsky_tokens.dart';

void showZoomableImage(
  BuildContext context, {
  required String base64Data,
  String title = 'Preview',
  Future<String?> Function(String base64Data)? onUploadToCloud,
}) {
  final bytes = base64Decode(base64Data);
  showDialog<void>(
    context: context,
    builder: (ctx) => Dialog.fullscreen(
      backgroundColor: MidskyColors.pureBlack,
      child: Scaffold(
        backgroundColor: MidskyColors.pureBlack,
        appBar: AppBar(
          title: Text(title),
          leading: IconButton(
            icon: const Icon(CupertinoIcons.xmark),
            onPressed: () => Navigator.pop(ctx),
          ),
          actions: [
            if (onUploadToCloud != null)
              IconButton(
                icon: const Icon(CupertinoIcons.cloud_upload),
                tooltip: 'Save to Cloudinary',
                onPressed: () async {
                  final url = await onUploadToCloud(base64Data);
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(ctx).showSnackBar(
                      SnackBar(
                        content: Text(
                          url != null
                              ? 'Saved to Cloud: $url'
                              : 'Sign in & configure Cloudinary to upload.',
                        ),
                      ),
                    );
                  }
                },
              ),
          ],
        ),
        body: Center(
          child: InteractiveViewer(
            minScale: 0.5,
            maxScale: 5.0,
            child: Image.memory(bytes, fit: BoxFit.contain),
          ),
        ),
      ),
    ),
  );
}
