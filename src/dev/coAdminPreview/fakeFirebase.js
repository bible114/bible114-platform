// 개발용 가짜 Firebase. 화면 사진을 찍을 때만 쓰고, 운영 Firestore에는 절대 연결하지 않는다.
// 가짜 자료는 window.__CO_ADMIN_PREVIEW_DATA__ (경로 → 문서) 에서 읽는다.
const store = () => window.__CO_ADMIN_PREVIEW_DATA__ || {};

const docSnap = (path) => {
    const data = store()[path];
    const segments = path.split('/');
    return {
        id: segments.at(-1),
        exists: data !== undefined,
        data: () => (data === undefined ? undefined : { ...data }),
        get: field => data?.[field],
        ref: makeDocRef(path),
    };
};

const matches = (data, filters) => filters.every(({ field, op, value }) => {
    const actual = field === '__name__' ? undefined : data?.[field];
    if (op === '==') return actual === value;
    if (op === 'in') return Array.isArray(value) && value.includes(actual);
    if (op === 'array-contains') return Array.isArray(actual) && actual.includes(value);
    return true;
});

const makeQuery = (collectionPath, filters = [], max = null) => ({
    where: (field, op, value) => makeQuery(collectionPath, [...filters, { field, op, value }], max),
    orderBy: () => makeQuery(collectionPath, filters, max),
    startAfter: () => makeQuery(collectionPath, filters, max),
    limit: count => makeQuery(collectionPath, filters, count),
    get: async () => {
        const depth = collectionPath.split('/').length + 1;
        let docs = Object.keys(store())
            .filter(path => path.startsWith(`${collectionPath}/`) && path.split('/').length === depth)
            .sort()
            .map(docSnap)
            .filter(snap => matches(snap.data(), filters));
        if (max) docs = docs.slice(0, max);
        return { docs, empty: docs.length === 0, size: docs.length, forEach: fn => docs.forEach(fn) };
    },
    onSnapshot: (next) => { makeQuery(collectionPath, filters, max).get().then(next); return () => {}; },
});

function makeDocRef(path) {
    const segments = path.split('/');
    return {
        id: segments.at(-1),
        path,
        parent: { id: segments.at(-2), path: segments.slice(0, -1).join('/'), parent: segments.length > 2 ? { id: segments.at(-3) } : null },
        collection: name => makeCollection(`${path}/${name}`),
        get: async () => docSnap(path),
        set: async (data, options) => {
            const current = store()[path] || {};
            store()[path] = options?.merge ? { ...current, ...data } : { ...data };
        },
        update: async (data) => { store()[path] = { ...(store()[path] || {}), ...data }; },
        delete: async () => { delete store()[path]; },
        onSnapshot: (next) => { next(docSnap(path)); return () => {}; },
    };
}

function makeCollection(path) {
    return { ...makeQuery(path), id: path.split('/').at(-1), path, doc: id => makeDocRef(`${path}/${id}`) };
}

const fieldValue = {
    serverTimestamp: () => new Date(),
    delete: () => undefined,
    increment: n => n,
    arrayUnion: (...values) => values,
    arrayRemove: () => [],
};

export const db = {
    collection: name => makeCollection(name),
    collectionGroup: () => makeQuery('__none__'),
    batch: () => ({ set() {}, update() {}, delete() {}, commit: async () => {} }),
    runTransaction: async fn => fn({ get: ref => ref.get(), set() {}, update() {}, delete() {} }),
};
export const auth = {
    get currentUser() { return window.__CO_ADMIN_PREVIEW_AUTH__ || null; },
    onAuthStateChanged: (fn) => { fn(window.__CO_ADMIN_PREVIEW_AUTH__ || null); return () => {}; },
    signOut: async () => {},
};
export const authReady = Promise.resolve();
export const retryAuthPersistence = () => authReady;
export const firebase = {
    firestore: { FieldPath: { documentId: () => '__name__' }, FieldValue: fieldValue, Timestamp: { now: () => new Date(), fromDate: d => d } },
    auth: { Auth: { Persistence: { LOCAL: 'local' } }, GoogleAuthProvider: { PROVIDER_ID: 'google.com' }, EmailAuthProvider: { PROVIDER_ID: 'password' } },
    apps: [],
};
