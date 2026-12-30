#!/usr/bin/env node
// 불러오지 않은 이름을 쓴 코드를 찾는다. 빌드는 이런 실수를 잡지 못하고, 화면을 여는 순간 죽는다.
// (2026-12-29 PlatformAdminView의 useState 사고 뒤 추가)
import fs from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';

const traverse = traverseModule.default || traverseModule;
const KNOWN = new Set([...Object.getOwnPropertyNames(globalThis), ...`window document navigator location history localStorage sessionStorage
alert confirm prompt open close print scrollTo requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback matchMedia getComputedStyle
Image Audio Option FileReader XMLHttpRequest DOMParser XMLSerializer HTMLElement HTMLInputElement HTMLImageElement HTMLCanvasElement HTMLMediaElement HTMLAudioElement Node Element
IntersectionObserver ResizeObserver MutationObserver SpeechSynthesisUtterance speechSynthesis screen caches indexedDB innerWidth innerHeight
NodeFilter MediaMetadata Notification CSS Path2D OffscreenCanvas AudioContext undefined arguments`.split(/\s+/)]);
const files = fs.readdirSync('src', { recursive: true }).map(name => path.join('src', name)).filter(name => /\.jsx?$/.test(name));
const problems = [];
for (const file of files) {
    const ast = parse(fs.readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['jsx'] });
    traverse(ast, {
        Program(program) {
            for (const [name, node] of Object.entries(program.scope.globals)) {
                if (!KNOWN.has(name)) problems.push(`${file}:${node.loc.start.line} ${name}`);
            }
            program.stop();
        },
    });
}
if (problems.length) {
    console.error(`불러오지 않은 이름 ${problems.length}개\n${problems.join('\n')}`);
    process.exit(1);
}
console.log(`✅ ${files.length}개 파일에 불러오지 않은 이름이 없습니다.`);
