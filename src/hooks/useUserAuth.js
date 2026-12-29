import { useState, useEffect, useCallback } from 'react';
import { auth, authReady, db, retryAuthPersistence } from '../utils/firebase';
import { userDocToState, migrateTalentIfNeeded, migratePersonalTalentWalletIfNeeded } from '../utils/helpers';
import { getGuestState } from '../utils/guestStorage';
import { migrateCredentialsIfNeeded } from '../utils/memberCredentials';
import { isInteractiveAuthFlowActive } from '../utils/authFlowGuard';
import { loadUserExtraOrgs } from '../utils/roster';
import { normalizeLegacyReadingPosition } from '../utils/platformApi';
import { restorePendingPersonalMigrationFromAuth } from '../utils/personalAccountMigration';
import { needsAnnualReadingSync } from '../utils/annualReading.js';
import { withAsyncTimeout } from '../utils/asyncTimeout.js';
import { getRecordLinkStatus, openLinkedRecord } from '../utils/recordLink';

const AUTH_PERSISTENCE_TIMEOUT_MS = 8_000;
const AUTH_RESTORE_TIMEOUT_MS = 20_000;

const authPersistenceTimeoutError = () => {
    const error = new Error('AUTH_PERSISTENCE_TIMEOUT');
    error.code = 'AUTH_PERSISTENCE_TIMEOUT';
    return error;
};

const authRestoreTimeoutError = () => {
    const error = new Error('AUTH_RESTORE_TIMEOUT');
    error.code = 'AUTH_RESTORE_TIMEOUT';
    return error;
};

const isRecoverableReadingPositionAuditError = error => {
    const status = Number(error?.status);
    return error?.code === 'CONFLICT'
        || (error?.retryable === true && (status === 0 || status >= 500));
};

export const useUserAuth = () => {
    const [currentUser, setCurrentUser] = useState(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [authError, setAuthError] = useState('');
    const [retryKey, setRetryKey] = useState(0);

    const retryAuthCheck = useCallback(() => {
        setAuthError('');
        setAuthLoading(true);
        setRetryKey(key => key + 1);
    }, []);

    useEffect(() => {
        if (!auth) {
            setAuthError('Firebase 인증을 초기화하지 못했습니다.');
            setAuthLoading(false);
            return;
        }

        let unsubscribe = null;
        let cancelled = false;

        const persistenceReady = retryKey > 0 ? retryAuthPersistence() : authReady;
        withAsyncTimeout(
            persistenceReady,
            AUTH_PERSISTENCE_TIMEOUT_MS,
            authPersistenceTimeoutError,
        ).then(() => {
            if (cancelled) return;

            unsubscribe = auth.onAuthStateChanged(async (firebaseUser) => {
                // Google 로그인처럼 권한 판정을 별도 후처리가 독점하는 동안에는
                // Auth 이벤트가 먼저 도착해도 사용자 상태를 자동 적용하지 않는다.
                if (isInteractiveAuthFlowActive()) {
                    setAuthLoading(false);
                    return;
                }

                setAuthError('');
                const restoreDeadline = Date.now() + AUTH_RESTORE_TIMEOUT_MS;
                const awaitRestoreStep = promise => withAsyncTimeout(
                    promise,
                    Math.max(1, restoreDeadline - Date.now()),
                    authRestoreTimeoutError,
                );

                const discardStaleEvent = () => {
                    if (cancelled) return true;
                    const stale = isInteractiveAuthFlowActive()
                        || auth.currentUser?.uid !== firebaseUser?.uid;
                    if (stale) setAuthLoading(false);
                    return stale;
                };

                if (firebaseUser) {
                    try {
                        if (firebaseUser.isAnonymous) {
                            if (discardStaleEvent()) return;
                            const guest = getGuestState();
                            setCurrentUser({
                                uid: firebaseUser.uid,
                                role: 'guest',
                                name: '게스트',
                                churchId: null,
                                planId: guest.planId,
                                currentDay: guest.currentDay,
                                streak: guest.streak,
                                lastReadDate: guest.lastReadDate,
                                readCount: 1,
                                videoType: guest.videoType || 'adult',
                                quizLevel: guest.quizLevel || null,
                                extraOrgs: [],
                            });
                            setAuthLoading(false);
                            return;
                        }

                        // Firestore에서 사용자 데이터 불러오기
                        if (discardStaleEvent()) return;
                        const userDoc = await awaitRestoreStep(
                            db.collection('users').doc(firebaseUser.uid).get(),
                        );
                        if (discardStaleEvent()) return;

                        if (userDoc.exists) {
                            const userData = userDoc.data() || {};
                            // 관리자가 예전 기록에 연결한 계정이면 예전 계정으로 바꿔 로그인한다.
                            // 이어지는 화면은 새 로그인 이벤트가 처리한다.
                            if (userData.recordLinkedAway === true) {
                                const linked = await awaitRestoreStep(openLinkedRecord());
                                if (linked) return;
                            }
                            // 삭제 처리된 계정은 역할과 관계없이 Firebase Auth 세션이 남아 있어도
                            // 화면으로 복원하지 않는다. 마이그레이션 등 후속 쓰기도
                            // 시작하기 전에 로컬 상태를 비우고 인증 세션을 종료한다.
                            if (userData.isDeleted === true) {
                                setCurrentUser(null);
                                await auth.signOut().catch(signOutError => {
                                    console.error('삭제된 공동체 관리자 세션 종료 실패:', signOutError);
                                });
                                setAuthLoading(false);
                                return;
                            }
                            restorePendingPersonalMigrationFromAuth({ firebaseUser, userData });
                            const user = userDocToState(userDoc);
                            // [랭킹] 자격증명 지연 이관 — 재로그인 없이 세션 복원만 하는
                            // 상시 사용자가 가장 많으므로 이 경로가 핵심 이관 지점이다.
                            const credentialsMigrated = await awaitRestoreStep(
                                migrateCredentialsIfNeeded(firebaseUser.uid, userData),
                            );
                            if (discardStaleEvent()) return;
                            if (credentialsMigrated) {
                                user.password = null;
                            }

                            // [점수 이중화] talent 지갑 지연 마이그레이션 (1회성)
                            // 마이그레이션이 끝나기 전에는 talent가 undefined이므로,
                            // score로 대체 표시하지 않고 완료를 기다린다 (구매 화면에서 잔액 0 오표시 방지).
                            const migrated = await awaitRestoreStep(
                                migrateTalentIfNeeded(firebaseUser.uid, userData),
                            );
                            if (discardStaleEvent()) return;
                            if (migrated) {
                                user.talent = migrated.talent;
                                user.score = migrated.score;
                                user.talentMigrated = true;
                            }

                            // T97 이전 primary roster의 누락 talent/extraMemberships를
                            // 먼저 서버에서 materialize한다. 아래 진도 감사는 이 필드를
                            // 사용하지 않지만, 모든 후속 화면에는 보정 뒤 source-server
                            // 명부만 적용해 로그인 시작 전의 stale query를 재사용하지 않는다.
                            const walletMigration = await awaitRestoreStep(
                                migratePersonalTalentWalletIfNeeded(
                                    firebaseUser.uid,
                                    user.primaryOrgId,
                                    user,
                                ),
                            );
                            if (discardStaleEvent()) return;
                            if (walletMigration) {
                                user.primaryOrgId = walletMigration.orgId;
                                user.talent = 0;
                                user.talentWalletMigrated = true;
                            }

                            const localUserNeedsNormalization = Boolean(
                                (user.currentDay && user.currentDay > 365)
                                || needsAnnualReadingSync(user)
                            );
                            const loadSessionDetails = async () => {
                                const sessionPatch = {};
                                // 정상 진도 사용자는 이 감사 때문에 첫 화면 진입을 기다리지 않는다.
                                // 실제 보정이 필요한 365 초과 계정만 완료까지 차단한다.
                                let positionAudit = null;
                                try {
                                    positionAudit = await normalizeLegacyReadingPosition({
                                        expectedUid: firebaseUser.uid,
                                    });
                                    if (discardStaleEvent()) return null;
                                } catch (positionAuditError) {
                                    if (discardStaleEvent()) return null;
                                    if (localUserNeedsNormalization
                                        || !isRecoverableReadingPositionAuditError(positionAuditError)) {
                                        throw positionAuditError;
                                    }
                                    console.error('canonical roster 진도 감사 실패:', positionAuditError);
                                }

                                if (positionAudit
                                    && (localUserNeedsNormalization || positionAudit.committed)) {
                                    const normalizedUserDoc = await db.collection('users')
                                        .doc(firebaseUser.uid)
                                        .get({ source: 'server' });
                                    if (discardStaleEvent()) return null;
                                    const normalizedData = normalizedUserDoc.exists
                                        ? normalizedUserDoc.data() || {}
                                        : null;
                                    if (!normalizedData
                                        || normalizedData.isDeleted === true
                                        || !Number.isSafeInteger(normalizedData.currentDay)
                                        || normalizedData.currentDay < 1
                                        || normalizedData.currentDay > 365
                                        || !Number.isSafeInteger(normalizedData.readCount)
                                        || normalizedData.readCount < 1) {
                                        throw new Error('invalid normalized reading position');
                                    }
                                    sessionPatch.currentDay = normalizedData.currentDay;
                                    sessionPatch.readCount = normalizedData.readCount;
                                    sessionPatch.readingEpoch = normalizedData.readingEpoch ?? 0;
                                    sessionPatch.readingYear = normalizedData.readingYear ?? null;
                                    sessionPatch.yearCompletedRounds = normalizedData.yearCompletedRounds ?? null;
                                    sessionPatch.lifetimeCompletedRounds = normalizedData.lifetimeCompletedRounds ?? null;
                                    sessionPatch.score = normalizedData.score ?? 0;
                                    sessionPatch.dayOffset = normalizedData.dayOffset ?? 0;
                                    sessionPatch.startDate = normalizedData.startDate ?? null;
                                    if (typeof normalizedData.churchName === 'string'
                                        && normalizedData.churchName === normalizedData.churchName.trim()
                                        && normalizedData.churchName.length >= 1
                                        && normalizedData.churchName.length <= 200) {
                                        sessionPatch.churchName = normalizedData.churchName;
                                    } else if (normalizedData.churchName === null) {
                                        sessionPatch.churchName = null;
                                    }
                                }

                                sessionPatch.extraOrgs = await loadUserExtraOrgs(firebaseUser.uid, {
                                    source: 'server',
                                });
                                if (user.accountType === 'personal' && user.primaryOrgId) {
                                    try {
                                        const primaryChurch = await db.collection('churches').doc(user.primaryOrgId).get({ source: 'server' });
                                        sessionPatch.primaryOrgInactive = !primaryChurch.exists || primaryChurch.data()?.isDeleted === true;
                                    } catch (primaryError) {
                                        console.error('기준 공동체 활성 상태 확인 실패:', primaryError);
                                        sessionPatch.primaryOrgInactive = null;
                                    }
                                }
                                if (discardStaleEvent()) return null;
                                return sessionPatch;
                            };

                            if (localUserNeedsNormalization) {
                                const sessionPatch = await awaitRestoreStep(loadSessionDetails());
                                if (!sessionPatch) return;
                                setCurrentUser({ ...user, ...sessionPatch });
                            } else {
                                // 로그인에 필요한 기본 사용자·잔액 확인이 끝나면 즉시 읽기 화면을 연다.
                                // 진도 감사와 소속 정보는 뒤에서 안전하게 갱신한다.
                                setCurrentUser(user);
                                setAuthLoading(false);
                                void loadSessionDetails().then(sessionPatch => {
                                    if (!sessionPatch || discardStaleEvent()) return;
                                    setCurrentUser(current => {
                                        if (current?.uid !== firebaseUser.uid) return current;
                                        const progressUnchanged = current.currentDay === user.currentDay
                                            && current.readCount === user.readCount;
                                        const nextUser = { ...current };
                                        if (current.extraOrgs === user.extraOrgs) {
                                            nextUser.extraOrgs = sessionPatch.extraOrgs;
                                        }
                                        if (current.primaryOrgId === user.primaryOrgId
                                            && Object.prototype.hasOwnProperty.call(sessionPatch, 'primaryOrgInactive')) {
                                            nextUser.primaryOrgInactive = sessionPatch.primaryOrgInactive;
                                        }
                                        if (progressUnchanged
                                            && Object.prototype.hasOwnProperty.call(sessionPatch, 'currentDay')) {
                                            nextUser.currentDay = sessionPatch.currentDay;
                                            nextUser.readCount = sessionPatch.readCount;
                                            if (Object.prototype.hasOwnProperty.call(sessionPatch, 'churchName')) {
                                                nextUser.churchName = sessionPatch.churchName;
                                            }
                                        }
                                        return nextUser;
                                    });
                                }).catch(detailError => {
                                    if (discardStaleEvent()) return;
                                    console.error('로그인 후 사용자 정보 갱신 실패:', detailError);
                                });
                                return;
                            }
                        } else {
                            // 가입 전에 예전 기록 연결을 요청한 분이 승인 뒤 다시 들어온 경우.
                            const linked = await awaitRestoreStep(openLinkedRecord()).catch(() => null);
                            if (linked) return;
                            // Auth만 남고 사용자 문서가 없는 고아 세션은 명시적으로 종료한다.
                            if (discardStaleEvent()) return;
                            // 연결을 기다리는 분에게는 오류 대신 첫 화면을 보여 준다.
                            const link = await awaitRestoreStep(getRecordLinkStatus()).catch(() => null);
                            if (discardStaleEvent()) return;
                            setCurrentUser(null);
                            await auth.signOut().catch(signOutError => {
                                console.error('사용자 문서 없는 인증 세션 종료 실패:', signOutError);
                            });
                            if (!link || link.status === 'none') setAuthError('로그인 계정 정보가 확인되지 않아 세션을 안전하게 종료했습니다. 다시 로그인해주세요.');
                        }
                    } catch (e) {
                        if (discardStaleEvent()) return;
                        console.error('사용자 데이터 로딩 실패:', e);
                        setAuthError(e?.code === 'AUTH_RESTORE_TIMEOUT'
                            ? '로그인은 유지되어 있지만 사용자 확인이 오래 걸리고 있습니다. 네트워크를 확인한 뒤 다시 시도해주세요.'
                            : '로그인은 유지되어 있지만 사용자 정보를 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해주세요.');
                    }
                } else {
                    // 로그인 안 된 상태
                    setCurrentUser(null);
                }

                setAuthLoading(false);
            });
        }).catch((error) => {
            console.error('Auth persistence setup failed:', error);
            setAuthError('로그인 유지 설정을 확인하지 못했습니다. Safari 개인정보 보호 설정이나 저장 공간을 확인해주세요.');
            setAuthLoading(false);
        });

        // 컴포넌트 언마운트 시 리스너 해제
        return () => {
            cancelled = true;
            if (unsubscribe) unsubscribe();
        };
    }, [retryKey]);

    return { currentUser, setCurrentUser, authLoading, authError, retryAuthCheck };
};
