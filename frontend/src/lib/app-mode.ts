"use client";

import { useSyncExternalStore } from 'react';
import { isAdminFrontendHost } from './deployment-hosts';

export type AppMode = 'admin' | 'learner';

export function appModeForHost(hostname: string, fallback: AppMode = 'learner'): AppMode {
    return isAdminFrontendHost(hostname) ? 'admin' : fallback;
}

export function useAppMode(): AppMode {
    return useSyncExternalStore(
        () => () => {},
        () => appModeForHost(window.location.hostname, process.env.NEXT_PUBLIC_APP_MODE === 'admin' ? 'admin' : 'learner'),
        () => process.env.NEXT_PUBLIC_APP_MODE === 'admin' ? 'admin' : 'learner',
    );
}
