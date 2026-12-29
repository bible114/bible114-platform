// 새 버전을 배포하면 예전 화면이 나중에 불러오려던 JS/CSS 파일이 서버에서 사라진다.
// 그 오류일 때만 한 번 새로고침해 새 버전으로 바꾼다.
export const CHUNK_RELOAD_KEY = 'b114_chunk_reload_v1';
export const CHUNK_RELOAD_COOLDOWN_MS = 10 * 60 * 1000;
const PROBE_TIMEOUT_MS = 6_000;

const CHUNK_ERROR_PATTERNS = [
    /Failed to fetch dynamically imported module/i, // Chrome·삼성인터넷
    /error loading dynamically imported module/i, // Firefox
    /Importing a module script failed/i, // Safari
    /Unable to preload CSS/i, // Vite
    /ChunkLoadError/i,
];

export const isChunkLoadError = error => {
    const text = `${error?.name || ''} ${typeof error === 'string' ? error : error?.message || ''}`;
    return CHUNK_ERROR_PATTERNS.some(pattern => pattern.test(text));
};

const readLastReload = storage => {
    const saved = JSON.parse(storage.getItem(CHUNK_RELOAD_KEY) || 'null');
    return saved && typeof saved === 'object' ? saved : null;
};

// 같은 빌드에서 이미 새로고침했거나 방금 새로고침했다면 다시 하지 않는다.
// 기록을 남길 수 없는 브라우저에서는 반복을 막을 수 없으므로 자동으로 하지 않는다.
export const canReloadForChunkError = ({ error, storage, buildId, online = true, now = Date.now() }) => {
    if (!isChunkLoadError(error) || online === false || !storage) return false;
    try {
        const last = readLastReload(storage);
        return !last || (last.buildId !== buildId && now - Number(last.at) >= CHUNK_RELOAD_COOLDOWN_MS);
    } catch {
        return false;
    }
};

const siteIsReachable = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
        const response = await fetch(`/?reload-check=${Date.now()}`, { cache: 'no-store', signal: controller.signal });
        return response.ok;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
};

const browserEnvironment = () => {
    let storage = null;
    try {
        storage = window.sessionStorage;
    } catch {
        // 저장소가 막힌 브라우저
    }
    return {
        storage,
        online: navigator.onLine !== false,
        buildId: document.querySelector('meta[name="bible114-build"]')?.content || '',
        isReachable: siteIsReachable,
        reload: () => window.location.reload(),
    };
};

// 새로고침을 시작했으면 true. 사이트에 닿지 않으면 화면을 잃지 않도록 안내만 남긴다.
export const reloadForChunkError = async (error, environment = browserEnvironment()) => {
    const { storage, online, buildId, isReachable, reload, now = Date.now() } = environment;
    if (!canReloadForChunkError({ error, storage, buildId, online, now })) return false;
    if (!await isReachable()) return false;
    try {
        storage.setItem(CHUNK_RELOAD_KEY, JSON.stringify({ buildId, at: now }));
        if (readLastReload(storage)?.at !== now) return false;
    } catch {
        return false;
    }
    reload();
    return true;
};
