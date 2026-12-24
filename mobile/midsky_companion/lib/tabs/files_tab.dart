import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../models.dart';
import '../state/companion_store.dart';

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
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text('Prepared ${f.name} for download')),
                      );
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
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(f.name),
        content: Text(
          'Folder: ${f.folder}\nSize: ${f.sizeLabel}\n\n${f.previewText ?? "Ready to download or open on desktop."}',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }
}
