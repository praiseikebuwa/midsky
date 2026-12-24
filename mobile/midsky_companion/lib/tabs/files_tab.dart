import 'dart:convert';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../models.dart';
import '../remote_socket.dart';
import '../state/companion_store.dart';
import '../theme/midsky_tokens.dart';
import '../widgets/image_viewer.dart';

class FilesTab extends StatefulWidget {
  const FilesTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<FilesTab> createState() => _FilesTabState();
}

class _FilesTabState extends State<FilesTab> {
  String _kindFilter = 'all';
  String _query = '';
  bool _uploading = false;
  String? _pendingDownloadName;

  @override
  void initState() {
    super.initState();
    if (widget.store.isConnected) {
      widget.store.refreshAll();
    }
  }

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

  String _inferKind(String name, String mime) {
    final lower = name.toLowerCase();
    if (lower.endsWith('.blend')) return 'blender';
    if (mime.startsWith('video/') ||
        lower.endsWith('.mp4') ||
        lower.endsWith('.webm') ||
        lower.endsWith('.mov')) {
      return 'video';
    }
    if (mime.startsWith('image/') ||
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp')) {
      return 'image';
    }
    return 'document';
  }

  Future<void> _pickAndUpload() async {
    if (_uploading) return;
    setState(() => _uploading = true);
    try {
      final picked = await pickLocalFile(accept: '*/*');
      if (picked == null || !mounted) return;
      final name = picked['name'] ?? 'upload.bin';
      final mime = picked['mimeType'] ?? 'application/octet-stream';
      final b64 = picked['base64'] ?? '';
      final bytes = b64.isNotEmpty ? (b64.length * 3 ~/ 4) : 0;
      widget.store.uploadMobileFile(
        name,
        _inferKind(name, mime),
        base64Data: b64,
        byteLength: bytes,
      );
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Uploaded $name to ${widget.store.activeDevice.name}'),
        ),
      );
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  void _downloadFile(DesktopFileItem f) {
    final existing = widget.store.previewFileData;
    if (existing != null &&
        existing['name'] == f.name &&
        existing['base64'] != null) {
      downloadBase64File(
        f.name,
        existing['mime']?.toString() ?? 'application/octet-stream',
        existing['base64'].toString(),
      );
      return;
    }
    _pendingDownloadName = f.name;
    widget.store.requestFilePreview(f.id);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Fetching ${f.name} from Desktop...')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final preview = store.previewFileData;
    if (_pendingDownloadName != null &&
        preview != null &&
        preview['name'] == _pendingDownloadName &&
        preview['base64'] != null) {
      final dlName = _pendingDownloadName!;
      _pendingDownloadName = null;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        downloadBase64File(
          dlName,
          preview['mime']?.toString() ?? 'application/octet-stream',
          preview['base64'].toString(),
        );
      });
    }

    final q = _query.trim().toLowerCase();
    final items = store.files.where((f) {
      if (_kindFilter != 'all' && f.kind != _kindFilter) return false;
      if (q.isNotEmpty &&
          !f.name.toLowerCase().contains(q) &&
          !f.folder.toLowerCase().contains(q)) {
        return false;
      }
      return true;
    }).toList();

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
              icon: const Icon(CupertinoIcons.refresh, size: 20),
              tooltip: 'Refresh Files',
              onPressed: store.refreshAll,
            ),
            const SizedBox(width: 4),
            FilledButton.icon(
              onPressed: _uploading ? null : _pickAndUpload,
              icon: const Icon(CupertinoIcons.arrow_up_doc, size: 16),
              label: Text(_uploading ? 'Uploading...' : 'Upload'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        TextField(
          onChanged: (v) => setState(() => _query = v),
          decoration: const InputDecoration(
            hintText: 'Search Documents/MidSky files...',
            prefixIcon: Icon(CupertinoIcons.search, size: 18),
            isDense: true,
          ),
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 6,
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
          Card(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Center(
                child: Text(
                  store.isConnected
                      ? 'No matching files in Documents/MidSky.'
                      : 'Connect to MidSky Desktop to browse approved folders.',
                  style: const TextStyle(color: MidskyColors.silver),
                ),
              ),
            ),
          ),
        ...items.map(
          (f) => Card(
            child: ListTile(
              leading: Icon(_fileIcon(f.kind)),
              title: Text(f.name),
              subtitle:
                  Text('${f.folder} · ${f.sizeLabel} · ${f.modifiedLabel}'),
              trailing: Wrap(
                spacing: 4,
                children: [
                  IconButton(
                    icon: const Icon(CupertinoIcons.eye, size: 20),
                    tooltip: 'Preview',
                    onPressed: () => _previewFile(context, f),
                  ),
                  IconButton(
                    icon: const Icon(CupertinoIcons.cloud_download, size: 20),
                    tooltip: 'Download',
                    onPressed: () => _downloadFile(f),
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
                onUploadToCloud: widget.store.isSignedIn
                    ? (img) => widget.store.uploadImageToCloud(img)
                    : null,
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
                onPressed: () => _downloadFile(f),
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
