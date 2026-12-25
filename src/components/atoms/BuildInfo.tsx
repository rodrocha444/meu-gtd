import React from 'react';

export interface BuildInfoProps {
  className?: string;
  showCommit?: boolean;
  variant?: 'compact' | 'detailed';
}

function formatBuildTime(rawBuildTime?: string): string {
  if (!rawBuildTime) return '';
  try {
    const date = new Date(rawBuildTime);
    if (!isNaN(date.getTime())) {
      const day = String(date.getDate()).padStart(2, '0');
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const year = date.getFullYear();
      const hours = String(date.getHours()).padStart(2, '0');
      const minutes = String(date.getMinutes()).padStart(2, '0');
      return `${day}/${month}/${year} ${hours}:${minutes}`;
    }
  } catch {
    return '';
  }
  return '';
}

export const BuildInfo: React.FC<BuildInfoProps> = ({
  className = '',
  showCommit = true,
  variant = 'compact',
}) => {
  const appVersion = import.meta.env.VITE_APP_VERSION;
  const rawBuildTime = import.meta.env.VITE_APP_BUILD_TIME;
  const commitHash = import.meta.env.VITE_COMMIT_HASH;
  const formattedDate = formatBuildTime(rawBuildTime);

  if (variant === 'detailed') {
    return (
      <dl className={`divide-y divide-zinc-800/80 text-xs select-none ${className}`}>
        {appVersion && (
          <div className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
            <dt className="text-zinc-400">Versão</dt>
            <dd className="font-mono font-medium text-zinc-200">
              v{appVersion}
            </dd>
          </div>
        )}
        {showCommit && commitHash && (
          <div className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
            <dt className="text-zinc-400">Build</dt>
            <dd className="font-mono text-zinc-300">{commitHash}</dd>
          </div>
        )}
        {formattedDate && (
          <div className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
            <dt className="text-zinc-400">Atualizado em</dt>
            <dd className="font-mono text-zinc-300">{formattedDate}</dd>
          </div>
        )}
      </dl>
    );
  }

  if (!formattedDate) {
    return null;
  }

  return (
    <div
      className={`text-[10px] text-zinc-500 font-mono tracking-tight select-none ${className}`}
    >
      <span>Atualizado: {formattedDate}</span>
      {showCommit && commitHash ? (
        <span className="ml-1 text-zinc-600">({commitHash})</span>
      ) : null}
    </div>
  );
};
