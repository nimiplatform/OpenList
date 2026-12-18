import type { StorageDriver } from '@/openlist/types';

export function OpenListLogo({ className = 'h-7 w-7' }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ol-mark-bg" x1="8" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0ea5e9" />
          <stop offset="55%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="15" fill="url(#ol-mark-bg)" />
      <path
        d="M16 24C16 20.686 18.686 18 22 18H29.2C30.4 18 31.5 18.55 32.25 19.5L34.5 22.3C34.95 22.85 35.62 23.2 36.35 23.2H42C45.314 23.2 48 25.886 48 29.2V41C48 44.314 45.314 47 42 47H22C18.686 47 16 44.314 16 41V24Z"
        fill="#ffffff"
        fillOpacity="0.96"
      />
      <rect x="22" y="30" width="14" height="3.2" rx="1.6" fill="#2563eb" />
      <rect x="22" y="36.5" width="20" height="3.2" rx="1.6" fill="#0ea5e9" />
      <circle cx="40.5" cy="31.6" r="2.2" fill="#0284c7" />
    </svg>
  );
}

export function getDriverLabel(driver: StorageDriver): string {
  switch (driver) {
    case 'local':
      return 'Local';
    case 'webdav':
      return 'WebDAV';
    case 's3':
      return 'S3';
    case 'docs':
      return 'Docs';
    case 'ftp':
      return 'FTP / SFTP';
  }
}

export function getDriverBadgeClasses(driver: StorageDriver): string {
  switch (driver) {
    case 'local':
      return 'bg-[var(--ol-accent-soft)] text-[var(--ol-accent)] border-[var(--ol-accent)]/25';
    case 'webdav':
      return 'bg-[var(--ol-sky-soft)] text-[var(--ol-sky)] border-[var(--ol-sky)]/25';
    case 's3':
      return 'bg-[var(--ol-violet-soft)] text-[var(--ol-violet)] border-[var(--ol-violet)]/25';
    case 'docs':
      return 'bg-[var(--ol-emerald-soft)] text-[var(--ol-emerald)] border-[var(--ol-emerald)]/25';
    case 'ftp':
      return 'bg-[var(--ol-amber-soft)] text-[var(--ol-amber)] border-[var(--ol-amber)]/25';
  }
}
