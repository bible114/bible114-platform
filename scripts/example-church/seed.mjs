// 예시교회를 실제 서버 action(교회 등록·개인 가입)으로 만든다.
import { buildSignupConsentSnapshot } from '../../src/utils/signupConsent.js';
import { CHURCH_NAME, ENTRY_CODE, PEOPLE, callApi, readDoc, signIn, writeDoc } from './common.mjs';

const agreed = { terms: true, privacy: true, sensitive: true, community: true };
const must = ({ status, body }, what) => {
    if (status !== 200 || body.ok !== true) throw new Error(`${what}: ${status} ${JSON.stringify(body)}`);
    return body;
};
export const seedExampleChurch = async () => {
    const admin = await signIn(PEOPLE.admin.email);
    const departments = [
        { id: 'd1', name: '장년부', subgroups: [{ id: 's1', name: '1구역' }, { id: 's2', name: '2구역' }] },
        { id: 'd2', name: '청년부', subgroups: [{ id: 's3', name: '새가족' }] },
    ];
    const { churchId } = must(await callApi(admin.token, 'completeChurchAdminSignup', {
        name: PEOPLE.admin.name, contactEmail: PEOPLE.admin.email, churchName: CHURCH_NAME,
        pastorName: PEOPLE.admin.name, denomination: '', entryCode: ENTRY_CODE, departments, password: null,
        consent: buildSignupConsentSnapshot({ birthdate: null, consents: agreed, audience: 'communityAdmin', ageConfirmed14Plus: true }, { source: 'google_community_admin_signup' }),
    }), '교회 등록');
    await writeDoc(`users/${admin.uid}`, { planId: '1year_revised', onboardingPending: false }, 'owner', ['planId', 'onboardingPending']);
    const uids = { admin: admin.uid };
    for (const [key, person] of Object.entries(PEOPLE)) {
        if (key === 'admin') continue;
        const user = await signIn(person.email);
        uids[key] = user.uid;
        if (key === 'platform') {
            await writeDoc(`users/${user.uid}`, {
                uid: user.uid, name: person.name, email: person.email, role: 'superAdmin', planId: '1year_revised',
                currentDay: 1, readCount: 1, streak: 0, score: 0, talent: 0, createdAt: new Date(),
            });
            continue;
        }
        if (person.old) continue;
        await writeDoc(`users/${user.uid}/private/consent`, {
            ...buildSignupConsentSnapshot({ birthdate: '19850315', consents: agreed, audience: 'personal' }, { source: 'google.com_personal_signup' }),
            recordedAt: new Date(),
        });
        must(await callApi(user.token, 'completePersonalSignup', {
            churchId, entryCode: ENTRY_CODE, joinTicket: '', departmentId: person.dept, subgroupId: person.sub,
            name: person.name, birthdate: '19850315', authProvider: 'google.com',
            guestProgress: { currentDay: person.day, streak: person.streak, lastReadDate: person.last, planId: '1year_revised' },
        }), `${person.name} 가입`);
    }
    // 옛 가입 방식(교회 직속 계정): 개인 계정 문서를 바탕으로 소속만 옛 모양으로 바꾼다.
    const { data: base } = await readDoc(`users/${uids.m1}`);
    const { accountType: _a, primaryOrgId: _p, consentSummary: _c, ...rest } = base;
    await writeDoc(`users/${uids.staff2}`, {
        ...rest, uid: uids.staff2, name: PEOPLE.staff2.name, email: PEOPLE.staff2.email, churchId, churchName: CHURCH_NAME,
        departmentId: 'd1', departmentName: '장년부', subgroupId: 's2', subgroupName: '2구역', currentDay: 120, streak: 3,
        createdAt: new Date(), updatedAt: new Date(),
    });
    // 달란트와 상점: 판매·수령·환불을 바로 눌러 볼 수 있게 채워 둔다.
    for (const [key, talent] of Object.entries({ staff: 120, m1: 90, m2: 60 })) {
        await writeDoc(`churches/${churchId}/roster/${uids[key]}`, { talent }, 'owner', ['talent']);
    }
    await writeDoc(`users/${uids.staff2}`, { talent: 80 }, 'owner', ['talent']);
    const items = [{ id: 'note', name: '예시 공책', price: 10, emoji: '📒', description: '', active: true }];
    const shop = {
        schemaVersion: 2, enabled: true, items,
        departmentSettings: Object.fromEntries(departments.map(d => [d.id, { enabled: true, marketId: 'shared' }])),
        markets: { shared: { id: 'shared', name: '통합 달란트 시장', enabled: true, items } },
    };
    await writeDoc(`churches/${churchId}/settings/talentShop`, { ...shop, updatedAt: new Date() });
    // 본문 자리: 실제 성경 본문은 넣지 않고 화면이 비지 않을 만큼만 채운다.
    for (const day of [1, 40, 95, 120, 160, 210]) {
        await writeDoc(`verses/1year_revised_${day}`, { title: '예시 본문', audioUrl: null, text: '1 여기는 예시교회의 본문 자리입니다.\n2 실제 사이트에서는 오늘 읽을 성경이 나옵니다.' });
    }
    return { churchId, uids };
};
