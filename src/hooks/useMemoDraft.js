import { useCallback, useEffect, useRef, useState } from 'react';

export const MEMO_DRAFT_KEY = 'b114_memo_draft_v1';

const readDraft = uid => {
    try {
        const saved = JSON.parse(sessionStorage.getItem(MEMO_DRAFT_KEY) || 'null');
        return saved?.uid === uid && typeof saved.text === 'string' ? saved.text : '';
    } catch {
        return '';
    }
};

const writeDraft = (uid, text) => {
    if (!uid) return; // 로그인 확인 전의 초기화가 보관한 글을 지우지 않게 한다.
    try {
        if (text) sessionStorage.setItem(MEMO_DRAFT_KEY, JSON.stringify({ uid, text }));
        else sessionStorage.removeItem(MEMO_DRAFT_KEY);
    } catch {
        // 저장소가 막혀도 입력은 계속할 수 있다.
    }
};

// 쓰는 중인 묵상을 이 탭에만 잠시 보관해 새로고침 뒤에도 이어 쓰게 한다.
// 저장하거나 로그아웃하면 지우고, 다른 계정에는 보여주지 않는다.
export const useMemoDraft = uid => {
    const [text, setText] = useState('');
    const uidRef = useRef(uid);
    uidRef.current = uid;

    const setMemoText = useCallback(value => {
        setText(value);
        writeDraft(uidRef.current, value);
    }, []);

    useEffect(() => {
        setText(uid ? readDraft(uid) : '');
    }, [uid]);

    return [text, setMemoText];
};
