import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../models.dart';
import '../state/companion_store.dart';

class AgentsTab extends StatefulWidget {
  const AgentsTab({super.key, required this.store});

  final CompanionStore store;

  @override
  State<AgentsTab> createState() => _AgentsTabState();
}

class _AgentsTabState extends State<AgentsTab> {
  AgentTaskStatus? _filter;

  Color _statusColor(AgentTaskStatus s) {
    switch (s) {
      case AgentTaskStatus.running:
        return Colors.blueAccent;
      case AgentTaskStatus.paused:
        return Colors.amber;
      case AgentTaskStatus.completed:
        return Colors.greenAccent;
      case AgentTaskStatus.failed:
        return Colors.redAccent;
    }
  }

  IconData _stepIcon(AgentStepStatus s) {
    switch (s) {
      case AgentStepStatus.completed:
        return CupertinoIcons.check_mark_circled_solid;
      case AgentStepStatus.working:
        return CupertinoIcons.arrow_2_circlepath;
      case AgentStepStatus.pending:
        return CupertinoIcons.circle;
      case AgentStepStatus.failed:
        return CupertinoIcons.exclamationmark_circle;
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final filtered = _filter == null
        ? store.tasks
        : store.tasks.where((t) => t.status == _filter).toList();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Wrap(
          spacing: 8,
          children: [
            ChoiceChip(
              label: const Text('All'),
              selected: _filter == null,
              onSelected: (_) => setState(() => _filter = null),
            ),
            ChoiceChip(
              label: const Text('Running'),
              selected: _filter == AgentTaskStatus.running,
              onSelected: (_) =>
                  setState(() => _filter = AgentTaskStatus.running),
            ),
            ChoiceChip(
              label: const Text('Paused'),
              selected: _filter == AgentTaskStatus.paused,
              onSelected: (_) =>
                  setState(() => _filter = AgentTaskStatus.paused),
            ),
            ChoiceChip(
              label: const Text('Completed'),
              selected: _filter == AgentTaskStatus.completed,
              onSelected: (_) =>
                  setState(() => _filter = AgentTaskStatus.completed),
            ),
            ChoiceChip(
              label: const Text('Failed'),
              selected: _filter == AgentTaskStatus.failed,
              onSelected: (_) =>
                  setState(() => _filter = AgentTaskStatus.failed),
            ),
          ],
        ),
        const SizedBox(height: 12),
        if (filtered.isEmpty)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: Text('No tasks in this category.')),
          ),
        ...filtered.map((task) {
          final color = _statusColor(task.status);
          return Card(
            margin: const EdgeInsets.only(bottom: 12),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(CupertinoIcons.sparkles, color: color, size: 20),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          task.title,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      Chip(
                        label: Text(
                          '${task.status.name.toUpperCase()} · ${task.elapsedSeconds}s',
                          style: const TextStyle(fontSize: 11),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  ...task.steps.map(
                    (step) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 3),
                      child: Row(
                        children: [
                          Icon(
                            _stepIcon(step.status),
                            size: 16,
                            color: step.status == AgentStepStatus.completed
                                ? Colors.greenAccent
                                : step.status == AgentStepStatus.working
                                    ? Colors.blueAccent
                                    : Colors.grey,
                          ),
                          const SizedBox(width: 8),
                          Expanded(child: Text(step.title)),
                          Text(
                            step.status.name[0].toUpperCase() +
                                step.status.name.substring(1),
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (task.errorRecovery != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      'Recovery: ${task.errorRecovery}',
                      style: const TextStyle(fontSize: 12, color: Colors.amber),
                    ),
                  ],
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    children: [
                      if (task.status == AgentTaskStatus.running)
                        FilledButton.tonal(
                          onPressed: () => store.controlAgent(task.id, 'pause'),
                          child: const Text('Pause'),
                        ),
                      if (task.status == AgentTaskStatus.paused)
                        FilledButton(
                          onPressed: () =>
                              store.controlAgent(task.id, 'resume'),
                          child: const Text('Continue'),
                        ),
                      if (task.status == AgentTaskStatus.running ||
                          task.status == AgentTaskStatus.paused)
                        OutlinedButton(
                          onPressed: () => store.controlAgent(task.id, 'stop'),
                          child: const Text('Stop'),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          );
        }),
      ],
    );
  }
}
