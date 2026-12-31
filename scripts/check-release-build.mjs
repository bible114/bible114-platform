#!/usr/bin/env node
// 공개(gh-pages) 직전 확인: 빌드에 로그인·서버 주소가 들어 있는지 본다. 읽기만 한다.
//   node scripts/check-release-build.mjs [dist]
// .env.local 없는 폴더에서 빌드하면 오류 없이 이 값들만 빠져 로그인이 통째로 멈춘다(2026-12-31 실제 사고).
import fs from 'node:fs';
import path from 'node:path';

const dist = process.argv[2] || 'dist';
const assets = path.join(dist, 'assets');
const code = fs.readdirSync(assets).filter(name => name.endsWith('.js'))
    .map(name => fs.readFileSync(path.join(assets, name), 'utf8')).join('\n');
const missing = [
    ['카카오 로그인 서버 주소(VITE_KAKAO_AUTH_URL)', /https:\/\/[\w-]+\.supabase\.co\/functions\/v1\/kakao-auth/],
    ['서버 주소(VITE_PLATFORM_API_URL)', /https:\/\/[\w-]+\.supabase\.co\/functions\/v1\/platform-api/],
    ['카카오 열쇠(VITE_KAKAO_REST_KEY)', /["'`][0-9a-f]{32}["'`]/],
].filter(([, pattern]) => !pattern.test(code)).map(([label]) => label);

if (missing.length) {
    console.error(`❌ 공개하면 안 됩니다. 빌드에 빠진 설정: ${missing.join(', ')}`);
    process.exit(1);
}
console.log('✅ 공개용 빌드에 로그인·서버 설정이 들어 있음');
