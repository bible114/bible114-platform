import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import NationalReadingRanking from '../../components/NationalReadingRanking';
import NationalRankingModal from '../../components/modals/NationalRankingModal';
import { entries, total } from './fakeData.js';

const view = new URLSearchParams(window.location.search).get('view') || 'modal';

const Preview = () => (view === 'login' ? (
    <main className="mx-auto max-w-[1180px] px-5 py-8">
        <NationalReadingRanking entries={entries} total={total} />
    </main>
) : <NationalRankingModal show onClose={() => {}} uid="preview" />);

createRoot(document.getElementById('root')).render(<Preview />);
