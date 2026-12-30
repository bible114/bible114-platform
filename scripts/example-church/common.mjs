import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PROJECT = 'demo-example-church';
export const PORTS = { auth: 9399, firestore: 8399, api: 8398, web: 5177 };
export const ORIGIN = `http://localhost:${PORTS.web}`;
export const API = `http://127.0.0.1:${PORTS.api}`;
export const CHURCH_NAME = '예시교회';
export const ENTRY_CODE = 'example2027';
const today = new Date().toDateString();
// 모두 지어낸 이름이다. 실제 교인 이름을 넣지 말 것.
export const PEOPLE = {
    admin: { name: '박대표', email: 'admin@example.test', role: '대표 관리자' },
    staff: { name: '김교역', email: 'staff@example.test', role: '교역자', dept: 'd1', sub: 's1', day: 210, streak: 32, last: today },
    staff2: { name: '이교역', email: 'staff2@example.test', role: '교역자(옛 가입 방식)', old: true },
    platform: { name: '운영자', email: 'platform@example.test', role: '플랫폼 관리자' },
    m1: { name: '최예시', email: 'm1@example.test', role: '교인', dept: 'd1', sub: 's1', day: 160, streak: 12, last: today },
    m2: { name: '정보기', email: 'm2@example.test', role: '교인', dept: 'd2', sub: 's3', day: 95, streak: 5, last: today },
    m3: { name: '한사례', email: 'm3@example.test', role: '교인', dept: 'd2', sub: 's3', day: 40, streak: 0, last: null },
};
const authBase = `http://127.0.0.1:${PORTS.auth}/identitytoolkit.googleapis.com/v1`;
export const googleCredential = email => JSON.stringify({ sub: `g-${email}`, email, email_verified: true, name: email });
export const signIn = async email => {
    const response = await fetch(`${authBase}/accounts:signInWithIdp?key=demo`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            postBody: `id_token=${encodeURIComponent(googleCredential(email))}&providerId=google.com`,
            requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: true,
        }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(data));
    return { uid: data.localId, token: data.idToken };
};
export const callApi = async (token, action, payload, requestId = crypto.randomUUID()) => {
    const response = await fetch(API, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: ORIGIN },
        body: JSON.stringify({ action, requestId, ...payload }),
    });
    return { status: response.status, body: await response.json() };
};
const docs = `http://127.0.0.1:${PORTS.firestore}/v1/projects/${PROJECT}/databases/(default)/documents`;
export const encode = value => (value === null ? { nullValue: null }
    : value instanceof Date ? { timestampValue: value.toISOString() }
        : typeof value === 'boolean' ? { booleanValue: value }
            : typeof value === 'number' ? { integerValue: String(value) }
                : Array.isArray(value) ? { arrayValue: { values: value.map(encode) } }
                    : typeof value === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } }
                        : { stringValue: String(value) });
const decode = v => ('integerValue' in v ? Number(v.integerValue) : 'arrayValue' in v ? (v.arrayValue.values || []).map(decode)
    : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]))
        : 'nullValue' in v ? null : Object.values(v)[0]);
// token을 주면 보안 규칙을 거쳐, 안 주면 관리 권한으로 문서를 쓰고 읽는다.
export const writeDoc = async (documentPath, data, token = 'owner', mask = null) => {
    const url = new URL(`${docs}/${documentPath}`);
    (mask || []).forEach(field => url.searchParams.append('updateMask.fieldPaths', field));
    const response = await fetch(url, {
        method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: encode(data).mapValue.fields }),
    });
    const text = await response.text();
    if (!response.ok && token === 'owner') throw new Error(`${documentPath}: ${text}`);
    return response.status;
};
export const readDoc = async (documentPath, token = 'owner') => {
    const response = await fetch(`${docs}/${documentPath}`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    return { status: response.status, data: response.ok ? decode({ mapValue: { fields: body.fields || {} } }) : null };
};
export const deleteDoc = async (documentPath, token) => (await fetch(`${docs}/${documentPath}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
})).status;
// 화면이 쓰는 것과 같은 저장(updatedAt을 서버 시각으로)을 보안 규칙을 거쳐 해 본다.
export const updateAs = async (token, documentPath, data) => (await fetch(`${docs}:commit`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{
        update: { name: `projects/${PROJECT}/databases/(default)/documents/${documentPath}`, fields: encode(data).mapValue.fields },
        updateMask: { fieldPaths: Object.keys(data) },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    }] }),
})).status;
