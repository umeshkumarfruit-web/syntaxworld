import '../../../core/api/api_x.dart';

class AppNotification {
  const AppNotification({
    required this.id,
    required this.type,
    required this.category,
    required this.title,
    required this.body,
    required this.readAt,
    required this.createdAt,
  });

  final String id;
  final String type;
  final String? category;
  final String title;
  final String body;
  final DateTime? readAt;
  final DateTime createdAt;

  bool get unread => readAt == null;

  AppNotification markRead() => AppNotification(
    id: id,
    type: type,
    category: category,
    title: title,
    body: body,
    readAt: DateTime.now(),
    createdAt: createdAt,
  );

  factory AppNotification.fromJson(Json j) => AppNotification(
    id: j['id'] as String,
    type: (j['type'] ?? 'general') as String,
    category: (j['data'] as Json?)?['category'] as String?,
    title: j['title'] as String,
    body: (j['body'] ?? '') as String,
    readAt: j['readAt'] == null ? null : DateTime.parse(j['readAt'] as String),
    createdAt: DateTime.parse(j['createdAt'] as String),
  );
}

class Announcement {
  const Announcement({
    required this.id,
    required this.scope,
    required this.title,
    required this.body,
    required this.publishAt,
    required this.branchCode,
    required this.batchName,
  });

  final String id;
  final String scope;
  final String title;
  final String body;
  final DateTime publishAt;
  final String? branchCode;
  final String? batchName;

  String get audienceLabel => switch (scope) {
    'institute' => 'Institute',
    'branch' => 'Branch${branchCode != null ? ' · $branchCode' : ''}',
    'batch' => 'Batch${batchName != null ? ' · $batchName' : ''}',
    _ => scope,
  };

  factory Announcement.fromJson(Json j) => Announcement(
    id: j['id'] as String,
    scope: (j['scope'] ?? 'institute') as String,
    title: j['title'] as String,
    body: (j['body'] ?? '') as String,
    publishAt: DateTime.parse(j['publishAt'] as String),
    branchCode: (j['branch'] as Json?)?['code'] as String?,
    batchName: (j['batch'] as Json?)?['name'] as String?,
  );
}
