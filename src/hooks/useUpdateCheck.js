import { useEffect, useState } from 'react';

const CHECK_EVERY_MS = 10 * 60 * 1000;

/**
 * True when the published version.json differs from the running build.
 * Only in production builds: the dev server has no version.json.
 */
export default function useUpdateCheck() {
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD) return undefined;
    const current = import.meta.env.VITE_APP_VERSION;
    let stopped = false;

    const check = async () => {
      if (stopped || document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const { version } = await res.json();
        if (version && version !== current) setUpdateAvailable(true);
      } catch {
        // offline or blocked: try again later
      }
    };

    const timer = setInterval(check, CHECK_EVERY_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    check();
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return updateAvailable;
}
