import { entries, leaders, me, total } from './fakeData.js';

export const getNationalRanking = ({ race } = {}) => Promise.resolve(race
    ? { year: 2027, updatedAt: '2027-01-01T03:00:00Z', entries, leaders, total, me }
    : { year: 2027, updatedAt: '2027-01-01T03:00:00Z', entries });
