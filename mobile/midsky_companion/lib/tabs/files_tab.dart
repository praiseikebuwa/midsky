import 'dart:convert';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../models.dart';
import '../remote_socket.dart';
import '../state/companion_store.dart';
import '../widgets/image_viewer.dart';

class FilesTab extends StatefulWidget {
  const FilesTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<FilesTab> createState() => _FilesTabState();
}

class _FilesTabState extends State<FilesTab> {
  String _kindFilter = 'all';

  IconData _fileIcon(String kind) {
    switch (kind) {
      case 'blender':
        return CupertinoIcons.cube_box;
      case 'video':
        return CupertinoIcons.film;
      case 'image':
        return CupertinoIcons.photo;
      default:
        return CupertinoIcons.doc_text;
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final items = _kindFilter == 'all'
        ? store.files
        : store.files.where((f) => f.kind == _kindFilter).toList();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Approved Desktop Files',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            IconButton(
              icon: const Icon(CupertinoIcons.refresh),
              tooltip: 'Refresh Files',
              onPressed: store.refreshAll,
            ),
            FilledButton.tonalIcon(
              onPressed: () {
                store.uploadMobileFile(
                  'mobile_upload_${store.files.length + 1}.png',
                  'image',
                );
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text('Uploaded file to ${store.activeDevice.name}'),
                  ),
                );
              },
              icon: const Icon(CupertinoIcons.arrow_up_doc),
              label: const Text('Upload'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          children: ['all', 'blender', 'video', 'image', 'document'].map((k) {
            return ChoiceChip(
              label: Text(k.toUpperCase()),
              selected: _kindFilter == k,
              onSelected: (_) => setState(() => _kindFilter = k),
            );
          }).toList(),
        ),
        const SizedBox(height: 12),
        if (items.isEmpty)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(
              child: Text('No files yet. Connect to MidSky Desktop to browse approved folders.'),
            ),
          ),
        ...items.map(
          (f) => Card(
            child: ListTile(
              leading: Icon(_fileIcon(f.kind)),
              title: Text(f.name),
              subtitle: Text('${f.folder} · ${f.sizeLabel} · ${f.modifiedLabel}'),
              trailing: Wrap(
                spacing: 4,
                children: [
                  IconButton(
                    icon: const Icon(CupertinoIcons.eye),
                    tooltip: 'Preview',
                    onPressed: () => _previewFile(context, f),
                  ),
                  IconButton(
                    icon: const Icon(CupertinoIcons.cloud_download),
                    tooltip: 'Download / Share',
                    onPressed: () {
                      openExternalUrl(store.fileDownloadUrl(f.id));
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  void _previewFile(BuildContext context, DesktopFileItem f) {
    widget.store.requestFilePreview(f.id);
    showDialog<void>(
      context: context,
      builder: (ctx) => ListenableBuilder(
        listenable: widget.store,
        builder: (context, _) {
          final data = widget.store.previewFileData;
          final b64 = data?['base64']?.toString();
          final mime = data?['mime']?.toString() ?? '';
          Widget body;
          if (b64 != null && mime.startsWith('image/')) {
            body = GestureDetector(
              onTap: () => showZoomableImage(
                context,
                base64Data: b64,
                title: f.name,
              ),
              child: Image.memory(base64Decode(b64), fit: BoxFit.contain),
            );
          } else if (b64 != null && mime.startsWith('text/')) {
            body = SingleChildScrollView(
              child: Text(utf8.decode(base64Decode(b64), allowMalformed: true)),
            );
          } else {
            body = Text(
              'Folder: ${f.folder}\nSize: ${f.sizeLabel}\n\n${f.previewText ?? "Ready to download."}',
            );
          }
          return AlertDialog(
            title: Text(f.name),
            content: body,
            actions: [
              TextButton(
                onPressed: () => openExternalUrl(
                  widget.store.fileDownloadUrl(f.id),
                ),
                child: const Text('Download'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Close'),
              ),
            ],
          );
        },
      ),
    );
  }
}
