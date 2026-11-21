import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tokens.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/widgets/widgets.dart';
import '../data/notifications_repository.dart';
import '../domain/notice.dart';

IconData _icon(AppNotification n) => switch (n.category ?? n.type) {
  'fees' || 'fee_due' || 'payment_received' => Icons.receipt_long_outlined,
  'attendance' => Icons.event_available_outlined,
  'academics' => Icons.school_outlined,
  'announcements' || 'announcement' => Icons.campaign_outlined,
  _ => Icons.notifications_outlined,
};

/// Paged list with "load more"; read state is updated locally after the API succeeds.
class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  final List<AppNotification> _items = [];
  Paged<AppNotification>? _last;
  bool _loading = true;
  String? _error;

  NotificationsRepository get _repo => ref.read(notificationsRepositoryProvider);

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  Future<void> _load({bool reset = false}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await _repo.notifications(page: reset ? 1 : (_last?.page ?? 0) + 1);
      setState(() {
        if (reset) _items.clear();
        _items.addAll(page.items);
        _last = page;
      });
    } catch (e) {
      setState(() => _error = ApiError.from(e).friendly);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _open(int i) async {
    final n = _items[i];
    if (n.unread) {
      try {
        await _repo.markRead(n.id);
        setState(() => _items[i] = n.markRead());
        ref.invalidate(unreadCountProvider);
      } catch (_) {
        // reading still works; it stays unread
      }
    }
    if (!mounted) return;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (_) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(n.title, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 4),
            Text(Dates.dateTime(n.createdAt), style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
            const SizedBox(height: 12),
            Text(n.body, style: const TextStyle(height: 1.4)),
          ],
        ),
      ),
    );
  }

  Future<void> _readAll() async {
    try {
      await _repo.markAllRead();
      setState(() {
        for (var i = 0; i < _items.length; i++) {
          _items[i] = _items[i].unread ? _items[i].markRead() : _items[i];
        }
      });
      ref.invalidate(unreadCountProvider);
    } catch (e) {
      if (mounted) showSnack(context, ApiError.from(e).friendly, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final anyUnread = _items.any((n) => n.unread);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [if (anyUnread) TextButton(onPressed: _readAll, child: const Text('Mark all read'))],
      ),
      body: RefreshIndicator(
        onRefresh: () => _load(reset: true),
        child: ListView(
          padding: const EdgeInsets.symmetric(vertical: 8),
          children: [
            if (_error != null && _items.isEmpty)
              EmptyState(message: _error!, icon: Icons.wifi_off, onRetry: () => _load(reset: true))
            else if (!_loading && _items.isEmpty)
              const EmptyState(
                message: 'No notifications yet',
                hint: 'Admission updates, fee reminders and notices will appear here.',
                icon: Icons.notifications_none,
              ),
            for (final (i, n) in _items.indexed)
              ListTile(
                leading: CircleAvatar(
                  backgroundColor: SwColors.indigo.withValues(alpha: n.unread ? 0.15 : 0.05),
                  child: Icon(_icon(n), color: SwColors.indigo, size: 20),
                ),
                title: Text(n.title, style: TextStyle(fontWeight: n.unread ? FontWeight.w700 : FontWeight.w400)),
                subtitle: Text(
                  '${n.body}\n${Dates.relative(n.createdAt)}',
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                ),
                isThreeLine: true,
                trailing: n.unread
                    ? Semantics(
                        label: 'Unread',
                        child: Container(
                          width: 9,
                          height: 9,
                          decoration: const BoxDecoration(color: SwColors.indigo, shape: BoxShape.circle),
                        ),
                      )
                    : null,
                onTap: () => _open(i),
              ),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(16),
                child: Center(child: CircularProgressIndicator()),
              ),
            if (!_loading && (_last?.hasMore ?? false))
              Center(
                child: TextButton(onPressed: _load, child: const Text('Load more')),
              ),
            if (_items.isNotEmpty) ...[
              const SizedBox(height: 8),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Text(
                  'Push notifications on your phone are not enabled yet. Open the app to see new updates.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

final _announcementsProvider = FutureProvider.autoDispose(
  (ref) => ref.watch(notificationsRepositoryProvider).announcements(pageSize: 50),
);

class AnnouncementsScreen extends ConsumerWidget {
  const AnnouncementsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(_announcementsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Notices')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(_announcementsProvider.future),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AsyncView(
              value: list,
              onRetry: () => ref.invalidate(_announcementsProvider),
              data: (page) => page.items.isEmpty
                  ? const EmptyState(message: 'No notices', icon: Icons.campaign_outlined)
                  : Column(
                      children: [
                        for (final a in page.items) ...[
                          PaddedCard(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    const Icon(Icons.campaign_outlined, color: SwColors.indigo, size: 20),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(a.title, style: const TextStyle(fontWeight: FontWeight.w700)),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '${a.audienceLabel} · ${Dates.dateTime(a.publishAt)}',
                                  style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
                                ),
                                const SizedBox(height: 10),
                                Text(a.body, style: const TextStyle(height: 1.4)),
                              ],
                            ),
                          ),
                          const SizedBox(height: 10),
                        ],
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
