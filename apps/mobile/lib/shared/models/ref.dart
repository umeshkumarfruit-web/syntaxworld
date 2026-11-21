import '../../core/api/api_x.dart';

/// Small `{ id, code, name }` reference (branch, batch) as returned by the backend
class NamedRef {
  const NamedRef({required this.id, required this.code, required this.name});

  final String id;
  final String code;
  final String name;

  factory NamedRef.fromJson(Json j) => NamedRef(
    id: (j['id'] ?? '') as String,
    code: (j['code'] ?? '') as String,
    name: (j['name'] ?? j['title'] ?? j['code'] ?? '') as String,
  );

  static NamedRef? maybe(Object? j) => j is Json ? NamedRef.fromJson(j) : null;
}
