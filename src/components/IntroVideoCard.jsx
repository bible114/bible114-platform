import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const VIDEO_ID = 'yrLSL6qIfAU';
const VIDEO_TITLE = '성경통독 114 소개 영상';
const EMBED_URL = `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0&playsinline=1`;

const IntroVideoCard = () => {
    const [isOpen, setIsOpen] = useState(false);
    const triggerRef = useRef(null);
    const closeButtonRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return undefined;

        const previousOverflow = document.body.style.overflow;
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') setIsOpen(false);
        };

        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', handleKeyDown);
        closeButtonRef.current?.focus();

        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen]);

    const closeVideo = () => {
        setIsOpen(false);
        window.requestAnimationFrame(() => triggerRef.current?.focus());
    };

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setIsOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px] fill-accent">
                    <path d="M8 5.4v13.2L18.5 12 8 5.4Z" />
                </svg>
                42초 소개 영상 보기
            </button>

            {isOpen && createPortal((
                <div
                    className="fixed inset-0 z-[10040] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-6"
                    onMouseDown={closeVideo}
                >
                    <section
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="intro-video-title"
                        className="w-full max-w-4xl overflow-hidden rounded-2xl bg-[#111] shadow-2xl"
                        onMouseDown={(event) => event.stopPropagation()}
                    >
                        <div className="flex items-center justify-between gap-4 bg-ink px-4 py-3 text-cream sm:px-5">
                            <h2 id="intro-video-title" className="font-serif text-sm font-semibold sm:text-base">
                                {VIDEO_TITLE}
                            </h2>
                            <button
                                ref={closeButtonRef}
                                type="button"
                                onClick={closeVideo}
                                aria-label="소개 영상 닫기"
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/25 text-2xl leading-none text-white transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            >
                                ×
                            </button>
                        </div>
                        <div className="aspect-video w-full bg-black">
                            <iframe
                                className="h-full w-full"
                                src={EMBED_URL}
                                title={VIDEO_TITLE}
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                referrerPolicy="strict-origin-when-cross-origin"
                                allowFullScreen
                            />
                        </div>
                    </section>
                </div>
            ), document.body)}
        </>
    );
};

export default IntroVideoCard;
