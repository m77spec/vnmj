"use client";

import { useSyncExternalStore } from 'react';

export type AppMode = 'admin' | 'learner';

export const ADMIN_FRONTEND_HOST = 'm.o2.h.laxalab.com';

export function appModeForHost(hostname: string, fallback: AppMode = 'learner'): AppMode {
    return hostname.toLowerCase() === ADMIN_FRONTEND_HOST ? 'admin' : fallback;
}

export function useAppMode(): AppMode {
    return useSyncExternalStore(
        () => () => {},
        () => appModeForHost(window.location.hostname, process.env.NEXT_PUBLIC_APP_MODE === 'admin' ? 'admin' : 'learner'),
        () => process.env.NEXT_PUBLIC_APP_MODE === 'admin' ? 'admin' : 'learner',
    );
}
