/** File upload (POST /files) -> file id. Student photo, documents, logo sab isi se. */
export async function uploadFile(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const r = await fetch('/api/proxy/files', { method: 'POST', body: fd, headers: { 'x-csrf': '1' } });
  const j = (await r.json().catch(() => ({}))) as { data?: { id: string }; error?: { message?: string } };
  if (!r.ok || !j.data) throw new Error(j.error?.message ?? `Upload failed (${r.status})`);
  return j.data.id;
}

export const fileUrl = (id: string) => `/api/proxy/files/${id}/content`;
