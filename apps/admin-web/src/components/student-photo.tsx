'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { fileUrl } from '@/lib/upload';

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

const SIZES = {
  sm: 'h-11 w-9 text-xs', // table rows (passport ratio 4:5 approx)
  md: 'h-20 w-16 text-base',
  lg: 'h-36 w-28 text-2xl',
};

/** Passport size photo; photo na ho ya load na ho toh initials */
export function StudentPhoto({
  fileId,
  name,
  size = 'sm',
}: {
  fileId?: string | null;
  name: string;
  size?: keyof typeof SIZES;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const cls = `${SIZES[size]} shrink-0 overflow-hidden rounded-md border border-line bg-pearl`;
  if (fileId && failed !== fileId) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={fileUrl(fileId)}
        alt={`Photo of ${name}`}
        loading="lazy"
        onError={() => setFailed(fileId)}
        className={`${cls} object-cover`}
      />
    );
  }
  return (
    <div
      className={`${cls} flex items-center justify-center font-semibold text-muted`}
      role="img"
      aria-label={`${name} (no photo)`}
    >
      {initialsOf(name)}
    </div>
  );
}

/** Table cell: photo + naam + Student ID */
export function StudentCell({
  name,
  code,
  photoFileId,
  href,
  extra,
}: {
  name: string;
  code: string;
  photoFileId?: string | null;
  href?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <StudentPhoto fileId={photoFileId} name={name} />
      <div className="min-w-0">
        {href ? (
          <Link href={href} className="font-medium text-indigo">
            {name}
          </Link>
        ) : (
          <div className="font-medium">{name}</div>
        )}
        <div className="font-mono text-xs text-muted">{code}</div>
        {extra}
      </div>
    </div>
  );
}
